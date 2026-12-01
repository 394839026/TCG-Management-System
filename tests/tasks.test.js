const test = require('node:test');
const assert = require('node:assert/strict');
const {
  NO_PERIOD_START,
  normalizeAction,
  getPeriodStart,
  getPeriodEnd,
} = require('../utils/taskProgress');

test('一次性/成就任务使用固定周期起点，进度可跨多次触发累计', () => {
  const first = getPeriodStart('achievement');
  const second = getPeriodStart('one-time');
  assert.equal(first.getTime(), NO_PERIOD_START.getTime());
  assert.equal(second.getTime(), NO_PERIOD_START.getTime());
  assert.equal(getPeriodEnd('achievement'), undefined);
});

test('每日/每周任务按本地时间计算周期', () => {
  const dayStart = getPeriodStart('daily');
  assert.equal(dayStart.getHours(), 0);
  assert.equal(getPeriodEnd('daily').getHours(), 23);

  const weekStart = getPeriodStart('weekly');
  assert.equal(weekStart.getDay(), 1);
  assert.equal(weekStart.getHours(), 0);
});

test('旧任务动作别名归一化到统一动作', () => {
  assert.equal(normalizeAction('add_item'), 'add_inventory');
  assert.equal(normalizeAction('create_trade_listing'), 'create_trade');
  assert.equal(normalizeAction('check_in'), 'check_in');
});
