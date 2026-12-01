/**
 * 补充符文战场「全局卡牌库」模板数据。
 * 只新增 isTemplate=true 且 itemNo 以 POOL- 开头的卡牌，重复运行不会产生重复数据。
 * 用法：node scripts/seed-card-pool.js
 */
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const InventoryItem = require('../models/Inventory');

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) { console.error('❌ 请在 .env 中配置 MONGODB_URI'); process.exit(1); }

// [名称, 编号, 属性, 费用, 稀有度, 关键词, 色组]
const CARDS = [
  ['血港鬼影', 'POOL-LEG-001', '传奇', 6, 'E', ['游走', '伏击'], ['blue']],
  ['德玛西亚之光', 'POOL-LEG-002', '传奇', 5, 'E', ['壁垒', '强攻'], ['yellow', 'green']],
  ['派克', 'POOL-HERO-001', '英雄', 3, 'R', ['急速', '游走'], ['blue']],
  ['盖伦', 'POOL-HERO-002', '英雄', 4, 'R', ['壁垒', '强攻'], ['yellow']],
  ['瑟雷西', 'POOL-HERO-003', '英雄', 3, 'R', ['法盾', '游走'], ['blue', 'purple']],
  ['金克丝', 'POOL-HERO-004', '英雄', 5, 'E', ['回响', '强化'], ['orange', 'blue']],
  ['断剑之誓', 'POOL-EXC-001', '专属', 2, 'R', ['强攻'], ['yellow']],
  ['血斧飞旋', 'POOL-EXC-002', '专属', 3, 'R', ['回响'], ['red']],
  ['猎手本能', 'POOL-EXC-003', '专属', 1, 'U', ['游走'], ['blue']],
  ['寻宝猎人', 'POOL-UNIT-001', '单位', 2, 'common', ['狩猎'], ['green']],
  ['魅惑之灵', 'POOL-UNIT-002', '单位', 3, 'common', ['预知'], ['purple']],
  ['旅行商人', 'POOL-UNIT-003', '单位', 2, 'common', ['流转'], ['yellow']],
  ['旋风武者', 'POOL-UNIT-004', '单位', 3, 'uncommon', ['急速'], ['red']],
  ['劲风修士', 'POOL-UNIT-005', '单位', 2, 'common', ['灵便'], ['green']],
  ['披尾女族长', 'POOL-UNIT-006', '单位', 4, 'uncommon', ['部署'], ['green', 'yellow']],
  ['卡洛克斯', 'POOL-UNIT-007', '单位', 6, 'rare', ['百炼'], ['red', 'orange']],
  ['铁甲先锋', 'POOL-UNIT-008', '单位', 6, 'rare', ['壁垒'], ['yellow']],
  ['纳什男爵', 'POOL-UNIT-009', '单位', 10, 'super_rare', ['待命', '强攻'], ['purple']],
  ['虚空索敌', 'POOL-SPELL-001', '法术', 3, 'common', ['反应'], ['purple']],
  ['星落', 'POOL-SPELL-002', '法术', 2, 'common', ['回响'], ['blue', 'yellow']],
  ['卡牌骗术', 'POOL-SPELL-003', '法术', 1, 'common', ['流转'], ['blue']],
  ['血性冲刺', 'POOL-SPELL-004', '法术', 1, 'common', ['急速'], ['red']],
  ['换换乐', 'POOL-SPELL-005', '法术', 2, 'uncommon', ['流转'], ['orange']],
  ['造化弄人', 'POOL-SPELL-006', '法术', 3, 'uncommon', ['预知'], ['blue', 'green']],
  ['反转时间线', 'POOL-SPELL-007', '法术', 3, 'rare', ['反应'], ['blue']],
  ['遗弃', 'POOL-SPELL-008', '法术', 2, 'common', ['缴械'], ['purple']],
  ['极寒脆化', 'POOL-SPELL-009', '法术', 2, 'common', ['壁垒'], ['blue']],
  ['暴怒箴言', 'POOL-SPELL-010', '法术', 1, 'common', ['强化'], ['red']],
  ['坠渊之流', 'POOL-SPELL-011', '法术', 8, 'super_rare', ['回响'], ['purple', 'blue']],
  ['涌泉之恨', 'POOL-SPELL-012', '法术', 4, 'uncommon', ['反应'], ['green']],
  ['中娅沙漏', 'POOL-GEAR-001', '装备', 3, 'rare', ['法盾'], ['yellow']],
  ['竞技场之巅', 'POOL-BF-001', '战场', 0, 'uncommon', [], ['red']],
  ['登峰之路', 'POOL-BF-002', '战场', 0, 'uncommon', [], ['green']],
  ['梦境之树', 'POOL-BF-003', '战场', 0, 'rare', [], ['blue', 'green']],
  ['炽烈', 'POOL-RUNE-001', '符文', 0, 'common', [], ['red']],
  ['翠意', 'POOL-RUNE-002', '符文', 0, 'common', [], ['green']],
  ['摧破', 'POOL-RUNE-003', '符文', 0, 'common', [], ['orange']],
  ['序理', 'POOL-RUNE-004', '符文', 0, 'common', [], ['yellow']],
  ['灵光', 'POOL-RUNE-005', '符文', 0, 'common', [], ['blue']],
  ['混沌', 'POOL-RUNE-006', '符文', 0, 'common', [], ['purple']],
];

(async () => {
  await mongoose.connect(MONGODB_URI);
  let created = 0;

  for (const [itemName, itemNo, cardProperty, manaCost, rarity, keywords, colorIdentity] of CARDS) {
    const exists = await InventoryItem.findOne({ itemNo, isTemplate: true });
    if (exists) {
      // 已存在则只补齐新增元数据，不覆盖用户数据
      const patch = {};
      if (!exists.cardProperty) patch.cardProperty = cardProperty;
      if (!exists.manaCost) patch.manaCost = manaCost;
      if (!exists.keywords?.length) patch.keywords = keywords;
      if (!exists.colorIdentity?.length) patch.colorIdentity = colorIdentity;
      if (Object.keys(patch).length) await InventoryItem.updateOne({ _id: exists._id }, { $set: patch });
      continue;
    }

    await InventoryItem.create({
      userId: null,
      isTemplate: true,
      itemName,
      itemNo,
      rarity,
      gameType: ['rune'],
      itemType: 'card',
      quantity: 0,
      value: 0,
      cardProperty,
      manaCost,
      keywords,
      colorIdentity,
      description: `${cardProperty} · ${itemName}`,
    });
    created += 1;
  }

  console.log(`卡牌库模板已就绪：新增 ${created} 张，总计 ${CARDS.length} 张`);
  await mongoose.disconnect();
})().catch(error => {
  console.error('补充卡牌库失败:', error);
  process.exit(1);
});
