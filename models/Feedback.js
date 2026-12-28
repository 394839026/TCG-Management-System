const mongoose = require('mongoose')

/**
 * 用户反馈：举报 / Bug / 建议 / 其他。
 * 举报可附带被举报对象类型与标识；Bug 可附带发生页面路径；管理员处理后可回复并通知提交人。
 */
const feedbackSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  category: {
    type: String,
    enum: ['report', 'bug', 'suggestion', 'other'],
    required: true,
  },
  title: {
    type: String,
    required: true,
    trim: true,
    maxlength: 100,
  },
  content: {
    type: String,
    required: true,
    trim: true,
    maxlength: 2000,
  },
  // 举报专用：被举报对象
  targetType: {
    type: String,
    enum: ['user', 'shop', 'team', 'listing', 'order', 'message', 'other'],
    default: undefined,
  },
  targetId: {
    type: String,
    trim: true,
    maxlength: 100,
    default: '',
  },
  targetName: {
    type: String,
    trim: true,
    maxlength: 100,
    default: '',
  },
  // Bug / 建议专用：发生页面或相关链接
  pageUrl: {
    type: String,
    trim: true,
    maxlength: 300,
    default: '',
  },
  contact: {
    type: String,
    trim: true,
    maxlength: 100,
    default: '',
  },
  status: {
    type: String,
    enum: ['pending', 'processing', 'resolved', 'rejected'],
    default: 'pending',
  },
  adminReply: {
    type: String,
    trim: true,
    maxlength: 1000,
    default: '',
  },
  handledBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  handledAt: {
    type: Date,
    default: null,
  },
}, {
  timestamps: true,
})

feedbackSchema.index({ createdAt: -1 })
feedbackSchema.index({ category: 1, status: 1, createdAt: -1 })
feedbackSchema.index({ user: 1, createdAt: -1 })

module.exports = mongoose.model('Feedback', feedbackSchema)
