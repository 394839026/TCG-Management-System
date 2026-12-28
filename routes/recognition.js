const express = require('express');
const multer = require('multer');
const { protect } = require('../middleware/auth');
const recognition = require('../services/cardRecognition');
const { canUseInventoryRecognition } = require('../utils/recognitionAccess');

const router = express.Router();

// 图片识别只用内存 buffer，不落盘；限制 8MB（群聊压缩后一般 <5MB）
const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) cb(null, true);
    else cb(new Error('仅支持 jpeg/png/webp/gif 图片'));
  }
});

function handleUploadError(err, req, res, next) {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ success: false, message: '图片不能超过 8MB' });
  }
  return res.status(400).json({ success: false, message: err.message || '图片上传失败' });
}

// 以图搜卡 / 拍照入库暂时仅管理员可用；卡组截图导入走 /identify-batch，不在此限制内。
function requireInventoryRecognitionAccess(req, res, next) {
  if (!canUseInventoryRecognition(req.user?.role)) {
    return res.status(403).json({
      success: false,
      message: '以图搜卡/拍照入库暂未开放，请稍后再试'
    });
  }
  next();
}

/**
 * POST /api/recognition/identify
 * 上传图片识别卡牌，返回 Top N 候选（multipart 字段名 image）
 */
router.post('/identify', protect, requireInventoryRecognitionAccess, memoryUpload.single('image'), handleUploadError, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: '请选择图片' });
    const opts = {
      topN: req.body?.topN,
      gameType: req.body?.gameType || undefined,
      useOcr: req.body?.useOcr !== 'false',
      useImage: req.body?.useImage !== 'false',
      useCloud: req.body?.useCloud !== 'false',
      // 摄像头快速/实时识别传 fast=1：图像高置信时跳过 OCR 提速，不确定时自动回退完整识别
      fast: req.body?.fast === '1' || req.body?.fast === 'true'
    };
    const result = await recognition.identify(req.file.buffer, opts);
    res.json(result);
  } catch (error) {
    console.error('卡牌识别失败:', error);
    res.status(500).json({ success: false, message: error.message || '识别失败' });
  }
});

/**
 * POST /api/recognition/identify-batch
 * 上传卡组构筑截图，批量识别其中的卡牌（multipart 字段名 image）
 */
router.post('/identify-batch', protect, memoryUpload.single('image'), handleUploadError, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: '请选择图片' });
    const result = await recognition.identifyBatch(req.file.buffer, {
      gameType: req.body?.gameType || undefined
    });
    res.json(result);
  } catch (error) {
    console.error('卡组截图批量识别失败:', error);
    res.status(500).json({ success: false, message: error.message || '识别失败' });
  }
});

/**
 * POST /api/recognition/prewarm
 * 触发卡图特征预处理（管理员），异步执行，立即返回状态
 */
router.post('/prewarm', protect, async (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'superadmin') {
    return res.status(403).json({ success: false, message: '仅管理员可预处理特征' });
  }
  const result = await recognition.prewarmFeatures();
  res.json({ success: true, ...result });
});

/**
 * GET /api/recognition/prewarm/status
 * 查询特征预处理进度（登录用户）
 */
router.get('/prewarm/status', protect, async (req, res) => {
  const status = recognition.getPrewarmStatus();
  const count = await require('../models/CardFeature').countDocuments();
  res.json({ success: true, status, featureCount: count });
});

/**
 * GET /api/recognition/health
 * 识别服务健康状态：OCR 语言包、特征数量、云端开关
 */
router.get('/health', protect, async (req, res) => {
  const featureCount = await require('../models/CardFeature').countDocuments();
  const fs = require('fs');
  const path = require('path');
  const tess = path.resolve(__dirname, '../frontend/public/tessdata');
  const catalogCount = (await recognition.getCatalog()).length;
  res.json({
    success: true,
    data: {
      ocrReady: fs.existsSync(path.join(tess, 'chi_sim.traineddata.gz')) && fs.existsSync(path.join(tess, 'eng.traineddata.gz')),
      featureCount,
      catalogCount,
      prewarm: recognition.getPrewarmStatus(),
      cloudEnabled: !!(process.env.CLOUD_VISION_API_URL && process.env.CLOUD_VISION_API_KEY)
    }
  });
});

module.exports = router;
