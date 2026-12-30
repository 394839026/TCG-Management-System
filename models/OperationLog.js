/**
 * 用户操作日志（审计日志）
 * 只追加不修改：由 middleware/operationLog.js 在响应完成后自动写入，
 * 记录谁在什么时候对哪个模块执行了什么操作、结果如何、来源 IP 与脱敏后的请求摘要。
 */
const mongoose = require('mongoose');

const operationLogSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true,
  },
  username: {
    type: String,
    default: '',
    maxlength: 100,
  },
  userRole: {
    type: String,
    default: '',
    maxlength: 40,
  },
  method: {
    type: String,
    required: true,
    enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  },
  path: {
    type: String,
    required: true,
    maxlength: 300,
  },
  module: {
    type: String,
    required: true,
    maxlength: 60,
    index: true,
  },
  action: {
    type: String,
    required: true,
    maxlength: 120,
  },
  category: {
    type: String,
    enum: ['auth', 'write', 'admin', 'security'],
    default: 'write',
    index: true,
  },
  statusCode: {
    type: Number,
    required: true,
  },
  success: {
    type: Boolean,
    default: true,
    index: true,
  },
  durationMs: {
    type: Number,
    default: 0,
    min: 0,
  },
  ip: {
    type: String,
    default: '',
    maxlength: 80,
  },
  userAgent: {
    type: String,
    default: '',
    maxlength: 300,
  },
  requestSummary: {
    type: mongoose.Schema.Types.Mixed,
    default: null,
  },
  errorMessage: {
    type: String,
    default: '',
    maxlength: 300,
  },
}, {
  timestamps: { createdAt: true, updatedAt: false },
  collection: 'operationlogs',
});

operationLogSchema.index({ createdAt: -1 });
operationLogSchema.index({ user: 1, createdAt: -1 });
operationLogSchema.index({ module: 1, createdAt: -1 });
operationLogSchema.index({ success: 1, createdAt: -1 });
operationLogSchema.index({ path: 1, createdAt: -1 });

module.exports = mongoose.model('OperationLog', operationLogSchema);
