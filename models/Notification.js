const mongoose = require('mongoose')

const notificationSchema = new mongoose.Schema({
  recipient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  type: {
    type: String,
    enum: ['welcome', 'friend_request', 'friend_accepted', 'system', 'trade', 'order_created', 'order_cancelled', 'order_confirmed', 'order_completed', 'group_invite', 'team_invite', 'inventory_view_request', 'inventory_view_accepted', 'inventory_view_rejected', 'level_up', 'check_in', 'task_reward', 'points_change', 'bounty_reward', 'trade_review_received', 'product_release_reminder', 'shop_sign_request', 'shop_sign_accepted', 'shop_sign_rejected', 'shop_sign_terminate_request', 'shop_sign_terminate_cancelled', 'shop_sign_terminate_effective', 'shop_sign_renew_request', 'shop_sign_renew_accepted', 'shop_sign_renew_rejected', 'preorder_reward', 'tournament_reward', 'feedback_reply'],
    default: 'system',
  },
  title: {
    type: String,
    required: true,
  },
  content: {
    type: String,
    required: true,
  },
  isRead: {
    type: Boolean,
    default: false,
  },
  data: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
}, {
  timestamps: true,
})

notificationSchema.index({ recipient: 1, isRead: 1 })
notificationSchema.index({ recipient: 1, createdAt: -1 })

module.exports = mongoose.model('Notification', notificationSchema)
