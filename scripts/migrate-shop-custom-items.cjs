/**
 * 店铺自定义商品索引迁移（幂等）
 *
 * 背景：ShopInventoryItem 原索引 { shop: 1, template: 1 } 为全量唯一索引，
 * 自定义商品 template=null 会导致同一店铺只能存在一条自定义商品。
 * 本脚本将其替换为部分唯一索引（仅 template 为 ObjectId 时唯一），并补充自定义商品名索引。
 *
 * 用法：node scripts/migrate-shop-custom-items.cjs
 */
const mongoose = require('mongoose');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/tcg_card_system?replicaSet=rs0';

async function main() {
  await mongoose.connect(MONGODB_URI);
  const col = mongoose.connection.db.collection('shopinventoryitems');
  const indexes = await col.indexes();
  const old = indexes.find(i => i.name === 'shop_1_template_1');

  if (old && !old.partialFilterExpression) {
    console.log('发现旧全量唯一索引 shop_1_template_1，替换为部分唯一索引...');
    await col.dropIndex('shop_1_template_1');
  } else if (old) {
    console.log('部分唯一索引已存在，无需替换');
  } else {
    console.log('未发现 shop_1_template_1，直接创建部分唯一索引');
  }

  await col.createIndex(
    { shop: 1, template: 1 },
    {
      name: 'shop_1_template_1',
      unique: true,
      partialFilterExpression: { template: { $type: 'objectId' } }
    }
  );
  await col.createIndex({ shop: 1, 'customItem.name': 1 }, { name: 'shop_1_customItem.name_1' });

  const customCount = await col.countDocuments({ template: null, 'customItem.name': { $exists: true, $ne: '' } });
  console.log(`✅ 迁移完成，当前自定义商品数：${customCount}`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('❌ 迁移失败:', err);
  try { await mongoose.disconnect(); } catch {}
  process.exit(1);
});
