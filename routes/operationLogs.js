/**
 * 操作日志查询接口（只读，审计日志不允许前端修改或删除）
 * - GET /api/operation-logs        管理员/超管：分页筛选全站操作日志
 * - GET /api/operation-logs/stats  管理员/超管：概览与近 7 天趋势
 * - GET /api/operation-logs/mine   登录用户：查看自己的操作日志
 */
const express = require('express');
const mongoose = require('mongoose');
const { protect, authorize } = require('../middleware/auth');
const OperationLog = require('../models/OperationLog');
const { parsePagination } = require('../utils/pagination');
const { escapeRegex } = require('../utils/regex');

const router = express.Router();

const CATEGORIES = new Set(['auth', 'write', 'admin', 'security']);

function normalizeDate(value, endOfDay = false) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  if (endOfDay && !String(value).includes('T')) {
    date.setHours(23, 59, 59, 999);
  }
  return date;
}

function buildFilter(query, { forceUserId = null } = {}) {
  const filter = {};
  if (forceUserId) {
    filter.user = forceUserId;
  } else if (query.userId && mongoose.Types.ObjectId.isValid(query.userId)) {
    filter.user = new mongoose.Types.ObjectId(query.userId);
  }
  if (query.module) filter.module = String(query.module).trim().slice(0, 60);
  if (query.category && CATEGORIES.has(String(query.category))) filter.category = String(query.category);
  if (query.success === 'true' || query.success === 'false') filter.success = query.success === 'true';
  if (query.method && /^(GET|POST|PUT|PATCH|DELETE)$/i.test(String(query.method))) {
    filter.method = String(query.method).toUpperCase();
  }
  const from = normalizeDate(query.from);
  const to = normalizeDate(query.to, true);
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = from;
    if (to) filter.createdAt.$lte = to;
  }
  const keyword = typeof query.keyword === 'string' ? query.keyword.trim().slice(0, 100) : '';
  if (keyword) {
    const re = new RegExp(escapeRegex(keyword), 'i');
    filter.$or = [{ username: re }, { path: re }, { action: re }, { errorMessage: re }];
  }
  return filter;
}

function serializeLog(doc) {
  if (!doc) return doc;
  return {
    id: String(doc._id),
    user: doc.user ? String(doc.user) : null,
    username: doc.username || '',
    userRole: doc.userRole || '',
    method: doc.method,
    path: doc.path,
    module: doc.module,
    action: doc.action,
    category: doc.category,
    statusCode: doc.statusCode,
    success: doc.success,
    durationMs: doc.durationMs || 0,
    ip: doc.ip || '',
    userAgent: doc.userAgent || '',
    requestSummary: doc.requestSummary || null,
    errorMessage: doc.errorMessage || '',
    createdAt: doc.createdAt,
  };
}

router.get('/stats', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const startOfWeek = new Date(startOfToday);
    startOfWeek.setDate(startOfWeek.getDate() - 6);

    const [todayTotal, todayFailed, todayActors, weekLogs, topModules] = await Promise.all([
      OperationLog.countDocuments({ createdAt: { $gte: startOfToday } }),
      OperationLog.countDocuments({ createdAt: { $gte: startOfToday }, success: false }),
      OperationLog.distinct('user', { createdAt: { $gte: startOfToday }, user: { $ne: null } }),
      OperationLog.aggregate([
        { $match: { createdAt: { $gte: startOfWeek } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            total: { $sum: 1 },
            failed: { $sum: { $cond: [{ $eq: ['$success', false] }, 1, 0] } },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      OperationLog.aggregate([
        { $match: { createdAt: { $gte: startOfWeek } } },
        { $group: { _id: '$module', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 8 },
      ]),
    ]);

    // 补齐近 7 天中无数据的日期，便于前端绘制连续趋势
    const trendMap = new Map(weekLogs.map(item => [item._id, item]));
    const trend = [];
    for (let i = 6; i >= 0; i -= 1) {
      const day = new Date(startOfToday);
      day.setDate(day.getDate() - i);
      const key = day.toISOString().slice(0, 10);
      const hit = trendMap.get(key) || { total: 0, failed: 0 };
      trend.push({ date: key, total: hit.total, failed: hit.failed });
    }

    res.json({
      success: true,
      data: {
        todayTotal,
        todayFailed,
        todayActiveUsers: todayActors.length,
        trend,
        topModules: topModules.map(item => ({ module: item._id, count: item.count })),
      },
    });
  } catch (error) {
    console.error('[操作日志] 统计失败:', error);
    res.status(500).json({ success: false, message: '操作日志统计失败' });
  }
});

router.get('/mine', protect, async (req, res) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, 20, 100);
    const filter = buildFilter(req.query, { forceUserId: req.user._id });
    const [logs, total] = await Promise.all([
      OperationLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      OperationLog.countDocuments(filter),
    ]);
    res.json({
      success: true,
      data: logs.map(serializeLog),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('[操作日志] 个人日志查询失败:', error);
    res.status(500).json({ success: false, message: '操作日志查询失败' });
  }
});

router.get('/', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, 20, 100);
    const filter = buildFilter(req.query);
    const [logs, total] = await Promise.all([
      OperationLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      OperationLog.countDocuments(filter),
    ]);
    res.json({
      success: true,
      data: logs.map(serializeLog),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('[操作日志] 查询失败:', error);
    res.status(500).json({ success: false, message: '操作日志查询失败' });
  }
});

module.exports = router;
module.exports.buildFilter = buildFilter;
module.exports.serializeLog = serializeLog;
