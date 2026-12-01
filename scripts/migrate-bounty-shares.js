// 批量买取上线前执行：移除 (userId,bountyId) 唯一索引，允许同一悬赏多条份额记录
const mongoose = require('mongoose');
const dotenv = require('dotenv');
dotenv.config();

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('缺少 MONGODB_URI');
  await mongoose.connect(process.env.MONGODB_URI);
  const col = mongoose.connection.db.collection('userbounties');
  const before = await col.indexes();

  for (const index of before) {
    const keys = index.key || {};
    const isLegacyUnique = index.unique &&
      keys.userId === 1 && keys.bountyId === 1 && Object.keys(keys).length === 2;
    if (isLegacyUnique) {
      await col.dropIndex(index.name);
      console.log('已删除旧唯一索引:', index.name);
    }
  }

  await col.createIndex({ userId: 1, bountyId: 1 });
  await col.createIndex({ bountyId: 1, itemIndex: 1, status: 1 });
  await col.createIndex({ userId: 1, status: 1 });
  console.log('当前索引:', JSON.stringify((await col.indexes()).map(i => ({ name: i.name, key: i.key, unique: !!i.unique })), null, 2));
  await mongoose.disconnect();
}

main().catch(error => {
  console.error('迁移失败:', error);
  process.exit(1);
});
