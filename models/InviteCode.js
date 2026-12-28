const mongoose = require('mongoose');

// 注册邀请码：由用户在智库兑换中心兑换获得，一次性用于新用户注册
const inviteCodeSchema = new mongoose.Schema({
  // 邀请码本体，格式 INV-XXXX-XXXX-XXXX，统一大写存储
  code: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    uppercase: true,
    index: true
  },
  storeItem: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PlatformStoreItem'
  },
  backpackItem: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Backpack'
  },
  // 兑换获得该邀请码的用户
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  // 使用该邀请码注册的新用户
  usedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  status: {
    type: String,
    enum: ['unused', 'used', 'expired', 'revoked'],
    default: 'unused',
    index: true
  },
  expiresAt: {
    type: Date,
    default: null
  },
  usedAt: {
    type: Date,
    default: null
  },
  revokedAt: {
    type: Date,
    default: null
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

inviteCodeSchema.pre('save', function() {
  this.updatedAt = new Date();
});

inviteCodeSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('InviteCode', inviteCodeSchema);
