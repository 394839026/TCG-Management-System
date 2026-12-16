/**
 * 影之诗模拟抽卡结算引擎（服务端权威）
 * 抽卡/成就奖励/存档清洗统一在这里处理，避免客户端伪造抽卡结果绕开星币扣费。
 */
'use strict';

const RARITY_ORDER = ['BR', 'BR_P', 'SR', 'SR_P', 'GR', 'GR_P', 'LG', 'GBF', 'PR', 'SL', 'UR', 'SP', 'SSP'];

const RARITY = {
  BR:   { label: '铜 BR',       rank: 0,  dust: 10,   factor: 1 },
  BR_P: { label: '铜闪 BR_P',   rank: 1,  dust: 30,   factor: 0.1 },
  SR:   { label: '银 SR',       rank: 2,  dust: 50,   factor: 0.45 },
  SR_P: { label: '银闪 SR_P',   rank: 3,  dust: 120,  factor: 0.06 },
  GR:   { label: '金 GR',       rank: 4,  dust: 250,  factor: 0.18 },
  GR_P: { label: '金闪 GR_P',   rank: 5,  dust: 600,  factor: 0.04 },
  LG:   { label: '虹 LG',       rank: 6,  dust: 1000, factor: 0.05 },
  GBF:  { label: '联动 GBF',    rank: 6,  dust: 1000, factor: 0.05 },
  PR:   { label: '宣传 PR',     rank: 7,  dust: 100,  factor: 0 },
  SL:   { label: '闪虹 SL',     rank: 8,  dust: 2500, factor: 0.02 },
  UR:   { label: '异画 UR',     rank: 9,  dust: 2500, factor: 0.012 },
  SP:   { label: '特别 SP',     rank: 10, dust: 3500, factor: 0.01 },
  SSP:  { label: '超特别 SSP',  rank: 11, dust: 5000, factor: 0.01 },
};

const PR_CHANCE = 0.0002;
const HIGH_RARITY_MIN = RARITY.SL.rank;

// 直接抽卡：100 星币/抽；以太购买的抽卡券不重复扣星币
const DRAW_COINS_PER_PULL = 100;
const TICKET_DUST_COST = { 1: 200, 10: 2000 };

const ACHIEVEMENTS = [
  { id: 'first_draw',     name: '初次抽卡',   target: 1,    reward: 50,   value: s => s.totalDraws },
  { id: 'ten_draws',      name: '十连初体验', target: 10,   reward: 100,  value: s => s.totalDraws },
  { id: 'hundred_draws',  name: '百抽历练',   target: 100,  reward: 300,  value: s => s.totalDraws },
  { id: 'thousand_draws', name: '千抽大师',   target: 1000, reward: 1000, value: s => s.totalDraws },
  { id: 'own_100',        name: '图鉴入门',   target: 100,  reward: 100,  value: (s, c) => ownedCount(s) },
  { id: 'own_1000',       name: '图鉴进阶',   target: 1000, reward: 500,  value: (s, c) => ownedCount(s) },
  { id: 'own_all',        name: '全图鉴',     target: cards => Math.max(1, cards.length), reward: 5000, value: (s, c) => ownedCount(s) },
  { id: 'first_lg',       name: '虹光初现',   target: 1,    reward: 200,  value: (s, c) => hasRarity(s, c, 'LG') },
  { id: 'first_sl',       name: '闪虹入手',   target: 1,    reward: 500,  value: (s, c) => hasRarity(s, c, 'SL') },
  { id: 'first_ur',       name: '异画入手',   target: 1,    reward: 800,  value: (s, c) => hasRarity(s, c, 'UR') },
  { id: 'first_sp',       name: '特别入手',   target: 1,    reward: 1200, value: (s, c) => hasRarity(s, c, 'SP') },
  { id: 'first_ssp',      name: '传说之证',   target: 1,    reward: 2000, value: (s, c) => hasRarity(s, c, 'SSP') },
  { id: 'first_pr',       name: '宣传奇遇',   target: 1,    reward: 300,  value: (s, c) => hasRarity(s, c, 'PR') },
  { id: 'dust_10000',     name: '以太积累',   target: 10000, reward: 500, value: s => s.totalDustEarned },
  { id: 'dismantle_100',  name: '分解达人',   target: 100,  reward: 300,  value: s => s.disassembled },
];

function nonNegInt(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

function initialState() {
  return {
    version: 2,
    totalDraws: 0,
    dust: 0,
    totalDustEarned: 0,
    disassembled: 0,
    soundEnabled: true,
    collection: {},
    history: [],
    achievements: {},
  };
}

function sanitizeState(raw, cardIds) {
  const base = initialState();
  if (!raw || typeof raw !== 'object') return base;
  const validIds = cardIds ? (cardIds instanceof Set ? cardIds : new Set(cardIds)) : null;

  base.totalDraws = nonNegInt(raw.totalDraws, 0);
  base.dust = nonNegInt(raw.dust, 0);
  base.totalDustEarned = nonNegInt(raw.totalDustEarned, 0);
  base.disassembled = nonNegInt(raw.disassembled, 0);
  base.soundEnabled = raw.soundEnabled !== false;

  if (raw.collection && typeof raw.collection === 'object') {
    Object.keys(raw.collection).forEach(id => {
      const rec = raw.collection[id];
      if (!rec || typeof rec !== 'object') return;
      if (validIds && !validIds.has(id)) return;
      base.collection[id] = {
        count: Math.max(1, nonNegInt(rec.count, 1)),
        firstSeed: nonNegInt(rec.firstSeed, 0) >>> 0,
        last: nonNegInt(rec.last, 0),
      };
    });
  }

  if (Array.isArray(raw.history)) {
    base.history = raw.history
      .filter(r => r && typeof r === 'object' && r.id && (!validIds || validIds.has(String(r.id))))
      .slice(0, 5000)
      .map(r => ({
        t: nonNegInt(r.t, 0),
        id: String(r.id),
        rarity: RARITY[r.rarity] ? r.rarity : '',
        seed: nonNegInt(r.seed, 0) >>> 0,
        source: ['draw', 'shop', 'import'].includes(r.source) ? r.source : 'draw',
      }));
  }

  if (raw.achievements && typeof raw.achievements === 'object') {
    Object.keys(raw.achievements).forEach(id => {
      base.achievements[id] = nonNegInt(raw.achievements[id], 0);
    });
  }
  return base;
}

function toPersisted(state) {
  return {
    version: 2,
    totalDraws: nonNegInt(state.totalDraws, 0),
    dust: nonNegInt(state.dust, 0),
    totalDustEarned: nonNegInt(state.totalDustEarned, 0),
    disassembled: nonNegInt(state.disassembled, 0),
    soundEnabled: state.soundEnabled !== false,
    collection: state.collection || {},
    history: Array.isArray(state.history) ? state.history.slice(0, 5000) : [],
    achievements: state.achievements || {},
  };
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weightedPick(items, weightFn, rng) {
  const weights = items.map(item => Math.max(0, weightFn(item)));
  let total = 0;
  weights.forEach(w => { total += w; });
  if (total <= 0) return items[0];
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r < 0) return items[i];
  }
  return items[items.length - 1];
}

function ownedCount(state) {
  return Object.keys(state.collection || {}).length;
}

function hasRarity(state, cardMap, rarity) {
  return Object.keys(state.collection || {}).some(id => {
    const card = cardMap.get(id);
    return card && card.rarity === rarity;
  });
}

function checkAchievements(state, cards) {
  const cardMap = new Map(cards.map(c => [c.id, c]));
  const unlocked = [];
  ACHIEVEMENTS.forEach(a => {
    if (state.achievements[a.id]) return;
    const target = typeof a.target === 'function' ? a.target(cards) : a.target;
    if (a.value(state, cardMap) >= target) {
      state.achievements[a.id] = Date.now();
      state.dust += a.reward;
      state.totalDustEarned += a.reward;
      unlocked.push({ id: a.id, name: a.name, reward: a.reward });
    }
  });
  return unlocked;
}

/**
 * 执行一次抽卡（会修改 state）
 * @param {object} state 存档
 * @param {Array} cards 全部卡池（客户端结构，含 id/rarity/image）
 * @param {object} opts { count, craft, set, source: 'coins'|'ticket' }
 * @returns {Array} 抽取结果，每项 { card, rarity, seed }
 */
function drawCards(state, cards, opts) {
  const options = opts || {};
  const count = options.count === 10 ? 10 : 1;
  const cardMap = new Map(cards.map(c => [c.id, c]));
  const pool = cards.filter(c =>
    (options.craft === 'all' || !options.craft || c.craft === options.craft) &&
    (options.set === 'all' || !options.set || c.set === options.set)
  );
  if (!pool.length) throw new Error('当前筛选条件下没有可抽的卡片');

  const prCards = cards.filter(c => c.rarity === 'PR');
  const rarityWeights = {};
  RARITY_ORDER.forEach(code => { rarityWeights[code] = 0; });
  pool.forEach(c => {
    if (RARITY[c.rarity]) rarityWeights[c.rarity] += RARITY[c.rarity].factor;
  });

  const base = Date.now() + '-' + Math.random().toString(36).slice(2, 12);
  const results = [];
  for (let i = 0; i < count; i++) {
    const seedStr = 'sve:' + base + '-' + i + ':' + state.totalDraws;
    const seed = hashSeed(seedStr);
    const rng = mulberry32(seed);
    let rarity;
    let card;

    if (prCards.length && rng() < PR_CHANCE) {
      rarity = 'PR';
      const filteredPr = pool.filter(c => c.rarity === 'PR');
      const prPool = filteredPr.length ? filteredPr : prCards;
      card = prPool[Math.floor(rng() * prPool.length)];
    } else {
      rarity = weightedPick(RARITY_ORDER, code => rarityWeights[code] || 0, rng);
      let candidates = pool.filter(c => c.rarity === rarity);
      if (!candidates.length) candidates = pool;
      card = weightedPick(candidates, () => 1, rng);
    }
    if (!card) throw new Error('抽卡失败：卡池数据异常');

    const rec = state.collection[card.id] || { count: 0, firstSeed: seed, last: 0 };
    rec.count += 1;
    rec.last = Date.now();
    state.collection[card.id] = rec;
    state.totalDraws += 1;
    state.history.unshift({ t: Date.now(), id: card.id, rarity, seed, source: 'draw' });
    if (state.history.length > 5000) state.history.length = 5000;
    results.push({ card: cardMap.get(card.id) || card, rarity, seed });
  }
  return results;
}

module.exports = {
  RARITY,
  RARITY_ORDER,
  HIGH_RARITY_MIN,
  ACHIEVEMENTS,
  DRAW_COINS_PER_PULL,
  TICKET_DUST_COST,
  initialState,
  sanitizeState,
  toPersisted,
  hashSeed,
  mulberry32,
  weightedPick,
  checkAchievements,
  drawCards,
};
