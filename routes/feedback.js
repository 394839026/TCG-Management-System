const express = require('express')
const mongoose = require('mongoose')
const Feedback = require('../models/Feedback')
const Notification = require('../models/Notification')
const User = require('../models/User')
const { protect, authorize } = require('../middleware/auth')
const { parsePagination } = require('../utils/pagination')
const { broadcast } = require('../utils/eventBus')

const router = express.Router()

const CATEGORIES = ['report', 'bug', 'suggestion', 'other']
const STATUSES = ['pending', 'processing', 'resolved', 'rejected']
const TARGET_TYPES = ['user', 'shop', 'team', 'listing', 'order', 'message', 'other']

// 简易防刷：同一用户 60 秒内最多提交 5 条
const SUBMIT_WINDOW_MS = 60 * 1000
const SUBMIT_MAX = 5
const recentSubmits = new Map()

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function isObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id)
}

function cleanText(value, max) {
  if (value === undefined || value === null) return ''
  return String(value).trim().slice(0, max)
}

/** 统一补齐前端契约需要的 id 字段（lean 查询只返回 _id） */
function serializeFeedback(doc) {
  if (!doc) return doc
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc }
  obj.id = String(obj._id)
  return obj
}

function checkRateLimit(userId) {
  const key = String(userId)
  const now = Date.now()
  const times = (recentSubmits.get(key) || []).filter(t => now - t < SUBMIT_WINDOW_MS)
  if (times.length >= SUBMIT_MAX) {
    recentSubmits.set(key, times)
    return false
  }
  times.push(now)
  recentSubmits.set(key, times)
  // 控制内存：顺带清理其他已过期用户的记录
  if (recentSubmits.size > 500) {
    for (const [k, arr] of recentSubmits.entries()) {
      if (arr.every(t => now - t >= SUBMIT_WINDOW_MS)) recentSubmits.delete(k)
    }
  }
  return true
}

/** 校验并归一化提交内容；返回 { error } 或 { data } */
function validateSubmit(body = {}) {
  const category = String(body.category || '').trim()
  if (!CATEGORIES.includes(category)) {
    return { error: '请选择有效的反馈渠道（举报 / Bug / 建议 / 其他）' }
  }

  const title = cleanText(body.title, 100)
  const content = cleanText(body.content, 2000)
  if (title.length < 2) return { error: '标题至少需要 2 个字符' }
  if (content.length < 5) return { error: '详细描述至少需要 5 个字符' }

  const data = {
    category,
    title,
    content,
    contact: cleanText(body.contact, 100),
    pageUrl: cleanText(body.pageUrl, 300),
  }

  // pageUrl 仅允许站内相对路径或 http(s) 链接，避免 javascript: 等危险协议
  if (data.pageUrl && !/^(\/(?!\/)|https?:\/\/)/i.test(data.pageUrl)) {
    return { error: '页面路径或链接格式不正确' }
  }

  if (category === 'report') {
    const targetType = String(body.targetType || '').trim()
    if (!TARGET_TYPES.includes(targetType)) {
      return { error: '请选择被举报对象类型' }
    }
    data.targetType = targetType
    data.targetId = cleanText(body.targetId, 100)
    data.targetName = cleanText(body.targetName, 100)
    if (!data.targetId && !data.targetName) {
      return { error: '请填写被举报对象的 ID / 链接或名称' }
    }
  }

  return { data }
}

async function notifySubmitter(feedback) {
  try {
    const statusText = {
      pending: '待处理',
      processing: '处理中',
      resolved: '已解决',
      rejected: '已驳回',
    }[feedback.status] || feedback.status
    const reply = feedback.adminReply ? `回复：${feedback.adminReply.slice(0, 500)}` : '你的反馈状态已更新'
    await Notification.create({
      recipient: feedback.user,
      type: 'feedback_reply',
      title: `反馈处理通知（${statusText}）`,
      content: `${feedback.title.slice(0, 60)} — ${reply}`,
      data: { feedbackId: String(feedback._id), status: feedback.status },
    })
  } catch (err) {
    console.error('[feedback] 创建反馈通知失败:', err.message)
  }
}

// 提交反馈（登录用户）
router.post('/', protect, async (req, res) => {
  try {
    const { error, data } = validateSubmit(req.body)
    if (error) return res.status(400).json({ success: false, message: error })
    if (!checkRateLimit(req.user._id)) {
      return res.status(429).json({ success: false, message: '提交过于频繁，请稍后再试' })
    }
    const created = await Feedback.create({ ...data, user: req.user._id })
    broadcast({ type: 'sync', resource: 'feedback' })
    return res.status(201).json({ success: true, message: '反馈已提交，感谢你的支持', data: serializeFeedback(created) })
  } catch (err) {
    console.error('[feedback] 提交失败:', err)
    return res.status(500).json({ success: false, message: '提交失败，请稍后重试' })
  }
})

// 我的反馈列表
router.get('/mine', protect, async (req, res) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, 20, 50)
    const filter = { user: req.user._id }
    if (CATEGORIES.includes(req.query.category)) filter.category = req.query.category
    const [items, total] = await Promise.all([
      Feedback.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Feedback.countDocuments(filter),
    ])
    return res.json({ success: true, data: items.map(serializeFeedback), total, page, limit })
  } catch (err) {
    console.error('[feedback] 查询我的反馈失败:', err)
    return res.status(500).json({ success: false, message: '获取反馈记录失败' })
  }
})

// 管理员：反馈列表 + 统计
router.get('/admin', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, 20, 100)
    const filter = {}
    if (CATEGORIES.includes(req.query.category)) filter.category = req.query.category
    if (STATUSES.includes(req.query.status)) filter.status = req.query.status
    const q = cleanText(req.query.q, 100)
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i')
      const matchedUsers = await User.find({ username: rx }).select('_id').limit(200).lean()
      const ids = matchedUsers.map(u => u._id)
      filter.$or = [
        { title: rx },
        { content: rx },
        { targetName: rx },
        { targetId: rx },
        { contact: rx },
        ...(ids.length ? [{ user: { $in: ids } }] : []),
      ]
    }
    const [items, total, statusCounts, categoryCounts] = await Promise.all([
      Feedback.find(filter)
        .sort({ status: 1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('user', 'username avatar level')
        .populate('handledBy', 'username')
        .lean(),
      Feedback.countDocuments(filter),
      Feedback.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Feedback.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]),
    ])
    const stats = {
      total: statusCounts.reduce((sum, s) => sum + s.count, 0),
      pending: 0,
      processing: 0,
      resolved: 0,
      rejected: 0,
      byCategory: { report: 0, bug: 0, suggestion: 0, other: 0 },
    }
    statusCounts.forEach(s => { stats[s._id] = s.count })
    categoryCounts.forEach(c => { if (stats.byCategory[c._id] !== undefined) stats.byCategory[c._id] = c.count })
    return res.json({ success: true, data: items.map(serializeFeedback), total, page, limit, stats })
  } catch (err) {
    console.error('[feedback] 管理员查询失败:', err)
    return res.status(500).json({ success: false, message: '获取反馈列表失败' })
  }
})

// 管理员：处理 / 回复
router.patch('/admin/:id', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const { id } = req.params
    if (!isObjectId(id)) return res.status(400).json({ success: false, message: '反馈 ID 无效' })
    const feedback = await Feedback.findById(id)
    if (!feedback) return res.status(404).json({ success: false, message: '反馈不存在' })

    const prevStatus = feedback.status
    const prevReply = feedback.adminReply || ''
    if (req.body.status !== undefined) {
      const status = String(req.body.status).trim()
      if (!STATUSES.includes(status)) {
        return res.status(400).json({ success: false, message: '状态无效' })
      }
      feedback.status = status
    }
    if (req.body.adminReply !== undefined) {
      feedback.adminReply = cleanText(req.body.adminReply, 1000)
    }
    feedback.handledBy = req.user._id
    feedback.handledAt = new Date()
    await feedback.save()

    // 状态与回复都未变化时不重复通知提交人
    const changed = prevStatus !== feedback.status || prevReply !== (feedback.adminReply || '')
    if (changed && (feedback.adminReply || feedback.status === 'resolved' || feedback.status === 'rejected')) {
      await notifySubmitter(feedback)
    }
    broadcast({ type: 'sync', resource: 'feedback' })
    return res.json({ success: true, message: '已保存处理结果', data: serializeFeedback(feedback) })
  } catch (err) {
    console.error('[feedback] 处理失败:', err)
    return res.status(500).json({ success: false, message: '保存处理结果失败' })
  }
})

// 管理员：删除反馈
router.delete('/admin/:id', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const { id } = req.params
    if (!isObjectId(id)) return res.status(400).json({ success: false, message: '反馈 ID 无效' })
    const deleted = await Feedback.findByIdAndDelete(id)
    if (!deleted) return res.status(404).json({ success: false, message: '反馈不存在' })
    broadcast({ type: 'sync', resource: 'feedback' })
    return res.json({ success: true, message: '已删除该反馈' })
  } catch (err) {
    console.error('[feedback] 删除失败:', err)
    return res.status(500).json({ success: false, message: '删除反馈失败' })
  }
})

module.exports = router
module.exports.serializeFeedback = serializeFeedback
module.exports.validateSubmit = validateSubmit
module.exports.checkRateLimit = checkRateLimit
module.exports.CATEGORIES = CATEGORIES
module.exports.STATUSES = STATUSES
