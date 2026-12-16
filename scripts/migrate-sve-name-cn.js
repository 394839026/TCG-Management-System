/**
 * 将 sve-name-cn-map.json 中的中文卡名回填到：
 *   1) 抽卡卡池 SveGachaCard.name（原本是日文名）
 *   2) 卡册模板 inventoryitems.itemName（itemName 为日文名的卡；同时清掉 itemCode 里的日文名）
 * 保留日文原名到 SveGachaCard.jp 字段，方便对照。
 *
 * 幂等：重复执行不会重复写入。
 * 用法：node scripts/migrate-sve-name-cn.js
 */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
dotenv.config({ quiet: true });

const SveGachaCard = require('../models/SveGachaCard');

const MAP_FILE = path.join(__dirname, 'sve-name-cn-map.json');
const raw = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8'));
const NAME_MAP = Object.fromEntries(Object.entries(raw).filter(([k]) => !k.startsWith('_')));

async function main() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/tcg_card_system_test';
  await mongoose.connect(uri);
  const safeUri = uri.replace(/\/\/[^@/]+@/, '//***@');
  console.log('已连接 MongoDB:', safeUri);
  console.log('中文名映射条数:', Object.keys(NAME_MAP).length);

  // ---------- 1) 抽卡卡池 ----------
  const poolCards = await SveGachaCard.find({}, { cardId: 1, name: 1, jp: 1 }).lean();
  const poolOps = [];
  for (const c of poolCards) {
    const cn = NAME_MAP[c.name];
    if (!cn) continue;
    poolOps.push({
      updateOne: {
        filter: { _id: c._id },
        update: { $set: { name: cn, jp: c.jp || c.name } },
      },
    });
  }
  let poolModified = 0;
  if (poolOps.length) {
    const r = await SveGachaCard.bulkWrite(poolOps, { ordered: false });
    poolModified = r.modifiedCount;
  }
  console.log(`抽卡卡池：匹配 ${poolOps.length} 张，更新 ${poolModified} 张`);

  // ---------- 2) 卡册模板 ----------
  const col = mongoose.connection.db.collection('inventoryitems');
  const invCards = await col.find(
    { gameType: 'shadowverse-evolve', isTemplate: true },
    { itemName: 1, itemCode: 1 }
  ).toArray();
  const invOps = [];
  for (const c of invCards) {
    const cn = NAME_MAP[c.itemName];
    if (!cn) continue;
    // itemCode 原本存的是日文名，一并换成中文；没有则保持原样
    const newCode = NAME_MAP[c.itemCode] || c.itemCode;
    invOps.push({
      updateOne: {
        filter: { _id: c._id },
        update: { $set: { itemName: cn, itemCode: newCode } },
      },
    });
  }
  let invModified = 0;
  if (invOps.length) {
    const r = await col.bulkWrite(invOps, { ordered: false });
    invModified = r.modifiedCount;
  }
  console.log(`卡册模板：匹配 ${invOps.length} 张，更新 ${invModified} 张`);

  await mongoose.disconnect();
  console.log('完成。');
}

main().catch(err => {
  console.error('迁移失败:', err);
  process.exit(1);
});
