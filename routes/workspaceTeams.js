const express = require('express');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { protect } = require('../middleware/auth');
const { escapeRegex } = require('../utils/regex');
const WorkspaceTeam = require('../models/WorkspaceTeam');
const WorkspaceInvite = require('../models/WorkspaceInvite');
const Notification = require('../models/Notification');
const User = require('../models/User');

const router = express.Router();
router.use(protect);

const ROLES = ['owner', 'admin', 'editor', 'viewer'];
const ASSIGNABLE_ROLES = ['admin', 'editor', 'viewer'];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateInviteCode() {
  const bytes = crypto.randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i++) code += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  return code;
}

async function uniqueCode() {
  for (let i = 0; i < 10; i++) {
    const code = generateInviteCode();
    if (!(await WorkspaceTeam.exists({ inviteCode: code }))) return code;
  }
  throw new Error('生成邀请码失败，请重试');
}

function uidOf(value) {
  return value && value._id ? String(value._id) : String(value || '');
}

function memberOf(team, userId) {
  return team.members.find((m) => uidOf(m.user) === String(userId));
}

function canManage(team, userId) {
  const m = memberOf(team, userId);
  return !!m && (m.role === 'owner' || m.role === 'admin');
}

function canWrite(team, userId) {
  const m = memberOf(team, userId);
  return !!m && m.role !== 'viewer';
}

function publicUser(u) {
  if (!u) return null;
  return { id: String(u._id || u.id), username: u.username || '', email: u.email || '', avatar: u.avatar || '' };
}

function serializeTeam(team, userId) {
  const me = memberOf(team, userId);
  return {
    id: String(team._id),
    name: team.name,
    description: team.description || '',
    owner: publicUser(team.owner),
    inviteCode: team.inviteCode,
    settings: team.settings,
    createdAt: team.createdAt,
    updatedAt: team.updatedAt,
    memberCount: team.members.length,
    myRole: me ? me.role : null,
    members: team.members.map((m) => ({
      user: publicUser(m.user),
      role: m.role,
      joinedAt: m.joinedAt,
    })),
  };
}

async function notify(recipient, title, content, relatedId) {
  if (!recipient || String(recipient) === String(relatedId)) return;
  try {
    await Notification.create({
      recipient,
      type: 'system',
      title,
      content,
      relatedId,
    });
  } catch (err) {
    console.error('团队通知写入失败:', err);
  }
}

async function findUserByIdentifier(raw) {
  const identifier = String(raw || '').trim();
  if (!identifier) return null;
  if (identifier.includes('@')) return User.findOne({ email: identifier.toLowerCase() });
  if (/^TCG\d+$/i.test(identifier)) return User.findOne({ uid: identifier.toUpperCase() });
  if (/^[0-9a-fA-F]{24}$/.test(identifier)) return User.findById(identifier);
  return User.findOne({ username: { $regex: `^${escapeRegex(identifier)}$`, $options: 'i' } });
}

/** GET /api/workspace-teams/users/search?q= 站内用户搜索（用于一键邀请） */
router.get('/users/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ users: [] });
    const rx = escapeRegex(q);
    const users = await User.find({
      $or: [
        { username: { $regex: rx, $options: 'i' } },
        { email: { $regex: rx, $options: 'i' } },
        { uid: { $regex: rx, $options: 'i' } },
      ],
    })
      .select('_id username email avatar uid')
      .limit(20)
      .sort({ username: 1 })
      .lean();
    res.json({ users: users.map(publicUser) });
  } catch (err) {
    next(err);
  }
});

/** GET /api/workspace-teams/my 我加入的团队 */
router.get('/my', async (req, res, next) => {
  try {
    const teams = await WorkspaceTeam.find({ 'members.user': req.user._id })
      .sort({ updatedAt: -1 })
      .lean();
    res.json({ teams: teams.map((t) => serializeTeam(t, req.user._id)) });
  } catch (err) {
    next(err);
  }
});

/** GET /api/workspace-teams/invites 我收到的待处理邀请 */
router.get('/invites', async (req, res, next) => {
  try {
    const invites = await WorkspaceInvite.find({
      invitedUser: req.user._id,
      status: 'pending',
    })
      .populate('team', 'name description owner inviteCode')
      .populate('invitedBy', 'username email avatar')
      .sort({ createdAt: -1 })
      .lean();
    res.json({
      invites: invites.map((i) => ({
        id: String(i._id),
        teamId: i.team ? String(i.team._id) : String(i.team || ''),
        team: i.team ? { id: String(i.team._id), name: i.team.name, description: i.team.description || '' } : null,
        invitedBy: publicUser(i.invitedBy),
        message: i.message || '',
        role: i.role,
        createdAt: i.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

/** POST /api/workspace-teams 创建团队 */
router.post('/', async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    if (name.length < 2 || name.length > 40) {
      return res.status(400).json({ error: '团队名称需要 2-40 个字符' });
    }
    if (description.length > 300) {
      return res.status(400).json({ error: '团队简介不能超过 300 个字符' });
    }
    const team = await WorkspaceTeam.create({
      name,
      description,
      owner: req.user._id,
      inviteCode: await uniqueCode(),
      members: [{ user: req.user._id, role: 'owner', joinedAt: new Date() }],
    });
    await team.populate('owner', 'username email avatar');
    await team.populate('members.user', 'username email avatar');
    res.status(201).json({ team: serializeTeam(team, req.user._id) });
  } catch (err) {
    next(err);
  }
});

/** POST /api/workspace-teams/join-by-code 凭邀请码 / 邀请链接加入 */
router.post('/join-by-code', async (req, res, next) => {
  try {
    const code = String(req.body?.code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{8}$/.test(code)) {
      return res.status(400).json({ error: '邀请码格式不正确' });
    }
    const team = await WorkspaceTeam.findOne({ inviteCode: code });
    if (!team) return res.status(404).json({ error: '邀请码无效或已重置' });
    if (team.settings.allowCodeJoin === false) {
      return res.status(403).json({ error: '该团队已关闭邀请码加入，请联系管理员定向邀请' });
    }
    if (memberOf(team, req.user._id)) {
      return res.json({ team: serializeTeam(team, req.user._id), alreadyMember: true });
    }
    if (team.members.length >= (team.settings.maxMembers || 50)) {
      return res.status(400).json({ error: '团队人数已达上限' });
    }
    team.members.push({ user: req.user._id, role: 'editor', joinedAt: new Date(), invitedBy: team.owner });
    await team.save();
    await notify(team.owner, '新成员加入团队', `${req.user.username || req.user.email} 通过邀请码加入了「${team.name}」`, team._id);
    await team.populate('owner', 'username email avatar');
    await team.populate('members.user', 'username email avatar');
    res.json({ team: serializeTeam(team, req.user._id), alreadyMember: false });
  } catch (err) {
    next(err);
  }
});

/** GET /api/workspace-teams/:id 团队详情（仅成员） */
router.get('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: '团队标识不合法' });
    const team = await WorkspaceTeam.findById(req.params.id)
      .populate('owner', 'username email avatar')
      .populate('members.user', 'username email avatar');
    if (!team) return res.status(404).json({ error: '团队不存在' });
    if (!memberOf(team, req.user._id)) return res.status(403).json({ error: '只有团队成员可以查看团队信息' });
    res.json({ team: serializeTeam(team, req.user._id) });
  } catch (err) {
    next(err);
  }
});

/** PUT /api/workspace-teams/:id 更新团队信息（owner/admin） */
router.put('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: '团队标识不合法' });
    const team = await WorkspaceTeam.findById(req.params.id);
    if (!team) return res.status(404).json({ error: '团队不存在' });
    if (!canManage(team, req.user._id)) return res.status(403).json({ error: '只有团队所有者或管理员可以修改设置' });
    if (req.body?.name !== undefined) {
      const name = String(req.body.name).trim();
      if (name.length < 2 || name.length > 40) return res.status(400).json({ error: '团队名称需要 2-40 个字符' });
      team.name = name;
    }
    if (req.body?.description !== undefined) {
      const description = String(req.body.description).trim();
      if (description.length > 300) return res.status(400).json({ error: '团队简介不能超过 300 个字符' });
      team.description = description;
    }
    if (req.body?.settings?.allowCodeJoin !== undefined) {
      team.settings.allowCodeJoin = !!req.body.settings.allowCodeJoin;
    }
    await team.save();
    await team.populate('owner', 'username email avatar');
    await team.populate('members.user', 'username email avatar');
    res.json({ team: serializeTeam(team, req.user._id) });
  } catch (err) {
    next(err);
  }
});

/** DELETE /api/workspace-teams/:id 解散团队（仅 owner） */
router.delete('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: '团队标识不合法' });
    const team = await WorkspaceTeam.findById(req.params.id);
    if (!team) return res.status(404).json({ error: '团队不存在' });
    if (String(team.owner) !== String(req.user._id)) return res.status(403).json({ error: '只有团队所有者可以解散团队' });
    const TeamWorkspaceSnapshot = require('../models/TeamWorkspaceSnapshot');
    await Promise.all([
      WorkspaceInvite.deleteMany({ team: team._id }),
      TeamWorkspaceSnapshot.deleteOne({ team: team._id }),
      team.deleteOne(),
    ]);
    res.json({ success: true, message: '团队已解散' });
  } catch (err) {
    next(err);
  }
});

/** GET /api/workspace-teams/:id/invites 团队发出的邀请（owner/admin） */
router.get('/:id/invites', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: '团队标识不合法' });
    const team = await WorkspaceTeam.findById(req.params.id);
    if (!team) return res.status(404).json({ error: '团队不存在' });
    if (!canManage(team, req.user._id)) return res.status(403).json({ error: '只有团队所有者或管理员可以查看邀请记录' });
    const invites = await WorkspaceInvite.find({ team: team._id })
      .populate('invitedUser', 'username email avatar')
      .populate('invitedBy', 'username email avatar')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ invites: invites.map((i) => ({
      id: String(i._id),
      invitedUser: publicUser(i.invitedUser),
      invitedBy: publicUser(i.invitedBy),
      message: i.message || '',
      role: i.role,
      status: i.status,
      createdAt: i.createdAt,
      respondedAt: i.respondedAt,
    })) });
  } catch (err) {
    next(err);
  }
});

/** POST /api/workspace-teams/:id/invites 定向邀请（邮箱/用户名/UID 或 userIds 批量） */
router.post('/:id/invites', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: '团队标识不合法' });
    const team = await WorkspaceTeam.findById(req.params.id);
    if (!team) return res.status(404).json({ error: '团队不存在' });
    if (!canManage(team, req.user._id)) return res.status(403).json({ error: '只有团队所有者或管理员可以邀请成员' });

    const message = String(req.body?.message || '').trim().slice(0, 200);
    const requestedRole = ASSIGNABLE_ROLES.includes(req.body?.role)
      ? req.body.role
      : 'editor';
    if (requestedRole === 'admin' && String(team.owner) !== String(req.user._id)) {
      return res.status(403).json({ error: '只有团队所有者可以授予管理员角色' });
    }

    const identifiers = Array.isArray(req.body?.userIds)
      ? req.body.userIds
      : [req.body?.identifier || req.body?.userId];
    if (!identifiers.length || identifiers.length > 20) {
      return res.status(400).json({ error: '请提供 1-20 个被邀请用户' });
    }

    const results = [];
    for (const raw of identifiers) {
      const target = /^[0-9a-fA-F]{24}$/.test(String(raw)) && mongoose.isValidObjectId(String(raw))
        ? (await User.findById(String(raw))) || (await findUserByIdentifier(raw))
        : await findUserByIdentifier(raw);
      if (!target) {
        results.push({ identifier: String(raw), ok: false, error: '未找到该用户' });
        continue;
      }
      if (memberOf(team, target._id)) {
        results.push({ identifier: String(raw), ok: false, error: '该用户已是团队成员' });
        continue;
      }
      const existing = await WorkspaceInvite.findOne({
        team: team._id,
        invitedUser: target._id,
        status: 'pending',
      });
      if (existing) {
        results.push({ identifier: String(raw), ok: false, error: '已存在待处理的邀请' });
        continue;
      }
      if (team.members.length >= (team.settings.maxMembers || 50)) {
        results.push({ identifier: String(raw), ok: false, error: '团队人数已达上限' });
        break;
      }
      const invite = await WorkspaceInvite.create({
        team: team._id,
        invitedBy: req.user._id,
        invitedUser: target._id,
        message,
        role: requestedRole,
      });
      await notify(
        target._id,
        '工作台团队邀请',
        `${req.user.username || req.user.email} 邀请你加入团队「${team.name}」`,
        team._id,
      );
      results.push({ identifier: String(raw), ok: true, inviteId: String(invite._id), user: publicUser(target) });
    }
    res.status(201).json({ results });
  } catch (err) {
    next(err);
  }
});

/** DELETE /api/workspace-teams/:id/invites/:inviteId 撤回邀请 */
router.delete('/:id/invites/:inviteId', async (req, res, next) => {
  try {
    const team = await WorkspaceTeam.findById(req.params.id);
    if (!team) return res.status(404).json({ error: '团队不存在' });
    if (!canManage(team, req.user._id)) return res.status(403).json({ error: '没有权限撤回邀请' });
    const invite = await WorkspaceInvite.findOne({ _id: req.params.inviteId, team: team._id });
    if (!invite) return res.status(404).json({ error: '邀请不存在' });
    if (invite.status !== 'pending') return res.status(400).json({ error: '该邀请已处理' });
    invite.status = 'cancelled';
    invite.respondedAt = new Date();
    await invite.save();
    res.json({ success: true, message: '邀请已撤回' });
  } catch (err) {
    next(err);
  }
});

/** POST /api/workspace-teams/:id/invites/:inviteId/accept 接受邀请 */
router.post('/:id/invites/:inviteId/accept', async (req, res, next) => {
  try {
    const team = await WorkspaceTeam.findById(req.params.id);
    if (!team) return res.status(404).json({ error: '团队不存在' });
    const invite = await WorkspaceInvite.findOne({
      _id: req.params.inviteId,
      team: team._id,
      invitedUser: req.user._id,
    });
    if (!invite) return res.status(404).json({ error: '邀请不存在' });
    if (invite.status !== 'pending') return res.status(400).json({ error: '该邀请已处理' });

    if (!memberOf(team, req.user._id)) {
      if (team.members.length >= (team.settings.maxMembers || 50)) {
        return res.status(400).json({ error: '团队人数已达上限' });
      }
      team.members.push({
        user: req.user._id,
        role: ASSIGNABLE_ROLES.includes(invite.role) ? invite.role : 'editor',
        joinedAt: new Date(),
        invitedBy: invite.invitedBy,
      });
      await team.save();
    }
    invite.status = 'accepted';
    invite.respondedAt = new Date();
    await invite.save();
    await notify(invite.invitedBy, '团队成员邀请已接受', `${req.user.username || req.user.email} 加入了团队「${team.name}」`, team._id);
    await team.populate('owner', 'username email avatar');
    await team.populate('members.user', 'username email avatar');
    res.json({ team: serializeTeam(team, req.user._id) });
  } catch (err) {
    next(err);
  }
});

/** POST /api/workspace-teams/:id/invites/:inviteId/reject 拒绝邀请 */
router.post('/:id/invites/:inviteId/reject', async (req, res, next) => {
  try {
    const invite = await WorkspaceInvite.findOne({
      _id: req.params.inviteId,
      team: req.params.id,
      invitedUser: req.user._id,
    });
    if (!invite) return res.status(404).json({ error: '邀请不存在' });
    if (invite.status !== 'pending') return res.status(400).json({ error: '该邀请已处理' });
    invite.status = 'rejected';
    invite.respondedAt = new Date();
    await invite.save();
    const team = await WorkspaceTeam.findById(invite.team);
    if (team) await notify(invite.invitedBy, '团队成员邀请被拒绝', `${req.user.username || req.user.email} 婉拒了「${team.name}」的邀请`, team._id);
    res.json({ success: true, message: '已拒绝邀请' });
  } catch (err) {
    next(err);
  }
});

/** POST /api/workspace-teams/:id/rotate-code 重置邀请码 */
router.post('/:id/rotate-code', async (req, res, next) => {
  try {
    const team = await WorkspaceTeam.findById(req.params.id);
    if (!team) return res.status(404).json({ error: '团队不存在' });
    if (!canManage(team, req.user._id)) return res.status(403).json({ error: '只有团队所有者或管理员可以重置邀请码' });
    team.inviteCode = await uniqueCode();
    await team.save();
    res.json({ inviteCode: team.inviteCode });
  } catch (err) {
    next(err);
  }
});

/** PUT /api/workspace-teams/:id/members/:userId/role 修改成员角色 */
router.put('/:id/members/:userId/role', async (req, res, next) => {
  try {
    const team = await WorkspaceTeam.findById(req.params.id);
    if (!team) return res.status(404).json({ error: '团队不存在' });
    if (!canManage(team, req.user._id)) return res.status(403).json({ error: '只有团队所有者或管理员可以修改成员角色' });
    const role = String(req.body?.role || '');
    if (!ASSIGNABLE_ROLES.includes(role)) return res.status(400).json({ error: '角色不合法' });
    if (role === 'admin' && String(team.owner) !== String(req.user._id)) {
      return res.status(403).json({ error: '只有团队所有者可以授予管理员角色' });
    }
    const target = memberOf(team, req.params.userId);
    if (!target) return res.status(404).json({ error: '成员不存在' });
    if (target.role === 'owner') return res.status(400).json({ error: '不能修改团队所有者的角色' });
    target.role = role;
    await team.save();
    await team.populate('owner', 'username email avatar');
    await team.populate('members.user', 'username email avatar');
    res.json({ team: serializeTeam(team, req.user._id) });
  } catch (err) {
    next(err);
  }
});

/** DELETE /api/workspace-teams/:id/members/:userId 移除成员 */
router.delete('/:id/members/:userId', async (req, res, next) => {
  try {
    const team = await WorkspaceTeam.findById(req.params.id);
    if (!team) return res.status(404).json({ error: '团队不存在' });
    if (!canManage(team, req.user._id)) return res.status(403).json({ error: '只有团队所有者或管理员可以移除成员' });
    const target = memberOf(team, req.params.userId);
    if (!target) return res.status(404).json({ error: '成员不存在' });
    if (target.role === 'owner') return res.status(400).json({ error: '不能移除团队所有者' });
    team.members = team.members.filter((m) => uidOf(m.user) !== String(req.params.userId));
    await team.save();
    await WorkspaceInvite.deleteMany({ team: team._id, invitedUser: req.params.userId });
    await notify(req.params.userId, '已移出团队', `你已从团队「${team.name}」中移除`, null);
    res.json({ success: true, message: '成员已移除' });
  } catch (err) {
    next(err);
  }
});

/** POST /api/workspace-teams/:id/leave 退出团队 */
router.post('/:id/leave', async (req, res, next) => {
  try {
    const team = await WorkspaceTeam.findById(req.params.id);
    if (!team) return res.status(404).json({ error: '团队不存在' });
    if (!memberOf(team, req.user._id)) return res.status(403).json({ error: '你不是该团队成员' });
    if (String(team.owner) === String(req.user._id)) {
      return res.status(400).json({ error: '团队所有者请先转让所有权或解散团队' });
    }
    team.members = team.members.filter((m) => uidOf(m.user) !== String(req.user._id));
    await team.save();
    await WorkspaceInvite.deleteMany({ team: team._id, invitedUser: req.user._id });
    res.json({ success: true, message: '已退出团队' });
  } catch (err) {
    next(err);
  }
});

/** POST /api/workspace-teams/:id/transfer 转让团队所有权 */
router.post('/:id/transfer', async (req, res, next) => {
  try {
    const team = await WorkspaceTeam.findById(req.params.id);
    if (!team) return res.status(404).json({ error: '团队不存在' });
    if (String(team.owner) !== String(req.user._id)) return res.status(403).json({ error: '只有团队所有者可以转让所有权' });
    const newOwnerId = String(req.body?.newOwnerId || '');
    const target = memberOf(team, newOwnerId);
    if (!target) return res.status(404).json({ error: '目标用户不是团队成员' });
    if (newOwnerId === String(req.user._id)) return res.status(400).json({ error: '不能转让给自己' });
    const oldOwner = memberOf(team, req.user._id);
    if (oldOwner) oldOwner.role = 'admin';
    target.role = 'owner';
    team.owner = newOwnerId;
    await team.save();
    await notify(newOwnerId, '团队所有权转让', `你已成为团队「${team.name}」的所有者`, team._id);
    await team.populate('owner', 'username email avatar');
    await team.populate('members.user', 'username email avatar');
    res.json({ team: serializeTeam(team, req.user._id) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
