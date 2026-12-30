const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const User = require('../models/User');

const router = express.Router();

const UPLOAD_DIR = path.join(__dirname, '..', 'private-uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const id = crypto.randomBytes(16).toString('hex');
    cb(null, `${id}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 24 * 1024 * 1024 },
});

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);

/**
 * 流沙文件鉴权：复用官网 JWT / User / tokenVersion，
 * 除 Bearer 外支持 ?token= 查询参数（Markdown 笔记 <img src> 无法携带 Header）。
 * 仅要求登录，不受星轨邀请码门禁限制。
 */
async function fileAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ')
      ? header.slice(7)
      : (typeof req.query.token === 'string' ? req.query.token : null);
    if (!token) return res.status(401).json({ error: '未登录，请先登录' });
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('_id tokenVersion').lean();
    if (!user) return res.status(401).json({ error: '用户不存在' });
    if ((decoded.tokenVersion ?? 0) !== (user.tokenVersion || 0)) {
      return res.status(401).json({ error: '登录已失效，请重新登录' });
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: '登录已过期，请重新登录' });
  }
}

/** POST /api/files/upload 上传文件（需登录），返回可访问的 fileId */
router.post('/upload', fileAuth, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: '未收到文件' });
  const isImage = IMAGE_TYPES.has(req.file.mimetype);
  res.status(201).json({
    fileId: req.file.filename,
    originalName: req.file.originalname,
    mimeType: req.file.mimetype,
    size: req.file.size,
    isImage,
    url: `/api/files/${req.file.filename}`,
  });
});

/** GET /api/files/:fileId 读取文件（需登录） */
router.get('/:fileId', fileAuth, (req, res) => {
  const fileId = path.basename(req.params.fileId);
  if (!/^[a-f0-9]{32}(\.[a-z0-9]+)?$/i.test(fileId)) {
    return res.status(404).json({ error: '文件不存在' });
  }
  const full = path.join(UPLOAD_DIR, fileId);
  if (!fs.existsSync(full)) return res.status(404).json({ error: '文件不存在' });
  // 非图片类型强制下载，避免浏览器直接渲染潜在危险内容
  const ext = path.extname(fileId).toLowerCase();
  if (!IMAGE_EXTS.has(ext)) res.setHeader('Content-Disposition', 'attachment');
  res.sendFile(full);
});

module.exports = router;
