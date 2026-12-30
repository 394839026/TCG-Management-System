const express = require('express');
const Snapshot = require('../models/Snapshot');
const { protect } = require('../middleware/auth');

const router = express.Router();

// 使用官网统一账号体系：仅要求登录，不受星轨邀请码门禁限制
router.use(protect);

function workspaceOf(req) {
  return (req.query.workspace || req.body?.workspaceId || 'default').toString();
}

/** GET /api/snapshot 读取当前用户的工作台快照 */
router.get('/', async (req, res, next) => {
  try {
    const workspaceId = workspaceOf(req);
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
    if (!data || typeof data !== 'object') {
      return res.status(400).json({ error: '缺少 data 字段' });
    }
    const workspaceId = workspaceOf(req);
    const nextRevision = (revision ?? 0) + 1;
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

/** GET /api/snapshot/workspaces 列出用户的工作区 */
router.get('/workspaces', async (req, res, next) => {
  try {
    const docs = await Snapshot.find({ user: req.user._id }).select('workspaceId updatedAt').lean();
    res.json({ workspaces: docs.map((d) => ({ workspaceId: d.workspaceId, updatedAt: d.updatedAt })) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
