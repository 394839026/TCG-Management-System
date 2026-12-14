const mongoose = require('mongoose');

// 用户模拟抽卡存档：完全替代原 localStorage(sve-gacha-state-v1)
// 存档结构（version/totalDraws/dust/collection/history/achievements 等）整体保存在 state 中，
// 另拆出关键标量便于查询与统计。
const sveGachaSaveSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
    index: true,
  },
  version: {
    type: Number,
    default: 2,
  },
  totalDraws: {
    type: Number,
    default: 0,
    min: 0,
  },
  dust: {
    type: Number,
    default: 0,
    min: 0,
  },
  totalDustEarned: {
    type: Number,
    default: 0,
    min: 0,
  },
  disassembled: {
    type: Number,
    default: 0,
    min: 0,
  },
  soundEnabled: {
    type: Boolean,
    default: true,
  },
  // 完整存档：collection / history / achievements 等
  state: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
}, {
  timestamps: true,
});

module.exports = mongoose.model('SveGachaSave', sveGachaSaveSchema);
