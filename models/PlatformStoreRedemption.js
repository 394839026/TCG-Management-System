const { CURRENCY_TYPES } = require('../utils/constants');
const mongoose = require('mongoose');

const platformStoreRedemptionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: function() {
      return !this.teamId;
    }
  },
  teamId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Team',
    required: function() {
      return !this.userId;
    }
  },
  storeItem: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PlatformStoreItem',
    required: true
  },
  itemName: {
    type: String,
    required: true
  },
  currencyType: {
    type: String,
    enum: CURRENCY_TYPES,
    default: 'points'
  },
  price: {
    type: Number,
    required: true,
    min: 0
  },
  quantity: {
    type: Number,
    default: 1,
    min: 1
  },
  status: {
    type: String,
    enum: ['pending', 'completed', 'failed', 'refunded'],
    default: 'completed'
  },
  // 如果是库存物品，保存发放记录
  userInventoryItem: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'UserInventory'
  },
  // 备注
  notes: {
    type: String,
    default: ''
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// 索引：兑换记录按用户/战队列表 + 限购次数校验
// server.js 的 ensureIndexes 会按相同 key 检测并跳过，不会重复创建 {userId, storeItem}
// 独立的 {createdAt:-1} 仍由 server.js 补齐，此处不重复声明
platformStoreRedemptionSchema.index({ userId: 1, createdAt: -1 });
platformStoreRedemptionSchema.index({ teamId: 1, createdAt: -1 });
platformStoreRedemptionSchema.index({ userId: 1, storeItem: 1 });
platformStoreRedemptionSchema.index({ teamId: 1, storeItem: 1 });

module.exports = mongoose.model('PlatformStoreRedemption', platformStoreRedemptionSchema);
