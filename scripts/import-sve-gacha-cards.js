/**
 * 将并入的影之诗模拟抽卡卡池（frontend/public/sve-gacha/data.js）导入 MongoDB。
 * 用法：node scripts/import-sve-gacha-cards.js
 * 重复执行会按 cardId 覆盖更新，不会重复插入。
 */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const dotenv = require('dotenv');

dotenv.config();

const SveGachaCard = require('../models/SveGachaCard');

const DATA_FILE = path.join(__dirname, '..', 'frontend', 'public', 'sve-gacha', 'data.js');
const NAME_MAP_FILE = path.join(__dirname, 'sve-name-cn-map.json');
// 卡表缺中文名时用于补译（BP21 等批次官方未给中文名）
const NAME_CN_MAP = fs.existsSync(NAME_MAP_FILE)
  ? Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(NAME_MAP_FILE, 'utf8'))).filter(([k]) => !k.startsWith('_')))
  : {};

function loadCards() {
  const source = fs.readFileSync(DATA_FILE, 'utf8');
  const sandbox = { window: {} };
  // data.js 仅做 window.CARD_DATA = [...] 赋值，无其它副作用
  new Function('window', source)(sandbox.window);
  const cards = sandbox.window.CARD_DATA;
  if (!Array.isArray(cards) || !cards.length) throw new Error('data.js 中未找到 CARD_DATA');
  return cards;
}

async function main() {
  const cards = loadCards();
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/tcg_card_system_test';
  await mongoose.connect(uri);
  // 脱敏：连接串可能含账号密码，仅显示 host/db
  const safeUri = uri.replace(/\/\/[^@/]+@/, '//***@');
  console.log('已连接 MongoDB:', safeUri);
  console.log('待导入卡片:', cards.length);

  const bulk = cards.map(card => {
    const rawName = card.name || '';
    // 若卡名含假名（日文），用补译映射表换成中文，日文原名存入 jp
    const hasKana = /[ぁ-んァ-ヶ]/.test(rawName);
    const cnName = NAME_CN_MAP[rawName] || (hasKana ? (NAME_CN_MAP[card.jp] || rawName) : rawName);
    return {
    updateOne: {
      filter: { cardId: card.id },
      update: {
        $set: {
          cardId: card.id,
          name: cnName,
          jp: card.jp || (hasKana ? rawName : ''),
          set: card.set || '',
          craft: card.craft || '',
          type: card.type || '',
          race: card.race || '',
          rarity: card.rarity || '',
          cost: Number.isFinite(Number(card.cost)) ? Number(card.cost) : 0,
          atk: Number.isFinite(Number(card.atk)) ? Number(card.atk) : 0,
          hp: Number.isFinite(Number(card.hp)) ? Number(card.hp) : 0,
          artist: card.artist || '',
          release: card.release || '',
          desc: card.desc || '',
          imageRemote: card.imageRemote || '',
        },
      },
      upsert: true,
    },
    };
  });

  const result = await SveGachaCard.bulkWrite(bulk, { ordered: false });
  const total = await SveGachaCard.countDocuments({});
  console.log('导入完成:', JSON.stringify({
    matched: result.matchedCount,
    modified: result.modifiedCount,
    inserted: result.upsertedCount,
    totalInDb: total,
  }));
  await mongoose.disconnect();
}

main().catch(err => {
  console.error('导入失败:', err);
  process.exit(1);
});
