/**
 * NoSQL 注入通用防护
 * 拒绝请求体/查询参数中出现 MongoDB 操作符键（$ 开头）与原型污染键。
 * 正常业务字段不会以 $ 开头；该中间件只检查键名，不限制字段值内容。
 */
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hasDangerousKeys(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 10) return false;
  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || BLOCKED_KEYS.has(key)) return true;
    if (hasDangerousKeys(value[key], depth + 1)) return true;
  }
  return false;
}

function noSqlInject(req, res, next) {
  if (hasDangerousKeys(req.body) || hasDangerousKeys(req.query)) {
    return res.status(400).json({ message: '请求参数包含非法字段' });
  }
  return next();
}

module.exports = { noSqlInject, hasDangerousKeys };
