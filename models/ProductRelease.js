const mongoose = require('mongoose')

// 产品发售日历：官方卡包/礼盒等发售信息，管理员统一维护，全站玩家可查看与关注
const productReleaseSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    maxlength: 200,
  },
  releaseDate: {
    type: Date,
    required: true,
    index: true,
  },
  type: {
    type: String,
    enum: ['booster', 'box', 'starter', 'collab', 'promo', 'other'],
    default: 'booster',
  },
  series: {
    type: String,
    trim: true,
    default: '',
  },
  imageUrl: {
    type: String,
    trim: true,
    default: '',
  },
  description: {
    type: String,
    default: '',
  },
  purchaseUrl: {
    type: String,
    trim: true,
    default: '',
  },
  tags: [{
    type: String,
    trim: true,
  }],
  status: {
    type: String,
    enum: ['planned', 'released', 'cancelled'],
    default: 'planned',
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
}, {
  timestamps: true,
})

// 按日期查日历；按状态+日期查即将发售；类型筛选
productReleaseSchema.index({ status: 1, releaseDate: 1 })
productReleaseSchema.index({ type: 1, releaseDate: 1 })

module.exports = mongoose.model('ProductRelease', productReleaseSchema)
