const test = require('node:test');
const assert = require('node:assert/strict');
const { rateLimit, withLock, gachaLimiter, redeemLimiter } = require('../middleware/concurrencyControl');

function mockRes() {
  return {
    statusCode: null,
    headers: {},
    body: null,
    set(k, v) { this.headers[k] = v; return this; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; }
  };
}

test('限流器配置非空且包含 max 与 windowMs', () => {
  assert.ok(gachaLimiter.max > 0);
  assert.ok(gachaLimiter.windowMs > 0);
  assert.ok(redeemLimiter.max > 0);
});

test('限流器在阈值内放行', () => {
  const middleware = rateLimit({ windowMs: 60000, max: 2, keyGenerator: () => 'user-a' });
  for (let i = 0; i < 2; i++) {
    const res = mockRes();
    let nextCalled = false;
    middleware({ user: { _id: 'user-a' } }, res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
  }
});

test('限流器超阈值返回 429 并设置 Retry-After', () => {
  const middleware = rateLimit({ windowMs: 60000, max: 1, keyGenerator: () => 'user-b' });
  middleware({ user: { _id: 'user-b' } }, mockRes(), () => {});
  const res = mockRes();
  let nextCalled = false;
  middleware({ user: { _id: 'user-b' } }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 429);
  assert.ok(res.headers['Retry-After']);
});

test('withLock 使同一 key 的操作串行执行', async () => {
  const order = [];
  const task = (id) => withLock('resource-1', async () => {
    order.push(`start-${id}`);
    await new Promise(r => setTimeout(r, 10));
    order.push(`end-${id}`);
  });
  await Promise.all([task(1), task(2), task(3)]);
  assert.deepEqual(order, ['start-1', 'end-1', 'start-2', 'end-2', 'start-3', 'end-3']);
});

test('withLock 在处理器抛错后仍释放锁', async () => {
  await assert.rejects(() => withLock('resource-2', async () => { throw new Error('boom'); }), /boom/);
  // 锁已释放，第二次调用应正常完成
  const result = await withLock('resource-2', async () => 'ok');
  assert.equal(result, 'ok');
});
