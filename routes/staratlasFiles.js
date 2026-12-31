const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const User = require('../models/User');

const router = express.Router();

const UPLOAD_DIR = path.join(__dirname, '..', 'private-uploads');
const OWNER_DIR = path.join(UPLOAD_DIR, '.owners');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
if (!fs.existsSync(OWNER_DIR)) fs.mkdirSync(OWNER_DIR, { recursive: true });

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif']);
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/avif']);
// 笔记附件与资料文件白名单：拒绝 HTML/SVG/脚本/可执行文件，避免同源存储型 XSS
const ALLOWED_EXTS = new Set([
  ...IMAGE_EXTS,
  '.pdf', '.txt', '.md', '.json', '.csv', '.zip',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.mp3', '.wav', '.mp4',
]);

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
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      return cb(Object.assign(new Error('不支持的文件类型'), { status: 400 }));
    }
    // 图片扩展名必须匹配图片 MIME，防止把 HTML/SVG 伪装成图片内联渲染
    if (IMAGE_EXTS.has(ext) && !IMAGE_TYPES.has(file.mimetype)) {
      return cb(Object.assign(new Error('图片文件类型不匹配'), { status: 400 }));
    }
    cb(null, true);
  },
});

/**
 * 星图文件鉴权：复用官网 JWT / User / tokenVersion，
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
router.post('/upload', fileAuth, (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) return res.status(err.status || 400).json({ error: err.message || '上传失败' });
    if (!req.file) return res.status(400).json({ error: '未收到文件' });
    const fileId = req.file.filename;
    const id = fileId.replace(/\.[^.]+$/, '');
    // 记录归属，读取时校验，防止登录用户凭 fileId 越权读取他人附件
    try {
      fs.writeFileSync(path.join(OWNER_DIR, `${id}.owner`), String(req.user._id), { mode: 0o600 });
    } catch (writeErr) {
      fs.unlink(req.file.path, () => {});
      return next(writeErr);
    }
    const isImage = IMAGE_EXTS.has(path.extname(fileId).toLowerCase());
    res.status(201).json({
      fileId,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      size: req.file.size,
      isImage,
      url: `/api/files/${fileId}`,
    });
  });
});

/** GET /api/files/:fileId 读取文件（需登录且为上传者） */
router.get('/:fileId', fileAuth, (req, res) => {
  const rawId = req.params.fileId;
  if (rawId.includes('/') || rawId.includes('\\') || rawId.includes('..')) {
    return res.status(404).json({ error: '文件不存在' });
  }
  const fileId = path.basename(rawId);
  if (!/^[a-f0-9]{32}(\.[a-z0-9]+)?$/i.test(fileId)) {
    return res.status(404).json({ error: '文件不存在' });
  }
  const full = path.join(UPLOAD_DIR, fileId);
  if (path.dirname(path.resolve(full)) !== path.resolve(UPLOAD_DIR)) {
    return res.status(404).json({ error: '文件不存在' });
  }
  if (!fs.existsSync(full)) return res.status(404).json({ error: '文件不存在' });

  const id = fileId.replace(/\.[^.]+$/, '');
  const ownerFile = path.join(OWNER_DIR, `${id}.owner`);
  if (fs.existsSync(ownerFile)) {
    const owner = fs.readFileSync(ownerFile, 'utf8').trim();
    if (owner !== String(req.user._id)) {
      return res.status(403).json({ error: '无权访问该文件' });
    }
  }

  // 禁止共享缓存与 Referer 泄漏 ?token=；非图片强制下载并禁止 MIME 嗅探
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const ext = path.extname(fileId).toLowerCase();
  if (!IMAGE_EXTS.has(ext)) res.setHeader('Content-Disposition', 'attachment');
  res.sendFile(full);
});

module.exports = router;
