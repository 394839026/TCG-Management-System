const express = require('express')
const router = express.Router()
const ProductRelease = require('../models/ProductRelease')
const ProductReleaseFollow = require('../models/ProductReleaseFollow')
const Notification = require('../models/Notification')
const { protect, authorize } = require('../middleware/auth')

// 允许的类型 / 状态（与模型 enum 保持一致）
const TYPES = ['booster', 'box', 'starter', 'collab', 'promo', 'other']
const STATUSES = ['planned', 'released', 'cancelled']

// 把 release 文档附上「当前用户是否已关注」标记
async function withFollowedFlag(releases, userId) {
  const list = Array.isArray(releases) ? releases : (releases ? [releases] : [])
  if (!list.length || !userId) {
    return list.map(r => ({ ...r, isFollowed: false }))
  }
  const ids = list.map(r => r._id)
  const follows = await ProductReleaseFollow.find({ user: userId, release: { $in: ids } }).select('release')
  const followed = new Set(follows.map(f => String(f.release)))
  return list.map(r => ({ ...(r.toObject ? r.toObject() : r), isFollowed: followed.has(String(r._id)) }))
}

// @route   GET /api/product-releases
// @desc    获取发售日历列表（支持按月 / 类型 / 状态筛选）
// @access  Private
router.get('/', protect, async (req, res) => {
  try {
    const { month, type, status } = req.query
    const query = {}

    if (status && STATUSES.includes(status)) {
      query.status = status
    } else if (!status) {
      // 默认不展示已取消
      query.status = { $ne: 'cancelled' }
    }

    if (type && TYPES.includes(type)) {
      query.type = type
    }

    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split('-').map(Number)
      const start = new Date(Date.UTC(y, m - 1, 1))
      const end = new Date(Date.UTC(y, m, 1))
      query.releaseDate = { $gte: start, $lt: end }
    }

    const releases = await ProductRelease.find(query)
      .sort({ releaseDate: 1 })
      .populate('createdBy', 'username avatar')

    const data = await withFollowedFlag(releases, req.user._id)
    res.json({ success: true, count: data.length, data })
  } catch (error) {
    console.error('获取发售日历错误:', error)
    res.status(500).json({ success: false, message: '获取发售日历失败' })
  }
})

// @route   GET /api/product-releases/my-follows
// @desc    我关注的产品发售
// @access  Private
router.get('/my-follows', protect, async (req, res) => {
  try {
    const follows = await ProductReleaseFollow.find({ user: req.user._id })
      .populate('release')
      .sort({ createdAt: -1 })
    const releases = follows.map(f => f.release).filter(Boolean)
    const data = await withFollowedFlag(releases, req.user._id)
    res.json({ success: true, count: data.length, data })
  } catch (error) {
    console.error('获取我的关注错误:', error)
    res.status(500).json({ success: false, message: '获取关注列表失败' })
  }
})

// @route   GET /api/product-releases/:id
// @desc    发售详情
// @access  Private
router.get('/:id', protect, async (req, res) => {
  try {
    const release = await ProductRelease.findById(req.params.id)
      .populate('createdBy', 'username avatar')
    if (!release) {
      return res.status(404).json({ success: false, message: '发售信息不存在' })
    }
    const [data] = await withFollowedFlag([release], req.user._id)
    res.json({ success: true, data })
  } catch (error) {
    console.error('获取发售详情错误:', error)
    res.status(500).json({ success: false, message: '获取发售详情失败' })
  }
})

// @route   POST /api/product-releases
// @desc    新增发售（管理员）
// @access  Private / admin
router.post('/', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const { name, releaseDate, type, series, imageUrl, description, purchaseUrl, tags, status } = req.body
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: '请填写产品名称' })
    }
    if (!releaseDate || Number.isNaN(new Date(releaseDate).getTime())) {
      return res.status(400).json({ success: false, message: '请填写有效的发售日期' })
    }

    const release = await ProductRelease.create({
      name: name.trim(),
      releaseDate: new Date(releaseDate),
      type: TYPES.includes(type) ? type : 'booster',
      series: series || '',
      imageUrl: imageUrl || '',
      description: description || '',
      purchaseUrl: purchaseUrl || '',
      tags: Array.isArray(tags) ? tags : [],
      status: STATUSES.includes(status) ? status : 'planned',
      createdBy: req.user._id,
    })
    await release.populate('createdBy', 'username avatar')

    res.status(201).json({ success: true, message: '发售信息已创建', data: release })
  } catch (error) {
    console.error('创建发售信息错误:', error)
    res.status(500).json({ success: false, message: '创建发售信息失败' })
  }
})

// @route   PUT /api/product-releases/:id
// @desc    更新发售（管理员）
// @access  Private / admin
router.put('/:id', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const release = await ProductRelease.findById(req.params.id)
    if (!release) {
      return res.status(404).json({ success: false, message: '发售信息不存在' })
    }

    const fields = ['name', 'type', 'series', 'imageUrl', 'description', 'purchaseUrl', 'tags', 'status']
    for (const key of fields) {
      if (req.body[key] !== undefined) release[key] = req.body[key]
    }
    if (req.body.releaseDate !== undefined) {
      if (Number.isNaN(new Date(req.body.releaseDate).getTime())) {
        return res.status(400).json({ success: false, message: '发售日期无效' })
      }
      release.releaseDate = new Date(req.body.releaseDate)
    }
    if (req.body.type !== undefined && !TYPES.includes(req.body.type)) {
      return res.status(400).json({ success: false, message: '产品类型无效' })
    }
    if (req.body.status !== undefined && !STATUSES.includes(req.body.status)) {
      return res.status(400).json({ success: false, message: '状态无效' })
    }

    await release.save()
    await release.populate('createdBy', 'username avatar')
    res.json({ success: true, message: '发售信息已更新', data: release })
  } catch (error) {
    console.error('更新发售信息错误:', error)
    res.status(500).json({ success: false, message: '更新发售信息失败' })
  }
})

// @route   DELETE /api/product-releases/:id
// @desc    删除发售（管理员），同时清理关注记录
// @access  Private / admin
router.delete('/:id', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const release = await ProductRelease.findByIdAndDelete(req.params.id)
    if (!release) {
      return res.status(404).json({ success: false, message: '发售信息不存在' })
    }
    await ProductReleaseFollow.deleteMany({ release: req.params.id })
    res.json({ success: true, message: '发售信息已删除' })
  } catch (error) {
    console.error('删除发售信息错误:', error)
    res.status(500).json({ success: false, message: '删除发售信息失败' })
  }
})

// @route   POST /api/product-releases/:id/follow
// @desc    关注某个发售
// @access  Private
router.post('/:id/follow', protect, async (req, res) => {
  try {
    const release = await ProductRelease.findById(req.params.id)
    if (!release) {
      return res.status(404).json({ success: false, message: '发售信息不存在' })
    }
    await ProductReleaseFollow.findOneAndUpdate(
      { user: req.user._id, release: req.params.id },
      { $setOnInsert: { user: req.user._id, release: req.params.id } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    )
    res.json({ success: true, message: '已关注' })
  } catch (error) {
    console.error('关注发售错误:', error)
    res.status(500).json({ success: false, message: '关注失败' })
  }
})

// @route   DELETE /api/product-releases/:id/follow
// @desc    取消关注
// @access  Private
router.delete('/:id/follow', protect, async (req, res) => {
  try {
    await ProductReleaseFollow.findOneAndDelete({ user: req.user._id, release: req.params.id })
    res.json({ success: true, message: '已取消关注' })
  } catch (error) {
    console.error('取消关注错误:', error)
    res.status(500).json({ success: false, message: '取消关注失败' })
  }
})

module.exports = router
