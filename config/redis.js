// 共享状态连接管理
// 配置 REDIS_URL 时启用 Redis（多实例共享）；未配置时自动降级为单机内存模式。
// 这样本地开发 / 现有单机部署零改动可用，生产多实例只需加一个 Redis 服务并配置 URL。

let client = null;
let subscriber = null;
let enabled = false;
let initialized = false;

function isRedisEnabled() {
  return enabled && !!client && client.status === 'ready';
}

function getRedis() {
  return isRedisEnabled() ? client : null;
}

function getSubscriber() {
  return isRedisEnabled() ? subscriber : null;
}

function initRedis() {
  if (initialized) return enabled;
  initialized = true;

  const url = process.env.REDIS_URL;
  if (!url) {
    console.log('[共享层] 未配置 REDIS_URL，使用单机内存模式（多实例需配置 Redis）');
    return false;
  }

  try {
    const Redis = require('ioredis');
    const baseOpts = {
      lazyConnect: false,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false, // 未就绪时命令直接失败，由调用方降级，不阻塞业务
      retryStrategy: times => Math.min(times * 200, 2000),
    };
    client = new Redis(url, baseOpts);
    subscriber = new Redis(url, baseOpts);

    client.on('error', err => {
      if (!client._warned) {
        console.warn(`[共享层] Redis 连接异常，暂时降级为内存模式：${err.message}`);
        client._warned = true;
      }
    });
    subscriber.on('error', () => { /* 由调用方降级，避免刷屏 */ });

    enabled = true;
    console.log('[共享层] Redis 已启用（多实例共享模式）');
    return true;
  } catch (e) {
    console.warn(`[共享层] Redis 初始化失败，降级为内存模式：${e.message}`);
    enabled = false;
    return false;
  }
}

async function closeRedis() {
  if (client) { try { await client.quit(); } catch (_) {} }
  if (subscriber) { try { await subscriber.quit(); } catch (_) {} }
  client = null;
  subscriber = null;
  enabled = false;
  initialized = false;
}

module.exports = {
  isRedisEnabled, getRedis, getSubscriber, initRedis, closeRedis,
};
