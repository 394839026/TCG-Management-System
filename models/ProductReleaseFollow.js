const mongoose = require('mongoose')

// 玩家对某个产品发售的「关注」（♥），用于列表高亮与发售提醒
const productReleaseFollowSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  release: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ProductRelease',
    required: true,
  },
  // 提醒发送记录：key 为提醒时点（如 '3d' / '0d'），值为发送时间
  remindersSent: {
    type: Map,
    of: Date,
    default: {},
  },
}, {
  timestamps: true,
})

productReleaseFollowSchema.index({ user: 1, release: 1 }, { unique: true })
productReleaseFollowSchema.index({ release: 1 })

module.exports = mongoose.model('ProductReleaseFollow', productReleaseFollowSchema)
