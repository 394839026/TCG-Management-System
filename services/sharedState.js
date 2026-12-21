/**
 * 跨实例共享状态层 —— 锁 / 限流 / 发布订阅
 * Redis 可用时使用共享实现（多实例互斥、全局限流、跨进程事件），
 * 否则自动降级到进程内内存实现（单机开发/部署行为与改造前一致）。
 *
 * 所有方法对上层返回统一语义，调用方无需关心底层是 Redis 还是内存。
 */
const crypto = require('crypto');
const redisCfg = require('../config/redis');

// ---------- 内存降级实现 ----------
const memoryLocks = new Map();   // key -> { locked, waiters: [] }
const memoryHits = new Map();    // key -> timestamps[]
const localSubscribers = new Set();

function memAcquire(key) {
  const entry = memoryLocks.get(key);
  if (!entry || !entry.locked) {
    memoryLocks.set(key, { locked: true, waiters: [] });
    return Promise.resolve();
  }
  return new Promise(resolve => entry.waiters.push(resolve));
}
function memRelease(key) {
  const entry = memoryLocks.get(key);
  if (!entry) return;
  const next = entry.waiters.shift();
  if (next) next();
  else memoryLocks.delete(key);
}

// ---------- Redis 锁（SET NX PX + token 校验） ----------
const RELEASE_LOCK_LUA = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
else
  return 0
end`;

async function redisAcquire(key, ttlMs, attempts = 50, intervalMs = 100) {
  const redis = redisCfg.getRedis();
  const token = crypto.randomBytes(16).toString('hex');
  for (let i = 0; i < attempts; i++) {
    const ok = await redis.set(key, token, 'PX', ttlMs, 'NX');
    if (ok === 'OK') {
      return async () => {
        try { await redis.eval(RELEASE_LOCK_LUA, 1, key, token); } catch (_) {}
      };
    }
    await new Promise(r => setTimeout(r, intervalMs));
  }
  throw new Error('操作繁忙，请稍后重试');
}

/** 获取锁，返回 release 函数（无论 Redis / 内存） */
async function acquireLock(key, ttlMs = 15000) {
  if (redisCfg.isRedisEnabled()) {
    try {
      return await redisAcquire(`lock:${key}`, ttlMs);
    } catch (e) {
      if (/操作繁忙/.test(e.message)) throw e;
      // Redis 临时故障降级到内存
    }
  }
  await memAcquire(`mem:lock:${key}`);
  return () => memRelease(`mem:lock:${key}`);
}

/** 带锁执行，异常也保证释放 */
async function withLock(key, handler, ttlMs = 15000) {
  const release = await acquireLock(key, ttlMs);
  try {
    return await handler();
  } finally {
    await release();
  }
}

/**
 * 非阻塞抢锁：抢不到立即返回 null（不排队、不抛错），供定时任务多实例去重。
 * Redis 用 SET NX PX，内存模式用进程内 locked 标志；两种模式语义一致。
 */
async function tryAcquireLock(key, ttlMs = 15 * 60 * 1000) {
  if (redisCfg.isRedisEnabled()) {
    try {
      const redis = redisCfg.getRedis();
      const token = crypto.randomBytes(16).toString('hex');
      const ok = await redis.set(`lock:${key}`, token, 'PX', ttlMs, 'NX');
      if (ok === 'OK') {
        return async () => {
          try { await redis.eval(RELEASE_LOCK_LUA, 1, `lock:${key}`, token); } catch (_) {}
        };
      }
      return null; // 已有实例持有锁，本实例跳过
    } catch (_) { /* Redis 临时故障降级到内存 */ }
  }
  const memKey = `mem:lock:${key}`;
  const entry = memoryLocks.get(memKey);
  if (entry && entry.locked) return null;
  memoryLocks.set(memKey, { locked: true, waiters: [] });
  return () => memRelease(memKey);
}

/** 带锁执行（非阻塞）：抢到锁才运行 handler，否则跳过并返回 undefined */
async function tryWithLock(key, handler, ttlMs = 15 * 60 * 1000) {
  const release = await tryAcquireLock(key, ttlMs);
  if (!release) return undefined;
  try {
    return await handler();
  } finally {
    await release();
  }
}

// ---------- 限流 ----------
const RATE_LIMIT_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local max = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
if count >= max then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retry = 0
  if oldest[2] then
    retry = math.ceil((tonumber(oldest[2]) + window - now) / 1000)
  end
  return {0, retry, count}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, 0, count + 1}`;

let limiterSeq = 0;
function createLimiter(name = `rl:${++limiterSeq}`) {
  const prefix = `rl:${name}`;
  // 同步内存实现：单机模式直接走这里，保持限流中间件同步契约
  function checkSync(key, windowMs, max) {
    const now = Date.now();
    const hits = (memoryHits.get(`${prefix}:${key}`) || [])
      .filter(t => now - t < windowMs);
    if (hits.length >= max) {
      return { allowed: false, retryAfter: Math.ceil((hits[0] + windowMs - now) / 1000) };
    }
    hits.push(now);
    memoryHits.set(`${prefix}:${key}`, hits);
    return { allowed: true, retryAfter: 0 };
  }
  return {
    checkSync,
    /** 返回 { allowed, retryAfter } */
    async check(key, windowMs, max) {
      if (redisCfg.isRedisEnabled()) {
        try {
          const redis = redisCfg.getRedis();
          const now = Date.now();
          const member = `${now}-${crypto.randomBytes(4).toString('hex')}`;
          const res = await redis.eval(RATE_LIMIT_LUA, 1, `${prefix}:${key}`,
            now, windowMs, max, member);
          return { allowed: res[0] === 1, retryAfter: Number(res[1]) || 0 };
        } catch (_) { /* 降级到内存 */ }
      }
      return checkSync(key, windowMs, max);
    },
  };
}

// ---------- 发布订阅 ----------
const CHANNEL = 'tcg:events';
let redisSubscribed = false;

function ensureRedisSubscribed() {
  if (redisSubscribed) return;
  const sub = redisCfg.getSubscriber();
  if (!sub) return;
  sub.subscribe(CHANNEL).then(() => {
    redisSubscribed = true;
  }).catch(() => {});
  sub.on('message', (channel, payload) => {
    if (channel !== CHANNEL) return;
    let event;
    try { event = JSON.parse(payload); } catch (_) { return; }
    localSubscribers.forEach(fn => {
      try { fn(event); } catch (_) {}
    });
  });
}

/** 广播事件：Redis 模式下跨实例，内存模式下仅本进程 */
function publish(event) {
  ensureRedisSubscribed();
  if (redisCfg.isRedisEnabled()) {
    const redis = redisCfg.getRedis();
    redis.publish(CHANNEL, JSON.stringify(event)).catch(() => {
      // 发布失败时退回本地，保证本进程仍收到
      localSubscribers.forEach(fn => { try { fn(event); } catch (_) {} });
    });
    return;
  }
  localSubscribers.forEach(fn => { try { fn(event); } catch (_) {} });
}

/** 订阅事件，返回取消订阅函数 */
function subscribe(handler) {
  ensureRedisSubscribed();
  localSubscribers.add(handler);
  return () => localSubscribers.delete(handler);
}

module.exports = {
  acquireLock, withLock, tryAcquireLock, tryWithLock, createLimiter, publish, subscribe,
  isRedisEnabled: redisCfg.isRedisEnabled,
};
