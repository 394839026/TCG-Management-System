// 事件总线 —— 后台删除 → 全站前端实时同步、新消息 → 相关会话缓存失效。
// 底层走 services/sharedState：配置 Redis 时跨实例广播，否则进程内广播。
// addClient 可绑定 userId，broadcast 支持定向投递（仅目标用户收到），避免私聊元数据泄露。

const shared = require('../services/sharedState');

// 本实例的 SSE 客户端：Set<{ res, userId }>
const clients = new Set();

/**
 * 注册一个 SSE 客户端
 * @param {import('express').Response} res
 * @param {string} [userId] 绑定用户，用于定向事件过滤
 */
function addClient(res, userId = null) {
  const entry = { res, userId: userId ? String(userId) : null };
  clients.add(entry);
  return () => clients.delete(entry);
}

/** 本地写入（单实例行为） */
function writeLocal(event, targetUserIds = null) {
  const payload = `data: ${JSON.stringify(event)}\n\n`;
  const targets = targetUserIds ? new Set(targetUserIds.map(String)) : null;
  for (const entry of clients) {
    // 定向事件：只投给目标用户；未绑定用户的连接不接收定向事件
    if (targets && (!entry.userId || !targets.has(entry.userId))) continue;
    try {
      entry.res.write(payload);
    } catch (_) {
      clients.delete(entry);
    }
  }
}

/**
 * 广播事件。
 * @param {Object} event 事件负载
 * @param {string[]} [targetUserIds] 指定接收用户；不传则全网广播
 */
function broadcast(event, targetUserIds = null) {
  const withTs = { ...event, ts: Date.now() };
  // 负载里带 _targets 供其他实例按 userId 过滤，不下发前端
  const wireEvent = targetUserIds?.length ? { ...withTs, _targets: targetUserIds.map(String) } : withTs;

  if (shared.isRedisEnabled()) {
    // 各实例的订阅回调负责把事件写入自己的连接
    shared.publish(wireEvent);
  }
  // 本实例直接写入（Redis pub/sub 不回环给发布者自己）
  writeLocal(wireEvent, targetUserIds);
}

// 订阅共享事件（跨实例消息在这里落地到本地连接）
shared.subscribe(event => {
  if (!event || typeof event !== 'object') return;
  const targets = event._targets || null;
  const { _targets, ...clean } = event;
  writeLocal(clean, targets);
});

function clientCount() { return clients.size; }

/**
 * 优雅关闭时主动结束所有 SSE 长连接。
 * 否则 server.close() 会一直等待这些长连接结束，直到 30s 兜底超时被强制杀掉，
 * 同时让 Nginx 记录 upstream prematurely closed connection。
 */
function closeAllClients() {
  for (const entry of clients) {
    try { entry.res.end(); } catch (_) { /* 连接已断开 */ }
  }
  clients.clear();
}

/**
 * 广播新消息给指定接收者（私聊只推参与者，群聊推全部成员）。
 * @param {string} conversationId
 * @param {{seq:number, sender:string, recipients?:string[], resource?:string}} payload
 */
function broadcastMessage(conversationId, payload) {
  const event = {
    type: 'message',
    resource: payload.resource || 'message',
    conversationId,
    seq: payload.seq,
    sender: payload.sender,
    recipients: payload.recipients || [],
  };
  // 定向目标 = 接收者 + 发送者（发送者其他在线设备也要同步）。
  // 若调用方未传 recipients，退化为全网广播以保持兼容（应尽快补齐调用方）。
  const targets = new Set(payload.recipients || []);
  if (payload.sender) targets.add(String(payload.sender));
  broadcast(event, targets.size ? [...targets] : null);
}

module.exports = { addClient, broadcast, broadcastMessage, clientCount, closeAllClients };
