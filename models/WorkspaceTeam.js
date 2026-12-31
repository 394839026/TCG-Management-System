const mongoose = require('mongoose');

/**
 * 沉星工作台协作团队（与 TCG 业务「战队」Team 完全独立）。
 * 一个团队拥有一份成员共享的工作区快照，成员凭角色读写项目、任务、笔记等数据。
 */
const workspaceTeamSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, '团队名称是必填项'],
      trim: true,
      minlength: [2, '团队名称至少 2 个字符'],
      maxlength: [40, '团队名称不能超过 40 个字符'],
    },
    description: {
      type: String,
      default: '',
      maxlength: [300, '团队简介不能超过 300 个字符'],
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    /** 邀请码 / 邀请链接凭据，重置后旧链接立即失效 */
    inviteCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      match: /^[A-Z0-9]{8}$/,
    },
    members: [
      {
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        role: {
          type: String,
          enum: ['owner', 'admin', 'editor', 'viewer'],
          default: 'editor',
        },
        joinedAt: { type: Date, default: Date.now },
        invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      },
    ],
    settings: {
      allowCodeJoin: { type: Boolean, default: true },
      maxMembers: { type: Number, default: 50, min: 2, max: 200 },
    },
  },
  { timestamps: true },
);

workspaceTeamSchema.index({ 'members.user': 1 });

module.exports = mongoose.model('WorkspaceTeam', workspaceTeamSchema);
