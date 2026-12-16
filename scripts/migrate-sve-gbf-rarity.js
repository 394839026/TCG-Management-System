/**
 * 迁移 CP05 碧蓝幻想联动 GBF 卡的稀有度代号。
 *
 * 背景：这批卡（cardNo 以 CP05-GBF 开头，共 78 张）上轮导入时被临时降级：
 *   - data.js / SveGachaCard: rarity = 'LG'
 *   - InventoryItem:          rarity = 'ultra_rare', originalRarity = 'GBF'
 * 本脚本把它们统一为独立的 'GBF' 稀有度（与 LG 同档）。
 *
 * 用法：
 *   node scripts/migrate-sve-gbf-rarity.js             # 正向迁移（LG/ultra_rare -> GBF）
 *   node scripts/migrate-sve-gbf-rarity.js --reverse   # 反向回退（GBF -> LG/ultra_rare）
 *
 * 特性：按 cardNo/itemNo/cardId 前缀精确匹配，可重复执行（幂等），不触碰其它卡。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const dotenv = require('dotenv');

dotenv.config();

const DATA_FILE = path.join(__dirname, '..', 'frontend', 'public', 'sve-gacha', 'data.js');
const GBF_PREFIX = /^CP05-GBF/;
const reverse = process.argv.includes('--reverse');

function updateDataFile() {
  const source = fs.readFileSync(DATA_FILE, 'utf8');
  const sandbox = { window: {} };
  new Function('window', source)(sandbox.window);
  const cards = sandbox.window.CARD_DATA;
  if (!Array.isArray(cards)) throw new Error('data.js 中未找到 CARD_DATA');

  let changed = 0;
  for (const card of cards) {
    if (!GBF_PREFIX.test(card.id)) continue;
    const next = reverse
      ? (card.rarity === 'GBF' ? 'LG' : card.rarity)
      : (card.rarity === 'LG' ? 'GBF' : card.rarity);
    if (next !== card.rarity) {
      card.rarity = next;
      changed += 1;
    }
  }
  if (changed > 0) fs.writeFileSync(DATA_FILE, `window.CARD_DATA = ${JSON.stringify(cards)};\n`, 'utf8');
  console.log(`[data.js] GBF 卡 rarity 更新 ${changed} 张`);
  return changed;
}

async function updateMongo() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/tcg_card_system_test';
  await mongoose.connect(uri);
  const safeUri = uri.replace(/\/\/[^@/]+@/, '//***@');
  console.log('[MongoDB] 已连接:', safeUri);

  const gacha = mongoose.connection.collection('svegachacards');
  const inventory = mongoose.connection.collection('inventoryitems');

  const gachaFrom = reverse ? 'GBF' : 'LG';
  const gachaTo = reverse ? 'LG' : 'GBF';
  const gr = await gacha.updateMany(
    { cardId: GBF_PREFIX, rarity: gachaFrom },
    { $set: { rarity: gachaTo } }
  );
  console.log(`[SveGachaCard] rarity ${gachaFrom} -> ${gachaTo}: 匹配 ${gr.matchedCount}, 修改 ${gr.modifiedCount}`);

  const invFrom = reverse ? 'GBF' : 'ultra_rare';
  const invTo = reverse ? 'ultra_rare' : 'GBF';
  const ir = await inventory.updateMany(
    { itemNo: GBF_PREFIX, rarity: invFrom },
    { $set: { rarity: invTo } }
  );
  console.log(`[InventoryItem] rarity ${invFrom} -> ${invTo}: 匹配 ${ir.matchedCount}, 修改 ${ir.modifiedCount}`);

  // 核对：DB 中 GBF 前缀卡的 rarity 分布
  const gachaDist = await gacha.aggregate([
    { $match: { cardId: GBF_PREFIX } },
    { $group: { _id: '$rarity', count: { $sum: 1 } } },
  ]).toArray();
  const invDist = await inventory.aggregate([
    { $match: { itemNo: GBF_PREFIX } },
    { $group: { _id: { rarity: '$rarity', originalRarity: '$originalRarity' }, count: { $sum: 1 } } },
  ]).toArray();
  console.log('[核对] SveGachaCard GBF 卡稀有度分布:', JSON.stringify(gachaDist));
  console.log('[核对] InventoryItem GBF 卡稀有度分布:', JSON.stringify(invDist));

  await mongoose.disconnect();
}

async function main() {
  console.log(reverse ? '=== 反向回退：GBF -> LG/ultra_rare ===' : '=== 正向迁移：LG/ultra_rare -> GBF ===');
  updateDataFile();
  await updateMongo();
  console.log('迁移完成');
}

main().catch(err => {
  console.error('迁移失败:', err);
  process.exit(1);
});
