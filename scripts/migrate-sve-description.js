// 清理影之诗无战力卡描述开头的【-1/-1】（幂等）
const mongoose = require('mongoose');
const dotenv = require('dotenv');
dotenv.config({ quiet: true });

const PREFIX = /^【-1\s*\/\s*-1】/;

async function main() {
  if (!process.env.MONGODB_URI) {
    console.error('❌ 请在 .env 中配置 MONGODB_URI');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);
  const collection = mongoose.connection.db.collection('inventoryitems');

  const cards = await collection.find({
    gameType: 'shadowverse-evolve',
    description: PREFIX
  }, { description: 1 }).toArray();

  const ops = cards
    .filter(card => typeof card.description === 'string')
    .map(card => ({
      updateOne: {
        filter: { _id: card._id },
        update: { $set: { description: card.description.replace(PREFIX, '') } }
      }
    }));

  if (ops.length > 0) {
    const result = await collection.bulkWrite(ops, { ordered: false });
    console.log(`已清理 ${result.modifiedCount} 张卡牌的 -1/-1 前缀`);
  } else {
    console.log('无需清理，描述已是最新');
  }

  await mongoose.disconnect();
}

main().catch(error => {
  console.error('描述清理失败:', error);
  process.exit(1);
});
