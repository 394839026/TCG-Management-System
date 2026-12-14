// 交易评价模型 - 线下实体卡交易完成后，买卖双方互评
// 平台不碰钱货，只记录成交事实与双方评价，形成信用账本
const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema({
  // 关联的交易挂单
  listing: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'TradeListing',
    required: true,
    index: true
  },
  // 评价者
  from: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  // 被评价者
  to: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  // 评价方向：决定展示哪些分项维度
  role: {
    type: String,
    enum: ['buyer_to_seller', 'seller_to_buyer'],
    required: true
  },
  // 综合星级 1-5
  rating: {
    type: Number,
    required: true,
    min: 1,
    max: 5
  },
  // 分项评分（选填）
  aspects: {
    descriptionMatch: { type: Number, min: 1, max: 5, default: null },  // 描述相符
    shippingSpeed: { type: Number, min: 1, max: 5, default: null },     // 发货速度
    communication: { type: Number, min: 1, max: 5, default: null },     // 沟通态度
    paymentPromptness: { type: Number, min: 1, max: 5, default: null }  // 付款爽快
  },
  comment: {
    type: String,
    trim: true,
    maxlength: 500,
    default: ''
  },
  // 管理员隐藏（留痕，不物理删除）
  hidden: {
    type: Boolean,
    default: false
  },
  hiddenReason: {
    type: String,
    default: ''
  }
}, { timestamps: true });

// 关键：一个用户对一个挂单只能评价一次（防重复）
reviewSchema.index({ listing: 1, from: 1 }, { unique: true });
// 按被评价者 + 时间查询公开评价
reviewSchema.index({ to: 1, hidden: 1, createdAt: -1 });

module.exports = mongoose.model('Review', reviewSchema);
