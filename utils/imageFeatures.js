const sharp = require('sharp');

// 图像特征提取工具（后端版，移植自前端 sveLeaderRecognition.ts）。
// 使用 sharp 把图片解码成 32x32 灰度像素，再计算：
//  - pHash：DCT 低频 8x8 → 64 位哈希，对缩放/压缩/轻微色偏鲁棒
//  - 颜色直方图：8x8x8 = 512 维，辅助区分相似构图的不同卡
// 特征向量紧凑（每张约 576 个数字），适合持久化并批量比对。

const PHASH_SIZE = 32;
const PHASH_LOW = 8;
const HIST_BINS = 512;

// DCT-II 系数（32x32），预计算一次
const DCT_COS = (() => {
  const N = PHASH_SIZE;
  const cos = [];
  for (let u = 0; u < N; u++) {
    cos[u] = [];
    for (let x = 0; x < N; x++) {
      cos[u][x] = Math.cos((2 * x + 1) * u * Math.PI / (2 * N));
    }
  }
  return cos;
})();

/**
 * 从 32x32 RGBA/rgb 原始像素提取 pHash + 颜色直方图
 * @param {Buffer} rgba 32*32*channels 的原始像素
 * @param {number} channels 每像素通道数（3 或 4）
 */
function featuresFromPixels(rgba, channels) {
  const n = PHASH_SIZE * PHASH_SIZE;
  const gray = new Float64Array(n);
  const hist = new Array(HIST_BINS).fill(0);

  for (let p = 0; p < n; p++) {
    const i = p * channels;
    const r = rgba[i] || 0;
    const g = rgba[i + 1] || 0;
    const b = rgba[i + 2] || 0;
    gray[p] = 0.299 * r + 0.587 * g + 0.114 * b;
    const ri = Math.min(7, r >> 5);
    const gi = Math.min(7, g >> 5);
    const bi = Math.min(7, b >> 5);
    hist[(ri << 6) | (gi << 3) | bi] += 1;
  }
  for (let i = 0; i < hist.length; i++) hist[i] /= n || 1;

  // 8x8 低频 DCT
  const low = [];
  for (let v = 0; v < PHASH_LOW; v++) {
    for (let u = 0; u < PHASH_LOW; u++) {
      let sum = 0;
      for (let y = 0; y < PHASH_SIZE; y++) {
        for (let x = 0; x < PHASH_SIZE; x++) {
          sum += gray[y * PHASH_SIZE + x] * DCT_COS[u][x] * DCT_COS[v][y];
        }
      }
      low.push(sum);
    }
  }
  const sorted = [...low].sort((a, b) => a - b);
  const median = (sorted[31] + sorted[32]) / 2;
  const phash = low.map((v) => (v > median ? 1 : 0));
  return { phash, hist };
}

/** 从图片 buffer 提取整图特征 */
async function extractFeatures(input) {
  const { data, info } = await sharp(input)
    .resize(PHASH_SIZE, PHASH_SIZE, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return featuresFromPixels(data, info.channels);
}

// 裁剪窗口（相对坐标）：整图、中央 80%、中央 60%、左右半、上下半
const WINDOWS = [
  [0, 0, 1, 1],
  [0.1, 0.1, 0.8, 0.8],
  [0.2, 0.2, 0.6, 0.6],
  [0, 0, 0.5, 1],
  [0.5, 0, 0.5, 1],
  [0, 0, 1, 0.5],
  [0, 0.5, 1, 0.5]
];

/**
 * 对用户上传图提取多个窗口特征，覆盖「卡图只占截图局部」场景。
 * 库内标准卡图只用整图特征；上传图多窗口取最高相似度。
 */
async function extractMultiWindowFeatures(input) {
  const meta = await sharp(input).metadata();
  const w = meta.width || 0;
  const h = meta.height || 0;
  if (!w || !h) return [await extractFeatures(input)];

  const results = [];
  for (const [rx, ry, rw, rh] of WINDOWS) {
    const left = Math.max(0, Math.floor(rx * w));
    const top = Math.max(0, Math.floor(ry * h));
    const width = Math.max(1, Math.min(w - left, Math.floor(rw * w)));
    const height = Math.max(1, Math.min(h - top, Math.floor(rh * h)));
    try {
      const { data, info } = await sharp(input)
        .extract({ left, top, width, height })
        .resize(PHASH_SIZE, PHASH_SIZE, { fit: 'fill' })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      results.push(featuresFromPixels(data, info.channels));
    } catch {
      // 单个窗口裁剪失败不影响整体
    }
  }
  return results.length ? results : [await extractFeatures(input)];
}

/** pHash 汉明距离相似度（0~1） */
function phashSimilarity(a, b) {
  const len = Math.min(a.length, b.length);
  if (!len) return 0;
  let diff = 0;
  for (let i = 0; i < len; i++) if (a[i] !== b[i]) diff++;
  return 1 - diff / len;
}

/** 颜色直方图余弦相似度 */
function histSimilarity(a, b) {
  let dot = 0, na = 0, nb = 0;
  const hlen = Math.min(a.length, b.length);
  for (let i = 0; i < hlen; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

/** 单特征相似度：pHash 主导 + 直方图辅助 */
function featureSimilarity(a, b) {
  const ps = phashSimilarity(a.phash, b.phash);
  const hs = histSimilarity(a.hist, b.hist);
  // 直方图权重随 pHash 相似度自适应：
  // - pHash 高（原图/清晰图，结构已很像）时给直方图 0.2 辅助区分同构图不同卡；
  // - pHash 落在噪声区（翻拍/异画/反光，结构不可信）时，颜色直方图会把「同色系
  //   但完全不同」的卡拉高（如绿色系翻拍图误命中绿色系的别家卡），此时必须压低
  //   直方图权重，避免用色调代替结构做判断。
  const histWeight = ps >= 0.85 ? 0.2 : ps >= 0.75 ? 0.1 : 0.04;
  return Math.max(0, Math.min(1, (1 - histWeight) * ps + histWeight * hs));
}

/** 上传图（多窗口）与库内单特征的最佳相似度 */
function bestWindowSimilarity(windows, libraryFeature) {
  let best = 0;
  for (const w of windows) {
    const s = featureSimilarity(w, libraryFeature);
    if (s > best) best = s;
  }
  return best;
}

module.exports = {
  PHASH_SIZE,
  extractFeatures,
  extractMultiWindowFeatures,
  phashSimilarity,
  histSimilarity,
  featureSimilarity,
  bestWindowSimilarity
};
