const { test } = require('node:test');
const assert = require('node:assert/strict');
const { canAccessStarOrbit, STAR_ORBIT_INVITE_REQUIRED_FROM } = require('../middleware/auth');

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
