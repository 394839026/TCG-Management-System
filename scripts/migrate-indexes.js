/**
 * 索引迁移脚本
 * 修复历史遗留的错误唯一索引，并同步新索引定义。
 * 用法：node scripts/migrate-indexes.js
 * 前置：根目录 .env 已配置 MONGODB_URI
 */
require('dotenv').config();
const mongoose = require('mongoose');

const COLLECTIONS = {
  cardtypes: {
    drop: ['name_1'], // 旧的 name 全局唯一索引，与 (name, gameType) 复合唯一冲突
    ensure: [{ key: { name: 1, gameType: 1 }, unique: true, name: 'name_1_gameType_1' }]
  },
  teaminvites: {
    drop: ['team_1_invitedUser_1'], // 旧唯一索引导致拒绝后无法重新邀请
    ensure: [{ key: { team: 1, invitedUser: 1, status: 1 }, name: 'team_1_invitedUser_1_status_1' }]
  },
  teamjoinrequests: {
    drop: ['team_1_user_1'], // 旧唯一索引导致拒绝后无法重新申请
    ensure: [{ key: { team: 1, user: 1, status: 1 }, name: 'team_1_user_1_status_1' }]
  },
  inventoryitems: {
    drop: [],
    ensure: [{
      key: { itemName: 'text', itemNo: 1 },
      name: 'itemName_text_itemNo_1',
      options: { default_language: 'none', language_override: 'textSearchLanguage' }
    }]
  }
};

async function main() {
  if (!process.env.MONGODB_URI) {
    console.error('❌ 请在 .env 中配置 MONGODB_URI');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);
  console.log('✅ 已连接 MongoDB\n');

  const db = mongoose.connection.db;
  const failures = [];

  for (const [collection, config] of Object.entries(COLLECTIONS)) {
    console.log(`--- ${collection} ---`);
    try {
      const coll = db.collection(collection);

      for (const name of config.drop) {
        try {
          await coll.dropIndex(name);
          console.log(`  已删除旧索引: ${name}`);
        } catch (err) {
          if (err.codeName === 'IndexNotFound' || err.code === 27 || /ns not found/i.test(err.message)) {
            console.log(`  跳过（集合或索引不存在）: ${name}`);
          } else {
            console.log(`  ⚠ 删除失败 ${name}: ${err.message}`);
          }
        }
      }

      for (const spec of config.ensure) {
        try {
          // unique 为 undefined 时不能传入，否则 MongoDB 报 unique:null 类型错误
          const options = { name: spec.name, ...(spec.options || {}) };
          if (spec.unique === true) options.unique = true;
          await coll.createIndex(spec.key, options);
          console.log(`  已创建索引: ${spec.name}`);
        } catch (err) {
          failures.push(`${collection}.${spec.name}: ${err.message}`);
          console.log(`  ⚠ 创建失败 ${spec.name}: ${err.message}`);
        }
      }
    } catch (err) {
      console.log(`  ⚠ 集合处理失败: ${err.message}`);
    }
  }

  await mongoose.disconnect();
  if (failures.length > 0) {
    console.error(`\n❌ 索引迁移存在 ${failures.length} 项失败:`);
    failures.forEach(item => console.error(`  - ${item}`));
    process.exit(1);
  }
  console.log('\n✅ 索引迁移完成');
}

main().catch(err => {
  console.error('❌ 迁移失败:', err);
  process.exit(1);
});
