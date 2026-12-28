const test = require('node:test');
const assert = require('node:assert/strict');
const PreorderCampaign = require('../models/PreorderCampaign');
const PreorderEntry = require('../models/PreorderEntry');
const Notification = require('../models/Notification');

const now = new Date('2026-12-25T12:00:00.000Z');

function makeCampaign(tiers, extra = {}) {
  return new PreorderCampaign({
    title: 'BP21 限定礼盒预定',
    productName: 'BP21 礼盒',
    createdBy: '507f1f77bcf86cd799439011',
    tiers,
    ...extra,
  });
}

test('预定活动档位校验：至少一个档位，非负数值', () => {
  const c = makeCampaign([]);
  assert.equal(c.validateSync().errors.tiers !== undefined, true);

  const bad = makeCampaign([{
    label: '早鸟', deadline: new Date(now.getTime() + 86400000),
    capacity: -1, minLevel: 0, rewardPoints: -5, rewardCoins: -1,
  }]);
  assert.ok(bad.validateSync().errors);
});

test('currentTier 按截止时间命中未过期的最早档位', () => {
  const early = { label: '早鸟', deadline: new Date(now.getTime() + 86400000), capacity: 10, minLevel: 1, rewardPoints: 50, rewardCoins: 0 };
  const normal = { label: '常规', deadline: new Date(now.getTime() + 3 * 86400000), capacity: 0, minLevel: 5, rewardPoints: 10, rewardCoins: 2 };
  const c = makeCampaign([normal, early]);

  const hit = c.currentTier(now);
  assert.equal(hit.index, 0);
  assert.equal(hit.tier.label, '早鸟');
  assert.equal(hit.tier.rewardPoints, 50);
});

test('currentTier 在全部档位过期后返回 null', () => {
  const c = makeCampaign([{
    label: '已截止', deadline: new Date(now.getTime() - 1000),
  }]);
  assert.equal(c.currentTier(now), null);
});

test('预定记录默认待领取状态，且包含唯一索引与奖励快照', () => {
  const entry = new PreorderEntry({
    campaign: '507f1f77bcf86cd799439011',
    user: '507f1f77bcf86cd799439012',
    tierIndex: 0,
    serialNo: 1,
    rewardSnapshot: { points: 50, coins: 0, minLevel: 1, tierLabel: '早鸟', deadline: new Date(now.getTime() + 86400000) },
  });
  assert.equal(entry.validateSync(), undefined);
  assert.equal(entry.status, 'pending');
  assert.equal(entry.quantity, 1);
  assert.equal(entry.rewardSnapshot.points, 50);
  assert.ok(new PreorderEntry({
    campaign: '507f1f77bcf86cd799439011',
    user: '507f1f77bcf86cd799439012',
    tierIndex: 0, serialNo: 1, quantity: 3,
  }).validateSync() === undefined);
  assert.ok(new PreorderEntry({
    campaign: '507f1f77bcf86cd799439011',
    user: '507f1f77bcf86cd799439012',
    tierIndex: 0, serialNo: 1, quantity: 0,
  }).validateSync().errors.quantity);
  const uniqueIndex = PreorderEntry.schema.indexes().find(([key]) => key.campaign === 1 && key.user === 1 && key.tierIndex === 1);
  assert.ok(uniqueIndex && uniqueIndex[1].unique === true);
  const oldIndex = PreorderEntry.schema.indexes().find(([key]) => key.campaign === 1 && key.user === 1 && key.tierIndex === undefined);
  assert.equal(oldIndex, undefined);
});

test('通知枚举包含 preorder_reward', () => {
  assert.ok(Notification.schema.path('type').enumValues.includes('preorder_reward'));
});

test('普通/特殊预定类型与特殊规则、消耗/限购字段默认值', () => {
  const c = makeCampaign([{
    label: '特殊档', deadline: new Date(now.getTime() + 86400000),
    costPoints: 100, costCoins: 5, maxPerUser: 2,
  }], { type: 'special', specialRules: { maxTotalPerUser: 3, allowCancel: false } });
  assert.equal(c.validateSync(), undefined);
  assert.equal(c.type, 'special');
  assert.equal(c.specialRules.maxTotalPerUser, 3);
  assert.equal(c.specialRules.allowCancel, false);
  assert.equal(c.tiers[0].costPoints, 100);
  assert.equal(c.tiers[0].costCoins, 5);
  assert.equal(c.tiers[0].maxPerUser, 2);

  const legacy = makeCampaign([{ label: '旧档', deadline: new Date(now.getTime() + 86400000) }]);
  assert.equal(legacy.type, 'normal');
  assert.equal(legacy.tiers[0].costPoints, 0);
  assert.equal(legacy.tiers[0].maxPerUser, 0);
  assert.equal(legacy.specialRules.allowCancel, true);
  assert.ok(makeCampaign([], { type: 'weird' }).validateSync().errors.type);

  const entry = new PreorderEntry({
    campaign: '507f1f77bcf86cd799439011',
    user: '507f1f77bcf86cd799439012',
    tierIndex: 0, serialNo: 1, quantity: 2,
    costSnapshot: { points: 100, coins: 5 },
    paid: { points: 200, coins: 10 },
  });
  assert.equal(entry.validateSync(), undefined);
  assert.equal(entry.paid.points, 200);
  assert.equal(entry.refunded.points, 0);
});

test('档位规范化：普通激励必填、特殊消耗必填、额外限制校验', () => {
  const { normalizeTiers, normalizeSpecialRules, hasSpecialRestriction, unpaidOf } = require('../routes/preorders').helpers;
  const tierBase = { label: '早鸟', deadline: new Date(now.getTime() + 86400000) };

  assert.throws(() => normalizeTiers([{ ...tierBase, rewardPoints: 0, rewardCoins: 0 }], 'normal'), /必须设置积分或星币激励/);
  assert.deepEqual(normalizeTiers([{ ...tierBase, rewardPoints: 10 }], 'normal')[0].costPoints, 0);
  assert.throws(() => normalizeTiers([{ ...tierBase, rewardPoints: 10, costPoints: 5 }], 'normal'), /请切换为特殊预定/);
  assert.throws(() => normalizeTiers([{ ...tierBase, costPoints: 0, costCoins: 0 }], 'special'), /必须设置积分或星币消耗/);
  const specialTier = normalizeTiers([{ ...tierBase, costPoints: 50, maxPerUser: 2 }], 'special')[0];
  assert.equal(specialTier.costPoints, 50);
  assert.equal(specialTier.maxPerUser, 2);
  assert.equal(hasSpecialRestriction({ tiers: [specialTier], specialRules: { maxTotalPerUser: 0, allowCancel: true } }), true);
  assert.equal(hasSpecialRestriction({ tiers: [normalizeTiers([{ ...tierBase, costPoints: 50 }], 'special')[0]], specialRules: { maxTotalPerUser: 0, allowCancel: true } }), false);
  assert.equal(hasSpecialRestriction({ tiers: [], specialRules: { maxTotalPerUser: 0, allowCancel: false } }), true);
  assert.deepEqual(normalizeSpecialRules({ maxTotalPerUser: 5, allowCancel: true }), { maxTotalPerUser: 5, allowCancel: true });
  assert.throws(() => normalizeSpecialRules({ maxTotalPerUser: -1 }), /非负整数/);
  assert.deepEqual(unpaidOf({ paid: { points: 100, coins: 10 }, refunded: { points: 40, coins: 0 } }), { points: 60, coins: 10 });
});
