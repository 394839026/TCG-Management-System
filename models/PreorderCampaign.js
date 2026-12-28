const mongoose = require('mongoose')

// 预定接龙档位：按截止时间升序，越早的档位通常越早截止
const tierSchema = new mongoose.Schema({
  label: { type: String, required: true, trim: true, maxlength: 60 },
  deadline: { type: Date, required: true },
  capacity: { type: Number, default: 0, min: 0 }, // 0 表示不限名额
  minLevel: { type: Number, default: 1, min: 1 },
  rewardPoints: { type: Number, default: 0, min: 0 },
  rewardCoins: { type: Number, default: 0, min: 0 },
  // 特殊预定：每份需消耗的积分 / 星币，以及每人本档限购份数（0 不限）
  costPoints: { type: Number, default: 0, min: 0 },
  costCoins: { type: Number, default: 0, min: 0 },
  maxPerUser: { type: Number, default: 0, min: 0 },
  note: { type: String, default: '', trim: true, maxlength: 300 },
}, { _id: false })

// 特殊预定活动级规则
const specialRulesSchema = new mongoose.Schema({
  maxTotalPerUser: { type: Number, default: 0, min: 0 }, // 每人本活动累计限购份数，0 不限
  allowCancel: { type: Boolean, default: true }, // 是否允许取消并退还已扣消耗
}, { _id: false })

// 新品预定接龙活动：超管发布，配置多个截止时间档位（条件 + 激励 / 消耗）
const preorderCampaignSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 150 },
  productName: { type: String, required: true, trim: true, maxlength: 200 },
  type: {
    type: String,
    enum: ['normal', 'special'],
    default: 'normal', // 旧数据默认普通预定
  },
  specialRules: { type: specialRulesSchema, default: () => ({}) },
  gameType: { type: String, trim: true, default: '' },
  description: { type: String, default: '' },
  imageUrl: { type: String, trim: true, default: '' },
  releaseDate: { type: Date, default: null },
  linkedRelease: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductRelease', default: null },
  tiers: {
    type: [tierSchema],
    validate: {
      validator: v => Array.isArray(v) && v.length > 0 && v.length <= 10,
      message: '请配置 1～10 个预定档位',
    },
  },
  status: {
    type: String,
    enum: ['draft', 'active', 'closed', 'cancelled'],
    default: 'active',
  },
  serialCounter: { type: Number, default: 0, min: 0 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true })

preorderCampaignSchema.index({ status: 1, createdAt: -1 })
preorderCampaignSchema.index({ createdBy: 1 })

/**
 * 按服务器时间命中当前生效档位：取 deadline > now 的最早一档。
 * 所有档位均已过期则返回 null。
 */
preorderCampaignSchema.methods.currentTier = function (now = new Date()) {
  const sorted = [...(this.tiers || [])].sort((a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime())
  for (let i = 0; i < sorted.length; i++) {
    if (new Date(sorted[i].deadline).getTime() > now.getTime()) {
      return { tier: sorted[i], index: i }
    }
  }
  return null
}

module.exports = mongoose.model('PreorderCampaign', preorderCampaignSchema)
