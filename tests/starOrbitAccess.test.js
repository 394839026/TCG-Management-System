const { test } = require('node:test');
const assert = require('node:assert/strict');
const { canAccessStarOrbit, isStarOrbitAuthExempt, STAR_ORBIT_INVITE_REQUIRED_FROM } = require('../middleware/auth');

const BEFORE = new Date(STAR_ORBIT_INVITE_REQUIRED_FROM.getTime() - 24 * 3600 * 1000);
const AFTER = new Date(STAR_ORBIT_INVITE_REQUIRED_FROM.getTime() + 24 * 3600 * 1000);

test('管理员与超级管理员免邀请码', () => {
  assert.equal(canAccessStarOrbit({ role: 'admin', createdAt: AFTER, inviteCode: '' }), true);
  assert.equal(canAccessStarOrbit({ role: 'superadmin', createdAt: AFTER, inviteCode: '' }), true);
});

test('水位后新注册且未填邀请码：禁止访问星轨', () => {
  assert.equal(canAccessStarOrbit({ role: 'user', createdAt: AFTER, inviteCode: '' }), false);
  assert.equal(canAccessStarOrbit({ role: 'user', createdAt: AFTER }), false);
  assert.equal(canAccessStarOrbit({ role: 'user', createdAt: AFTER, inviteCode: '   ' }), false);
  assert.equal(canAccessStarOrbit(null), false);
});

test('水位后新注册但填写并核销邀请码：允许访问星轨', () => {
  assert.equal(canAccessStarOrbit({ role: 'user', createdAt: AFTER, inviteCode: 'INV-ABCD-EFGH-IJKL' }), true);
});

test('水位前注册的存量用户豁免邀请码要求', () => {
  assert.equal(canAccessStarOrbit({ role: 'user', createdAt: BEFORE, inviteCode: '' }), true);
  assert.equal(canAccessStarOrbit({ role: 'user', createdAt: BEFORE }), true);
});

test('水位边界判定严格按注册时间', () => {
  assert.equal(canAccessStarOrbit({ role: 'user', createdAt: new Date(STAR_ORBIT_INVITE_REQUIRED_FROM.getTime() - 1) }), true);
  assert.equal(canAccessStarOrbit({ role: 'user', createdAt: new Date(STAR_ORBIT_INVITE_REQUIRED_FROM.getTime()) }), false);
});

test('官网账号类与头像上传接口豁免星轨门禁，星轨业务接口仍受门禁保护', () => {
  assert.equal(isStarOrbitAuthExempt({ originalUrl: '/api/auth/profile' }), true);
  assert.equal(isStarOrbitAuthExempt({ originalUrl: '/api/auth/activate?x=1' }), true);
  assert.equal(isStarOrbitAuthExempt({ originalUrl: '/api/avatars/upload' }), true);
  assert.equal(isStarOrbitAuthExempt({ originalUrl: '/api/health' }), true);
  assert.equal(isStarOrbitAuthExempt({ originalUrl: '/api/inventory' }), false);
  assert.equal(isStarOrbitAuthExempt({ originalUrl: '/api/avatars/other' }), false);
});
