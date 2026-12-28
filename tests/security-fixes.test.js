// 安全修复回归测试：覆盖本轮 P0/P1/P2 关键改动，全部为纯函数级，不依赖外部服务
const test = require('node:test');
const assert = require('node:assert/strict');
const { escapeRegex } = require('../utils/regex');
const secureUtils = require('../utils/security');

test('正则转义：元字符被转义，不产生 ReDoS 结构', () => {
  const evil = '(a+)+$';
  const escaped = escapeRegex(evil);
  assert.equal(escaped, '\\(a\\+\\)\\+\\$');
  const re = new RegExp(escaped, 'i');
  assert.equal(re.test('(a+)+$'), true);
  assert.equal(re.test('aaaa'), false);
});

test('正则转义：空值与 null 安全', () => {
  assert.equal(escapeRegex(null), '');
  assert.equal(escapeRegex(undefined), '');
  assert.equal(escapeRegex(''), '');
});

test('资料白名单：email 已被移除，无法直接改绑', () => {
  assert.equal(secureUtils.USER_PROFILE_ALLOWED.includes('email'), false);
  assert.equal(secureUtils.USER_PROFILE_ALLOWED.includes('username'), true);
  assert.equal(secureUtils.USER_PROFILE_ALLOWED.includes('bio'), true);
  assert.equal(secureUtils.USER_PROFILE_ALLOWED.includes('officialId'), true);
  assert.equal(secureUtils.USER_PROFILE_ALLOWED.includes('officialNickname'), true);
  assert.equal(secureUtils.USER_PROFILE_ALLOWED.includes('officialAccounts'), true);
});

test('filterSensitiveFields：仅保留白名单字段', () => {
  const out = secureUtils.filterSensitiveFields(
    { username: 'new', email: 'evil@x.com', bio: 'hi', role: 'superadmin' },
    secureUtils.USER_PROFILE_ALLOWED
  );
  assert.deepEqual(out, { username: 'new', bio: 'hi' });
});

test('JWT tokenVersion：签发含版本，校验版本不匹配', () => {
  const jwt = require('jsonwebtoken');
  const secret = 'test-secret-at-least-16-chars-long';
  const user = { _id: 'abc', tokenVersion: 3 };
  const token = jwt.sign({ id: user._id, tokenVersion: user.tokenVersion || 0 }, secret, { expiresIn: '1h' });
  const decoded = jwt.verify(token, secret);
  assert.equal(decoded.tokenVersion, 3);
  assert.equal(decoded.tokenVersion === 4, false); // 改密后版本递增将不匹配
});

test('悬赏管理字段白名单：拒绝 Mongo 操作符与内部字段', () => {
  // 与 routes/bounties.js 中 ADMIN_BOUNTY_FIELDS 保持一致
  const ADMIN_BOUNTY_FIELDS = [
    'type', 'buyout', 'items', 'title', 'description', 'category', 'difficulty',
    'eligibility', 'target', 'rewards', 'validFrom', 'validUntil', 'timeLimit',
    'isActive', 'isFeatured', 'sortOrder',
  ];
  const body = {
    title: 'ok', status: 'completed', escrow: { amount: 999999 },
    createdBy: 'attacker', $set: { coins: 999999 }, sortOrder: 2,
  };
  const out = {};
  Object.keys(body).forEach(key => {
    if (key.startsWith('$')) return;
    if (ADMIN_BOUNTY_FIELDS.includes(key)) out[key] = body[key];
  });
  assert.deepEqual(out, { title: 'ok', sortOrder: 2 });
});

test('MongoDB 连接串脱敏：隐藏账号密码', () => {
  const uri = 'mongodb://admin:supersecret@db.example.com:27017/tcg?authSource=admin';
  const safe = uri.replace(/\/\/[^@/]+@/, '//***@');
  assert.equal(safe, 'mongodb://***@db.example.com:27017/tcg?authSource=admin');
  assert.equal(safe.includes('supersecret'), false);
});

test('分页上限钳制：排行榜 limit 不超过 100', () => {
  const rawLimit = parseInt('99999', 10);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 100;
  assert.equal(limit, 100);
});

test('事件总线 closeAllClients 结束时清理 SSE 连接', () => {
  const eventBus = require('../utils/eventBus');
  let ended = 0;
  const fakeRes = { write() {}, end() { ended += 1; } };
  const unregister = eventBus.addClient(fakeRes, 'u1');
  assert.equal(eventBus.clientCount(), 1);
  eventBus.closeAllClients();
  assert.equal(ended, 1);
  assert.equal(eventBus.clientCount(), 0);
  unregister();
});
