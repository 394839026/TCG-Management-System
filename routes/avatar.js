const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { protect } = require('../middleware/auth');
const { avatarUpload, handleAvatarUploadError } = require('../middleware/upload');
const { AVATAR_DIR, ALLOWED_SCOPES, processAvatarImage } = require('../utils/avatar');

const router = express.Router();

/**
 * @route   POST /api/avatars/upload
 * @desc    上传并压缩头像（用户 / 店铺 / 战队通用），返回可访问 URL。
 *          仅负责文件处理，实际绑定由各业务更新接口完成，权限完全复用现有业务接口。
 * @access  Private
 * @body    scope: 'user' | 'shop' | 'team'（可选，默认 user），file 字段名 avatar
 */
router.post('/upload', protect, avatarUpload.single('avatar'), handleAvatarUploadError, async (req, res) => {
  try {
    const scope = ALLOWED_SCOPES.has(req.body?.scope) ? req.body.scope : 'user';
    const processed = await processAvatarImage(req.file.buffer);
    const filename = `${scope}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.webp`;
    const filePath = path.join(AVATAR_DIR, filename);

    await fs.promises.writeFile(filePath, processed);
    res.status(201).json({
      success: true,
      message: '头像上传成功',
      data: {
        url: `/uploads/avatars/${filename}`,
        scope,
        width: 256,
        height: 256,
        size: processed.length
      }
    });
  } catch (error) {
    console.error('头像处理失败:', error);
    res.status(400).json({ message: error.message || '头像处理失败，请重试' });
  }
});

module.exports = router;
