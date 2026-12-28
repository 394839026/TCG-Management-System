const mongoose = require('mongoose')

// 预定接龙记录：提交后为 pending（待领取），超管核销后 fulfilled / rejected
const preorderEntrySchema = new mongoose.Schema({
  campaign: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PreorderCampaign',
    required: true,
    index: true,
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  tierIndex: { type: Number, required: true },
  serialNo: { type: Number, required: true, min: 1 },
  // 预定份数：用于名额扣减与激励倍发；旧记录默认 1 份
  quantity: { type: Number, required: true, min: 1, max: 50, default: 1 },
  // 接龙时锁定单份奖励快照，避免超管后续改档位引发激励争议；实发时按 quantity 倍发
  rewardSnapshot: {
    points: { type: Number, default: 0 },
    coins: { type: Number, default: 0 },
    minLevel: { type: Number, default: 1 },
    tierLabel: { type: String, default: '' },
    deadline: { type: Date, default: null },
  },
  // 特殊预定锁定单份消耗快照，供取消 / 驳回 / 改份数退补使用
  costSnapshot: {
    points: { type: Number, default: 0 },
    coins: { type: Number, default: 0 },
  },
  // 已实际扣除的消耗总额（退款以此为准，避免重复退款）
  paid: {
    points: { type: Number, default: 0 },
    coins: { type: Number, default: 0 },
  },
  refunded: {
    points: { type: Number, default: 0 },
    coins: { type: Number, default: 0 },
  },
  status: {
    type: String,
    enum: ['pending', 'fulfilled', 'rejected', 'cancelled'],
    default: 'pending',
  },
  fulfilledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  fulfilledAt: { type: Date, default: null },
  granted: {
    points: { type: Number, default: 0 },
    coins: { type: Number, default: 0 },
  },
  rejectReason: { type: String, default: '' },
}, { timestamps: true })

// 同一活动同一用户可在不同档位各参与一次
preorderEntrySchema.index({ campaign: 1, user: 1, tierIndex: 1 }, { unique: true })
preorderEntrySchema.index({ campaign: 1, status: 1, serialNo: 1 })
preorderEntrySchema.index({ user: 1, status: 1 })

module.exports = mongoose.model('PreorderEntry', preorderEntrySchema)
