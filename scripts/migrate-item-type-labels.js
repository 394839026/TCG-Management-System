// 将已导入卡牌的英文 itemType 批量替换为中文展示标签（幂等）
const mongoose = require('mongoose');
const dotenv = require('dotenv');
dotenv.config();

const LABELS = {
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
};

async function main() {
  if (!process.env.MONGODB_URI) {
    console.error('❌ 请在 .env 中配置 MONGODB_URI');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);
  const collection = mongoose.connection.db.collection('inventoryitems');

  for (const [from, to] of Object.entries(LABELS)) {
    const result = await collection.updateMany(
      { itemType: from },
      { $set: { itemType: to } }
    );
    console.log(`${from} -> ${to}: ${result.modifiedCount} 张`);
  }

  const remaining = await collection.countDocuments({ itemType: { $in: Object.keys(LABELS) } });
  console.log(remaining === 0 ? '✅ 英文类型已全部迁移' : `⚠️ 仍有 ${remaining} 张英文类型`);
  await mongoose.disconnect();
}

main().catch(error => {
  console.error('迁移失败:', error);
  process.exit(1);
});
