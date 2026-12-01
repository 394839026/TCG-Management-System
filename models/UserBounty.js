const mongoose = require('mongoose');

const userBountySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  bountyId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Bounty',
    required: true
  },
  // 进度
  progress: {
    type: Number,
    default: 0,
    min: 0
  },
  // 状态
  status: {
    type: String,
    enum: ['available', 'accepted', 'in-progress', 'submitted', 'completed', 'claimed', 'expired', 'failed', 'rejected', 'cancelled'],
    default: 'available'
  },
  // 买取悬赏的凭证与发布者审核记录
  note: { type: String, default: '' },
  proofImages: [{ type: String }],
  submittedAt: Date,
  reviewedAt: Date,
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewNote: { type: String, default: '' },
  // 时间记录
  acceptedAt: { type: Date },
  completedAt: { type: Date },
  claimedAt: { type: Date },
  expiresAt: { type: Date },
  // 奖励发放记录
  rewardsClaimed: {
    exp: { type: Number, default: 0 },
    points: { type: Number, default: 0 },
    coins: { type: Number, default: 0 },
    customRewards: [{
      type: { type: String },
      itemId: { type: mongoose.Schema.Types.ObjectId },
      name: { type: String },
      quantity: { type: Number }
    }]
  }
}, {
  timestamps: true
});

// 索引
userBountySchema.index({ userId: 1, bountyId: 1 }, { unique: true });
userBountySchema.index({ userId: 1, status: 1 });
userBountySchema.index({ bountyId: 1, status: 1 });
userBountySchema.index({ expiresAt: 1 });

module.exports = mongoose.model('UserBounty', userBountySchema);
