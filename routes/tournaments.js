const express = require('express')
const mongoose = require('mongoose')
const Tournament = require('../models/Tournament')
const TournamentRegistration = require('../models/TournamentRegistration')
const TournamentReward = require('../models/TournamentReward')
const User = require('../models/User')
const Notification = require('../models/Notification')
const { protect, authorize } = require('../middleware/auth')
const { withLock, executeTransaction } = require('../middleware/concurrencyControl')
const {
  decorateOfficialUser,
  officialSearchClauses,
  officialExactClauses,
  matchesOfficialExact,
} = require('../utils/officialAccounts')
const {
  parseMilestoneTiers,
  computeMilestoneUnlock,
  formatMilestoneBonusText,
} = require('../utils/tournamentMilestones')

const router = express.Router()

const MAX_ITEMS = 200
const MAX_REWARD = 100000
const OFFICIAL_USER_FIELDS = 'username uid email avatar level points coins officialId officialNickname officialAccounts'

function isObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id)
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function parseNonNegInt(raw, label) {
  if (raw === undefined || raw === null || raw === '') return 0
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 0 || value > MAX_REWARD) {
    throw new Error(`${label}必须为 0～${MAX_REWARD} 的整数`)
  }
  return value
}

function formatRewardText(r) {
  const parts = []
  if (r.points > 0) parts.push(`积分 +${r.points}`)
  if (r.coins > 0) parts.push(`星币 +${r.coins}`)
  if (r.exp > 0) parts.push(`经验 +${r.exp}`)
  if (r.otherReward) parts.push(r.otherReward)
  return parts.join('、') || '赛事激励已确认'
}

function effectiveRegistrationDeadline(t) {
  return t.registrationDeadline || t.eventDate || null
}

function parseRegistrationFields(body) {
  const out = {}
  if (body.registrationDeadline !== undefined) {
    if (body.registrationDeadline === '' || body.registrationDeadline === null) {
      out.registrationDeadline = null
    } else {
      const d = new Date(body.registrationDeadline)
      if (Number.isNaN(d.getTime())) throw new Error('报名截止时间无效')
      out.registrationDeadline = d
    }
  }
  if (body.capacity !== undefined) {
    const n = Number(body.capacity ?? 0)
    if (!Number.isInteger(n) || n < 0) throw new Error('报名名额上限必须为非负整数')
    out.capacity = n
  }
  if (body.minLevel !== undefined) {
    const n = Number(body.minLevel ?? 1)
    if (!Number.isInteger(n) || n < 1 || n > 100) throw new Error('报名最低等级必须为 1～100 的整数')
    out.minLevel = n
  }
  return out
}

async function grantExpInSession(userId, amount, session) {
  if (amount <= 0) return { levelUp: false, newLevel: null }
  const user = await User.findById(userId).select('level exp').session(session)
  if (!user || user.level >= 100) return { levelUp: false, newLevel: user?.level ?? null }
  let exp = (user.exp || 0) + amount
  let level = user.level || 1
  let levelUp = false
  while (exp >= 100 && level < 100) {
    exp -= 100
    level += 1
    levelUp = true
  }
  await User.findByIdAndUpdate(userId, { $set: { exp, level } }, { session })
  return { levelUp, newLevel: level }
}

// @route   GET /api/tournaments/my-rewards
// @desc    我获得的赛事激励
// @access  Private
router.get('/my-rewards', protect, async (req, res) => {
  try {
    const [rewards, user] = await Promise.all([
      TournamentReward.find({ user: req.user._id })
        .sort({ grantedAt: -1 })
        .limit(500)
        .populate('tournament', 'title game eventDate status'),
      User.findById(req.user._id).select('lastTournamentRewardViewAt'),
    ])
    const lastViewAt = user?.lastTournamentRewardViewAt || null
    const unreadCount = lastViewAt
      ? rewards.filter(r => r.grantedAt > lastViewAt).length
      : rewards.length
    const stats = rewards.reduce((acc, r) => {
      acc.totalCount += 1
      acc.totalPoints += Number(r.points) || 0
      acc.totalCoins += Number(r.coins) || 0
      acc.totalExp += Number(r.exp) || 0
      return acc
    }, { totalCount: 0, totalPoints: 0, totalCoins: 0, totalExp: 0, unreadCount })
    res.json({ success: true, data: rewards, stats, lastViewAt })
  } catch (error) {
    console.error('获取我的赛事激励错误:', error)
    res.status(500).json({ success: false, message: '获取我的赛事激励失败' })
  }
})

// @route   POST /api/tournaments/my-rewards/read
// @desc    标记我的赛事激励已读
// @access  Private
router.post('/my-rewards/read', protect, async (req, res) => {
  try {
    await User.findByIdAndUpdate(req.user._id, { lastTournamentRewardViewAt: new Date() })
    res.json({ success: true, message: '已标记为已读' })
  } catch (error) {
    console.error('标记赛事激励已读错误:', error)
    res.status(500).json({ success: false, message: '标记已读失败' })
  }
})

/** 名单输入归一化：去空白、去重、截断到单次上限 */
function normalizeImportQueries(names) {
  const unique = [...new Set((Array.isArray(names) ? names : [])
    .map(n => String(n || '').trim())
    .filter(Boolean))]
  return unique.slice(0, MAX_ITEMS)
}

/**
 * 把粘贴名单里的标识精确解析为站内用户。
 * 支持：用户 ObjectId / 用户名 / UID / 邮箱 / 官方 ID / 官方昵称（含按游戏绑定的多组官方账号）。
 */
async function resolveUsersByNames(names, game) {
  const queries = normalizeImportQueries(names)
  if (!queries.length) return { queries: [], matches: [], missing: [] }

  const orClauses = []
  const idQueries = queries.filter(q => /^[a-fA-F0-9]{24}$/.test(q))
  const nameQueries = queries.filter(q => !/^[a-fA-F0-9]{24}$/.test(q))
  const exactRes = nameQueries.map(n => new RegExp('^' + escapeRegex(n) + '$', 'i'))
  if (idQueries.length) orClauses.push({ _id: { $in: idQueries } })
  if (exactRes.length) {
    orClauses.push(
      { uid: { $in: exactRes } },
      { username: { $in: exactRes } },
      { email: { $in: exactRes } },
      { officialId: { $in: exactRes } },
      { officialNickname: { $in: exactRes } },
      ...officialExactClauses(exactRes)
    )
  }
  const users = await User.find({ $or: orClauses })
    .select(OFFICIAL_USER_FIELDS)
    .limit(MAX_ITEMS)
  const decorated = users.map(u => decorateOfficialUser(u, game))
  const byId = new Map(decorated.map(u => [String(u._id), u]))
  const matches = []
  const missing = []
  for (const q of queries) {
    let found = null
    if (/^[a-fA-F0-9]{24}$/.test(q)) {
      found = byId.get(q) || null
    }
    const lower = q.toLowerCase()
    if (!found) found = decorated.find(u => String(u.username).toLowerCase() === lower) || null
    if (!found) found = decorated.find(u => String(u.email || '').toLowerCase() === lower) || null
    if (!found) found = decorated.find(u => String(u.uid || '').toLowerCase() === lower) || null
    if (!found) found = decorated.find(u => String(u.officialId || '').toLowerCase() === lower) || null
    if (!found) found = decorated.find(u => String(u.officialNickname || '').toLowerCase() === lower) || null
    if (!found) found = decorated.find(u => matchesOfficialExact(u, lower)) || null
    if (found) matches.push({ query: q, user: found })
    else missing.push(q)
  }
  return { queries, matches, missing }
}

// @route   GET /api/tournaments/candidates?q=
// @desc    超管搜索候选玩家（用户名 / UID / 官方 ID / 官方昵称）
// @access  Private / superadmin
router.get('/candidates', protect, authorize('superadmin'), async (req, res) => {
  try {
    const q = String(req.query.q || '').trim()
    const game = String(req.query.game || '').trim()
    let query = {}
    if (q) {
      const re = new RegExp(escapeRegex(q), 'i')
      const orClauses = [
        { username: re },
        { uid: re },
        { officialId: re },
        { officialNickname: re },
        ...officialSearchClauses(q),
      ]
      if (/^[a-fA-F0-9]{24}$/.test(q)) orClauses.unshift({ _id: q })
      query = { $or: orClauses }
    }
    const users = await User.find(query)
      .select(OFFICIAL_USER_FIELDS)
      .sort({ createdAt: -1 })
      .limit(20)
    res.json({ success: true, data: users.map(u => decorateOfficialUser(u, game)) })
  } catch (error) {
    console.error('搜索候选玩家错误:', error)
    res.status(500).json({ success: false, message: '搜索玩家失败' })
  }
})

// @route   POST /api/tournaments/resolve
// @desc    精确解析粘贴名单中的用户名 / UID / 官方 ID / 官方昵称（超管）
// @access  Private / superadmin
router.post('/resolve', protect, authorize('superadmin'), async (req, res) => {
  try {
    const names = Array.isArray(req.body.names) ? req.body.names : []
    const game = String(req.body.game || '').trim()
    const { matches, missing } = await resolveUsersByNames(names, game)
    res.json({ success: true, data: { matches, missing } })
  } catch (error) {
    console.error('解析赛事名单错误:', error)
    res.status(500).json({ success: false, message: '解析名单失败' })
  }
})

// @route   GET /api/tournaments
// @desc    赛事列表（附发放统计）
// @access  Private
router.get('/', protect, async (req, res) => {
  try {
    const tournaments = await Tournament.find().sort({ eventDate: -1, createdAt: -1 })
    const [rewards, registrations, myRegs] = await Promise.all([
      TournamentReward.find().select('tournament points coins exp'),
      TournamentRegistration.find({ status: 'active' }).select('tournament user'),
      req.user
        ? TournamentRegistration.find({ user: req.user._id }).select('tournament status registeredAt note').sort({ registeredAt: -1 })
        : Promise.resolve([]),
    ])
    const statsMap = new Map()
    for (const r of rewards) {
      const key = String(r.tournament)
      if (!statsMap.has(key)) statsMap.set(key, { count: 0, points: 0, coins: 0, exp: 0 })
      const s = statsMap.get(key)
      s.count += 1
      s.points += Number(r.points) || 0
      s.coins += Number(r.coins) || 0
      s.exp += Number(r.exp) || 0
    }
    const usersByTournament = new Map()
    for (const reg of registrations) {
      const key = String(reg.tournament)
      if (!usersByTournament.has(key)) usersByTournament.set(key, new Set())
      usersByTournament.get(key).add(String(reg.user))
    }
    const myRegMap = new Map(myRegs.map(r => [String(r.tournament), r]))
    const now = Date.now()
    const data = tournaments.map(t => {
      const key = String(t._id)
      const usedCount = (usersByTournament.get(key) || new Set()).size
      const capacity = Number(t.capacity) || 0
      const minLevel = Number(t.minLevel) || 1
      const deadline = effectiveRegistrationDeadline(t)
      const closedByTime = deadline ? new Date(deadline).getTime() <= now : false
      const full = capacity > 0 && usedCount >= capacity
      let reason = ''
      if (t.status !== 'active') reason = '赛事已结束'
      else if (closedByTime) reason = '报名已截止'
      else if (full) reason = '报名名额已满'
      return {
        ...(t.toObject ? t.toObject() : t),
        milestones: computeMilestoneUnlock(t.milestoneTiers, usedCount),
        stats: { ...(statsMap.get(key) || { count: 0, points: 0, coins: 0, exp: 0 }), registrationCount: usedCount },
        registration: {
          deadline,
          capacity,
          minLevel,
          usedCount,
          remaining: capacity > 0 ? Math.max(0, capacity - usedCount) : null,
          open: !reason,
          reason,
        },
        myRegistration: myRegMap.has(key)
          ? (myRegMap.get(key).toObject ? myRegMap.get(key).toObject() : myRegMap.get(key))
          : null,
      }
    })
    res.json({ success: true, data })
  } catch (error) {
    console.error('获取赛事列表错误:', error)
    res.status(500).json({ success: false, message: '获取赛事列表失败' })
  }
})

// @route   POST /api/tournaments
// @desc    创建赛事
// @access  Private / superadmin
router.post('/', protect, authorize('superadmin'), async (req, res) => {
  try {
    const title = String(req.body.title || '').trim()
    if (!title) return res.status(400).json({ success: false, message: '请填写赛事名称' })
    let eventDate = null
    if (req.body.eventDate) {
      eventDate = new Date(req.body.eventDate)
      if (Number.isNaN(eventDate.getTime())) {
        return res.status(400).json({ success: false, message: '赛事时间无效' })
      }
    }
    let registrationFields = {}
    let milestoneTiers = []
    try {
      registrationFields = parseRegistrationFields(req.body)
      milestoneTiers = parseMilestoneTiers(req.body.milestoneTiers)
    } catch (e) {
      return res.status(400).json({ success: false, message: e.message })
    }
    const tournament = await Tournament.create({
      title,
      game: String(req.body.game || '').trim().slice(0, 40),
      description: String(req.body.description || '').trim().slice(0, 1000),
      eventDate,
      ...registrationFields,
      milestoneTiers,
      status: req.body.status === 'closed' ? 'closed' : 'active',
      createdBy: req.user._id,
    })
    res.status(201).json({ success: true, message: '赛事已创建', data: tournament })
  } catch (error) {
    console.error('创建赛事错误:', error)
    res.status(500).json({ success: false, message: '创建赛事失败' })
  }
})

// @route   PUT /api/tournaments/:id
// @desc    编辑赛事
// @access  Private / superadmin
router.put('/:id', protect, authorize('superadmin'), async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) return res.status(400).json({ success: false, message: '赛事 ID 无效' })
    const update = {}
    if (req.body.title !== undefined) {
      const title = String(req.body.title || '').trim()
      if (!title) return res.status(400).json({ success: false, message: '请填写赛事名称' })
      update.title = title
    }
    if (req.body.game !== undefined) update.game = String(req.body.game || '').trim().slice(0, 40)
    if (req.body.description !== undefined) update.description = String(req.body.description || '').trim().slice(0, 1000)
    if (req.body.status !== undefined) {
      if (!['active', 'closed'].includes(req.body.status)) {
        return res.status(400).json({ success: false, message: '赛事状态无效' })
      }
      update.status = req.body.status
    }
    if (req.body.eventDate !== undefined) {
      if (req.body.eventDate === '' || req.body.eventDate === null) {
        update.eventDate = null
      } else {
        const d = new Date(req.body.eventDate)
        if (Number.isNaN(d.getTime())) return res.status(400).json({ success: false, message: '赛事时间无效' })
        update.eventDate = d
      }
    }
    try {
      Object.assign(update, parseRegistrationFields(req.body))
      if (req.body.milestoneTiers !== undefined) {
        update.milestoneTiers = parseMilestoneTiers(req.body.milestoneTiers)
      }
    } catch (e) {
      return res.status(400).json({ success: false, message: e.message })
    }
    const tournament = await Tournament.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true })
    if (!tournament) return res.status(404).json({ success: false, message: '赛事不存在' })
    res.json({ success: true, message: '赛事已更新', data: tournament })
  } catch (error) {
    console.error('编辑赛事错误:', error)
    res.status(500).json({ success: false, message: '编辑赛事失败' })
  }
})

// @route   DELETE /api/tournaments/:id
// @desc    删除赛事（仅无发放记录时允许）
// @access  Private / superadmin
router.delete('/:id', protect, authorize('superadmin'), async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) return res.status(400).json({ success: false, message: '赛事 ID 无效' })
    const hasRewards = await TournamentReward.exists({ tournament: req.params.id })
    if (hasRewards) {
      return res.status(409).json({ success: false, message: '该赛事已有激励发放记录，不能删除；可改为「已结束」' })
    }
    const hasRegistrations = await TournamentRegistration.exists({ tournament: req.params.id })
    if (hasRegistrations) {
      return res.status(409).json({ success: false, message: '该赛事已有玩家报名，不能删除；可改为「已结束」' })
    }
    const deleted = await Tournament.findByIdAndDelete(req.params.id)
    if (!deleted) return res.status(404).json({ success: false, message: '赛事不存在' })
    res.json({ success: true, message: '赛事已删除' })
  } catch (error) {
    console.error('删除赛事错误:', error)
    res.status(500).json({ success: false, message: '删除赛事失败' })
  }
})

// @route   GET /api/tournaments/:id/registrations
// @desc    赛事报名名单（超管看全部，普通用户仅看本人）
// @access  Private
router.get('/:id/registrations', protect, async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) return res.status(400).json({ success: false, message: '赛事 ID 无效' })
    const isSuper = req.user?.role === 'superadmin'
    const query = { tournament: req.params.id, status: 'active' }
    if (!isSuper) query.user = req.user._id
    const tournament = await Tournament.findById(req.params.id).select('game').lean()
    const registrations = await TournamentRegistration.find(query)
      .sort({ registeredAt: 1 })
      .limit(500)
      .populate('user', OFFICIAL_USER_FIELDS)
    let rewardedIds = new Set()
    if (isSuper) {
      const rewards = await TournamentReward.find({ tournament: req.params.id }).select('user')
      rewardedIds = new Set(rewards.map(r => String(r.user)))
    }
    const data = registrations.map(reg => ({
      ...(reg.toObject ? reg.toObject() : reg),
      user: decorateOfficialUser(reg.user, tournament?.game),
      rewarded: rewardedIds.has(String(reg.user?._id || reg.user)),
    }))
    res.json({ success: true, count: data.length, data })
  } catch (error) {
    console.error('获取报名名单错误:', error)
    res.status(500).json({ success: false, message: '获取报名名单失败' })
  }
})

// @route   POST /api/tournaments/:id/registrations/import
// @desc    超管手动导入参赛名单（按用户名 / UID / 邮箱 / 官方 ID / 官方昵称匹配站内用户，写入报名名单）
// @access  Private / superadmin
router.post('/:id/registrations/import', protect, authorize('superadmin'), async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) return res.status(400).json({ success: false, message: '赛事 ID 无效' })

    let rawNames = Array.isArray(req.body.names) ? req.body.names : []
    if (!rawNames.length && typeof req.body.text === 'string') {
      rawNames = req.body.text.split(/\r?\n/).map(l => l.split(/[,，\t|]/)[0])
    }
    const uniqueInput = [...new Set(rawNames.map(n => String(n || '').trim()).filter(Boolean))]
    if (!uniqueInput.length) return res.status(400).json({ success: false, message: '请提供要导入的参赛名单' })
    if (uniqueInput.length > MAX_ITEMS) {
      return res.status(400).json({ success: false, message: `单次最多导入 ${MAX_ITEMS} 人，请分批导入` })
    }

    const tournament = await Tournament.findById(req.params.id).select('title game').lean()
    if (!tournament) return res.status(404).json({ success: false, message: '赛事不存在' })

    const { matches, missing } = await resolveUsersByNames(uniqueInput, tournament.game || '')
    // 不同标识可能指向同一个用户，按用户去重只导入一次
    const uniqueMatches = []
    const seenUsers = new Set()
    for (const m of matches) {
      const key = String(m.user._id)
      if (seenUsers.has(key)) continue
      seenUsers.add(key)
      uniqueMatches.push(m)
    }

    const result = await withLock(`tournament:register:${req.params.id}`, async () => {
      return executeTransaction(async (session) => {
        const userIds = uniqueMatches.map(m => m.user._id)
        const existing = userIds.length
          ? await TournamentRegistration.find({
            tournament: req.params.id,
            user: { $in: userIds },
          }).session(session)
          : []
        const regByUser = new Map(existing.map(r => [String(r.user), r]))
        const added = []
        const reactivated = []
        const skipped = []
        const toInsert = []
        const toReactivate = []
        for (const m of uniqueMatches) {
          const key = String(m.user._id)
          const reg = regByUser.get(key)
          if (reg) {
            if (reg.status === 'active') { skipped.push(m.user.username); continue }
            reg.status = 'active'
            reg.registeredAt = new Date()
            reg.note = reg.note || '超管手动导入'
            toReactivate.push(reg)
            reactivated.push(m.user.username)
          } else {
            toInsert.push({
              tournament: req.params.id,
              user: m.user._id,
              status: 'active',
              note: '超管手动导入',
            })
            added.push(m.user.username)
          }
        }
        for (const reg of toReactivate) await reg.save({ session })
        if (toInsert.length) await TournamentRegistration.insertMany(toInsert, { session })
        const totalActive = await TournamentRegistration.countDocuments({
          tournament: req.params.id,
          status: 'active',
        }).session(session)
        return { added, reactivated, skipped, totalActive }
      })
    })

    const summary = []
    if (result.added.length) summary.push(`新增 ${result.added.length} 人`)
    if (result.reactivated.length) summary.push(`恢复 ${result.reactivated.length} 人`)
    if (result.skipped.length) summary.push(`已在名单 ${result.skipped.length} 人`)
    if (missing.length) summary.push(`未匹配 ${missing.length} 条`)
    const message = summary.length ? `导入完成：${summary.join('，')}` : '没有可导入的名单'

    res.json({
      success: true,
      message,
      data: {
        added: result.added,
        reactivated: result.reactivated,
        skipped: result.skipped,
        unmatched: missing,
        totalActive: result.totalActive,
      },
    })
  } catch (error) {
    console.error('手动导入参赛名单错误:', error)
    res.status(500).json({ success: false, message: '导入参赛名单失败' })
  }
})

// @route   POST /api/tournaments/:id/register
// @desc    报名赛事
// @access  Private
router.post('/:id/register', protect, async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) return res.status(400).json({ success: false, message: '赛事 ID 无效' })
    const result = await withLock(`tournament:register:${req.params.id}`, async () => {
      return executeTransaction(async (session) => {
        const t = await Tournament.findById(req.params.id).session(session)
        if (!t) return { status: 404, message: '赛事不存在' }
        if (t.status !== 'active') return { status: 400, message: '赛事已结束，无法报名' }
        const deadline = effectiveRegistrationDeadline(t)
        if (deadline && new Date(deadline).getTime() <= Date.now()) {
          return { status: 400, message: '报名已截止' }
        }
        const user = await User.findById(req.user._id).select('level').session(session)
        if (!user) return { status: 404, message: '用户不存在' }
        const minLevel = Number(t.minLevel) || 1
        if ((user.level || 1) < minLevel) {
          return { status: 403, message: `该赛事需要等级 ≥ LV${minLevel}，当前 LV${user.level || 1}` }
        }
        let reg = await TournamentRegistration.findOne({ tournament: t._id, user: req.user._id }).session(session)
        if (reg && reg.status === 'active') return { status: 409, message: '你已报名该赛事' }
        if (t.capacity > 0) {
          const used = await TournamentRegistration.countDocuments({ tournament: t._id, status: 'active' }).session(session)
          if (used >= t.capacity) return { status: 409, message: '报名名额已满' }
        }
        const note = String(req.body.note || '').trim().slice(0, 200)
        if (reg) {
          reg.status = 'active'
          reg.registeredAt = new Date()
          reg.note = note
          await reg.save({ session })
        } else {
          reg = (await TournamentRegistration.create([{
            tournament: t._id,
            user: req.user._id,
            status: 'active',
            note,
          }], { session }))[0]
        }
        return { status: 200, message: '报名成功', registration: reg }
      })
    })
    if (result.status !== 200) return res.status(result.status).json({ success: false, message: result.message })
    res.json({ success: true, message: result.message, data: result.registration })
  } catch (error) {
    console.error('报名赛事错误:', error)
    res.status(500).json({ success: false, message: '报名失败' })
  }
})

// @route   POST /api/tournaments/:id/unregister
// @desc    取消报名（截止前）
// @access  Private
router.post('/:id/unregister', protect, async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) return res.status(400).json({ success: false, message: '赛事 ID 无效' })
    const result = await withLock(`tournament:register:${req.params.id}`, async () => {
      return executeTransaction(async (session) => {
        const t = await Tournament.findById(req.params.id).session(session)
        if (!t) return { status: 404, message: '赛事不存在' }
        const deadline = effectiveRegistrationDeadline(t)
        if (deadline && new Date(deadline).getTime() <= Date.now()) {
          return { status: 400, message: '报名已截止，无法取消报名' }
        }
        const rewarded = await TournamentReward.exists({ tournament: t._id, user: req.user._id }).session(session)
        if (rewarded) return { status: 400, message: '已发放赛事激励，无法取消报名' }
        const reg = await TournamentRegistration.findOne({ tournament: t._id, user: req.user._id }).session(session)
        if (!reg || reg.status !== 'active') return { status: 404, message: '没有可取消的报名记录' }
        reg.status = 'cancelled'
        await reg.save({ session })
        return { status: 200, message: '已取消报名，名额已释放' }
      })
    })
    if (result.status !== 200) return res.status(result.status).json({ success: false, message: result.message })
    res.json({ success: true, message: result.message })
  } catch (error) {
    console.error('取消报名错误:', error)
    res.status(500).json({ success: false, message: '取消报名失败' })
  }
})

// @route   GET /api/tournaments/:id/rewards
// @desc    某赛事的全部发放记录（超管）
// @access  Private / superadmin
router.get('/:id/rewards', protect, authorize('superadmin'), async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) return res.status(400).json({ success: false, message: '赛事 ID 无效' })
    const tournament = await Tournament.findById(req.params.id).select('game').lean()
    const rewards = await TournamentReward.find({ tournament: req.params.id })
      .sort({ grantedAt: -1 })
      .limit(500)
      .populate('user', OFFICIAL_USER_FIELDS)
    const data = rewards.map(r => ({
      ...(r.toObject ? r.toObject() : r),
      user: decorateOfficialUser(r.user, tournament?.game),
    }))
    res.json({ success: true, data })
  } catch (error) {
    console.error('获取赛事发放记录错误:', error)
    res.status(500).json({ success: false, message: '获取发放记录失败' })
  }
})

// @route   POST /api/tournaments/:id/grant
// @desc    一键批量发放赛事激励（即时到账）
// @access  Private / superadmin
router.post('/:id/grant', protect, authorize('superadmin'), async (req, res) => {
  try {
    if (!isObjectId(req.params.id)) return res.status(400).json({ success: false, message: '赛事 ID 无效' })
    const batchId = String(req.body.batchId || '').trim()
    if (!batchId || batchId.length > 80) return res.status(400).json({ success: false, message: '发放批次号无效' })
    const items = req.body.items
    if (!Array.isArray(items) || items.length < 1 || items.length > MAX_ITEMS) {
      return res.status(400).json({ success: false, message: `每次发放需包含 1～${MAX_ITEMS} 条记录` })
    }

    const normalized = []
    const seen = new Set()
    for (let i = 0; i < items.length; i++) {
      const raw = items[i] || {}
      const userId = String(raw.userId || raw.user || '').trim()
      if (!isObjectId(userId)) return res.status(400).json({ success: false, message: `第 ${i + 1} 条用户 ID 无效` })
      if (seen.has(userId)) return res.status(400).json({ success: false, message: `第 ${i + 1} 条玩家重复，请合并后发放` })
      seen.add(userId)
      const points = parseNonNegInt(raw.points, `第 ${i + 1} 条积分`)
      const coins = parseNonNegInt(raw.coins, `第 ${i + 1} 条星币`)
      const exp = parseNonNegInt(raw.exp, `第 ${i + 1} 条经验`)
      const otherReward = String(raw.otherReward || '').trim().slice(0, 300)
      if (points === 0 && coins === 0 && exp === 0 && !otherReward) {
        return res.status(400).json({ success: false, message: `第 ${i + 1} 条未填写任何奖励内容` })
      }
      let rank = null
      if (raw.rank !== undefined && raw.rank !== null && raw.rank !== '') {
        rank = Number(raw.rank)
        if (!Number.isInteger(rank) || rank < 1) {
          return res.status(400).json({ success: false, message: `第 ${i + 1} 条名次无效` })
        }
      }
      normalized.push({
        userId,
        points, coins, exp, rank, otherReward,
        tierLabel: String(raw.tierLabel || '').trim().slice(0, 40),
        note: String(raw.note || '').trim().slice(0, 300),
      })
    }

    const result = await withLock(`tournament:grant:${batchId}`, async () => {
      return executeTransaction(async (session) => {
        const tournament = await Tournament.findById(req.params.id).session(session)
        if (!tournament) return { status: 404, message: '赛事不存在' }
        if (await TournamentReward.exists({ batchId }).session(session)) {
          return { status: 409, message: '该发放批次已提交，请勿重复发放' }
        }
        const participantCount = await TournamentRegistration.countDocuments({
          tournament: tournament._id,
          status: 'active',
        }).session(session)
        // 由服务端按当前有效报名人数权威计算解锁档位，避免前端预览值与实发不一致
        const unlock = computeMilestoneUnlock(tournament.milestoneTiers, participantCount)
        const bonusText = formatMilestoneBonusText(unlock.bonus)
        const milestoneNote = unlock.unlockedLabels.length
          ? `；人数达标解锁「${unlock.unlockedLabels.join('、')}」加成：${bonusText}`
          : ''

        const users = await User.find({ _id: { $in: normalized.map(i => i.userId) } })
          .select('username level exp')
          .session(session)
        const userMap = new Map(users.map(u => [String(u._id), u]))
        for (const item of normalized) {
          if (!userMap.has(item.userId)) return { status: 404, message: '部分玩家不存在，发放已取消' }
        }

        const now = new Date()
        let totalPoints = 0
        let totalCoins = 0
        let totalExp = 0
        for (const item of normalized) {
          // points/coins/exp 为含人数达标加成后的实发总额，便于统计与通知口径一致
          const finalPoints = item.points + unlock.bonus.points
          const finalCoins = item.coins + unlock.bonus.coins
          const finalExp = item.exp + unlock.bonus.exp
          const finalOtherReward = [item.otherReward, unlock.bonus.otherReward].filter(Boolean).join('；').slice(0, 600)
          const finalReward = {
            ...item,
            points: finalPoints,
            coins: finalCoins,
            exp: finalExp,
            otherReward: finalOtherReward,
          }
          if (finalPoints > 0 || finalCoins > 0) {
            await User.findByIdAndUpdate(
              item.userId,
              { $inc: { points: finalPoints, coins: finalCoins } },
              { session }
            )
          }
          const expResult = await grantExpInSession(item.userId, finalExp, session)
          const reward = (await TournamentReward.create([{
            tournament: tournament._id,
            user: item.userId,
            batchId,
            dedupeKey: `${batchId}:${item.userId}`,
            tierLabel: item.tierLabel,
            rank: item.rank,
            points: finalPoints,
            coins: finalCoins,
            exp: finalExp,
            otherReward: finalOtherReward,
            milestoneLabels: unlock.unlockedLabels,
            milestoneBonus: unlock.bonus,
            note: item.note,
            grantedBy: req.user._id,
            grantedAt: now,
          }], { session }))[0]

          const contentExtra = expResult.levelUp ? `；等级提升至 LV${expResult.newLevel}` : ''
          await Notification.create([{
            recipient: item.userId,
            type: 'tournament_reward',
            title: `赛事激励已发放：${tournament.title}`,
            content: `「${tournament.title}」${item.tierLabel ? ` · ${item.tierLabel}` : ''}激励已到账：${formatRewardText(finalReward)}${contentExtra}${milestoneNote}`,
            data: {
              source: 'tournament',
              tournamentId: tournament._id,
              rewardId: reward._id,
              batchId,
              tierLabel: item.tierLabel,
              granted: { points: finalPoints, coins: finalCoins, exp: finalExp, otherReward: finalOtherReward },
              milestoneLabels: unlock.unlockedLabels,
              milestoneBonus: unlock.bonus,
            },
          }], { session })

          totalPoints += finalPoints
          totalCoins += finalCoins
          totalExp += finalExp
        }
        return {
          status: 200,
          message: `发放成功：${normalized.length} 位玩家，积分 +${totalPoints}、星币 +${totalCoins}、经验 +${totalExp}${unlock.unlockedLabels.length ? `；已叠加人数达标解锁档位：${unlock.unlockedLabels.join('、')}` : ''}`,
          count: normalized.length,
          totalPoints, totalCoins, totalExp,
          participantCount,
          milestoneLabels: unlock.unlockedLabels,
          milestoneBonus: unlock.bonus,
        }
      })
    })

    if (result.status !== 200) {
      return res.status(result.status).json({ success: false, message: result.message })
    }
    res.json({ success: true, message: result.message, data: result })
  } catch (error) {
    console.error('一键发放赛事激励错误:', error)
    res.status(500).json({ success: false, message: '发放赛事激励失败：' + error.message })
  }
})

module.exports = router
module.exports.normalizeImportQueries = normalizeImportQueries
module.exports.resolveUsersByNames = resolveUsersByNames
