const test = require('node:test');
const assert = require('node:assert/strict');
const {
  encodeDeckCode,
  decodeDeckCode
} = require('../utils/deckCode');

const catalog = [
  { _id: 'aaaa', itemNo: 'BP01-001', itemName: '玫瑰皇后' },
  { _id: 'bbbb', itemNo: 'OGN-001/298', itemName: '灼焰飞龙' },
  { _id: 'cccc', itemNo: 'CP04-PR01', itemName: '[公主形态]可可萝' }
];

test('卡组码：导出再解析可往返还原（含中文名与各分区）', () => {
  const deck = {
    name: '影之诗测试构筑',
    game: 'shadowverse-evolve',
    type: 'building',
    format: 'rotation',
    deckProfession: 'forest',
    legend: [{ card: 'aaaa', quantity: 1 }],
    mainDeck: [{ card: 'bbbb', quantity: 3 }, { card: 'cccc', quantity: 2 }],
    sideDeck: [{ card: 'aaaa', quantity: 1 }]
  };
  const code = encodeDeckCode(deck, catalog);
  assert.ok(code.startsWith('TCG1:'));
  const parsed = decodeDeckCode(code);
  assert.equal(parsed.name, '影之诗测试构筑');
  assert.equal(parsed.game, 'shadowverse-evolve');
  assert.equal(parsed.type, 'building');
  assert.equal(parsed.deckProfession, 'forest');
  assert.deepEqual(parsed.sections.L, [['BP01-001', 1]]);
  assert.deepEqual(parsed.sections.M, [['OGN-001/298', 3], ['CP04-PR01', 2]]);
  assert.deepEqual(parsed.sections.X, [['BP01-001', 1]]);
  assert.equal(parsed.totalCards, 7);
});

test('卡组码：兼容旧数据 card 为 {name} 对象', () => {
  const deck = {
    name: '旧格式',
    game: 'rune',
    type: 'deck',
    cards: [{ card: { name: '灼焰飞龙' }, quantity: 2, sideboard: false }]
  };
  const parsed = decodeDeckCode(encodeDeckCode(deck, catalog));
  assert.deepEqual(parsed.sections.M, [['OGN-001/298', 2]]);
});

test('卡组码：数量为 0 或负数按 1 处理，itemNo 缺失的卡被忽略', () => {
  const deck = {
    name: '边界',
    game: 'rune',
    type: 'deck',
    mainDeck: [
      { card: 'bbbb', quantity: 0 },
      { card: 'unknown-id', quantity: 3 }
    ]
  };
  const parsed = decodeDeckCode(encodeDeckCode(deck, catalog));
  assert.deepEqual(parsed.sections.M, [['OGN-001/298', 1]]);
});

test('卡组码：拒绝空串、错误前缀与损坏内容', () => {
  assert.throws(() => decodeDeckCode(''), (e) => e.code === 'EMPTY_CODE');
  assert.throws(() => decodeDeckCode('WRONG:abc'), (e) => e.code === 'BAD_PREFIX');
  assert.throws(() => decodeDeckCode('TCG1:not-valid-json'), (e) => e.code === 'BAD_PAYLOAD');
});

test('卡组码：空卡组（无任何有效卡）拒绝导出结果解析', () => {
  const code = encodeDeckCode({ name: '空', game: 'rune', type: 'deck', mainDeck: [] }, catalog);
  assert.throws(() => decodeDeckCode(code), (e) => e.code === 'EMPTY_DECK');
});
