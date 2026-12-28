/**
 * 演示数据种子脚本
 * 用法: node scripts/seed-demo.js
 * 会清空业务集合后重新写入一套演示数据（仅用于本地开发/演示）
 */
require('dotenv').config();
const mongoose = require('mongoose');

const User = require('../models/User');
const CardType = require('../models/CardType');
const InventoryItem = require('../models/Inventory');
const Team = require('../models/Team');
const Deck = require('../models/Deck');
const Task = require('../models/Task');
const Bounty = require('../models/Bounty');
const PlatformStoreItem = require('../models/PlatformStoreItem');
const Announcement = require('../models/Announcement');
const Shop = require('../models/Shop');

const PASSWORD = 'Test@123456';

async function clearAll() {
  const models = [
    ['User', User], ['CardType', CardType], ['InventoryItem', InventoryItem],
    ['Team', Team], ['Deck', Deck], ['Task', Task], ['Bounty', Bounty],
    ['PlatformStoreItem', PlatformStoreItem], ['Announcement', Announcement], ['Shop', Shop]
  ];
  for (const [name, M] of models) {
    try {
      await M.deleteMany({});
      console.log(`  已清空 ${name}`);
    } catch (e) {
      console.log(`  跳过 ${name}: ${e.message}`);
    }
  }
}

(async () => {
  console.log('连接数据库:', process.env.MONGODB_URI);
  await mongoose.connect(process.env.MONGODB_URI);

  console.log('\n[1/8] 清空旧数据');
  await clearAll();

  console.log('\n[2/8] 创建用户');
  const admin = await User.create({
    username: '管理员',
    email: 'admin@tcg.dev',
    password: PASSWORD,
    role: 'superadmin',
    bio: '系统管理员，负责卡牌数据与平台运营'
  });
  const player = await User.create({
    username: '小明同学',
    email: 'player@tcg.dev',
    password: PASSWORD,
    role: 'user',
    bio: '符文之地爱好者，主玩红蓝体系'
  });
  const dealer = await User.create({
    username: '阿杰店长',
    email: 'dealer@tcg.dev',
    password: PASSWORD,
    role: 'user',
    bio: '线下卡店店长'
  });
  // 给用户一些资产，方便界面展示
  await User.updateOne({ _id: player._id }, { $set: { coins: 3200, points: 860, level: 5, exp: 240 } });
  await User.updateOne({ _id: dealer._id }, { $set: { coins: 7800, points: 1500, level: 8, exp: 520 } });
  await User.updateOne({ _id: admin._id }, { $set: { coins: 99999, points: 99999, level: 20, exp: 900 } });
  [admin, player, dealer].forEach(u => console.log(`  ${u.username} | ${u.email} | ${u.role} | uid=${u.uid}`));

  console.log('\n[3/8] 创建卡牌类型');
  const cardTypeDefs = [
    // 符文之地
    { name: '传奇', gameType: 'rune', cardProperty: '传奇', description: '卡组核心，每套卡组仅能放入一张' },
    { name: '英雄', gameType: 'rune', cardProperty: '英雄', description: '可升级的单位卡' },
    { name: '单位', gameType: 'rune', cardProperty: '单位', description: '基础作战单位' },
    { name: '法术', gameType: 'rune', cardProperty: '法术', description: '一次性效果卡' },
    { name: '装备', gameType: 'rune', cardProperty: '装备', description: '附着在单位上的强化' },
    { name: '战场', gameType: 'rune', cardProperty: '战场', description: '双方争夺的战场卡' },
    { name: '符文', gameType: 'rune', cardProperty: '符文', description: '提供法力资源' },
    // 数码宝贝
    { name: '数码蛋', gameType: 'digimon', description: '孵化区使用的蛋卡' },
    { name: '成长期', gameType: 'digimon', description: 'Lv.3 数码兽' },
    { name: '完全体', gameType: 'digimon', description: 'Lv.5 数码兽' },
    // 宝可梦
    { name: '基础宝可梦', gameType: 'pokemon', description: '可直接放置到战斗场' },
    { name: '训练家卡', gameType: 'pokemon', description: '道具 / 支援者 / 竞技场' },
    // 影之诗
    { name: '随从', gameType: 'shadowverse-evolve', description: '主要作战单位' },
    { name: '护符', gameType: 'shadowverse-evolve', description: '持续效果卡' }
  ];
  const cardTypes = await CardType.insertMany(cardTypeDefs);
  console.log(`  已创建 ${cardTypes.length} 个卡牌类型`);

  console.log('\n[4/8] 创建库存卡牌');
  const inv = [
    { userId: player._id, itemName: '暗影岛·瑟雷西', itemNo: 'RUN-001', rarity: 'AA', gameType: ['rune'], quantity: 1, value: 680, condition: 'near_mint', setName: '深渊回响', language: '简中', description: '异画版英雄卡' },
    { userId: player._id, itemName: '德玛西亚·盖伦', itemNo: 'RUN-002', rarity: 'E', gameType: ['rune'], quantity: 3, value: 120, condition: 'mint', setName: '初版基础', language: '简中' },
    { userId: player._id, itemName: '艾欧尼亚·亚索', itemNo: 'RUN-003', rarity: 'R', gameType: ['rune'], quantity: 2, value: 260, condition: 'excellent', setName: '风之轨迹', language: '简中' },
    { userId: player._id, itemName: '皮城·金克丝', itemNo: 'RUN-004', rarity: 'AA_SIGN', gameType: ['rune'], quantity: 1, value: 1880, condition: 'mint', setName: '签名限定', language: '英文', description: '画师签名版' },
    { userId: player._id, itemName: '亚古兽', itemNo: 'DIG-101', rarity: 'U', gameType: ['digimon'], quantity: 4, value: 45, condition: 'near_mint', setName: 'BT-01', language: '日文' },
    { userId: player._id, itemName: '战斗暴龙兽', itemNo: 'DIG-102', rarity: 'R', gameType: ['digimon'], quantity: 1, value: 320, condition: 'near_mint', setName: 'BT-02', language: '日文' },
    { userId: player._id, itemName: '喷火龙 ex', itemNo: 'PKM-201', rarity: 'super_rare', gameType: ['pokemon'], quantity: 1, value: 950, condition: 'excellent', setName: '朱紫 ex', language: '简中', foil: true },
    { userId: player._id, itemName: '皮卡丘', itemNo: 'PKM-202', rarity: 'common', gameType: ['pokemon'], quantity: 8, value: 12, condition: 'good', setName: '基础扩充', language: '简中' },
    { userId: player._id, itemName: '露娜的魔法书', itemNo: 'SV-301', rarity: 'ultra_rare', gameType: ['shadowverse-evolve'], quantity: 1, value: 420, condition: 'mint', setName: 'Evolve 创世', language: '简中' },
    { userId: dealer._id, itemName: '暗影岛·瑟雷西', itemNo: 'RUN-001', rarity: 'AA', gameType: ['rune'], quantity: 2, value: 640, condition: 'excellent', setName: '深渊回响', language: '简中' },
    { userId: dealer._id, itemName: '雷帝·黑帝斯', itemNo: 'DIG-103', rarity: 'secret_rare', gameType: ['digimon'], quantity: 1, value: 1280, condition: 'mint', setName: 'BT-05', language: '日文' },
    { userId: admin._id, itemName: '新手礼包·符文之地', itemNo: 'PKG-001', rarity: 'other', gameType: ['rune'], quantity: 20, value: 88, condition: 'mint', itemType: 'accessory', description: '平台活动发放用' }
  ];
  const items = await InventoryItem.insertMany(inv);
  console.log(`  已创建 ${items.length} 张库存卡牌`);

  console.log('\n[5/8] 创建战队与卡组');
  const team = await Team.create({
    name: '幻境卡牌社',
    description: '一群喜欢符文之地与数码宝贝的玩家，每周三线下聚会切磋。',
    owner: admin._id,
    members: [
      { user: admin._id, role: 'owner' },
      { user: player._id, role: 'leader' },
      { user: dealer._id, role: 'member' }
    ],
    settings: { isPublic: true, allowJoinRequests: true },
    totalPoints: 1200,
    currentPoints: 1200
  });
  console.log(`  战队: ${team.name}（成员 ${team.members.length} 人）`);

  const decks = await Deck.insertMany([
    {
      name: '红蓝速攻（测试卡组）',
      game: 'rune',
      type: 'deck',
      format: '标准',
      owner: player._id,
      description: '低费铺场，靠亚索与金克丝抢节奏',
      legend: [{ card: { name: '金克丝' }, quantity: 1 }],
      mainDeck: [
        { card: { name: '盖伦' }, quantity: 3 },
        { card: { name: '亚索' }, quantity: 3 },
        { card: { name: '法术·秘术射击' }, quantity: 3 }
      ]
    },
    {
      name: '数码宝贝·红混合',
      game: 'digimon',
      type: 'deck',
      format: 'BT-05',
      owner: player._id,
      description: '以战斗暴龙兽为核心的进攻卡组',
      mainDeck: [
        { card: { name: '亚古兽' }, quantity: 4 },
        { card: { name: '战斗暴龙兽' }, quantity: 2 }
      ]
    }
  ]);
  console.log(`  已创建 ${decks.length} 个卡组`);

  console.log('\n[6/8] 创建任务与悬赏令');
  const tasks = await Task.insertMany([
    {
      name: '每日整理库存', description: '在电子卡册中新增 1 张卡牌', type: 'daily', category: 'inventory',
      target: { action: 'add_item', value: 1 }, rewards: { exp: 20, points: 10, coins: 50 }, isActive: true, sortOrder: 1
    },
    {
      name: '卡组构筑师', description: '创建 1 个新卡组', type: 'weekly', category: 'deck',
      target: { action: 'create_deck', value: 1 }, rewards: { exp: 60, points: 30, coins: 150 }, isActive: true, sortOrder: 2
    },
    {
      name: '初次交易', description: '完成 1 笔交易挂单', type: 'one-time', category: 'trade',
      target: { action: 'create_trade', value: 1 }, rewards: { exp: 40, points: 20, coins: 100 }, isActive: true, sortOrder: 3
    },
    {
      name: '社交达人', description: '添加 3 位好友', type: 'achievement', category: 'social',
      target: { action: 'add_friend', value: 3 }, rewards: { exp: 100, points: 80, coins: 300 }, isActive: true, sortOrder: 4
    }
  ]);
  console.log(`  已创建 ${tasks.length} 个任务`);

  const bounties = await Bounty.insertMany([
    {
      title: '本周收集：暗影岛势力', description: '收集任意 3 张暗影岛阵营卡牌', category: 'inventory', difficulty: 'easy',
      eligibility: { minLevel: 1, maxLevel: 999, maxParticipants: 0, onePerUser: true },
      target: { action: 'add_item', value: 3 }, rewards: { exp: 50, points: 40, coins: 200 },
      isActive: true, validFrom: new Date(Date.now() - 86400000), validUntil: new Date(Date.now() + 6 * 86400000),
      sortOrder: 1, createdBy: admin._id
    },
    {
      title: '构筑挑战：双色卡组', description: '提交一套包含两个阵营的卡组', category: 'deck', difficulty: 'medium',
      eligibility: { minLevel: 3, maxLevel: 999, maxParticipants: 20, onePerUser: true },
      target: { action: 'create_deck', value: 1 }, rewards: { exp: 120, points: 100, coins: 500 },
      isActive: true, validFrom: new Date(Date.now() - 86400000), validUntil: new Date(Date.now() + 13 * 86400000),
      sortOrder: 2, createdBy: admin._id
    },
    {
      title: '限时闪卡猎手', description: '获得任意一张闪卡（FOIL）', category: 'inventory', difficulty: 'hard',
      eligibility: { minLevel: 5, maxLevel: 999, maxParticipants: 0, onePerUser: true },
      target: { action: 'add_item', value: 1 }, rewards: { exp: 300, points: 250, coins: 1500 },
      isActive: true, validFrom: new Date(Date.now() - 3600000), validUntil: new Date(Date.now() + 20 * 86400000),
      sortOrder: 3, createdBy: admin._id
    }
  ]);
  console.log(`  已创建 ${bounties.length} 条悬赏令`);

  console.log('\n[7/8] 创建平台商店与公告');
  const storeItems = await PlatformStoreItem.insertMany([
    { itemName: '限量卡套（符文之地）', description: '官方授权卡套 60 张装', itemType: 'physical_item', isPhysical: true, currencyType: 'coins', allowedFor: 'personal', price: 1200, stock: 30, sortOrder: 1, isActive: true },
    { itemName: '500 积分礼包', description: '兑换后直接到账 500 积分', itemType: 'points', currencyType: 'coins', allowedFor: 'both', price: 800, stock: -1, sortOrder: 2, isActive: true },
    { itemName: '卡店展示位（7 天）', description: '战队/店铺首页推荐位 7 天', itemType: 'digital_item', currencyType: 'points', allowedFor: 'both', price: 500, stock: 10, sortOrder: 3, isActive: true },
    { itemName: '注册邀请码', description: '兑换后获得一次性注册邀请码，可分享给新用户完成注册', itemType: 'invite_code', currencyType: 'points', allowedFor: 'personal', price: 100, stock: -1, itemQuantity: 1, sortOrder: 4, isActive: true }
  ]);
  console.log(`  已创建 ${storeItems.length} 个兑换商品`);

  const announcements = await Announcement.insertMany([
    { title: '平台正式上线', content: 'TCG 综合管理系统进入试运行阶段，欢迎反馈问题。', type: 'important', priority: 'high', isPinned: true, isActive: true, createdBy: admin._id, tags: ['公告'] },
    { title: '本周赛事安排', content: '周六 14:00 符文之地标准构筑赛，冠军可获得限定卡垫。', type: 'event', priority: 'normal', isActive: true, createdBy: admin._id, tags: ['赛事'] }
  ]);
  console.log(`  已创建 ${announcements.length} 条公告`);

  console.log('\n[8/8] 创建店铺');
  const shop = await Shop.create({
    name: '阿杰的卡牌屋',
    type: 'physical',
    description: '本地老牌卡店，主营符文之地、数码宝贝与宝可梦',
    owner: dealer._id,
    employees: [{ user: dealer._id, role: 'owner', permissions: { canManageInventory: true, canRecordSales: true } }],
    address: '示例市示例区示例路 88 号',
    contact: { phone: '13800000000' },
    settings: { isPublic: true },
    shelves: [
      { name: '热销柜台', description: '当季热门单卡', capacity: 100, items: [] },
      { name: '新品上架', description: '最新补充包拆出单卡', capacity: 60, items: [] }
    ]
  });
  console.log(`  店铺: ${shop.name}`);

  console.log('\n=== 完成 ===');
  const counts = {};
  for (const [n, M] of [['用户', User], ['卡牌类型', CardType], ['库存', InventoryItem], ['战队', Team], ['卡组', Deck], ['任务', Task], ['悬赏令', Bounty], ['兑换商品', PlatformStoreItem], ['公告', Announcement], ['店铺', Shop]]) {
    counts[n] = await M.countDocuments();
  }
  console.log(JSON.stringify(counts, null, 2));
  console.log(`\n统一登录密码: ${PASSWORD}`);
  console.log('  admin@tcg.dev   (superadmin)');
  console.log('  player@tcg.dev  (user)');
  console.log('  dealer@tcg.dev  (user)');

  await mongoose.disconnect();
  process.exit(0);
})().catch(async (e) => {
  console.error('\n种子脚本失败:', e.message);
  if (e.errors) Object.entries(e.errors).forEach(([k, v]) => console.error(` - ${k}: ${v.message}`));
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
