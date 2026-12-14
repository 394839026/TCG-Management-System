/**
 * 将用户输入转义为 RegExp 安全的字面量，防止 ReDoS / 正则注入。
 * 用法：new RegExp(escapeRegex(req.query.search), 'i')
 */
function escapeRegex(input) {
  return String(input == null ? '' : input).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = { escapeRegex };
