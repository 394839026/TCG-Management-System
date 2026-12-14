const test = require('node:test');
const assert = require('node:assert/strict');
const security = require('../utils/security');

test('filterSensitiveFields 仅保留白名单字段（email 已移出资料白名单，防止直接改绑）', () => {
  const input = { username: 'alice', email: 'a@b.com', role: 'superadmin', level: 99, coins: 9999 };
  const result = security.filterSensitiveFields(input, security.USER_PROFILE_ALLOWED);
  assert.deepEqual(result, { username: 'alice' });
});

test('filterBlockedFields 剔除黑名单字段', () => {
  const input = { username: 'alice', password: 'secret', role: 'admin' };
  const result = security.filterBlockedFields(input, ['password', 'role']);
  assert.deepEqual(result, { username: 'alice' });
});

test('filterSensitiveFields 不修改原始对象', () => {
  const input = { username: 'alice', role: 'admin' };
  security.filterSensitiveFields(input, security.USER_PROFILE_ALLOWED);
  assert.equal(input.username, 'alice');
  assert.equal(input.role, 'admin');
});

test('NoSQL 注入防护：识别 $-操作符与原型污染键', () => {
  const { hasDangerousKeys } = require('../middleware/noSqlInject');
  assert.equal(hasDangerousKeys({ username: 'alice' }), false);
  assert.equal(hasDangerousKeys({ $ne: null }), true);
  assert.equal(hasDangerousKeys({ filter: { $where: '1===1' } }), true);
  assert.equal(hasDangerousKeys(JSON.parse('{"__proto__":{"role":"admin"}}')), true);
  assert.equal(hasDangerousKeys({ constructor: 'x' }), true);
  assert.equal(hasDangerousKeys({ items: [{ safe: 1 }] }), false);
});

test('CSV 导出：公式注入载荷被中和，正常数值不受影响', () => {
  const { escapeCsvCell } = require('../utils/csv');
  assert.equal(escapeCsvCell('=HYPERLINK("http://evil")'), '"\'=HYPERLINK(""http://evil"")"');
  assert.equal(escapeCsvCell('+cmd|\' /c calc'), '\'+cmd|\' /c calc');
  assert.equal(escapeCsvCell('-12.5'), '-12.5');
  assert.equal(escapeCsvCell('普通,文本"x"'), '"普通,文本""x"""');
  assert.equal(escapeCsvCell(null), '');
});

test('Excel 原型污染防护：拒绝 __proto__/constructor/prototype 表头', () => {
  const safe = { A1: { v: '卡名' }, B1: { v: '数量' }, '!ref': 'A1:B2' };
  assert.equal(security.hasPrototypePollutionKey(safe), false);
  const evil = { A1: { v: '__proto__' }, B1: { v: '数量' }, '!ref': 'A1:B2' };
  assert.equal(security.hasPrototypePollutionKey(evil), true);
  assert.equal(security.hasPrototypePollutionKey({ A1: { v: 'constructor' } }), true);
});
