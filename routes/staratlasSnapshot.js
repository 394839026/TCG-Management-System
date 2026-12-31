const express = require('express');
const mongoose = require('mongoose');
const Snapshot = require('../models/Snapshot');
const TeamWorkspaceSnapshot = require('../models/TeamWorkspaceSnapshot');
const WorkspaceTeam = require('../models/WorkspaceTeam');
const { protect } = require('../middleware/auth');

const router = express.Router();

// 使用官网统一账号体系：仅要求登录，不受星轨邀请码门禁限制
router.use(protect);

const MAX_SNAPSHOT_BYTES = 12 * 1024 * 1024; // MongoDB 单文档上限 16MB，留足元数据余量

function workspaceOf(req) {
  return (req.query.workspace || req.body?.workspaceId || 'default').toString();
}

function validWorkspace(workspaceId) {
  if (typeof workspaceId !== 'string') return false;
  if (/^[a-zA-Z0-9_-]{1,64}$/.test(workspaceId)) return true;
  return /^team:[0-9a-fA-F]{24}$/.test(workspaceId);
}

/**
 * 团队工作区权限校验：只有成员可读写，viewer 只读。
 * 返回 null 表示个人工作区（沿用原逻辑）。
 */
async function resolveTeamWorkspace(workspaceId, userId, writing) {
  if (!workspaceId.startsWith('team:')) return null;
  const teamId = workspaceId.slice(5);
  if (!mongoose.isValidObjectId(teamId)) return { error: 400, message: '工作区标识不合法' };
  const team = await WorkspaceTeam.findById(teamId).lean();
  if (!team) return { error: 404, message: '团队不存在或已解散' };
  const member = team.members.find((m) => String(m.user) === String(userId));
  if (!member) return { error: 403, message: '你不是该团队成员，无法访问共享工作区' };
  if (writing && member.role === 'viewer') {
    return { error: 403, message: '你在团队中只有只读权限，无法修改共享工作区' };
  }
  return { team, member };
}

/** GET /api/snapshot 读取当前用户或所属团队的工作台快照 */
router.get('/', async (req, res, next) => {
  try {
    const workspaceId = workspaceOf(req);
    if (!validWorkspace(workspaceId)) {
      return res.status(400).json({ error: '工作区标识不合法' });
    }
    const teamCtx = await resolveTeamWorkspace(workspaceId, req.user._id, false);
    if (teamCtx?.error) return res.status(teamCtx.error).json({ error: teamCtx.message });

    if (teamCtx) {
      const doc = await TeamWorkspaceSnapshot.findOne({ team: teamCtx.team._id });
      return res.json({
        workspaceId,
        snapshot: doc ? doc.data : null,
        revision: doc ? doc.revision : 0,
        updatedAt: doc ? doc.updatedAt : null,
        updatedBy: doc?.updatedBy ? String(doc.updatedBy) : null,
        team: {
          id: String(teamCtx.team._id),
          name: teamCtx.team.name,
          myRole: teamCtx.member.role,
          memberCount: teamCtx.team.members.length,
        },
      });
    }

    const doc = await Snapshot.findOne({ user: req.user._id, workspaceId });
    res.json({
      workspaceId,
      snapshot: doc ? doc.data : null,
      revision: doc ? doc.revision : 0,
      updatedAt: doc ? doc.updatedAt : null,
    });
  } catch (err) {
    next(err);
  }
});

/** PUT /api/snapshot 写入快照（整库覆盖，与桌面版 save 语义一致） */
router.put('/', async (req, res, next) => {
  try {
    const { data, revision } = req.body || {};
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return res.status(400).json({ error: '缺少 data 字段' });
    }
    const workspaceId = workspaceOf(req);
    if (!validWorkspace(workspaceId)) {
      return res.status(400).json({ error: '工作区标识不合法' });
    }
    if (revision !== undefined && (!Number.isInteger(revision) || revision < 0)) {
      return res.status(400).json({ error: 'revision 不合法' });
    }
    if (Buffer.byteLength(JSON.stringify(data), 'utf8') > MAX_SNAPSHOT_BYTES) {
      return res.status(413).json({ error: '快照体积超过 12MB 上限，请精简附件或历史记录' });
    }
    const teamCtx = await resolveTeamWorkspace(workspaceId, req.user._id, true);
    if (teamCtx?.error) return res.status(teamCtx.error).json({ error: teamCtx.message });
    const nextRevision = (revision ?? 0) + 1;

    if (teamCtx) {
      const existing = await TeamWorkspaceSnapshot.findOne({ team: teamCtx.team._id }).lean();
      if (existing && revision !== undefined && existing.revision !== revision) {
        return res.status(409).json({
          error: '团队共享工作区已被其他成员更新，请先刷新后再保存',
          currentRevision: existing.revision,
        });
      }
      const doc = await TeamWorkspaceSnapshot.findOneAndUpdate(
        { team: teamCtx.team._id },
        { data, revision: nextRevision, updatedBy: req.user._id },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
      return res.json({ workspaceId, revision: doc.revision, updatedAt: doc.updatedAt });
    }

    const doc = await Snapshot.findOneAndUpdate(
      { user: req.user._id, workspaceId },
      { data, revision: nextRevision },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    res.json({ workspaceId, revision: doc.revision, updatedAt: doc.updatedAt });
  } catch (err) {
    next(err);
  }
});

/** GET /api/snapshot/workspaces 列出用户的个人工作区与团队共享工作区 */
router.get('/workspaces', async (req, res, next) => {
  try {
    const [docs, teams] = await Promise.all([
      Snapshot.find({ user: req.user._id }).select('workspaceId updatedAt').lean(),
      WorkspaceTeam.find({ 'members.user': req.user._id }).select('name updatedAt members').lean(),
    ]);
    const teamIds = teams.map((t) => t._id);
    const snapshots = teamIds.length
      ? await TeamWorkspaceSnapshot.find({ team: { $in: teamIds } }).select('team revision updatedAt').lean()
      : [];
    const snapByTeam = new Map(snapshots.map((s) => [String(s.team), s]));
    const personal = docs.map((d) => ({ workspaceId: d.workspaceId, updatedAt: d.updatedAt, team: null }));
    const shared = teams.map((t) => {
      const me = (t.members || []).find((m) => String(m.user) === String(req.user._id));
      const snap = snapByTeam.get(String(t._id));
      return {
        workspaceId: `team:${t._id}`,
        updatedAt: snap?.updatedAt || t.updatedAt,
        revision: snap?.revision || 0,
        team: {
          id: String(t._id),
          name: t.name,
          myRole: me?.role || 'viewer',
          memberCount: (t.members || []).length,
        },
      };
    });
    res.json({ workspaces: [...personal, ...shared] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
