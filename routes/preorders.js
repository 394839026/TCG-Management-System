const express = require('express')
const mongoose = require('mongoose')
const PreorderCampaign = require('../models/PreorderCampaign')
const PreorderEntry = require('../models/PreorderEntry')
const ProductRelease = require('../models/ProductRelease')
const User = require('../models/User')
const Notification = require('../models/Notification')
const { protect, authorize } = require('../middleware/auth')
const { withLock, executeTransaction } = require('../middleware/concurrencyControl')

const router = express.Router()

const STATUSES = ['draft', 'active', 'closed', 'cancelled']
const CAMPAIGN_TYPES = ['normal', 'special']
const MAX_QUANTITY = 50
const MAX_COST = 10000000

function isObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id)
}

function parseQuantity(raw, fallback = 1) {
  const value = raw === undefined || raw === null || raw === '' ? fallback : Number(raw)
  if (!Number.isInteger(value) || value < 1 || value > MAX_QUANTITY) {
    return null
  }
  return value
}

function sumQuantity(entries) {
  return entries.reduce((sum, e) => sum + (Number(e?.quantity) || 1), 0)
}

function isSpecial(campaign) {
  return campaign?.type === 'special'
}

function allowCancel(campaign) {
  return !isSpecial(campaign) || campaign.specialRules?.allowCancel !== false
}

function normalizeSpecialRules(raw) {
  const maxTotalPerUser = Number(raw?.maxTotalPerUser ?? 0)
  if (!Number.isInteger(maxTotalPerUser) || maxTotalPerUser < 0 || maxTotalPerUser > MAX_QUANTITY * 10) {
    throw new Error('每人本活动累计限购份数必须为非负整数')
  }
  return { maxTotalPerUser, allowCancel: raw?.allowCancel !== false }
}

function hasSpecialRestriction(campaign) {
  const rules = campaign.specialRules || {}
  if (rules.allowCancel === false) return true
  if ((rules.maxTotalPerUser || 0) > 0) return true
  return (campaign.tiers || []).some(t =>
    (Number(t.minLevel) || 1) > 1 ||
    (Number(t.capacity) || 0) > 0 ||
    (Number(t.maxPerUser) || 0) > 0
  )
}

// 原子扣费：余额不足时抛带 code 的错误，由调用方转换为 400
async function chargeUser(userId, costPoints, costCoins, session) {
  const points = Number(costPoints) || 0
  const coins = Number(costCoins) || 0
  if (points <= 0 && coins <= 0) return
  const cond = { _id: userId }
  const inc = {}
  if (points > 0) { cond.points = { $gte: points }; inc.points = -points }
  if (coins > 0) { cond.coins = { $gte: coins }; inc.coins = -coins }
  const res = await User.updateOne(cond, { $inc: inc }, { session })
  if (res.matchedCount !== 1) {
    const err = new Error(points > 0 && coins > 0 ? '积分或星币不足' : points > 0 ? '积分不足' : '星币不足')
    err.code = 'INSUFFICIENT_BALANCE'
    throw err
  }
}

async function refundUser(userId, points, coins, session) {
  const p = Number(points) || 0
  const c = Number(coins) || 0
  if (p <= 0 && c <= 0) return
  await User.updateOne({ _id: userId }, { $inc: { points: p, coins: c } }, { session })
}

function unpaidOf(entry) {
  return {
    points: Math.max(0, (Number(entry?.paid?.points) || 0) - (Number(entry?.refunded?.points) || 0)),
    coins: Math.max(0, (Number(entry?.paid?.coins) || 0) - (Number(entry?.refunded?.coins) || 0)),
  }
}

// 特殊预定的每人限购校验，返回错误信息或 null
async function checkSpecialLimits(campaign, userId, tierIndex, quantity, excludeEntryId, session) {
  if (!isSpecial(campaign)) return null
  const tier = (campaign.tiers || [])[tierIndex]
  if (!tier) return '预定档位已失效'
  const othersQuery = {
    campaign: campaign._id,
    user: userId,
    status: { $in: ['pending', 'fulfilled'] },
    ...(excludeEntryId ? { _id: { $ne: excludeEntryId } } : {}),
  }
  if ((tier.maxPerUser || 0) > 0) {
    const mineTier = await PreorderEntry.find({ ...othersQuery, tierIndex }).select('quantity').session(session)
    const mineQty = sumQuantity(mineTier) + quantity
    if (mineQty > tier.maxPerUser) {
      return `「${tier.label}」每人限购 ${tier.maxPerUser} 份，你已预定 ${mineQty - quantity} 份`
    }
  }
  if ((campaign.specialRules?.maxTotalPerUser || 0) > 0) {
    const mineAll = await PreorderEntry.find(othersQuery).select('quantity').session(session)
    const mineQty = sumQuantity(mineAll) + quantity
    const maxTotal = campaign.specialRules.maxTotalPerUser
    if (mineQty > maxTotal) {
      return `本活动每人累计限购 ${maxTotal} 份，你已预定 ${mineQty - quantity} 份`
    }
  }
  return null
}

function costLabel(points, coins) {
  const parts = []
  if (points > 0) parts.push(`积分 -${points}`)
  if (coins > 0) parts.push(`星币 -${coins}`)
  return parts.join(' · ')
}

function refundLabel(points, coins) {
  const parts = []
  if (points > 0) parts.push(`积分 +${points}`)
  if (coins > 0) parts.push(`星币 +${coins}`)
  return parts.join(' · ')
}

function buildMyEntryQuery(campaignId, userId, body = {}) {
  const query = { campaign: campaignId, user: userId }
  if (body.entryId !== undefined && body.entryId !== null && body.entryId !== '') {
    if (!isObjectId(body.entryId)) return null
    query._id = body.entryId
  } else if (body.tierIndex !== undefined && body.tierIndex !== null && body.tierIndex !== '') {
    const idx = Number(body.tierIndex)
    if (!Number.isInteger(idx) || idx < 0) return null
    query.tierIndex = idx
  }
  return query
}

function normalizeTiers(input, type = 'normal') {
  if (!Array.isArray(input) || input.length < 1 || input.length > 10) {
    throw new Error('请配置 1～10 个预定档位')
  }
  const seenLabels = new Set()
  const tiers = input.map((raw, idx) => {
    const label = String(raw?.label || '').trim()
    if (!label) throw new Error(`第 ${idx + 1} 档缺少名称`)
    if (seenLabels.has(label)) throw new Error(`档位名称「${label}」重复`)
    seenLabels.add(label)
    const deadline = new Date(raw?.deadline)
    if (Number.isNaN(deadline.getTime())) throw new Error(`第 ${idx + 1} 档截止时间无效`)
    const capacity = Number(raw?.capacity ?? 0)
    const minLevel = Number(raw?.minLevel ?? 1)
    const rewardPoints = Number(raw?.rewardPoints ?? 0)
    const rewardCoins = Number(raw?.rewardCoins ?? 0)
    const costPoints = Number(raw?.costPoints ?? 0)
    const costCoins = Number(raw?.costCoins ?? 0)
    const maxPerUser = Number(raw?.maxPerUser ?? 0)
    if (!Number.isInteger(capacity) || capacity < 0) throw new Error(`第 ${idx + 1} 档名额上限必须为非负整数`)
    if (!Number.isInteger(minLevel) || minLevel < 1) throw new Error(`第 ${idx + 1} 档等级门槛必须为正整数`)
    if (!Number.isInteger(rewardPoints) || rewardPoints < 0) throw new Error(`第 ${idx + 1} 档积分奖励必须为非负整数`)
    if (!Number.isInteger(rewardCoins) || rewardCoins < 0) throw new Error(`第 ${idx + 1} 档星币奖励必须为非负整数`)
    if (!Number.isInteger(costPoints) || costPoints < 0 || costPoints > MAX_COST) {
      throw new Error(`第 ${idx + 1} 档积分消耗必须为非负整数`)
    }
    if (!Number.isInteger(costCoins) || costCoins < 0 || costCoins > MAX_COST) {
      throw new Error(`第 ${idx + 1} 档星币消耗必须为非负整数`)
    }
    if (!Number.isInteger(maxPerUser) || maxPerUser < 0 || maxPerUser > MAX_QUANTITY) {
      throw new Error(`第 ${idx + 1} 档每人限购份数必须为 0～${MAX_QUANTITY}`)
    }
    if (type === 'normal') {
      if (costPoints > 0 || costCoins > 0 || maxPerUser > 0) {
        throw new Error('普通预定不支持设置消耗或限购，请切换为特殊预定')
      }
      if (rewardPoints + rewardCoins <= 0) {
        throw new Error(`第 ${idx + 1} 档普通预定必须设置积分或星币激励`)
      }
    } else {
      if (costPoints + costCoins <= 0) {
        throw new Error(`第 ${idx + 1} 档特殊预定必须设置积分或星币消耗`)
      }
    }
    return {
      label,
      deadline,
      capacity,
      minLevel,
      rewardPoints,
      rewardCoins,
      costPoints,
      costCoins,
      maxPerUser,
      note: String(raw?.note || '').trim().slice(0, 300),
    }
  })
  tiers.sort((a, b) => a.deadline.getTime() - b.deadline.getTime())
  return tiers
}

/** 汇总活动视图：当前档位、各档位占用情况、参与统计、我在各档位的记录 */
async function decorateCampaigns(campaigns, userId, myEntriesByCampaign) {
  if (!campaigns.length) return []
  const ids = campaigns.map(c => c._id)
  const entries = await PreorderEntry.find({
    campaign: { $in: ids },
    status: { $in: ['pending', 'fulfilled'] },
  })

  const usedByCampaign = new Map()
  const usersByCampaign = new Map()
  const mineByCampaign = new Map()
  for (const e of entries) {
    const cid = String(e.campaign)
    if (!usedByCampaign.has(cid)) usedByCampaign.set(cid, new Map())
    if (!usersByCampaign.has(cid)) usersByCampaign.set(cid, new Set())
    const tiers = usedByCampaign.get(cid)
    tiers.set(e.tierIndex, (tiers.get(e.tierIndex) || 0) + (Number(e.quantity) || 1))
    usersByCampaign.get(cid).add(String(e.user))
    if (userId && String(e.user) === String(userId)) {
      if (!mineByCampaign.has(cid)) mineByCampaign.set(cid, [])
      mineByCampaign.get(cid).push(e)
    }
  }

  const now = new Date()
  return campaigns.map(c => {
    const obj = c.toObject ? c.toObject() : c
    const used = usedByCampaign.get(String(c._id)) || new Map()
    const tiersWithUsage = (obj.tiers || []).map((t, index) => {
      const usedCount = used.get(index) || 0
      return {
        ...t,
        usedCount,
        remaining: t.capacity > 0 ? Math.max(0, t.capacity - usedCount) : null,
      }
    })
    const hit = c.currentTier(now)
    const activeTier = hit ? { index: hit.index, ...tiersWithUsage[hit.index] } : null
    const totalJoined = Array.from(used.values()).reduce((sum, n) => sum + n, 0)
    const totalPeople = (usersByCampaign.get(String(c._id)) || new Set()).size
    const sourceEntries = myEntriesByCampaign
      ? (myEntriesByCampaign.get(String(c._id)) || [])
      : (mineByCampaign.get(String(c._id)) || [])
    const myEntries = sourceEntries.map(e => (e.toObject ? e.toObject() : e))
    const myEntry = myEntries.find(e => activeTier && e.tierIndex === activeTier.index) || myEntries[0] || null
    return {
      ...obj,
      type: obj.type || 'normal',
      specialRules: obj.specialRules || { maxTotalPerUser: 0, allowCancel: true },
      tiers: tiersWithUsage,
      activeTier,
      stats: { totalJoined, totalPeople },
      myEntries,
      myEntry,
    }
  })
}

// @route   GET /api/preorders/my-pending
// @desc    我的待领取激励
// @access  Private
router.get('/my-pending', protect, async (req, res) => {
  try {
    const entries = await PreorderEntry.find({ user: req.user._id, status: 'pending' })
      .populate('campaign', 'title productName type specialRules imageUrl releaseDate status createdBy')
      .sort({ createdAt: -1 })
    res.json({ success: true, count: entries.length, data: entries })
  } catch (error) {
    console.error('获取待领取预定激励错误:', error)
    res.status(500).json({ success: false, message: '获取待领取列表失败' })
  }
})

// @route   GET /api/preorders
// @desc    预定接龙活动列表
// @access  Private
router.get('/', protect, async (req, res) => {
  try {
    const { status, keyword, mine, type } = req.query
    const query = {}
    if (status && STATUSES.includes(status)) query.status = status
    if (type && CAMPAIGN_TYPES.includes(type)) {
      query.type = type === 'normal' ? { $in: ['normal', null] } : 'special'
    }
    if (keyword && String(keyword).trim()) {
      const kw = String(keyword).trim()
      query.$or = [
        { title: { $regex: kw, $options: 'i' } },
        { productName: { $regex: kw, $options: 'i' } },
      ]
    }

    let myEntries = []
    if (mine === 'true') {
      myEntries = await PreorderEntry.find({ user: req.user._id, status: { $ne: 'cancelled' } })
      const campaignIds = myEntries.map(e => e.campaign)
      if (query._id) {
        query._id = { $in: campaignIds.filter(id => String(id) === String(query._id)) }
      } else {
        query._id = { $in: campaignIds }
      }
    }

    const campaigns = await PreorderCampaign.find(query).sort({ createdAt: -1 })
    const entryMapByCampaign = new Map()
    for (const e of myEntries) {
      const cid = String(e.campaign)
      if (!entryMapByCampaign.has(cid)) entryMapByCampaign.set(cid, [])
      entryMapByCampaign.get(cid).push(e)
    }
    const data = await decorateCampaigns(campaigns, req.user._id, mine === 'true' ? entryMapByCampaign : null)
    res.json({ success: true, count: data.length, data })
  } catch (error) {
    console.error('获取预定接龙列表错误:', error)
    res.status(500).json({ success: false, message: '获取预定接龙列表失败' })
  }
})

// @route   GET /api/preorders/pending-entries
// @desc    超管待领取核销名单
// @access  Private / superadmin
router.get('/pending-entries', protect, authorize('superadmin'), async (req, res) => {
  try {
    const entries = await PreorderEntry.find({ status: 'pending' })
      .populate('campaign', 'title productName type specialRules createdBy')
      .populate('user', 'username avatar level')
      .sort({ createdAt: 1 })
    res.json({ success: true, count: entries.length, data: entries })
  } catch (error) {
    console.error('获取待领取核销名单错误:', error)
    res.status(500).json({ success: false, message: '获取待领取名单失败' })
  }
})

// @route   GET /api/preorders/:id
// @desc    预定接龙详情
// @access  Private
router.get('/:id', protect, async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: '活动 ID 无效' })
    }
    const campaign = await PreorderCampaign.findById(req.params.id)
      .populate('createdBy', 'username avatar')
    if (!campaign) {
      return res.status(404).json({ success: false, message: '活动不存在' })
    }
    const [data] = await decorateCampaigns([campaign], req.user._id)
    const entries = await PreorderEntry.find({ campaign: campaign._id, status: { $ne: 'cancelled' } })
      .populate('user', 'username avatar level')
      .sort({ serialNo: 1 })
    const isSuper = req.user.role === 'superadmin'
    data.entries = entries.map(e => {
      const obj = e.toObject ? e.toObject() : e
      if (!isSuper && String(e.user?._id) !== String(req.user._id)) {
        delete obj.rewardSnapshot
        delete obj.granted
        delete obj.costSnapshot
        delete obj.paid
        delete obj.refunded
      }
      return obj
    })
    res.json({ success: true, data })
  } catch (error) {
    console.error('获取预定接龙详情错误:', error)
    res.status(500).json({ success: false, message: '获取活动详情失败' })
  }
})

// @route   GET /api/preorders/:id/entries
// @desc    接龙名单
// @access  Private
router.get('/:id/entries', protect, async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: '活动 ID 无效' })
    }
    const entries = await PreorderEntry.find({ campaign: req.params.id, status: { $ne: 'cancelled' } })
      .populate('user', 'username avatar level')
      .sort({ serialNo: 1 })
    const isSuper = req.user.role === 'superadmin'
    const data = entries.map(e => {
      const obj = e.toObject ? e.toObject() : e
      if (!isSuper && String(e.user?._id) !== String(req.user._id)) {
        delete obj.rewardSnapshot
        delete obj.granted
        delete obj.costSnapshot
        delete obj.paid
        delete obj.refunded
      }
      return obj
    })
    res.json({ success: true, count: data.length, data })
  } catch (error) {
    console.error('获取接龙名单错误:', error)
    res.status(500).json({ success: false, message: '获取接龙名单失败' })
  }
})

// @route   POST /api/preorders
// @desc    发布预定接龙活动
// @access  Private / superadmin
router.post('/', protect, authorize('superadmin'), async (req, res) => {
  try {
    const { title, productName, type, specialRules, gameType, description, imageUrl, releaseDate, linkedRelease, status, tiers } = req.body
    if (!title || !String(title).trim()) {
      return res.status(400).json({ success: false, message: '请填写活动标题' })
    }
    if (!productName || !String(productName).trim()) {
      return res.status(400).json({ success: false, message: '请填写新品名称' })
    }
    if (type !== undefined && !CAMPAIGN_TYPES.includes(type)) {
      return res.status(400).json({ success: false, message: '预定类型无效' })
    }
    const campaignType = type || 'normal'
    let parsedRules
    try {
      parsedRules = campaignType === 'special' ? normalizeSpecialRules(specialRules) : { maxTotalPerUser: 0, allowCancel: true }
    } catch (e) {
      return res.status(400).json({ success: false, message: e.message })
    }
    let parsedTiers
    try {
      parsedTiers = normalizeTiers(tiers, campaignType)
    } catch (e) {
      return res.status(400).json({ success: false, message: e.message })
    }
    if (campaignType === 'special' && !hasSpecialRestriction({ tiers: parsedTiers, specialRules: parsedRules })) {
      return res.status(400).json({ success: false, message: '特殊预定需至少配置一项额外限制（等级门槛 / 名额上限 / 每人限购 / 禁止取消）' })
    }
    let parsedReleaseDate = null
    if (releaseDate) {
      parsedReleaseDate = new Date(releaseDate)
      if (Number.isNaN(parsedReleaseDate.getTime())) {
        return res.status(400).json({ success: false, message: '发售日期无效' })
      }
    }
    if (linkedRelease && !isObjectId(linkedRelease)) {
      return res.status(400).json({ success: false, message: '关联发售信息无效' })
    }
    if (linkedRelease && !(await ProductRelease.exists({ _id: linkedRelease }))) {
      return res.status(400).json({ success: false, message: '关联发售信息不存在' })
    }

    const campaign = await PreorderCampaign.create({
      title: String(title).trim(),
      productName: String(productName).trim(),
      type: campaignType,
      specialRules: parsedRules,
      gameType: gameType || '',
      description: description || '',
      imageUrl: imageUrl || '',
      releaseDate: parsedReleaseDate,
      linkedRelease: linkedRelease || null,
      tiers: parsedTiers,
      status: STATUSES.includes(status) ? status : 'active',
      createdBy: req.user._id,
    })
    await campaign.populate('createdBy', 'username avatar')
    res.status(201).json({ success: true, message: '预定接龙已发布', data: campaign })
  } catch (error) {
    console.error('发布预定接龙错误:', error)
    res.status(500).json({ success: false, message: '发布预定接龙失败' })
  }
})

// @route   PUT /api/preorders/:id
// @desc    编辑预定接龙活动
// @access  Private / superadmin
router.put('/:id', protect, authorize('superadmin'), async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: '活动 ID 无效' })
    }
    const campaign = await PreorderCampaign.findById(req.params.id)
    if (!campaign) return res.status(404).json({ success: false, message: '活动不存在' })

    const joined = await PreorderEntry.countDocuments({ campaign: campaign._id, status: { $ne: 'cancelled' } })
    if (joined > 0) {
      if (req.body.type !== undefined && req.body.type !== (campaign.type || 'normal')) {
        return res.status(400).json({ success: false, message: '已有用户接龙，不能更改预定类型' })
      }
      if (req.body.specialRules !== undefined && JSON.stringify(req.body.specialRules) !== JSON.stringify(campaign.specialRules || {})) {
        return res.status(400).json({ success: false, message: '已有用户接龙，不能更改特殊预定限制' })
      }
      if (req.body.tiers !== undefined) {
        const incoming = JSON.stringify(req.body.tiers)
        const existing = JSON.stringify(campaign.tiers)
        if (incoming !== existing) {
          return res.status(400).json({ success: false, message: '已有用户接龙，不能再修改档位条件与激励' })
        }
      }
    }

    const fields = ['title', 'productName', 'gameType', 'description', 'imageUrl']
    for (const key of fields) {
      if (req.body[key] !== undefined) campaign[key] = req.body[key]
    }
    if (req.body.status !== undefined) {
      if (!STATUSES.includes(req.body.status)) {
        return res.status(400).json({ success: false, message: '活动状态无效' })
      }
      campaign.status = req.body.status
    }
    if (req.body.releaseDate !== undefined) {
      if (req.body.releaseDate === null || req.body.releaseDate === '') {
        campaign.releaseDate = null
      } else {
        const d = new Date(req.body.releaseDate)
        if (Number.isNaN(d.getTime())) {
          return res.status(400).json({ success: false, message: '发售日期无效' })
        }
        campaign.releaseDate = d
      }
    }
    if (joined === 0) {
      if (req.body.type !== undefined) {
        if (!CAMPAIGN_TYPES.includes(req.body.type)) {
          return res.status(400).json({ success: false, message: '预定类型无效' })
        }
        campaign.type = req.body.type
      }
      if (req.body.specialRules !== undefined) {
        try {
          campaign.specialRules = normalizeSpecialRules(req.body.specialRules)
        } catch (e) {
          return res.status(400).json({ success: false, message: e.message })
        }
      } else if (campaign.type === 'special' && !campaign.specialRules) {
        campaign.specialRules = { maxTotalPerUser: 0, allowCancel: true }
      }
      if (req.body.tiers !== undefined) {
        try {
          campaign.tiers = normalizeTiers(req.body.tiers, campaign.type || 'normal')
        } catch (e) {
          return res.status(400).json({ success: false, message: e.message })
        }
      }
      if (campaign.type === 'special' && !hasSpecialRestriction(campaign)) {
        return res.status(400).json({ success: false, message: '特殊预定需至少配置一项额外限制（等级门槛 / 名额上限 / 每人限购 / 禁止取消）' })
      }
    }

    await campaign.save()
    await campaign.populate('createdBy', 'username avatar')
    res.json({ success: true, message: '活动已更新', data: campaign })
  } catch (error) {
    console.error('更新预定接龙错误:', error)
    res.status(500).json({ success: false, message: '更新活动失败' })
  }
})

// @route   DELETE /api/preorders/:id
// @desc    删除预定接龙活动
// @access  Private / superadmin
router.delete('/:id', protect, authorize('superadmin'), async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: '活动 ID 无效' })
    }
    const fulfilled = await PreorderEntry.countDocuments({ campaign: req.params.id, status: 'fulfilled' })
    if (fulfilled > 0) {
      return res.status(400).json({ success: false, message: '已有已领取激励，不能删除活动，请将状态改为关闭' })
    }
    const campaign = await PreorderCampaign.findById(req.params.id)
    if (!campaign) return res.status(404).json({ success: false, message: '活动不存在' })
    await executeTransaction(async (session) => {
      if (isSpecial(campaign)) {
        const pendingEntries = await PreorderEntry.find({ campaign: campaign._id, status: 'pending' }).session(session)
        for (const e of pendingEntries) {
          const unpaid = unpaidOf(e)
          await refundUser(e.user, unpaid.points, unpaid.coins, session)
          e.refunded = { points: Number(e.paid?.points) || 0, coins: Number(e.paid?.coins) || 0 }
          await e.save({ session })
        }
      }
      await PreorderCampaign.findByIdAndDelete(campaign._id, { session })
      await PreorderEntry.deleteMany({ campaign: campaign._id }, { session })
    })
    res.json({ success: true, message: '活动已删除' })
  } catch (error) {
    console.error('删除预定接龙错误:', error)
    res.status(500).json({ success: false, message: '删除活动失败' })
  }
})

// @route   POST /api/preorders/:id/join
// @desc    提交预定接龙（锁定名额，状态为待领取）
// @access  Private
router.post('/:id/join', protect, async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: '活动 ID 无效' })
    }
    const quantity = parseQuantity(req.body?.quantity)
    if (!quantity) {
      return res.status(400).json({ success: false, message: `预定份数必须为 1～${MAX_QUANTITY} 的整数` })
    }
    const result = await withLock(`preorder:join:${req.params.id}`, async () => {
      try {
        return await executeTransaction(async (session) => {
          const campaign = await PreorderCampaign.findById(req.params.id).session(session)
          if (!campaign) return { status: 404, message: '活动不存在' }
          if (campaign.status !== 'active') return { status: 400, message: '活动未开放预定' }

          const hit = campaign.currentTier()
          const rawTierIndex = req.body?.tierIndex
          let index
          if (rawTierIndex === undefined || rawTierIndex === null || rawTierIndex === '') {
            if (!hit) return { status: 400, message: '预定已截止' }
            index = hit.index
          } else {
            index = Number(rawTierIndex)
            if (!Number.isInteger(index) || index < 0 || index >= (campaign.tiers || []).length) {
              return { status: 400, message: '档位无效' }
            }
          }
          const tier = (campaign.tiers || [])[index]
          if (!tier) return { status: 400, message: '档位无效' }
          if (new Date(tier.deadline).getTime() <= Date.now()) {
            return { status: 400, message: `「${tier.label}」已截止，无法预定` }
          }

          const user = await User.findById(req.user._id).select('level points coins').session(session)
          if (!user) return { status: 404, message: '用户不存在' }
          if ((user.level || 1) < tier.minLevel) {
            return { status: 403, message: `该档位需要等级 ≥ LV${tier.minLevel}，当前 LV${user.level || 1}` }
          }

          let entry = await PreorderEntry.findOne({
            campaign: campaign._id, user: req.user._id, tierIndex: index,
          }).session(session)
          if (entry && entry.status === 'pending') return { status: 409, message: `你已参与「${tier.label}」，如需调整份数请使用「修改份数」` }
          if (entry && entry.status === 'fulfilled') return { status: 409, message: `你已领取过「${tier.label}」的激励` }

          if (tier.capacity > 0) {
            const usedEntries = await PreorderEntry.find({
              campaign: campaign._id,
              tierIndex: index,
              status: { $in: ['pending', 'fulfilled'] },
              ...(entry ? { _id: { $ne: entry._id } } : {}),
            }).select('quantity').session(session)
            const used = sumQuantity(usedEntries)
            if (used + quantity > tier.capacity) {
              return { status: 409, message: `当前档位仅剩 ${Math.max(0, tier.capacity - used)} 份名额` }
            }
          }

          const special = isSpecial(campaign)
          const costPoints = special ? (Number(tier.costPoints) || 0) : 0
          const costCoins = special ? (Number(tier.costCoins) || 0) : 0
          if (special) {
            const limitError = await checkSpecialLimits(campaign, req.user._id, index, quantity, entry?._id, session)
            if (limitError) return { status: 403, message: limitError }
            await chargeUser(req.user._id, costPoints * quantity, costCoins * quantity, session)
          }

          const updated = await PreorderCampaign.findByIdAndUpdate(
            campaign._id,
            { $inc: { serialCounter: 1 } },
            { new: true, session }
          )
          const serialNo = updated.serialCounter
          const snapshot = {
            points: tier.rewardPoints,
            coins: tier.rewardCoins,
            minLevel: tier.minLevel,
            tierLabel: tier.label,
            deadline: tier.deadline,
          }
          const costSnapshot = { points: costPoints, coins: costCoins }
          const paid = { points: costPoints * quantity, coins: costCoins * quantity }
          const data = {
            tierIndex: index,
            serialNo,
            quantity,
            rewardSnapshot: snapshot,
            costSnapshot,
            paid,
            refunded: { points: 0, coins: 0 },
            status: 'pending',
            fulfilledBy: null,
            fulfilledAt: null,
            granted: { points: 0, coins: 0 },
            rejectReason: '',
          }
          if (entry) {
            Object.assign(entry, data)
            await entry.save({ session })
          } else {
            const [created] = await PreorderEntry.create([{
              campaign: campaign._id,
              user: req.user._id,
              ...data,
            }], { session })
            entry = created
          }
          await entry.populate('user', 'username avatar level')
          return { status: 200, entry, tier, serialNo, quantity, special, paid }
        })
      } catch (err) {
        if (err.code === 'INSUFFICIENT_BALANCE') return { status: 400, message: err.message }
        throw err
      }
    })

    if (result.status !== 200) {
      return res.status(result.status).json({ success: false, message: result.message })
    }
    const costText = result.special ? `，已扣 ${costLabel(result.paid.points, result.paid.coins)}` : ''
    res.json({
      success: true,
      message: `「${result.tier.label}」预定成功：${result.quantity} 份，排在第 ${result.serialNo} 位${costText}；激励待超管核销发放`,
      data: result.entry,
    })
  } catch (error) {
    console.error('提交预定接龙错误:', error)
    res.status(500).json({ success: false, message: '预定失败，请重试' })
  }
})

// @route   POST /api/preorders/:id/leave
// @desc    取消预定
// @access  Private
router.post('/:id/leave', protect, async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: '活动 ID 无效' })
    }
    const query = buildMyEntryQuery(req.params.id, req.user._id, req.body)
    if (!query) return res.status(400).json({ success: false, message: '记录 ID 或档位无效' })
    const result = await withLock(`preorder:join:${req.params.id}`, async () => {
      return executeTransaction(async (session) => {
        const campaign = await PreorderCampaign.findById(req.params.id).session(session)
        if (!campaign) return { status: 404, message: '活动不存在' }
        if (!allowCancel(campaign)) {
          return { status: 400, message: '该特殊预定不允许取消，已扣消耗不予退还' }
        }
        const all = await PreorderEntry.find(query).session(session)
        if (all.length === 0) return { status: 404, message: '没有可取消的预定记录' }
        if (all.some(e => e.status === 'fulfilled')) return { status: 400, message: '激励已发放，无法取消' }
        if (all.some(e => e.status === 'rejected')) return { status: 400, message: '该记录已被驳回，无需取消' }
        const cancellable = all.filter(e => e.status === 'pending')
        if (cancellable.length === 0) return { status: 404, message: '没有可取消的预定记录' }
        let released = 0
        let refundPoints = 0
        let refundCoins = 0
        for (const e of cancellable) {
          const unpaid = unpaidOf(e)
          await refundUser(e.user, unpaid.points, unpaid.coins, session)
          refundPoints += unpaid.points
          refundCoins += unpaid.coins
          e.refunded = { points: Number(e.paid?.points) || 0, coins: Number(e.paid?.coins) || 0 }
          e.status = 'cancelled'
          await e.save({ session })
          released += Number(e.quantity) || 1
        }
        return { status: 200, released, refundPoints, refundCoins }
      })
    })
    if (result.status !== 200) {
      return res.status(result.status).json({ success: false, message: result.message })
    }
    const refundText = result.refundPoints + result.refundCoins > 0
      ? `，已退还 ${refundLabel(result.refundPoints, result.refundCoins)}`
      : ''
    res.json({ success: true, message: `已取消预定，释放 ${result.released} 份名额${refundText}` })
  } catch (error) {
    console.error('取消预定错误:', error)
    res.status(500).json({ success: false, message: '取消预定失败' })
  }
})

// @route   POST /api/preorders/:id/quantity
// @desc    截止前修改我的预定份数（保持原接龙序号与档位奖励快照）
// @access  Private
router.post('/:id/quantity', protect, async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: '活动 ID 无效' })
    }
    const quantity = parseQuantity(req.body?.quantity)
    if (!quantity) {
      return res.status(400).json({ success: false, message: `预定份数必须为 1～${MAX_QUANTITY} 的整数` })
    }
    const result = await withLock(`preorder:join:${req.params.id}`, async () => {
      try {
        return await executeTransaction(async (session) => {
          const campaign = await PreorderCampaign.findById(req.params.id).session(session)
          if (!campaign) return { status: 404, message: '活动不存在' }
          if (campaign.status !== 'active') return { status: 400, message: '活动未开放预定' }
          if (!allowCancel(campaign)) {
            return { status: 400, message: '该特殊预定已锁定份额，不允许修改份数' }
          }

          const query = buildMyEntryQuery(campaign._id, req.user._id, req.body)
          if (!query) return { status: 400, message: '记录 ID 或档位无效' }
          let entry
          if (query._id === undefined && query.tierIndex === undefined) {
            const candidates = await PreorderEntry.find(query).sort({ createdAt: -1 }).session(session)
            const hit = campaign.currentTier()
            entry = candidates.find(e => hit && e.tierIndex === hit.index) || candidates[0]
          } else {
            entry = await PreorderEntry.findOne(query).session(session)
          }
          if (!entry || entry.status === 'cancelled') return { status: 404, message: '没有可修改的预定记录' }
          if (entry.status === 'fulfilled') return { status: 400, message: '激励已发放，无法修改份数' }
          if (entry.status === 'rejected') return { status: 400, message: '该记录已被驳回，请重新预定' }
          if (entry.quantity === quantity) return { status: 200, entry, unchanged: true }

          const tier = (campaign.tiers || [])[entry.tierIndex]
          if (!tier) return { status: 400, message: '预定档位已失效' }
          if (new Date(tier.deadline).getTime() <= Date.now()) {
            return { status: 400, message: '原档位已截止，无法修改份数' }
          }

          const user = await User.findById(req.user._id).select('level').session(session)
          if (!user) return { status: 404, message: '用户不存在' }
          if ((user.level || 1) < (tier.minLevel || 1)) {
            return { status: 403, message: `该档位需要等级 ≥ LV${tier.minLevel}，当前 LV${user.level || 1}` }
          }

          if (tier.capacity > 0) {
            const others = await PreorderEntry.find({
              campaign: campaign._id,
              tierIndex: entry.tierIndex,
              status: { $in: ['pending', 'fulfilled'] },
              _id: { $ne: entry._id },
            }).select('quantity').session(session)
            const used = sumQuantity(others)
            if (used + quantity > tier.capacity) {
              return { status: 409, message: `当前档位仅剩 ${Math.max(0, tier.capacity - used)} 份名额` }
            }
          }

          const limitError = await checkSpecialLimits(campaign, req.user._id, entry.tierIndex, quantity, entry._id, session)
          if (limitError) return { status: 403, message: limitError }

          if (isSpecial(campaign)) {
            const unitPoints = Number(entry.costSnapshot?.points) || 0
            const unitCoins = Number(entry.costSnapshot?.coins) || 0
            const deltaPoints = unitPoints * (quantity - entry.quantity)
            const deltaCoins = unitCoins * (quantity - entry.quantity)
            if (deltaPoints > 0 || deltaCoins > 0) {
              await chargeUser(req.user._id, deltaPoints, deltaCoins, session)
            } else if (deltaPoints < 0 || deltaCoins < 0) {
              await refundUser(req.user._id, -deltaPoints, -deltaCoins, session)
            }
            entry.paid = {
              points: Math.max(0, (Number(entry.paid?.points) || 0) + deltaPoints),
              coins: Math.max(0, (Number(entry.paid?.coins) || 0) + deltaCoins),
            }
          }

          entry.quantity = quantity
          await entry.save({ session })
          await entry.populate('user', 'username avatar level')
          return { status: 200, entry }
        })
      } catch (err) {
        if (err.code === 'INSUFFICIENT_BALANCE') return { status: 400, message: err.message }
        throw err
      }
    })
    if (result.status !== 200) {
      return res.status(result.status).json({ success: false, message: result.message })
    }
    res.json({
      success: true,
      message: result.unchanged ? '预定份数未变化' : `预定份数已更新为 ${result.entry.quantity} 份`,
      data: result.entry,
    })
  } catch (error) {
    console.error('修改预定份数错误:', error)
    res.status(500).json({ success: false, message: '修改份数失败，请重试' })
  }
})

// @route   POST /api/preorders/entries/:entryId/fulfill
// @desc    超管核销发放 / 驳回待领取激励
// @access  Private / superadmin
router.post('/entries/:entryId/fulfill', protect, authorize('superadmin'), async (req, res) => {
  try {
    if (!isObjectId(req.params.entryId)) {
      return res.status(400).json({ success: false, message: '记录 ID 无效' })
    }
    const { action, points, coins, reason } = req.body
    if (!['approve', 'reject'].includes(action)) {
      return res.status(400).json({ success: false, message: '核销动作无效' })
    }
    const result = await withLock(`preorder:fulfill:${req.params.entryId}`, async () => {
      return executeTransaction(async (session) => {
        const entry = await PreorderEntry.findById(req.params.entryId).session(session)
        if (!entry) return { status: 404, message: '预定记录不存在' }
        if (entry.status !== 'pending') return { status: 409, message: '该记录已核销或已取消，请勿重复操作' }

        const campaign = await PreorderCampaign.findById(entry.campaign).session(session)
        if (action === 'reject') {
          const unpaid = unpaidOf(entry)
          await refundUser(entry.user, unpaid.points, unpaid.coins, session)
          if (unpaid.points > 0 || unpaid.coins > 0) {
            entry.refunded = { points: Number(entry.paid?.points) || 0, coins: Number(entry.paid?.coins) || 0 }
          }
          entry.status = 'rejected'
          entry.rejectReason = String(reason || '').trim().slice(0, 200)
          await entry.save({ session })
          const refundText = unpaid.points + unpaid.coins > 0
            ? `，已退还 ${refundLabel(unpaid.points, unpaid.coins)}`
            : ''
          return { status: 200, message: `已驳回该条预定激励${refundText}`, entry }
        }

        const quantity = Number(entry.quantity) || 1
        const defaultPoints = Number(entry.rewardSnapshot?.points || 0) * quantity
        const defaultCoins = Number(entry.rewardSnapshot?.coins || 0) * quantity
        const grantedPoints = points === undefined ? defaultPoints : Number(points)
        const grantedCoins = coins === undefined ? defaultCoins : Number(coins)
        if (!Number.isInteger(grantedPoints) || grantedPoints < 0 || !Number.isInteger(grantedCoins) || grantedCoins < 0) {
          return { status: 400, message: '发放数量必须为非负整数' }
        }

        entry.status = 'fulfilled'
        entry.fulfilledBy = req.user._id
        entry.fulfilledAt = new Date()
        entry.granted = { points: grantedPoints, coins: grantedCoins }
        await entry.save({ session })

        if (grantedPoints > 0 || grantedCoins > 0) {
          await User.findByIdAndUpdate(
            entry.user,
            { $inc: { points: grantedPoints, coins: grantedCoins } },
            { session, new: true }
          )
        }

        const rewardText = [
          grantedPoints > 0 ? `积分 +${grantedPoints}` : '',
          grantedCoins > 0 ? `星币 +${grantedCoins}` : '',
        ].filter(Boolean).join('、') || '预定资格已确认'

        await Notification.create([{
          recipient: entry.user,
          type: 'preorder_reward',
          title: '预定激励已发放',
          content: `「${campaign?.productName || '新品'}」预定 ${quantity} 份激励已到账：${rewardText}${isSpecial(campaign) && ((entry.paid?.points || 0) + (entry.paid?.coins || 0) > 0) ? `（消耗 ${costLabel(entry.paid.points, entry.paid.coins)}）` : ''}`,
          data: {
            source: 'preorder',
            campaignId: entry.campaign,
            entryId: entry._id,
            quantity,
            granted: entry.granted,
          },
        }], { session })

        return { status: 200, message: `核销成功，已发放 ${rewardText}`, entry }
      })
    })

    if (result.status !== 200) {
      return res.status(result.status).json({ success: false, message: result.message })
    }
    await result.entry.populate('user', 'username avatar level')
    res.json({ success: true, message: result.message, data: result.entry })
  } catch (error) {
    console.error('核销预定激励错误:', error)
    res.status(500).json({ success: false, message: '核销失败，请重试' })
  }
})

router.helpers = { normalizeTiers, normalizeSpecialRules, hasSpecialRestriction, unpaidOf }
module.exports = router
