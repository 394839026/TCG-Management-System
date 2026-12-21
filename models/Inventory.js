const { ADMIN_GAME_TYPES, CARD_PROPERTIES, RARITIES, CARD_CONDITIONS } = require('../utils/constants');
// 库存物品数据模型 - 定义TCG卡牌管理系统的库存物品结构
// 支持电子卡册、全局模板、商店库存等多种场景

const mongoose = require('mongoose');

// 库存物品Schema定义
const inventoryItemSchema = new mongoose.Schema({
  // 用户ID - 关联所属用户，改为可选以支持全局模板
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: false,
    default: null
  },
  // 是否为全局模板
  isTemplate: {
    type: Boolean,
    default: false
  },
  // 来源模板 ID（用于抽卡/悬赏奖励去重，旧数据为空）
  sourceTemplateId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'InventoryItem',
    default: null,
    index: true
  },
  // 物品编号
  itemNo: {
    type: String,
    trim: true,
    index: true
  },
  // 物品名称
  itemName: {
    type: String,
    required: [true, '物品名称是必填项'],
    trim: true
  },
  // 物品代码
  itemCode: {
    type: String,
    trim: true,
    index: true
  },
  // 稀有度 - 支持多种稀有度标准
  rarity: {
    type: String,
    enum: RARITIES,
    default: 'N'
  },
  // 原始稀有度代号（如 SVE 的 BR/GR/SR/LG/UR），展示时优先使用
  originalRarity: {
    type: String,
    trim: true,
    default: ''
  },
  // 游戏类型 - 支持多种卡牌游戏
  gameType: {
    type: [String],
    enum: ADMIN_GAME_TYPES,
    default: []
  },
  // 物品类型 - 默认为卡牌
  itemType: {
    type: String,
    default: 'card'
  },
  // 数量
  quantity: {
    type: Number,
    required: [true, '数量是必填项'],
    min: [0, '数量不能为负数']
  },
  // 价值
  value: {
    type: Number,
    min: [0, '价值不能为负数'],
    default: 0
  },
  // 物品成色（历史数据兼容字段，界面不再展示）
  condition: {
    type: String,
    enum: CARD_CONDITIONS,
    default: 'near_mint'
  },
  // 物品描述
  description: {
    type: String,
    trim: true,
    maxlength: [500, '描述不能超过500个字符']
  },
  // 法力费用（构筑筛选用）
  manaCost: {
    type: Number,
    min: [0, '费用不能为负数'],
    default: 0
  },
  // 关键词（构筑筛选用，旧数据可为空）
  keywords: [{
    type: String,
    trim: true
  }],
  // 标签列表
  tags: [{
    type: String,
    trim: true
  }],
  // 图片列表
  images: [{
    type: String
  }],
  // 获取日期
  acquisitionDate: {
    type: Date,
    default: Date.now
  },
  // 获取价格
  acquisitionPrice: {
    type: Number,
    min: [0, '购买价格不能为负数'],
    default: 0
  },
  // 获取来源
  acquisitionSource: {
    type: String,
    trim: true,
    default: ''
  },
  // 是否收藏
  isFavorite: {
    type: Boolean,
    default: false
  },
  // 是否在愿望单
  isWishlist: {
    type: Boolean,
    default: false
  },
  // 交易历史记录
  tradeHistory: [{
    type: { type: String, enum: ['buy', 'sell', 'trade'] },
    price: Number,
    date: { type: Date, default: Date.now },
    counterparty: String,
    notes: String
  }],
  // 系列名称
  setName: {
    type: String,
    trim: true,
    default: ''
  },
  // 系列编号
  setNumber: {
    type: String,
    trim: true,
    default: ''
  },
  // 语言版本
  language: {
    type: String,
    default: 'english'
  },
  // 是否为闪卡
  foil: {
    type: Boolean,
    default: false
  },
  // 评级信息
  graded: {
    company: { type: String, default: '' },
    grade: { type: String, default: '' },
    certificationNumber: { type: String, default: '' }
  },
  // 存储位置
  storageLocation: {
    type: String,
    trim: true,
    default: ''
  },
  // 所有者
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  },
  // Rune卡牌特有信息
  runeCardInfo: {
    version: {
      type: String,
      enum: ['OGN', 'SFD', 'UNL', 'P', 'VEN', 'RAD', 'OGS', 'ARC', 'FND', 'KDA', 'T1A', 'T1S', 'W26', 'SGN'],
      default: 'OGN'
    },
    cardNumber: {
      type: String,
      trim: true,
      default: ''
    }
  },
  // 卡牌属性
  cardProperty: {
    type: String,
    enum: CARD_PROPERTIES,
    default: null
  },
  // 色组 - 支持红、蓝、黄、绿、紫、橙、无色，除无色外最多两种颜色
  colorIdentity: {
    type: [String],
    enum: ['red', 'blue', 'yellow', 'green', 'purple', 'orange', 'colorless'],
    default: []
  },
  // 影之诗进化对决的职业（龙族/皇家/妖精/巫师/梦魇/主教/中立），其他 IP 留空
  profession: {
    type: String,
    trim: true,
    default: ''
  },
  // 关联店铺
  relatedShop: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Shop',
    default: null
  },
  // 添加者
  addedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  // 是否在商店中
  inShop: {
    type: Boolean,
    default: false
  },
  // 售价
  price: {
    type: Number,
    min: [0, '售价不能为负数'],
    default: 0
  }
});

// 保存前自动更新updatedAt字段
inventoryItemSchema.pre('save', function() {
  this.updatedAt = new Date();
});

// 创建索引优化查询性能
inventoryItemSchema.index({ userId: 1 });
inventoryItemSchema.index({ userId: 1, itemType: 1 });
// 热查询复合索引：GET /api/inventory 默认 userId+gameType+itemType 过滤并按 createdAt 倒序
inventoryItemSchema.index({ userId: 1, gameType: 1, itemType: 1, createdAt: -1 });
// 卡组构筑/导出按用户+系列名筛选、去重
inventoryItemSchema.index({ userId: 1, setName: 1 });
// 全局模板列表：isTemplate + updatedAt 倒序
inventoryItemSchema.index({ isTemplate: 1, updatedAt: -1 });
// 按用户+名称查重（导入、卡牌库聚合前置过滤）
inventoryItemSchema.index({ userId: 1, itemName: 1 });
// 文本索引：显式指定 language_override，避免业务字段 language（如「简中」「日文」）
// 被 MongoDB 当作分词语言解析而报 "language override unsupported"
inventoryItemSchema.index(
  { itemName: 'text', itemNo: 1 },
  { default_language: 'none', language_override: 'textSearchLanguage' }
);

// 导出库存物品模型
module.exports = mongoose.model('InventoryItem', inventoryItemSchema);