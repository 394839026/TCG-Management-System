// 将影之诗进化对决卡牌的职业从 tags[0] 回填到 profession 字段（幂等）
const mongoose = require('mongoose');
const dotenv = require('dotenv');
dotenv.config({ quiet: true });

const PROFESSIONS = new Set(['龙族', '皇家', '妖精', '巫师', '梦魇', '主教', '中立']);

async function main() {
  if (!process.env.MONGODB_URI) {
    console.error('❌ 请在 .env 中配置 MONGODB_URI');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);
  const cards = await mongoose.connection.db.collection('inventoryitems')
    .find({ gameType: 'shadowverse-evolve' }, { tags: 1, profession: 1 })
    .toArray();

  const ops = [];
  for (const card of cards) {
    const tag = Array.isArray(card.tags) ? String(card.tags[0] || '').trim() : '';
    const profession = PROFESSIONS.has(tag) ? tag : '';
    if ((card.profession || '') !== profession) {
      ops.push({
        updateOne: {
          filter: { _id: card._id },
          update: { $set: { profession } }
        }
      });
    }
  }

  if (ops.length > 0) {
    const result = await mongoose.connection.db.collection('inventoryitems').bulkWrite(ops, { ordered: false });
    console.log(`已更新 ${result.modifiedCount} 张卡牌的职业`);
  } else {
    console.log('职业数据已是最新，无需更新');
  }

  await mongoose.disconnect();
}

main().catch(error => {
  console.error('职业迁移失败:', error);
  process.exit(1);
});
