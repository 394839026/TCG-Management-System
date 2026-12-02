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
