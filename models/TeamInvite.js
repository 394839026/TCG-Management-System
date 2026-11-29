const { INVITE_STATES } = require('../utils/constants');
const mongoose = require('mongoose')

const teamInviteSchema = new mongoose.Schema({
  team: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Team',
    required: true,
    index: true,
  },
  invitedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  invitedUser: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  status: {
    type: String,
    enum: INVITE_STATES,
    default: 'pending',
    index: true,
  },
  message: {
    type: String,
    maxlength: 200,
  },
  expiresAt: {
    type: Date,
    default: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7天后过期
  }
}, {
  timestamps: true,
})

// 非唯一索引：被拒绝/过期的邀请不应阻止重新邀请（业务层检查 pending 状态）
teamInviteSchema.index({ team: 1, invitedUser: 1, status: 1 })

module.exports = mongoose.model('TeamInvite', teamInviteSchema)
