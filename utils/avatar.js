const path = require('path');
const fs = require('fs');
const sharp = require('sharp');

// 头像统一存放在 public/uploads/avatars，由 express.static 与 Nginx /uploads/ 提供访问
const AVATAR_DIR = path.join(__dirname, '../public/uploads/avatars');
const AVATAR_URL_PREFIX = '/uploads/avatars/';
const AVATAR_SIZE = 256;

if (!fs.existsSync(AVATAR_DIR)) {
  fs.mkdirSync(AVATAR_DIR, { recursive: true });
}

const ALLOWED_SCOPES = new Set(['user', 'shop', 'team']);

/**
 * 校验并归一化头像图片：中心智能裁切为 256x256 WebP，
 * 既统一展示比例，也避免低带宽下上传大图拖慢加载。
 */
async function processAvatarImage(buffer) {
  const image = sharp(buffer, { failOn: 'error', limitInputPixels: 40_000_000 });
  const metadata = await image.metadata();
  if (!metadata.format || !['jpeg', 'png', 'gif', 'webp'].includes(metadata.format)) {
    throw new Error('只支持 jpeg、png、gif、webp 格式的图片');
  }
  return image
    .rotate() // 按 EXIF 方向自动校正手机拍摄照片
    .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover', position: 'attention' })
    .webp({ quality: 82, effort: 4 })
    .toBuffer();
}

/**
 * 判断 URL 是否为本服务生成的受管头像文件
 */
function isManagedAvatarUrl(url) {
  return typeof url === 'string' && url.startsWith(AVATAR_URL_PREFIX);
}

/**
 * 删除被替换的旧头像文件。只处理本服务生成的文件名，防止路径穿越或误删外部链接。
 */
function cleanupAvatarFile(url) {
  if (!isManagedAvatarUrl(url)) return false;
  const filename = url.slice(AVATAR_URL_PREFIX.length);
  if (!/^[a-z0-9-]+\.webp$/i.test(filename)) return false;
  const filePath = path.join(AVATAR_DIR, filename);
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = {
  AVATAR_DIR,
  AVATAR_URL_PREFIX,
  ALLOWED_SCOPES,
  processAvatarImage,
  isManagedAvatarUrl,
  cleanupAvatarFile
};
