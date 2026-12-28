const multer = require('multer');
const path = require('path');
const fs = require('fs');

// 确保上传目录存在
const uploadDir = path.join(__dirname, '../public/uploads');
const musicDir = path.join(__dirname, '../public/uploads/music');
// 合约属于私有文件，存放在 public 之外，只能通过带鉴权的下载接口访问
const contractDir = path.join(__dirname, '../private-uploads/contracts');
// 群聊图片：独立目录 + 独立大小限制，避免复用音乐/合约的配额
const chatImageDir = path.join(__dirname, '../public/uploads/chat');
[uploadDir, musicDir, contractDir, chatImageDir].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// 配置存储
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    if (file.fieldname === 'music') {
      cb(null, musicDir);
    } else if (file.fieldname === 'contract') {
      cb(null, contractDir);
    } else {
      cb(null, uploadDir);
    }
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

// 文件过滤 - 允许图片、文档和音频（扩展名 + MIME 双白名单）
const fileFilter = (req, file, cb) => {
  let allowedExts;
  let allowedMimeTypes;
  let errorMessage;

  if (file.fieldname === 'contract') {
    allowedExts = /\.pdf$/i;
    allowedMimeTypes = /^application\/pdf$/i;
    errorMessage = '只支持PDF格式文件';
  } else if (file.fieldname === 'music') {
    allowedExts = /\.(mp3|wav|ogg|flac|aac|m4a|webm|mp4|wma)$/i;
    allowedMimeTypes = /^(audio\/|video\/mp4$|video\/webm$)/i;
    errorMessage = '只支持音频文件 (mp3, wav, ogg, flac, aac, m4a, webm, mp4, wma)';
  } else {
    allowedExts = /\.(jpe?g|png|gif|webp)$/i;
    allowedMimeTypes = /^image\/(jpeg|png|gif|webp)$/i;
    errorMessage = '只支持图片文件 (jpeg, jpg, png, gif, webp)';
  }

  const extname = allowedExts.test(path.extname(file.originalname).toLowerCase());
  const mimetype = allowedMimeTypes.test(file.mimetype);
  if (mimetype && extname) return cb(null, true);
  cb(new Error(errorMessage));
};

// ---------- 魔数校验：不信任客户端 mimetype，落盘后读取文件头复核 ----------
function hasMagic(buf, bytes) {
  if (buf.length < bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (buf[i] !== bytes[i]) return false;
  }
  return true;
}
function readMagic(filePath, length = 16) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(length);
    const bytesRead = fs.readSync(fd, buf, 0, length, 0);
    return buf.slice(0, bytesRead);
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (_) {} }
  }
}
const MAGIC = {
  pdf: Buffer.from('%PDF-', 'latin1'),
  jpeg: Buffer.from([0xFF, 0xD8, 0xFF]),
  png: Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
  gif87a: Buffer.from('GIF87a', 'latin1'),
  gif89a: Buffer.from('GIF89a', 'latin1'),
  riff: Buffer.from('RIFF', 'latin1'),
  webm: Buffer.from([0x1A, 0x45, 0xDF, 0xA3]),
  ogg: Buffer.from('OggS', 'latin1'),
  flac: Buffer.from('fLaC', 'latin1'),
  id3: Buffer.from('ID3', 'latin1'),
  wma: Buffer.from([0x30, 0x26, 0xB2, 0x75, 0x8E, 0x66, 0xCF, 0x11]),
};
function isImageMagic(buf) {
  return hasMagic(buf, MAGIC.jpeg) || hasMagic(buf, MAGIC.png) ||
    hasMagic(buf, MAGIC.gif87a) || hasMagic(buf, MAGIC.gif89a) ||
    (hasMagic(buf, MAGIC.riff) && buf.length >= 12 && buf.slice(8, 12).toString('latin1') === 'WEBP');
}
function isPdfMagic(buf) {
  return hasMagic(buf, MAGIC.pdf);
}
function isAudioMagic(buf) {
  if (hasMagic(buf, MAGIC.id3) || hasMagic(buf, MAGIC.ogg) ||
      hasMagic(buf, MAGIC.flac) || hasMagic(buf, MAGIC.webm) ||
      hasMagic(buf, MAGIC.wma)) return true;
  // WAV: RIFF....WAVE
  if (hasMagic(buf, MAGIC.riff) && buf.length >= 12 && buf.slice(8, 12).toString('latin1') === 'WAVE') return true;
  // MP4/M4A: 偏移 4 处为 ftyp
  if (buf.length >= 8 && buf.slice(4, 8).toString('latin1') === 'ftyp') return true;
  // MP3 无 ID3 时以帧同步字 0xFF Ex 开头
  if (buf.length >= 2 && buf[0] === 0xFF && (buf[1] & 0xE0) === 0xE0) return true;
  return false;
}
function magicForField(fieldname) {
  if (fieldname === 'contract') return isPdfMagic;
  if (fieldname === 'music') return isAudioMagic;
  return isImageMagic;
}

/**
 * 包装 multer 中间件：上传落盘后读取文件头复核魔数，
 * 与声明类型不符时删除文件并拒绝，避免伪造 MIME 的文件被持久化。
 */
function withMagicVerification(middleware) {
  return function (req, res, next) {
    middleware(req, res, (err) => {
      if (err) return next(err);
      if (!req.file || !req.file.path) return next();
      try {
        const check = magicForField(req.file.fieldname);
        if (!check(readMagic(req.file.path))) {
          try { fs.unlinkSync(req.file.path); } catch (_) {}
          return next(new Error('文件内容与声明的类型不符，已拒绝上传'));
        }
      } catch (e) {
        try { if (req.file.path) fs.unlinkSync(req.file.path); } catch (_) {}
        return next(new Error('文件校验失败，请重试'));
      }
      next();
    });
  };
}

// 按字段区分大小上限：音乐 20MB / 合约 10MB / 其它图片 5MB（旧实现统一 100MB，攻击面过大）
function buildUploader(fileSize) {
  return multer({ storage, limits: { fileSize }, fileFilter });
}
const baseUploaders = {
  music: buildUploader(20 * 1024 * 1024),
  contract: buildUploader(10 * 1024 * 1024),
  image: buildUploader(5 * 1024 * 1024),
};

const upload = {
  single(fieldname) {
    const uploader = fieldname === 'music' ? baseUploaders.music
      : fieldname === 'contract' ? baseUploaders.contract
      : baseUploaders.image;
    return withMagicVerification(uploader.single(fieldname));
  }
};

// 错误处理中间件
const handleUploadError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        message: '文件大小超过该类型上传上限（音乐20MB / 合约10MB / 图片5MB）'
      });
    }
    return res.status(400).json({
      message: `文件上传错误: ${err.message}`
    });
  } else if (err) {
    return res.status(400).json({
      message: err.message
    });
  }
  next();
};

// 群聊图片：只允许 jpeg/png/gif/webp，单张最大 5MB
const chatImageStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, chatImageDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const extMap = {
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/gif': '.gif',
      'image/webp': '.webp'
    };
    cb(null, `chat-${uniqueSuffix}${extMap[file.mimetype] || path.extname(file.originalname).toLowerCase()}`);
  }
});

const chatImageFileFilter = (req, file, cb) => {
  const allowedMimeTypes = /^image\/(jpeg|png|gif|webp)$/i;
  const allowedExts = /\.(jpe?g|png|gif|webp)$/i;
  if (allowedMimeTypes.test(file.mimetype) && allowedExts.test(path.extname(file.originalname).toLowerCase())) {
    return cb(null, true);
  }
  cb(new Error('只支持 jpeg、png、gif、webp 格式的图片'));
};

const chatImageMulter = multer({
  storage: chatImageStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: chatImageFileFilter
});
// 保持与调用方一致的 .single(field) API，同时套上魔数校验
const chatImageUpload = {
  single(fieldname) {
    return withMagicVerification(chatImageMulter.single(fieldname));
  }
};

const handleChatImageUploadError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: '图片大小不能超过5MB' });
    }
    return res.status(400).json({ message: `图片上传错误: ${err.message}` });
  }
  if (err) return res.status(400).json({ message: err.message });
  next();
};

// ---------- 头像上传：内存接收 + 魔数校验，随后由 sharp 统一压缩为 256x256 WebP ----------
const avatarMemoryUploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const allowedMimeTypes = /^image\/(jpeg|png|gif|webp)$/i;
    const allowedExts = /\.(jpe?g|png|gif|webp)$/i;
    if (allowedMimeTypes.test(file.mimetype) && allowedExts.test(path.extname(file.originalname).toLowerCase())) {
      return cb(null, true);
    }
    cb(new Error('只支持 jpeg、png、gif、webp 格式的图片'));
  }
});

const avatarUpload = {
  single(fieldname) {
    return (req, res, next) => {
      avatarMemoryUploader.single(fieldname)(req, res, (err) => {
        if (err) return next(err);
        if (!req.file || !req.file.buffer || !isImageMagic(req.file.buffer)) {
          if (req.file) req.file = undefined;
          return next(new Error('文件内容与声明的类型不符，已拒绝上传'));
        }
        next();
      });
    };
  }
};

const handleAvatarUploadError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: '头像图片不能超过5MB' });
    }
    return res.status(400).json({ message: `头像上传错误: ${err.message}` });
  }
  if (err) return res.status(400).json({ message: err.message });
  next();
};

module.exports = {
  upload,
  handleUploadError,
  chatImageUpload,
  handleChatImageUploadError,
  avatarUpload,
  handleAvatarUploadError,
  chatImageDir,
  contractDir
};
