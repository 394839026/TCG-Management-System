const { GAME_TYPES, ALL_CARD_TYPE_PROPERTIES } = require('../utils/constants');
const mongoose = require('mongoose');

const cardTypeSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, '类型名称是必填项'],
    trim: true
  },
  gameType: {
    type: String,
    enum: GAME_TYPES,
    required: [true, '所属游戏是必填项']
  },
  cardProperty: {
    type: String,
    enum: ALL_CARD_TYPE_PROPERTIES,
    // 各游戏类型的对应属性，可为空
    default: null
  },
  description: {
    type: String,
    trim: true,
    maxlength: [500, '描述不能超过500个字符']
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

cardTypeSchema.pre('save', function() {
  this.updatedAt = new Date();
});

// 同一游戏内名称唯一（允许不同游戏使用同名类型）
cardTypeSchema.index({ name: 1, gameType: 1 }, { unique: true });

module.exports = mongoose.model('CardType', cardTypeSchema);