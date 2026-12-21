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

// ==================== 玩家寄存转交模型 ====================
const Consignment = require('../models/Consignment');
const mongooseTypes = mongoose.Types;

test('Consignment 支持手动与卡册两种来源的物品', () => {
  const consignment = new Consignment({
    consignmentNumber: 'CSP26010100000001',
    depositor: new mongooseTypes.ObjectId(),
    items: [
      { source: 'manual', name: '手动物品', quantity: 2 },
      { source: 'inventory', inventoryItemId: new mongooseTypes.ObjectId(), name: '卡册物品', quantity: 3 }
    ]
  });
  assert.equal(consignment.validateSync(), undefined);
  assert.equal(consignment.items[0].source, 'manual');
  assert.equal(consignment.items[1].source, 'inventory');
  assert.equal(consignment.status, 'pending');
});

test('Consignment 拒绝空物品清单', () => {
  const consignment = new Consignment({
    consignmentNumber: 'CSP26010100000002',
    depositor: new mongooseTypes.ObjectId(),
    items: []
  });
  const err = consignment.validateSync();
  assert.ok(err);
  assert.ok(err.errors['items']);
});

test('Consignment 拒绝非法状态与负数量', () => {
  const consignment = new Consignment({
    consignmentNumber: 'CSP26010100000003',
    depositor: new mongooseTypes.ObjectId(),
    status: 'unknown',
    items: [{ source: 'manual', name: '物品', quantity: -1 }]
  });
  const err = consignment.validateSync();
  assert.ok(err);
  assert.ok(err.errors['status']);
  assert.ok(err.errors['items.0.quantity']);
});

test('Consignment 转交记录保存接收人与明细', () => {
  const itemId = new mongooseTypes.ObjectId();
  const consignment = new Consignment({
    consignmentNumber: 'CSP26010100000004',
    depositor: new mongooseTypes.ObjectId(),
    items: [{ source: 'manual', name: '物品', quantity: 2, transferredQuantity: 1 }],
    transfers: [{
      recipient: new mongooseTypes.ObjectId(),
      recipientName: '接收人',
      items: [{ itemId, name: '物品', quantity: 1 }],
      transferredBy: new mongooseTypes.ObjectId()
    }]
  });
  assert.equal(consignment.validateSync(), undefined);
  assert.equal(consignment.transfers[0].recipientName, '接收人');
  assert.equal(consignment.transfers[0].items[0].quantity, 1);
});

test('Consignment 支持卡组来源并保存卡组码快照', () => {
  const consignment = new Consignment({
    consignmentNumber: 'CSP26010100000005',
    depositor: new mongooseTypes.ObjectId(),
    items: [{
      source: 'deck',
      deckId: new mongooseTypes.ObjectId(),
      deckCode: 'TCG1:WzEsIlx1NjIxMFx1NTY3NSIsInJ1bmUiLCJkZWNrIiwiIiwiIiwiIl0',
      deckGame: 'rune',
      deckType: 'deck',
      deckTotalCards: 40,
      name: '测试卡组',
      quantity: 1
    }]
  });
  const err = consignment.validateSync();
  assert.equal(err, undefined);
  assert.equal(consignment.items[0].source, 'deck');
  assert.equal(consignment.items[0].deckTotalCards, 40);
  assert.ok(consignment.items[0].deckCode.startsWith('TCG1:'));
});

test('Consignment 期限默认30天，可保存联系方式与到期时间', () => {
  const expiresAt = new Date(Date.now() + 30 * 86400000);
  const consignment = new Consignment({
    consignmentNumber: 'CSP26010100000006',
    depositor: new mongooseTypes.ObjectId(),
    items: [{ source: 'manual', name: '物品', quantity: 1 }],
    contact: 'wx: test123',
    expiresAt
  });
  assert.equal(consignment.validateSync(), undefined);
  assert.equal(consignment.deadlineDays, 30);
  assert.equal(consignment.contact, 'wx: test123');
  assert.equal(consignment.expiresAt.getTime(), expiresAt.getTime());
  assert.equal(consignment.expiredAt, null);
});

test('Consignment 期限为1-365天，超出范围校验失败', () => {
  const base = {
    consignmentNumber: 'CSP26010100000007',
    depositor: new mongooseTypes.ObjectId(),
    items: [{ source: 'manual', name: '物品', quantity: 1 }]
  };
  assert.ok(new Consignment({ ...base, deadlineDays: 0 }).validateSync());
  assert.ok(new Consignment({ ...base, deadlineDays: 366 }).validateSync());
  assert.equal(new Consignment({ ...base, deadlineDays: 7 }).validateSync(), undefined);
});

test('Consignment 支持寄存码且默认可为空（兼容旧数据）', () => {
  const base = {
    depositor: new mongooseTypes.ObjectId(),
    items: [{ source: 'manual', name: '物品', quantity: 1 }]
  };
  const legacy = new Consignment({ ...base, consignmentNumber: 'CSP26010100000009' });
  assert.equal(legacy.validateSync(), undefined);
  assert.equal(legacy.pickupCode, null);
  const withCode = new Consignment({ ...base, consignmentNumber: 'CSP26010100000010', pickupCode: 'AB3D5K7M' });
  assert.equal(withCode.validateSync(), undefined);
  assert.equal(withCode.pickupCode, 'AB3D5K7M');
});

test('Consignment 支持 expired 状态与转交记录联系方式', () => {
  const itemId = new mongooseTypes.ObjectId();
  const consignment = new Consignment({
    consignmentNumber: 'CSP26010100000008',
    depositor: new mongooseTypes.ObjectId(),
    status: 'expired',
    expiredAt: new Date(),
    items: [{ source: 'manual', name: '物品', quantity: 1 }],
    transfers: [{
      recipientName: '接收人',
      contact: '13800000000',
      items: [{ itemId, name: '物品', quantity: 1 }],
      transferredBy: new mongooseTypes.ObjectId()
    }]
  });
  assert.equal(consignment.validateSync(), undefined);
  assert.equal(consignment.status, 'expired');
  assert.ok(consignment.expiredAt instanceof Date);
  assert.equal(consignment.transfers[0].contact, '13800000000');
});

test('库存支持管理员专属物料品类，且对普通玩家不可见', () => {
  const {
    GAME_TYPES,
    ADMIN_GAME_TYPES,
    isGameAllowedForUser,
    buildAdminOnlyGameExclusion
  } = require('../utils/constants');

  // 物料只进入库存模型枚举，不泄漏到公开的卡组/卡牌类型枚举
  assert.ok(ADMIN_GAME_TYPES.includes('material'));
  assert.ok(!GAME_TYPES.includes('material'));

  const materialItem = new InventoryItem({
    itemName: '测试物料',
    gameType: ['material'],
    quantity: 1
  });
  assert.equal(materialItem.validateSync(), undefined);

  const regularItem = new InventoryItem({
    itemName: '测试卡牌',
    gameType: ['rune'],
    quantity: 1
  });
  assert.equal(regularItem.validateSync(), undefined);

  assert.equal(isGameAllowedForUser('material', { role: 'user' }), false);
  assert.equal(isGameAllowedForUser('material', { role: 'admin' }), true);
  assert.equal(isGameAllowedForUser(['rune', 'material'], { role: 'user' }), false);
  assert.equal(isGameAllowedForUser('rune', { role: 'user' }), true);

  const exclusion = buildAdminOnlyGameExclusion();
  assert.ok(exclusion.$nor.some(clause => clause.gameType === 'material'));
  assert.ok(exclusion.$nor.some(clause => clause.gameType?.$elemMatch?.$eq === 'material'));
});
