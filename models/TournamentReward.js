const mongoose = require('mongoose')

// 赛事激励发放记录（每获奖玩家一条，即时到账）
const tournamentRewardSchema = new mongoose.Schema({
  tournament: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tournament',
    required: true,
    index: true,
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  // 一键发放批次号，用于防重复提交
  batchId: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80,
    index: true,
  },
  // 批次 + 用户 的幂等键
  dedupeKey: {
    type: String,
    required: true,
    unique: true,
  },
  // 名次 / 奖项档位（冠军、亚军、参与奖等）
  tierLabel: {
    type: String,
    default: '',
    trim: true,
    maxlength: 40,
  },
  rank: {
    type: Number,
    default: null,
    min: 1,
  },
  points: {
    type: Number,
    default: 0,
    min: 0,
  },
  coins: {
    type: Number,
    default: 0,
    min: 0,
  },
  exp: {
    type: Number,
    default: 0,
    min: 0,
  },
  // 其他奖励（道具 / 卡包 / 称号 / 实物等文案记录；含人数达标解锁的额外文案）
  otherReward: {
    type: String,
    default: '',
    maxlength: 600,
  },
  // 本次发放时已解锁的人数达标档位与累进加成明细（points/coins/exp 为含加成后的实发总额）
  milestoneLabels: {
    type: [String],
    default: [],
  },
  milestoneBonus: {
    points: { type: Number, default: 0, min: 0 },
    coins: { type: Number, default: 0, min: 0 },
    exp: { type: Number, default: 0, min: 0 },
    otherReward: { type: String, default: '', maxlength: 600 },
  },
  note: {
    type: String,
    default: '',
    maxlength: 300,
  },
  grantedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  grantedAt: {
    type: Date,
    default: Date.now,
  },
}, {
  timestamps: true,
})

tournamentRewardSchema.index({ user: 1, grantedAt: -1 })
tournamentRewardSchema.index({ tournament: 1, grantedAt: -1 })

module.exports = mongoose.model('TournamentReward', tournamentRewardSchema)
