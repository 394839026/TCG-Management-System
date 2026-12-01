const mongoose = require('mongoose');

const bountySchema = new mongoose.Schema({
  // task=旧的任务进度型；buyout=现实单卡买取型；batch=多卡多份额批量买取型
  type: {
    type: String,
    enum: ['task', 'buyout', 'batch'],
    default: 'task'
  },
  // 买取目标（现实单卡，batch 类型取列表首卡用于预览）
  buyout: {
    cardName: String,
    cardNo: String,
    gameType: String,
    condition: String,
    quantity: { type: Number, default: 1, min: 1 },
    note: String
  },
  // 批量买取条目：多种卡 / 每种多份，每份独立接取与确认
  items: [{
    cardName: String,
    cardNo: String,
    gameType: String,
    condition: String,
    note: String,
    quantity: { type: Number, default: 1, min: 1 },
    unitReward: { type: Number, default: 0, min: 0 }
  }],
  // 发布时从发布者账号扣除并托管的赏金
  escrow: {
    currency: { type: String, enum: ['points', 'coins'], default: 'coins' },
    amount: { type: Number, default: 0, min: 0 },
    deductedAt: Date,
    paidAmount: { type: Number, default: 0, min: 0 },
    refundedAmount: { type: Number, default: 0, min: 0 },
    refundedAt: Date
  },
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200
  },
  description: {
    type: String,
    default: ''
  },
  category: {
    type: String,
    enum: ['inventory', 'trade', 'deck', 'social', 'achievement', 'other'],
    default: 'other'
  },
  difficulty: {
    type: String,
    enum: ['easy', 'medium', 'hard', 'expert'],
    default: 'medium'
  },
  // 接取限制条件
  eligibility: {
    minLevel: { type: Number, default: 0 },
    maxLevel: { type: Number, default: 999 },
    requiredRoles: [{ type: String, enum: ['user', 'admin', 'superadmin'] }],
    requiredTeams: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Team' }],
    excludeUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    maxParticipants: { type: Number, default: 0 }, // 0表示无限制
    onePerUser: { type: Boolean, default: false }
  },
  // 任务目标
  target: {
    action: { type: String, required: true },
    value: { type: Number, required: true, default: 1 },
    inventoryItemId: { type: mongoose.Schema.Types.ObjectId, ref: 'InventoryItem' },
    cardType: { type: String },
    gameType: { type: String }
  },
  // 奖励配置
  rewards: {
    exp: { type: Number, default: 0 },
    points: { type: Number, default: 0 },
    coins: { type: Number, default: 0 },
    customRewards: [{
      type: { type: String, enum: ['item', 'badge', 'title', 'other'] },
      itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'InventoryItem' },
      name: { type: String },
      description: { type: String },
      quantity: { type: Number, default: 1 }
    }]
  },
  // 时间限制
  validFrom: { type: Date, default: Date.now },
  validUntil: { type: Date },
  timeLimit: { type: Number }, // 小时，接取后限制完成时间
  // 状态管理
  isActive: { type: Boolean, default: true },
  isFeatured: { type: Boolean, default: false },
  sortOrder: { type: Number, default: 0 },
  // 统计
  totalParticipants: { type: Number, default: 0 },
  totalCompleted: { type: Number, default: 0 },
  // 创建者
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, {
  timestamps: true
});

// 索引
bountySchema.index({ isActive: 1, validFrom: 1, validUntil: 1 });
bountySchema.index({ category: 1, difficulty: 1 });
bountySchema.index({ isFeatured: 1, sortOrder: 1 });

module.exports = mongoose.model('Bounty', bountySchema);
