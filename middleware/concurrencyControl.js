/**
 * 并发控制中间件
 * 锁与限流委托给 services/sharedState（Redis 优先，内存降级），
 * 使多实例部署下锁互斥与限流全局生效。
 */
const mongoose = require('mongoose');
const User = require('../models/User');
const shared = require('../services/sharedState');

// 委托给共享层：同一 key 串行，支持跨实例
async function withLock(key, handler, ttlMs) {
  return shared.withLock(key, handler, ttlMs);
}
function acquireLock(key, ttlMs) { return shared.acquireLock(key, ttlMs); }
async function releaseLock(_key) { /* 释放由 acquireLock 返回的 release 函数完成，保留兼容签名 */ }

function acquireUserLock(userId) { return acquireLock(`user:${userId}`); }
function releaseUserLock(userId) { return releaseLock(`user:${userId}`); }
async function executeWithUserLock(userId, handler) {
  return withLock(`user:${userId}`, handler);
}

/** 原子扣除用户金币 */
async function deductCoinsAtomic(userId, amount) {
  const result = await User.findOneAndUpdate(
    { _id: userId, coins: { $gte: amount } },
    { $inc: { coins: -amount }, $set: { updatedAt: new Date() } },
    { new: true, runValidators: true }
  );
  if (!result) {
    const user = await User.findById(userId);
    if (!user) throw new Error('用户不存在');
    throw new Error('星币不足');
  }
  return result;
}

/** 原子增加用户金币 */
async function addCoinsAtomic(userId, amount) {
  const result = await User.findOneAndUpdate(
    { _id: userId },
    { $inc: { coins: amount }, $set: { updatedAt: new Date() } },
    { new: true, runValidators: true }
  );
  if (!result) throw new Error('用户不存在');
  return result;
}

/** 跨实例限流中间件 */
function rateLimit(limiter = {}) {
  const {
    windowMs = 60 * 1000,
    max = 30,
    message = '操作过于频繁，请稍后再试',
    keyGenerator = (req) => req.user?._id?.toString() || req.ip,
    name,
  } = limiter;
  const limiterState = shared.createLimiter(name);

  const respond = (result, req, res, next) => {
    if (!result.allowed) {
      res.set('Retry-After', String(result.retryAfter));
      return res.status(429).json({ success: false, message });
    }
    return next();
  };

  // 每次请求时判断运行模式：单机走同步快路径（保持契约），Redis 走异步共享限流。
  // 不能在工厂创建时判断——那时 Redis 尚未在 bootstrap 中初始化。
  return (req, res, next) => {
    if (!shared.isRedisEnabled()) {
      try {
        const result = limiterState.checkSync(keyGenerator(req), windowMs, max);
        return respond(result, req, res, next);
      } catch (_) {
        return next();
      }
    }
    Promise.resolve()
      .then(() => limiterState.check(keyGenerator(req), windowMs, max))
      .then(result => respond(result, req, res, next))
      .catch(() => next());
  };
}

const gachaLimiter = { windowMs: 60 * 1000, max: 10, message: '抽卡过于频繁，请稍后再试', name: 'gacha' };
const redeemLimiter = { windowMs: 60 * 1000, max: 15, message: '兑换过于频繁，请稍后再试', name: 'redeem' };

/**
 * 执行 MongoDB 事务。
 * 先探测拓扑：Standalone 直接走无事务路径（handler 只执行一次，不重放），
 * 从根上避免"事务失败后整段 handler 重跑导致重复副作用"。副本集/分片才用真实事务。
 */
let topologyCache = null;
async function supportsTransaction() {
  if (topologyCache !== null) return topologyCache;
  try {
    const admin = mongoose.connection.db.admin();
    const info = await admin.command({ hello: 1 });
    topologyCache = !!(info.setName || info.msg === 'isdbgrid');
    if (!topologyCache) {
      console.warn('[executeTransaction] 当前 MongoDB 为 Standalone，使用无事务执行（handler 只跑一次）');
    }
  } catch (_) {
    topologyCache = false;
  }
  return topologyCache;
}

async function executeTransaction(handler) {
  if (!(await supportsTransaction())) {
    return handler(null);
  }
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await handler(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

async function atomicUpdate(model, id, update) {
  return await model.findByIdAndUpdate(id, update, { new: true });
}

function concurrencyControl() {
  return async (req, res, next) => {
    const userId = req.user?._id;
    if (!userId) return next();
    req.concurrency = {
      executeWithUserLock: (handler) => executeWithUserLock(userId, handler),
      deductCoinsAtomic: (amount) => deductCoinsAtomic(userId, amount),
      addCoinsAtomic: (amount) => addCoinsAtomic(userId, amount),
    };
    next();
  };
}

module.exports = {
  concurrencyControl,
  executeWithUserLock,
  deductCoinsAtomic,
  addCoinsAtomic,
  acquireLock,
  releaseLock,
  withLock,
  rateLimit,
  gachaLimiter,
  redeemLimiter,
  executeTransaction,
  atomicUpdate,
};
