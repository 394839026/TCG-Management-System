/**
 * 并发控制中间件
 * 使用内存锁和原子操作处理并发请求（向后兼容版本）
 */
const mongoose = require('mongoose');
const User = require('../models/User');

// 请求锁 - 使用内存队列锁，同一 key 的请求排队执行而非直接报错
const lockQueue = new Map(); // key -> { locked: boolean, waiters: Array<() => void> }

/**
 * 获取锁：若已锁定则返回 Promise 等待释放
 */
function acquireLock(key) {
  const entry = lockQueue.get(key);
  if (!entry || !entry.locked) {
    lockQueue.set(key, { locked: true, waiters: [] });
    return Promise.resolve();
  }
  return new Promise(resolve => entry.waiters.push(resolve));
}

/**
 * 释放锁：唤醒下一个等待者
 */
function releaseLock(key) {
  const entry = lockQueue.get(key);
  if (!entry) return;
  const next = entry.waiters.shift();
  if (next) {
    next(); // 锁传递给下一个等待者
  } else {
    lockQueue.delete(key);
  }
}

/**
 * 带锁执行：同一 key 串行，避免并发导致数据竞争
 */
async function withLock(key, handler) {
  await acquireLock(key);
  try {
    return await handler();
  } finally {
    releaseLock(key);
  }
}

/**
 * 获取用户锁（复用通用锁）
 */
function acquireUserLock(userId) {
  return acquireLock(`user:${userId}`);
}

/**
 * 释放用户锁
 */
function releaseUserLock(userId) {
  releaseLock(`user:${userId}`);
}

/**
 * 执行带锁的用户操作
 */
async function executeWithUserLock(userId, handler) {
  return withLock(`user:${userId}`, handler);
}

/**
 * 原子扣除用户金币
 */
async function deductCoinsAtomic(userId, amount) {
  const result = await User.findOneAndUpdate(
    { 
      _id: userId,
      coins: { $gte: amount }
    },
    { 
      $inc: { coins: -amount },
      $set: { updatedAt: new Date() }
    },
    { 
      new: true,
      runValidators: true 
    }
  );

  if (!result) {
    const user = await User.findById(userId);
    if (!user) {
      throw new Error('用户不存在');
    }
    throw new Error('星币不足');
  }

  return result;
}

/**
 * 原子增加用户金币
 */
async function addCoinsAtomic(userId, amount) {
  const result = await User.findOneAndUpdate(
    { _id: userId },
    { 
      $inc: { coins: amount },
      $set: { updatedAt: new Date() }
    },
    { 
      new: true,
      runValidators: true 
    }
  );

  if (!result) {
    throw new Error('用户不存在');
  }

  return result;
}

/**
 * 内存滑动窗口限流器
 * limiter: { windowMs, max, message, keyGenerator }
 * 说明：单机内存实现，多实例部署需替换为 Redis 等共享存储。
 */
function rateLimit(limiter = {}) {
  const {
    windowMs = 60 * 1000,
    max = 30,
    message = '操作过于频繁，请稍后再试',
    keyGenerator = (req) => req.user?._id?.toString() || req.ip
  } = limiter;

  const hits = new Map();

  // 定期清理过期窗口，避免内存无限增长
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, timestamps] of hits.entries()) {
      const valid = timestamps.filter(t => now - t < windowMs);
      if (valid.length === 0) hits.delete(key);
      else hits.set(key, valid);
    }
  }, windowMs);
  cleanupTimer.unref();

  return (req, res, next) => {
    const now = Date.now();
    const key = keyGenerator(req);
    const timestamps = (hits.get(key) || []).filter(t => now - t < windowMs);

    if (timestamps.length >= max) {
      const retryAfter = Math.ceil((timestamps[0] + windowMs - now) / 1000);
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({ success: false, message });
    }

    timestamps.push(now);
    hits.set(key, timestamps);
    next();
  };
}

// 预定义限流配置：抽卡 10 次/分钟，兑换 15 次/分钟
const gachaLimiter = { windowMs: 60 * 1000, max: 10, message: '抽卡过于频繁，请稍后再试' };
const redeemLimiter = { windowMs: 60 * 1000, max: 15, message: '兑换过于频繁，请稍后再试' };

/**
 * 执行 MongoDB 事务
 * MongoDB 事务要求副本集/分片集群；单机 Standalone 自动降级为无事务执行。
 */
async function executeTransaction(handler) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await handler(session);
    });
    return result;
  } catch (error) {
    // Standalone 不支持事务时降级执行，保证功能可用
    if (/Transaction numbers are only allowed|not supported|Transaction.*requires a replica set/i.test(error.message)) {
      console.warn('[executeTransaction] 当前 MongoDB 不支持事务，已降级为无事务执行');
      return await handler(null);
    }
    throw error;
  } finally {
    await session.endSession();
  }
}

/**
 * 原子更新（向后兼容）
 */
async function atomicUpdate(model, id, update) {
  return await model.findByIdAndUpdate(id, update, { new: true });
}

/**
 * 并发控制中间件
 */
function concurrencyControl() {
  return async (req, res, next) => {
    const userId = req.user?._id;
    if (!userId) {
      return next();
    }

    req.concurrency = {
      executeWithUserLock: (handler) => executeWithUserLock(userId, handler),
      deductCoinsAtomic: (amount) => deductCoinsAtomic(userId, amount),
      addCoinsAtomic: (amount) => addCoinsAtomic(userId, amount)
    };

    next();
  };
}

module.exports = {
  concurrencyControl,
  executeWithUserLock,
  deductCoinsAtomic,
  addCoinsAtomic,
  // 向后兼容的导出
  withLock,
  rateLimit,
  gachaLimiter,
  redeemLimiter,
  executeTransaction,
  atomicUpdate
};
