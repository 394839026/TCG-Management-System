const mongoose = require('mongoose')

const teamJoinRequestSchema = new mongoose.Schema({
  team: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Team',
    required: true,
    index: true,
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending',
    index: true,
  },
  message: {
    type: String,
    maxlength: 200,
  },
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  reviewedAt: {
    type: Date,
  },
}, {
  timestamps: true,
})

// 非唯一索引：被拒绝的申请不应阻止重新申请（业务层检查 pending 状态）
teamJoinRequestSchema.index({ team: 1, user: 1, status: 1 })

module.exports = mongoose.model('TeamJoinRequest', teamJoinRequestSchema)
