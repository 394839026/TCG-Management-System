// 卡组卡表展示工具：批量为卡组分区附加卡牌详情快照（卡名/卡图/稀有度等）。
// 供战队/店铺共享卡组列表使用，避免前端用卡池按 ID 匹配导致非本人卡组显示异常。
const InventoryItem = require('../models/Inventory');

const CARD_INFO_FIELDS = 'itemName itemNo itemCode images rarity originalRarity gameType itemType profession cardProperty';
const SLOT_KEYS = ['legend', 'mainDeck', 'sideDeck', 'battlefield', 'runes', 'tokens', 'cards'];

function refToId(ref) {
  if (ref && typeof ref === 'object') return (ref._id || ref.id || '').toString();
  return ref ? String(ref) : '';
}

// 收集卡组数组中所有分区引用的卡牌 ID
function collectCardIds(decks) {
  const ids = new Set();
  for (const deck of decks || []) {
    for (const slot of SLOT_KEYS) {
      for (const entry of deck?.[slot] || []) {
        const id = refToId(entry?.card);
        if (id) ids.add(id);
      }
    }
  }
  return [...ids];
}

// 批量查询卡牌详情，返回 Map<id, info>
async function loadCardInfoByIds(ids) {
  if (!ids.length) return new Map();
  const docs = await InventoryItem.find({ _id: { $in: ids } })
    .select(CARD_INFO_FIELDS)
    .lean();
  return new Map(docs.map(doc => [String(doc._id), {
    itemName: doc.itemName || '',
    itemNo: doc.itemNo || '',
    itemCode: doc.itemCode || '',
    images: Array.isArray(doc.images) ? doc.images : [],
    rarity: doc.rarity || '',
    originalRarity: doc.originalRarity || '',
    gameType: doc.gameType || [],
    itemType: doc.itemType || '',
    profession: doc.profession || '',
    cardProperty: doc.cardProperty || '',
  }]));
}

// 为单个卡组生成带 cardInfo 快照的只读分区（不修改原卡组）
function buildSlotsWithInfo(deck, cardInfoById) {
  const result = {};
  for (const slot of SLOT_KEYS) {
    const entries = deck?.[slot];
    if (!Array.isArray(entries) || entries.length === 0) continue;
    result[slot] = entries.map(entry => {
      const id = refToId(entry?.card);
      return {
        quantity: Number(entry?.quantity) || 0,
        slot: entry?.slot || '',
        card: id,
        cardInfo: cardInfoById.get(id) || null,
      };
    });
  }
  return result;
}

// 批量为卡组数组附加卡牌详情快照。cards 字段（旧格式）保持原样。
async function attachCardInfoToDecks(decks) {
  const list = Array.isArray(decks) ? decks : [];
  const cardInfoById = await loadCardInfoByIds(collectCardIds(list));
  return list.map(deck => ({
    ...deck,
    ...buildSlotsWithInfo(deck, cardInfoById),
  }));
}

module.exports = {
  collectCardIds,
  loadCardInfoByIds,
  buildSlotsWithInfo,
  attachCardInfoToDecks,
};
