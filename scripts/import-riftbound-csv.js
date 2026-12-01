/**
 * 将 riftbound-cn.csv 卡牌表转换为系统标准格式并导入全局卡牌库。
 * 用法：node scripts/import-riftbound-csv.js [csv路径]
 * 默认路径：F:/瑶光的房间/卡表/符文战场/riftbound-cn.csv
 */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const InventoryItem = require('../models/Inventory');

dotenv.config();

const DEFAULT_CSV = 'F:/瑶光的房间/卡表/符文战场/riftbound-cn.csv';

const RARITY_MAP = {
  普通: 'N', 不凡: 'U', 稀有: 'R', 史诗: 'E', 异画: 'AA',
  Common: 'common', Uncommon: 'uncommon', Rare: 'rare', Epic: 'super_rare',
};

const TYPE_MAP = {
  单位: '单位', 英雄单位: '英雄', 法术: '法术', 传奇: '传奇', 装备: '装备',
  战场: '战场', 符文: '符文', 指示物单位: '指示物', 指示物装备: '指示物',
  指示物战场: '指示物', 指示物法术: '指示物', 专属法术: '专属',
  专属装备: '专属', 专属单位: '专属', Unit: '单位', Spell: '法术',
  Equipment: '装备', Battlefield: '战场', Rune: '符文', Legend: '传奇',
};

const DOMAIN_MAP = {
  Fury: 'red', Calm: 'green', Body: 'orange', Order: 'yellow',
  Mind: 'blue', Chaos: 'purple', Colorless: 'colorless',
};

// 卡池筛选使用的关键词（与前端 DeckBuilderWizard 保持一致）
const KEYWORDS = new Set([
  '急速', '强攻', '壁垒', '后排', '法盾', '游走', '迅捷', '反应', '回响', '待命',
  '百炼', '灵便', '预知', '伏击', '狩猎', '部署', '缴械', '流转', '强化',
  '横置', '已强化', '坚守', '瞬息', '绝念', '装配', '眩晕', '增益', '强力',
  '洞察', '鼓舞', '燃烧', '亮出', '唯我',
]);

function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; }
        else inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\n') {
      row.push(field); rows.push(row); row = []; field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }

  const headers = (rows.shift() || []).map(h => h.replace(/^\uFEFF/, '').trim());
  return rows
    .filter(r => r.some(c => c && c.trim()))
    .map(r => Object.fromEntries(headers.map((h, i) => [h, (r[i] || '').trim()])));
}

function extractKeywords(row) {
  const found = new Set();
  const ability = row.abilityText || '';
  for (const match of ability.matchAll(/\{\{([^}]+)\}\}/g)) {
    const keyword = match[1].replace(/[>\d]+$/, '').trim();
    if (KEYWORDS.has(keyword)) found.add(keyword);
  }
  for (const tag of (row.tags || '').split(/[,，]/)) {
    const keyword = tag.trim();
    if (KEYWORDS.has(keyword)) found.add(keyword);
  }
  return [...found];
}

function cleanAbility(text) {
  return (text || '')
    .replace(/\{\{([^}]+)\}\}/g, '$1')
    .replace(/<[^>]+>/g, '')
    .slice(0, 500);
}

function toStandardCard(row) {
  const domains = (row.domains || '').split('|').map(d => d.trim()).filter(Boolean);
  const colors = domains.map(d => DOMAIN_MAP[d]).filter(Boolean);
  const cardProperty = TYPE_MAP[row.cardTypes] || undefined;
  const version = ['OGN', 'SFD', 'UNL', 'P', 'VEN', 'RAD', 'OGS', 'ARC', 'FND', 'KDA', 'T1A', 'T1S', 'W26', 'SGN']
    .includes(row.setId) ? row.setId : 'OGN';

  return {
    itemName: row.name || row.englishName,
    itemNo: row.publicCode,
    itemCode: row.englishName || '',
    rarity: RARITY_MAP[row.rarity] || 'N',
    gameType: ['rune'],
    itemType: 'card',
    cardProperty,
    manaCost: row.energy ? Number(row.energy) || 0 : 0,
    keywords: extractKeywords(row),
    colorIdentity: colors.length ? colors : ['colorless'],
    images: row.imageUrl ? [row.imageUrl] : [],
    description: cleanAbility(row.abilityText),
    tags: (row.tags || '').split(/[,，]/).map(t => t.trim()).filter(Boolean),
    setName: row.set || '',
    setNumber: (row.publicCode || '').split('/')[1] || '',
    language: '简中',
    runeCardInfo: { version, cardNumber: row.publicCode || '' },
    isTemplate: true,
    userId: null,
  };
}

(async () => {
  const csvPath = process.argv[2] || DEFAULT_CSV;
  if (!fs.existsSync(csvPath)) throw new Error(`CSV 文件不存在: ${csvPath}`);

  const rows = parseCSV(fs.readFileSync(csvPath, 'utf8'));
  console.log(`读取 CSV：${rows.length} 行`);

  const cards = rows.map(toStandardCard).filter(c => c.itemName && c.itemNo);
  console.log(`有效卡牌：${cards.length} 张`);

  if (!process.env.MONGODB_URI) { console.error('❌ 请在 .env 中配置 MONGODB_URI'); process.exit(1); }
    await mongoose.connect(process.env.MONGODB_URI);

  // 清理上一版演示用 POOL-* 模板，避免与正式卡表重复
  const removed = await InventoryItem.deleteMany({ isTemplate: true, itemNo: /^POOL-/ });
  if (removed.deletedCount) console.log(`清理旧演示模板：${removed.deletedCount} 张`);

  // 导入前做 schema 校验，避免 bulkWrite 绕过 validators 写入非法枚举
  const validCards = [];
  let invalidCount = 0;
  for (const card of cards) {
    if (new InventoryItem(card).validateSync()) invalidCount++;
    else validCards.push(card);
  }
  if (invalidCount > 0) console.warn(`跳过 ${invalidCount} 张校验未通过的卡牌`);

  const ops = validCards.map(card => ({
    updateOne: {
      filter: { itemNo: card.itemNo, isTemplate: true },
      update: {
        $set: card,
        $setOnInsert: { quantity: 0, value: 0 },
      },
      upsert: true,
      runValidators: true,
    },
  }));

  const result = await InventoryItem.bulkWrite(ops, { ordered: false });
  console.log(`导入完成：新增 ${result.upsertedCount} 张，更新 ${result.modifiedCount} 张`);

  const total = await InventoryItem.countDocuments({ isTemplate: true, gameType: 'rune' });
  console.log(`卡牌库现有符文战场模板：${total} 张`);

  await mongoose.disconnect();
})().catch(error => {
  console.error('导入失败:', error);
  process.exit(1);
});
