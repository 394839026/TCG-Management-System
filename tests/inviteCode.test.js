const test = require('node:test');
const assert = require('node:assert/strict');
const { generateInviteCode, normalizeInviteCode } = require('../utils/inviteCode');

test('邀请码格式：INV-XXXX-XXXX-XXXX 且不含易混淆字符', () => {
  const code = generateInviteCode();
  assert.match(code, /^INV-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(code.length, 18);
  assert.doesNotMatch(code.slice(4), /[0O1I]/);
});

test('邀请码随机性：批量生成无重复', () => {
  const codes = new Set();
  for (let i = 0; i < 5000; i++) codes.add(generateInviteCode());
  assert.equal(codes.size, 5000);
});

test('邀请码归一化：大小写与空格统一', () => {
  assert.equal(normalizeInviteCode('  inv-abcd-efgh-jklm  '), 'INV-ABCD-EFGH-JKLM');
  assert.equal(normalizeInviteCode('inv abcd efgh jklm'), 'INV-ABCD-EFGH-JKLM');
  assert.equal(normalizeInviteCode('INVABCDEFGHJKLM'), 'INV-ABCD-EFGH-JKLM');
  assert.equal(normalizeInviteCode(null), '');
  assert.equal(normalizeInviteCode(123), '');
});
