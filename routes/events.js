// SSE 实时事件流端点 —— 前端通过 fetch（带 Authorization header）订阅
// 后台删除数据后经 eventBus 广播 delete 事件，所有在线客户端即时失效对应缓存。

const express = require('express');
const { protect } = require('../middleware/auth');
const { addClient } = require('../utils/eventBus');

const router = express.Router();

// GET /api/events —— 建立长连接，鉴权后持续推送事件
router.get('/', protect, (req, res) => {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // 告诉 nginx 不要缓冲此响应
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  // 连接建立确认（前端据此判定订阅成功）
  res.write(`data: ${JSON.stringify({ type: 'connected', ts: Date.now() })}\n\n`);

  // 绑定用户，供定向事件（私聊等）按接收者过滤，避免元数据泄露给无关用户
  const unregister = addClient(res, req.user?._id?.toString());

  // 心跳保活，间隔短于常见代理 30s 空闲超时
  const heartbeat = setInterval(() => {
    try { res.write(': ping\n\n'); } catch (_) { /* 连接已断开，交由 close 清理 */ }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unregister();
  });
});

module.exports = router;
