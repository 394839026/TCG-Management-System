const test = require('node:test');
const assert = require('node:assert/strict');

// 不连接 MongoDB，仅用 mongoose 的文档校验验证 schema 约束
const Bounty = require('../models/Bounty');
const TradeListing = require('../models/TradeListing');
const CardType = require('../models/CardType');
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
