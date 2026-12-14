/**
 * 零依赖内存 TTL 缓存 + singleflight：避免热点查询击穿数据库。
 * 仅适合短 TTL、可重复计算的只读数据；进程内缓存，多实例不共享。
 */
class QueryCache {
  constructor({ maxEntries = 1000, cleanupIntervalMs = 60000 } = {}) {
    this.maxEntries = maxEntries > 0 ? maxEntries : 1000;
    this.cleanupIntervalMs = cleanupIntervalMs > 0 ? cleanupIntervalMs : 60000;
    this.cache = new Map();
    this.inflight = new Map();
    this.generation = 0;
    this.metrics = { hits: 0, misses: 0, sets: 0, evictions: 0, invalidations: 0 };

    this.cleanupTimer = setInterval(() => this.cleanup(), this.cleanupIntervalMs);
    if (typeof this.cleanupTimer.unref === 'function') this.cleanupTimer.unref();
  }

  cleanup() {
    const now = Date.now();
    for (const [key, entry] of this.cache) {
      if (entry.expiresAt <= now) {
        this.cache.delete(key);
        this.metrics.evictions += 1;
      }
    }
  }

  set(key, value, ttlMs) {
    const ttl = Number(ttlMs);
    if (!Number.isFinite(ttl) || ttl <= 0) return value;
    if (this.cache.has(key)) this.cache.delete(key);
    while (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) break;
      this.cache.delete(oldestKey);
      this.metrics.evictions += 1;
    }
    this.cache.set(key, { value, expiresAt: Date.now() + ttl });
    this.metrics.sets += 1;
    return value;
  }

  async getOrSet(key, ttlMs, fn) {
    const now = Date.now();
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > now) {
      this.metrics.hits += 1;
      return cached.value;
    }

    this.metrics.misses += 1;
    if (this.inflight.has(key)) return this.inflight.get(key);

    const generation = this.generation;
    const task = Promise.resolve()
      .then(fn)
      .then(value => {
        if (this.generation === generation && ttlMs > 0) this.set(key, value, ttlMs);
        return value;
      })
      .finally(() => {
        if (this.inflight.get(key) === task) this.inflight.delete(key);
      });

    this.inflight.set(key, task);
    return task;
  }

  invalidate(prefix) {
    this.generation += 1;
    this.metrics.invalidations += 1;
    if (prefix === undefined || prefix === null || prefix === '') {
      this.cache.clear();
      return;
    }
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) this.cache.delete(key);
    }
  }

  stats() {
    const { hits, misses, sets, evictions, invalidations } = this.metrics;
    const requests = hits + misses;
    return {
      size: this.cache.size,
      inflight: this.inflight.size,
      hits,
      misses,
      sets,
      evictions,
      invalidations,
      hitRate: requests > 0 ? hits / requests : 0
    };
  }
}

const queryCache = new QueryCache();

// 跨实例缓存失效：任一实例 invalidate 时广播前缀，其他实例同步清除本地缓存。
// 单机（无 Redis）下 shared.publish 退化为进程内调用，此处会收到自己发的消息，
// 因此本地清除需幂等——invalidate 本身可重复执行，无副作用。
try {
  const shared = require('./sharedState');
  shared.subscribe(event => {
    if (event && event.type === 'cache-invalidate') {
      queryCache.invalidate(event.prefix || '');
    }
  });
  const originalInvalidate = queryCache.invalidate.bind(queryCache);
  queryCache.invalidate = function (prefix) {
    const result = originalInvalidate(prefix);
    try {
      shared.publish({ type: 'cache-invalidate', prefix: prefix || '' });
    } catch (_) {}
    return result;
  };
} catch (_) { /* sharedState 不可用时保持纯本地行为 */ }

module.exports = queryCache;
module.exports.queryCache = queryCache;
module.exports.QueryCache = QueryCache;
