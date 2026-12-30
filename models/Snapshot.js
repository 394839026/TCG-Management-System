const mongoose = require('mongoose');

/**
 * 流沙工作台快照：整个工作台的单一数据快照（与桌面版 SandglassSnapshot 对应）。
 * 每个用户一份（或按 workspaceId 区分多个工作区），用户引用现有 User 模型。
 * 数据本体是 JSON，字段与前端保持一致：
 *   projects / tasks / focusSessions / dailyReviews / dayGrades / notes / dueItems / activity / settings / demoSeed
 */
const snapshotSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    workspaceId: { type: String, default: 'default', index: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    revision: { type: Number, default: 0 },
  },
  { timestamps: true },
);

snapshotSchema.index({ user: 1, workspaceId: 1 }, { unique: true });

module.exports = mongoose.model('Snapshot', snapshotSchema);
