const mongoose = require('mongoose')

// 人数达标解锁的分级激励档位（按达标人数升序，达到门槛即累进叠加）
const milestoneTierSchema = new mongoose.Schema({
  minParticipants: {
    type: Number,
    required: true,
    min: 1,
    max: 10000,
  },
  label: {
    type: String,
    required: true,
    trim: true,
    maxlength: 40,
  },
  description: {
    type: String,
    default: '',
    trim: true,
    maxlength: 300,
  },
  points: {
    type: Number,
    default: 0,
    min: 0,
    max: 100000,
  },
  coins: {
    type: Number,
    default: 0,
    min: 0,
    max: 100000,
  },
  exp: {
    type: Number,
    default: 0,
    min: 0,
    max: 100000,
  },
  otherReward: {
    type: String,
    default: '',
    trim: true,
    maxlength: 300,
  },
}, { _id: false })

const tournamentSchema = new mongoose.Schema({
  // 赛事名称
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100,
  },
  // 赛事项目（如 宝可梦 / 影之诗 / 数码宝贝）
  game: {
    type: String,
    default: '',
    trim: true,
    maxlength: 40,
  },
  description: {
    type: String,
    default: '',
    maxlength: 1000,
  },
  eventDate: {
    type: Date,
    default: null,
  },
  // 报名截止时间（为空时跟随 eventDate；eventDate 也为空则不限制）
  registrationDeadline: {
    type: Date,
    default: null,
  },
  // 报名名额上限（0 = 不限）
  capacity: {
    type: Number,
    default: 0,
    min: 0,
  },
  // 报名最低等级
  minLevel: {
    type: Number,
    default: 1,
    min: 1,
    max: 100,
  },
  status: {
    type: String,
    enum: ['active', 'closed'],
    default: 'active',
  },
  // 人数达标解锁奖励分级；空数组表示未启用
  milestoneTiers: {
    type: [milestoneTierSchema],
    default: [],
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
}, {
  timestamps: true,
})

tournamentSchema.index({ createdAt: -1 })

module.exports = mongoose.model('Tournament', tournamentSchema)
