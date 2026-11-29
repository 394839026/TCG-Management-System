const test = require('node:test');
const assert = require('node:assert/strict');
const security = require('../utils/security');

test('filterSensitiveFields 仅保留白名单字段', () => {
  const input = { username: 'alice', email: 'a@b.com', role: 'superadmin', level: 99, coins: 9999 };
  const result = security.filterSensitiveFields(input, security.USER_PROFILE_ALLOWED);
  assert.deepEqual(result, { username: 'alice', email: 'a@b.com' });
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
