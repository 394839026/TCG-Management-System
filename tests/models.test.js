const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

// 不连接 MongoDB，仅用 mongoose 的文档校验验证 schema 约束
const Bounty = require('../models/Bounty');
const TradeListing = require('../models/TradeListing');
const CardType = require('../models/CardType');
const User = require('../models/User');
const UserBounty = require('../models/UserBounty');
const InventoryItem = require('../models/Inventory');
const constants = require('../utils/constants');

test('Bounty 模型的 inventoryItemId 引用 InventoryItem 而非 Inventory', () => {
  const ref = Bounty.schema.path('target.inventoryItemId').options.ref;
  assert.equal(ref, 'InventoryItem');
});

test('TradeListing 模型的 item 引用 InventoryItem', () => {
  const ref = TradeListing.schema.path('items.item').options.ref;
  assert.equal(ref, 'InventoryItem');
});

test('CardType 的 name 不再单独唯一，但与 gameType 复合唯一', () => {
  assert.equal(CardType.schema.path('name').options.unique, undefined);
  const indexes = CardType.schema.indexes();
  const composite = indexes.find(([keys, opts]) => keys.name === 1 && keys.gameType === 1 && opts.unique);
  assert.ok(composite, '应存在 (name, gameType) 复合唯一索引');
});

test('共享枚举常量包含预期的游戏类型与稀有度', () => {
  assert.deepEqual(constants.GAME_TYPES, ['rune', 'digimon', 'pokemon', 'shadowverse-evolve']);
  assert.ok(constants.RARITIES.includes('AA_ULTIMATE'));
  assert.ok(constants.RARITIES_COMMON.includes('secret_rare'));
});

test('Bounty schema 校验：难度值合法', () => {
  const bounty = new Bounty({ title: '测试悬赏', difficulty: 'hard', target: { action: 'check_in', value: 1 } });
  const err = bounty.validateSync();
  assert.equal(err, undefined);
});

test('Bounty schema 校验：非法难度被拒绝', () => {
  const bounty = new Bounty({ title: '测试悬赏', difficulty: 'impossible', target: { action: 'check_in', value: 1 } });
  const err = bounty.validateSync();
  assert.ok(err);
  assert.ok(err.errors['difficulty']);
});

test('User schema 支持发放徽章/称号类自定义奖励', () => {
  const user = new User({
    username: 'reward_user',
    email: 'reward@example.com',
    password: '123456',
    customRewards: [{ type: 'badge', name: '收藏家', quantity: 1, source: 'bounty' }]
  });
  assert.equal(user.validateSync(), undefined);
  assert.equal(user.customRewards[0].type, 'badge');
});

test('批量买取悬赏：条目、托管与退款字段可正常保存', () => {
  const bounty = new Bounty({
    type: 'batch',
    title: '批量求购',
    items: [
      { cardName: '卡牌 A', quantity: 2, unitReward: 5 },
      { cardName: '卡牌 B', quantity: 3, unitReward: 4 }
    ],
    escrow: { currency: 'coins', amount: 22, refundedAmount: 0 },
    target: { action: 'buyout', value: 5 }
  });
  assert.equal(bounty.validateSync(), undefined);
  assert.equal(bounty.items.length, 2);
  assert.equal(bounty.escrow.amount, 22);
});

test('批量买取份额记录：同一用户同一悬赏允许多条', () => {
  const indexes = UserBounty.schema.indexes();
  const legacyUnique = indexes.find(([keys, opts]) =>
    keys.userId === 1 && keys.bountyId === 1 && Object.keys(keys).length === 2 && opts.unique
  );
  assert.equal(legacyUnique, undefined, '不应保留 (userId,bountyId) 唯一索引');

  const bountyId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const docs = [0, 1].map(itemIndex => new UserBounty({
    userId, bountyId, itemIndex, shareReward: 5, currency: 'coins', shareSeq: itemIndex + 1
  }));
  docs.forEach(doc => assert.equal(doc.validateSync(), undefined));
  assert.equal(docs[0].itemIndex, 0);
  assert.equal(docs[1].itemIndex, 1);
});

test('InventoryItem 支持来源模板标记（抽卡领取去重）', () => {
  const item = new InventoryItem({
    itemName: '测试卡牌',
    quantity: 1,
    acquisitionSource: 'gacha',
    sourceTemplateId: new mongoose.Types.ObjectId()
  });
  assert.equal(item.validateSync(), undefined);
  assert.equal(item.acquisitionSource, 'gacha');
});
