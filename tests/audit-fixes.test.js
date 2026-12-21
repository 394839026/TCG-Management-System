const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePagination } = require('../utils/pagination');
const { HIDDEN_GAMES, isGameVisible, GAME_TYPES } = require('../utils/constants');

test('分页解析：负数页码归为第 1 页，skip 非负', () => {
  const { page, limit, skip } = parsePagination({ page: '-1', limit: '-5' }, 20);
  assert.equal(page, 1);
  assert.equal(limit, 20);
  assert.equal(skip, 0);
});

test('分页解析：limit 超过上限被钳制', () => {
  const { limit, skip } = parsePagination({ page: '2', limit: '9999' }, 20, 100);
  assert.equal(limit, 100);
  assert.equal(skip, 100);
});

test('分页解析：正常数字', () => {
  const { page, limit, skip } = parsePagination({ page: '3', limit: '10' }, 20);
  assert.equal(page, 3);
  assert.equal(limit, 10);
  assert.equal(skip, 20);
});

test('隐藏游戏 IP 默认包含数码宝贝与宝可梦', () => {
  assert.ok(HIDDEN_GAMES.includes('digimon'));
  assert.ok(HIDDEN_GAMES.includes('pokemon'));
});

test('isGameVisible：隐藏游戏返回 false，可见游戏返回 true', () => {
  assert.equal(isGameVisible('digimon'), false);
  assert.equal(isGameVisible('pokemon'), false);
  assert.equal(isGameVisible('rune'), true);
  assert.equal(isGameVisible('shadowverse-evolve'), true);
  assert.equal(isGameVisible(undefined), true);
});

test('GAME_TYPES 仍保留完整枚举（隐藏由过滤层处理，不删枚举）', () => {
  assert.ok(GAME_TYPES.includes('digimon'));
  assert.ok(GAME_TYPES.includes('pokemon'));
});

test('卡牌搜索：普通词覆盖描述与关键词字段', () => {
  const { buildSearchFragment } = require('../utils/cardSearch');
  const fragment = buildSearchFragment('强攻');
  const fields = fragment.$or.map(condition => Object.keys(condition)[0]);
  assert.ok(fields.includes('description'));
  assert.ok(fields.includes('keywords'));
  assert.ok(fields.includes('itemName'));
});

test('卡牌搜索：定向字段与数值比较解析', () => {
  const { parseCardSearch } = require('../utils/cardSearch');
  assert.deepEqual(parseCardSearch('描述:疾驰'), { kind: 'field', fields: ['description'], value: '疾驰' });
  assert.deepEqual(parseCardSearch('关键词：进化时'), { kind: 'field', fields: ['keywords'], value: '进化时' });
  assert.deepEqual(parseCardSearch('费用>=3'), { kind: 'numeric', op: '$gte', value: 3 });
});

test('卡牌搜索：合并已有条件时不覆盖 $or，且不产生嵌套 $and 数组', () => {
  const { applyCardSearch } = require('../utils/cardSearch');
  const query = { $or: [{ gameType: 'rune' }, { gameType: 'shadowverse-evolve' }] };
  applyCardSearch(query, '费用>=3');
  assert.equal(query.$or, undefined);
  assert.equal(query.$and.length, 2);
  assert.deepEqual(query.$and[1], { manaCost: { $gte: 3 } });
});

test('卡牌搜索：内存匹配支持描述字段与数值比较', () => {
  const { matchesCardSearch } = require('../utils/cardSearch');
  const card = { itemName: '灼焰飞龙', description: '急速（额外支付1和红色）', keywords: ['急速'], manaCost: 5 };
  assert.equal(matchesCardSearch(card, '急速'), true);
  assert.equal(matchesCardSearch(card, '描述:红色'), true);
  assert.equal(matchesCardSearch(card, '费用>=5'), true);
  assert.equal(matchesCardSearch(card, '费用<=4'), false);
});

test('费用档位筛选：0-6 / 7+ / 未标注 生成安全的 OR 条件', () => {
  const { buildManaCostBucketQuery } = require('../utils/cardSearch');
  const condition = buildManaCostBucketQuery('0,7+,unspecified');
  assert.equal(condition.$or.length, 3);
  assert.deepEqual(condition.$or[0], { manaCost: { $gte: 0, $lt: 1 } });
  assert.deepEqual(condition.$or[1], { manaCost: { $gte: 7 } });
  assert.deepEqual(condition.$or[2], { $or: [{ manaCost: { $exists: false } }, { manaCost: null }] });
  assert.equal(buildManaCostBucketQuery(''), null);
  assert.equal(buildManaCostBucketQuery('all'), null);
});
