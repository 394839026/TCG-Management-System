const mongoose = require('mongoose');

/** 工作台团队的站内定向邀请（邮箱 / 用户名 / UID / 用户 ID） */
const workspaceInviteSchema = new mongoose.Schema(
  {
    team: { type: mongoose.Schema.Types.ObjectId, ref: 'WorkspaceTeam', required: true, index: true },
    invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    invitedUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    message: { type: String, default: '', maxlength: [200, '邀请留言不能超过 200 个字符'] },
    role: { type: String, enum: ['admin', 'editor', 'viewer'], default: 'editor' },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', 'cancelled'],
      default: 'pending',
    },
    respondedAt: Date,
  },
  { timestamps: true },
);

workspaceInviteSchema.index({ team: 1, invitedUser: 1, status: 1 });

module.exports = mongoose.model('WorkspaceInvite', workspaceInviteSchema);
