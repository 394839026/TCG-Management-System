const mongoose = require('mongoose');

/**
 * 团队共享工作区快照：结构与个人 Snapshot 一致，
 * 由团队角色控制读写（owner/admin/editor 可写，viewer 只读）。
 */
const teamWorkspaceSnapshotSchema = new mongoose.Schema(
  {
    team: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'WorkspaceTeam',
      required: true,
      unique: true,
      index: true,
    },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    revision: { type: Number, default: 0 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

module.exports = mongoose.model('TeamWorkspaceSnapshot', teamWorkspaceSnapshotSchema);
