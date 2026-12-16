/**
 * 将 sve-cn.csv（影之诗进化对决中文卡表）转换为系统标准格式并导入全局卡牌库。
 * 用法：node scripts/import-sve-csv.js [csv路径]
 * 默认路径：F:/瑶光的房间/卡表/sve-cn.csv
 */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const InventoryItem = require('../models/Inventory');
const NAME_MAP_PATH = path.join(__dirname, 'sve-name-cn-map.json');

dotenv.config();

const DEFAULT_CSV = 'F:/瑶光的房间/卡表/sve-cn.csv';

// SVE 稀有度 → 系统通用稀有度枚举；_P 为闪卡/特别版后缀，按基础稀有度归类
const RARITY_MAP = {
  BR: 'common',
  GR: 'uncommon',
  SR: 'rare',
  SL: 'super_rare',
  LG: 'ultra_rare',
  // CP05 碧蓝幻想联动的独立稀有度（与 LG 同档），代号直接保留为 GBF
  GBF: 'GBF',
  UR: 'secret_rare',
  SP: 'AA',
  PR: 'AA_SIGN',
  SSP: 'AA_ULTIMATE',
  '-': 'other',
  '': 'other',
};

const TYPE_MAP = {
  随从: '单位', FollowerEvo: '单位', FollowerToken: '单位', FollowerAdv: '单位',
  法术: '法术', SpellToken: '法术', SpellEvo: '法术', SpellAdv: '法术',
  护符: '战场', AmuletToken: '战场', AmuletEvo: '战场',
  Leader: '英雄', Other: '', EP: '指示物', SEP: '指示物',
};

// 展示用卡牌类型标签：CSV 原始英文类型转中文，未列出的类型保留原值
const ITEM_TYPE_LABELS = {
  FollowerEvo: '随从·进化',
  FollowerToken: '随从·代币',
  SpellToken: '法术·代币',
  Leader: '主战者',
  Other: '其他',
  AmuletToken: '护符·代币',
  FollowerAdv: '随从·上级',
  SpellEvo: '进化点',
  SpellAdv: '法术·上级',
  AmuletEvo: '护符·进化',
  EP: '进化点', SEP: '特殊进化点',
};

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

function extractKeywords(desc) {
  const found = new Set();
  for (const match of (desc || '').matchAll(/【([^】]+)】/g)) {
    const keyword = match[1].trim();
    if (/[\u4e00-\u9fa5]/.test(keyword) && keyword.length <= 10) found.add(keyword);
  }
  return [...found];
}

// 卡表缺中文名时，用补译映射表兜底（BP21 等批次官方未给中文名）
const NAME_CN_MAP = fs.existsSync(NAME_MAP_PATH)
  ? Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(NAME_MAP_PATH, 'utf8'))).filter(([k]) => !k.startsWith('_')))
  : {};

function toStandardCard(row) {
  const rawRarity = (row.rarity || '').trim();
  const baseRarity = rawRarity.replace(/_P$/, '');
  const rarity = RARITY_MAP[baseRarity] || 'other';
  const cost = Number(row.cost);
  // 法术/护符等无战力卡在 CSV 里用 -1/-1 表示，不应作为属性展示
  const atk = ['', '-', '-1'].includes(String(row.atk || '').trim()) ? '' : String(row.atk).trim();
  const hp = ['', '-', '-1'].includes(String(row.hp || '').trim()) ? '' : String(row.hp).trim();
  const statPrefix = atk || hp ? `【${atk}/${hp}】` : '';
  const tags = [row.craft, row.race].filter(Boolean);
  const profession = String(row.craft || '').trim();

  const jpName = String(row.name_jp || '').trim();
  const cnName = String(row.name_cn || '').trim() || NAME_CN_MAP[jpName] || jpName;
  return {
    itemName: cnName,
    itemNo: row.cardno,
    itemCode: jpName,
    rarity,
    originalRarity: rawRarity,
    gameType: ['shadowverse-evolve'],
    itemType: ITEM_TYPE_LABELS[row.type] || row.type || 'card',
    cardProperty: TYPE_MAP[row.type] || undefined,
    manaCost: Number.isFinite(cost) && cost > 0 ? cost : 0,
    keywords: extractKeywords(row.desc_cn),
    colorIdentity: [],
    images: row.image ? [row.image] : [],
    description: (statPrefix + (row.desc_cn || '')).slice(0, 500),
    tags,
    profession,
    setName: row.set || '',
    setNumber: (row.cardno || '').split('-')[1] || '',
    language: '简中',
    isTemplate: true,
    userId: null,
    quantity: 0,
    value: 0,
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

  // 导入前做 schema 校验，避免 bulkWrite 绕过 validators 写入非法枚举
  const validCards = [];
  let invalidCount = 0;
  let firstError = null;
  for (const card of cards) {
    const error = new InventoryItem(card).validateSync();
    if (error) {
      invalidCount++;
      if (!firstError) {
        firstError = {
          itemNo: card.itemNo,
          errors: Object.entries(error.errors).map(([field, detail]) => `${field}: ${detail.message}`),
        };
      }
    } else validCards.push(card);
  }
  if (invalidCount > 0) console.warn(`跳过 ${invalidCount} 张校验未通过的卡牌`, JSON.stringify(firstError));

  const ops = validCards.map(card => ({
    updateOne: {
      filter: { itemNo: card.itemNo, isTemplate: true },
      update: { $set: card },
      upsert: true,
      runValidators: true,
    },
  }));

  const result = await InventoryItem.bulkWrite(ops, { ordered: false });
  console.log(`导入完成：新增 ${result.upsertedCount} 张，更新 ${result.modifiedCount} 张`);
  if (result.writeErrors?.length) {
    console.warn(`写入失败 ${result.writeErrors.length} 张，首条：`, JSON.stringify(result.writeErrors[0]));
  }

  const total = await InventoryItem.countDocuments({ isTemplate: true, gameType: 'shadowverse-evolve' });
  console.log(`卡牌库现有影之诗进化对决模板：${total} 张`);

  await mongoose.disconnect();
})().catch(error => {
  console.error('导入失败:', error);
  process.exit(1);
});
