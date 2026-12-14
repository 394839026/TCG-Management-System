/**
 * 诊断聊天系统数据规模，评估存储/查询优化必要性
 * 只读，不修改任何数据
 */
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;

  // 1. 群聊：消息是内嵌数组，重点看文档大小与单群消息数
  const groups = await db.collection('groupchats').find({}).toArray();
  console.log('=== 群聊（GroupChat，消息内嵌）===');
  console.log('群聊数:', groups.length);
  const msgCounts = groups.map(g => (g.messages || []).length);
  console.log('消息总数:', msgCounts.reduce((a, b) => a + b, 0));
  console.log('单群消息数 max/avg:', Math.max(0, ...msgCounts), '/', (msgCounts.reduce((a, b) => a + b, 0) / (groups.length || 1)).toFixed(1));
  // BSON 文档大小（MongoDB 16MB 上限）
  try {
    const sizes = await db.collection('groupchats').aggregate([
      { $project: { bytes: { $bsonSize: '$$ROOT' }, n: { $size: { $ifNull: ['$messages', []] } } } },
      { $sort: { bytes: -1 } }, { $limit: 5 }
    ]).toArray();
    console.log('最大 5 个群文档大小:');
    sizes.forEach(s => console.log('   ', (s.bytes / 1024 / 1024).toFixed(2) + 'MB', '| 消息', s.n, '条'));
  } catch (e) { console.log('   $bsonSize 不可用:', e.message.slice(0, 80)); }
  console.log('消息数最多的群:');
  groups.slice().sort((a, b) => (b.messages || []).length - (a.messages || []).length).slice(0, 5)
    .forEach(g => console.log('   ', g.name, '|', (g.messages || []).length, '条'));

  // 2. 店铺消息（独立集合）
  const shopMsgCount = await db.collection('shopmessages').countDocuments();
  const shopConvCount = await db.collection('shopconversations').countDocuments();
  console.log('\n=== 店铺消息（独立集合 ShopMessage）===');
  console.log('对话数:', shopConvCount, '| 消息数:', shopMsgCount);

  // 3. 私信/交易消息（独立集合）
  const tradeMsgCount = await db.collection('trademessages').countDocuments();
  console.log('\n=== 私信/交易消息（独立集合 TradeMessage）===');
  console.log('消息数:', tradeMsgCount);

  // 4. 通知（对比参考）
  const notifCount = await db.collection('notifications').countDocuments();
  console.log('\n=== 通知（对比参考）===');
  console.log('通知数:', notifCount);

  // 5. 索引现状
  console.log('\n=== 聊天相关集合索引 ===');
  for (const c of ['groupchats', 'shopmessages', 'shopconversations', 'trademessages']) {
    try {
      const idx = await db.collection(c).indexes();
      console.log(c + ':', idx.map(i => i.name + '(' + Object.keys(i.key).join(',') + ')').join('  '));
    } catch (e) { console.log(c + ': 读取失败', e.message.slice(0, 60)); }
  }

  await mongoose.disconnect();
})().catch(e => { console.error(e.stack); process.exit(1); });
