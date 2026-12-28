const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const InventoryItem = require('../models/Inventory');
const CardFeature = require('../models/CardFeature');
const {
  extractFeatures,
  extractMultiWindowFeatures,
  bestWindowSimilarity,
  phashSimilarity,
  histSimilarity
} = require('../utils/imageFeatures');

// 卡牌图片识别服务：本地 OCR（卡名/卡号）+ pHash 图像比对，云端兜底可选。
// 四个场景（以图搜卡/识别入库/群聊标注/卡组导入）共用本服务的 identify()。

const PREWARM_CONCURRENCY = 12;
const FETCH_TIMEOUT = 15000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const TESSDATA_DIR = path.resolve(__dirname, '../frontend/public/tessdata');
const CARD_LIBRARY_DIR = path.resolve(__dirname, '../frontend/public/card-library');
const CARD_LIBRARY_MAP = path.resolve(__dirname, '../frontend/public/card-library-map.json');
const URL_ALIASES = path.resolve(__dirname, '../scripts/card-url-aliases.json');

// ---------- 工具 ----------

function normalizeCardImage(url) {
  if (!url) return url;
  return String(url).replace(/[\u24C8\u24E2]/g, 's');
}

// 本地卡图库优先：避免远程源 404/限流，也让首次建索引不再依赖外网下载。
let localCardMap = null;
function getLocalCardMap() {
  if (localCardMap !== null) return localCardMap;
  localCardMap = {};
  try {
    const map = JSON.parse(fs.readFileSync(CARD_LIBRARY_MAP, 'utf8'));
    Object.assign(localCardMap, map.files || {});
  } catch { /* 本地图库缺失时退回远程 */ }
  try {
    const aliases = JSON.parse(fs.readFileSync(URL_ALIASES, 'utf8'));
    Object.assign(localCardMap, aliases.aliases || {});
  } catch { /* 别名表可选 */ }
  return localCardMap;
}

function findLocalCardImage(url) {
  if (!url) return null;
  const map = getLocalCardMap();
  let normalized = url;
  try { normalized = new URL(url).toString(); } catch { /* 保留原字符串 */ }
  let name = map[url] || map[normalized];
  // 别名表把错误 URL 指向正确 URL，需要再查一次文件名
  if (name && /^https?:\/\//i.test(name)) {
    let aliased = name;
    try { aliased = new URL(name).toString(); } catch { /* ignore */ }
    name = map[name] || map[aliased];
  }
  if (!name) return null;
  const filePath = path.join(CARD_LIBRARY_DIR, name);
  // 防御路径穿越（映射文件可能来自外部工具）
  if (!filePath.startsWith(CARD_LIBRARY_DIR + path.sep)) return null;
  return fs.existsSync(filePath) ? filePath : null;
}

async function fetchImageBuffer(url) {
  const localPath = findLocalCardImage(url);
  if (localPath) return fs.promises.readFile(localPath);

  let lastError;
  // CDN 偶发超时/5xx 时重试一次，避免预处理因瞬时网络问题永久漏掉卡图
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(FETCH_TIMEOUT)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const ct = res.headers.get('content-type') || '';
      if (!ct.startsWith('image/')) throw new Error(`非图片内容: ${ct}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      lastError = err;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  throw lastError;
}

function sourceHashOf(url) {
  const crypto = require('crypto');
  return crypto.createHash('sha1').update(url).digest('hex');
}

function normalizeText(text) {
  return String(text || '')
    .replace(/[\s\r\n\t]/g, '')
    .replace(/[\[\]【】()（）]/g, '')
    .replace(/[！!]/g, '!')
    .replace(/[？?]/g, '?')
    .replace(/[：:]/g, ':')
    .replace(/[·・]/g, '·')
    .toLowerCase();
}

function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array(b.length + 1);
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// ---------- OCR ----------

let ocrWorkerPromise = null;

async function getOcrWorker(onProgress) {
  if (!ocrWorkerPromise) {
    const langFilesExist = fs.existsSync(path.join(TESSDATA_DIR, 'chi_sim.traineddata.gz')) &&
      fs.existsSync(path.join(TESSDATA_DIR, 'eng.traineddata.gz'));
    if (!langFilesExist) throw new Error('OCR 语言包缺失');

    const { createWorker } = require('tesseract.js');
    // Node 端 tesseract.js v5 会自动选用 worker-script/node，不能指定浏览器版 workerPath；
    // 只需把 langPath 指向本地语言包目录，避免联网下载。
    ocrWorkerPromise = createWorker('chi_sim+eng', 1, {
      langPath: TESSDATA_DIR,
      gzip: true,
      cacheMethod: 'write',
      logger: (m) => {
        if (m.status && typeof m.progress === 'number') onProgress?.(m.progress, m.status);
      }
    }).catch((err) => {
      ocrWorkerPromise = null;
      throw err;
    });
  }
  return ocrWorkerPromise;
}

async function terminateOcrWorker() {
  if (ocrWorkerPromise) {
    try { (await ocrWorkerPromise).terminate(); } catch { /* ignore */ }
    ocrWorkerPromise = null;
  }
}

/** 直接识别原图文本（卡组截图用，不做针对单卡的对比度拉伸/底部裁剪） */
async function recognizeTextRaw(buffer, onProgress) {
  const worker = await getOcrWorker(onProgress);
  const { data } = await worker.recognize(buffer);
  return String(data?.text || '');
}

/** 放大 + 灰度 + 对比度拉伸，提升小字识别率（用 sharp 实现前端 preprocess） */
async function preprocessForOcr(buffer) {
  const meta = await sharp(buffer).metadata();
  const targetW = Math.max(1200, meta.width || 1200);
  const { data, info } = await sharp(buffer)
    .resize({ width: targetW })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // 2%~98% 分位拉伸
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i++) hist[data[i]]++;
  const total = data.length;
  let acc = 0, lo = 0, hi = 255;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= total * 0.02) { lo = i; break; } }
  acc = 0;
  for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc >= total * 0.02) { hi = i; break; } }
  const range = Math.max(1, hi - lo);
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++) {
    out[i] = Math.max(0, Math.min(255, Math.round((data[i] - lo) / range * 255)));
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 1 } })
    .png().toBuffer();
}

/** 裁剪底部区域放大二值化，识别印刷卡号 */
async function cropBottomForOcr(buffer) {
  const meta = await sharp(buffer).metadata();
  const w = meta.width || 0;
  const h = meta.height || 0;
  if (!w || !h) return null;
  const cropTop = Math.floor(h * 0.7);
  const cropH = h - cropTop;
  const scale = Math.max(2, 1600 / w);
  const { data, info } = await sharp(buffer)
    .extract({ left: 0, top: cropTop, width: w, height: cropH })
    .resize({ width: Math.round(w * scale) })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i] > 175 ? 255 : 0;
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 1 } }).png().toBuffer();
}

/** 只识别主卡图文本（Tesseract 单次调用约 3~4 秒） */
async function recognizeTextPrimary(buffer, onProgress) {
  const worker = await getOcrWorker(onProgress);
  const processed = await preprocessForOcr(buffer);
  const { data } = await worker.recognize(processed);
  return String(data?.text || '');
}

/** 单独识别底部卡号区域；调用方按需触发，避免每次识别都多跑一次 Tesseract */
async function recognizeTextBottom(buffer, onProgress) {
  try {
    const worker = await getOcrWorker(onProgress);
    const bottom = await cropBottomForOcr(buffer);
    if (!bottom) return '';
    const { data } = await worker.recognize(bottom);
    return String(data?.text || '');
  } catch {
    return '';
  }
}

/** 完整 OCR（主图 + 底部卡号），保持对外行为兼容 */
async function recognizeText(buffer, onProgress) {
  const primary = await recognizeTextPrimary(buffer, onProgress);
  const bottom = await recognizeTextBottom(buffer, onProgress);
  return bottom ? `${primary}\n${bottom}` : primary;
}

// ---------- 卡库索引 ----------

let catalogCache = null;
let catalogCacheAt = 0;
const CATALOG_TTL = 10 * 60 * 1000;

async function getCatalog() {
  if (catalogCache && Date.now() - catalogCacheAt < CATALOG_TTL) return catalogCache;
  const items = await InventoryItem.find({ images: { $exists: true, $ne: [] } })
    .select('itemNo itemName gameType itemType images rarity originalRarity manaCost profession setName')
    .lean();
  const map = new Map();
  for (const it of items) {
    const key = it.itemNo || `${it.itemName}|${it.setName || ''}`;
    if (!map.has(key)) map.set(key, it);
  }
  catalogCache = [...map.values()];
  catalogCacheAt = Date.now();
  return catalogCache;
}

function invalidateCatalog() {
  catalogCache = null;
  catalogCacheAt = 0;
}

// ---------- 图像特征内存索引 ----------
// 全量 9475 张卡的特征约 52MB BSON，每次识别都从 MongoDB 拉取会耗 0.5s 且占用内存带宽；
// 这里一次性加载并压缩为 pHash(Uint8×64) + 直方图(Float32×512)，TTL 内复用。
let featureIndexCache = null;
let featureIndexAt = 0;
const FEATURE_INDEX_TTL = 10 * 60 * 1000;

// fast 模式（摄像头/实时识别）图像直出的阈值：分数高且明显领先第二名时才视为确定结果（不再跑 OCR）
const FAST_IMAGE_MIN_SCORE = 0.9;
const FAST_IMAGE_MIN_GAP = 0.1;
// 同图多条目（不同版本共用同一卡图，phash 几乎完全相同）时图像已高度确定，直出候选让用户切换版本，不再跑 OCR
const FAST_IMAGE_AMBIGUOUS_MIN = 0.98;
// 中等置信（0.85~0.9）：先立即返回候选（provisional），前端可后台再跑完整 OCR 精修，避免干等数秒
const FAST_IMAGE_PROVISIONAL_SCORE = 0.85;

function invalidateFeatureCache() {
  featureIndexCache = null;
  featureIndexAt = 0;
}

function isConfidentImageMatch(best, second) {
  if (best < FAST_IMAGE_MIN_SCORE) return false;
  if (best - second >= FAST_IMAGE_MIN_GAP) return true;
  return second >= FAST_IMAGE_AMBIGUOUS_MIN;
}

/** fast 模式图像结果分级：confident 直出 / provisional 先出候选待精修 / none 必须走 OCR */
function classifyFastImageMatch(best, second) {
  if (best < FAST_IMAGE_PROVISIONAL_SCORE) return 'none';
  return isConfidentImageMatch(best, second) ? 'confident' : 'provisional';
}

async function getFeatureIndex() {
  if (featureIndexCache && Date.now() - featureIndexAt < FEATURE_INDEX_TTL) return featureIndexCache;
  const rows = await CardFeature.find({}).select('itemNo phash hist').lean();
  const index = new Map();
  for (const r of rows) {
    if (!r.itemNo || !Array.isArray(r.phash) || r.phash.length !== 64) continue;
    index.set(r.itemNo, {
      phash: Uint8Array.from(r.phash, (v) => (v ? 1 : 0)),
      hist: Float32Array.from(
        Array.isArray(r.hist) && r.hist.length === 512 ? r.hist : new Array(512).fill(0)
      ),
    });
  }
  featureIndexCache = index;
  featureIndexAt = Date.now();
  return index;
}

/** 从 OCR 文本里的卡号推断 IP，避免跨 IP 同名/短名误命中 */
function detectGameHint(text) {
  const q = normalizeText(text).toUpperCase();
  // 影之诗：BP/SD/CSD/ETD/SP/G/CP/PR 等系列号
  if (/BP\d{2}|SD\d{2}|CSD\d{2}|ETD\d{2}|SP\d{2}|CP\d{2}|PR\d{2}/.test(q)) return 'shadowverse-evolve';
  // 符文战场：OGN/UNL 等系列号
  if (/OGN|UNL|RIFTBOUND/.test(q)) return 'rune';
  return null;
}

/** OCR 文本与卡库匹配，返回 [{item, score}] */
function matchByText(text, catalog, topN = 8) {
  const q = normalizeText(text);
  if (!q) return [];
  const results = [];
  for (const item of catalog) {
    const name = normalizeText(item.itemName);
    const no = normalizeText(item.itemNo);
    let score = 0;
    if (q === name || (no && q === no)) score = 1;
    else if (name && q.includes(name)) {
      // 卡名越长越具体：避免「飞龙」「妖精」这类短名把整张 OCR 文本都变成候选
      score = 0.82 + 0.13 * Math.min(1, name.length / 6);
    }
    else if (name && name.includes(q) && q.length >= 2) score = 0.86 + 0.07 * Math.min(1, q.length / 6);
    else if (name) {
      const maxLen = Math.max(q.length, name.length, 1);
      score = Math.max(0, 1 - editDistance(q, name) / maxLen) * 0.8;
    }
    const qNo = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const cNo = no.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cNo.length >= 4 && qNo.includes(cNo)) score = Math.max(score, 0.96);
    // 卡号 OCR 模糊命中只作弱证据，避免 BP01-001 把 BP11-001/BP21-001 全部拉成 0.96
    else if (cNo.length >= 4 && normalizeCardNumberSimilar(q, no)) score = Math.max(score, 0.8);
    if (score > 0.35) results.push({ item, score });
  }
  // 同分时优先长卡名（更具体），再按原顺序，避免卡库里靠前的 IP 永远胜出
  results.sort((a, b) =>
    b.score - a.score ||
    normalizeText(b.item.itemName).length - normalizeText(a.item.itemName).length
  );
  return results.slice(0, topN);
}

function normalizeCardNumberSimilar(q, no) {
  const clean = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const a = clean(q);
  const b = clean(no);
  if (a.length < 4 || b.length < 4) return false;
  return editDistance(a.slice(0, b.length + 1), b) <= 1;
}

// ---------- 特征预处理 ----------

let prewarmState = {
  running: false, total: 0, processed: 0, skipped: 0, failed: 0,
  startedAt: null, finishedAt: null, error: null
};
let autoPrewarmAt = 0;

function getPrewarmStatus() {
  return { ...prewarmState };
}

async function prewarmFeatures() {
  if (prewarmState.running) return { started: false, reason: 'already_running', status: getPrewarmStatus() };
  prewarmState = {
    running: true, total: 0, processed: 0, skipped: 0, failed: 0,
    startedAt: new Date(), finishedAt: null, error: null
  };

  (async () => {
    try {
      const catalog = await getCatalog();
      prewarmState.total = catalog.length;
      const catalogByKey = new Map(catalog.map((it) => [
        it.itemNo || `${it.itemName}|${it.setName || ''}`, it
      ]));
      const failedKeys = [];

      const processItem = async (item) => {
        const imageUrl = normalizeCardImage(item.images?.[0]);
        if (!imageUrl) { prewarmState.skipped++; return; }
        const key = item.itemNo || `${item.itemName}|${item.setName || ''}`;
        const sourceHash = sourceHashOf(imageUrl);
        try {
          const existing = await CardFeature.findOne({ itemNo: key }).select('sourceHash').lean();
          if (existing?.sourceHash === sourceHash) { prewarmState.skipped++; return; }
          // 用原始 URL 查本地映射：Ⓢ 卡在别名表里以原始形式登记，规范化后再查会丢失别名
          const buffer = await fetchImageBuffer(item.images?.[0] || imageUrl);
          const feat = await extractFeatures(buffer);
          await CardFeature.findOneAndUpdate(
            { itemNo: key },
            {
              $set: {
                itemNo: key, itemId: item._id, itemName: item.itemName,
                gameType: item.gameType || [], imageUrl, phash: feat.phash,
                hist: feat.hist, sourceHash, updatedAt: new Date()
              }
            },
            { upsert: true }
          );
          prewarmState.processed++;
        } catch {
          prewarmState.failed++;
          failedKeys.push(key);
        }
      };

      let cursor = 0;
      const worker = async () => {
        while (cursor < catalog.length) {
          await processItem(catalog[cursor++]);
        }
      };
      await Promise.all(Array.from({ length: Math.min(PREWARM_CONCURRENCY, catalog.length) }, worker));

      // 并发较高时 CDN 可能偶发限流，降并发对失败项补跑两轮
      for (let pass = 0; pass < 2 && failedKeys.length; pass++) {
        const retryKeys = [...failedKeys];
        failedKeys.length = 0;
        let retryCursor = 0;
        const retryWorker = async () => {
          while (retryCursor < retryKeys.length) {
            const item = catalogByKey.get(retryKeys[retryCursor++]);
            if (!item) continue;
            prewarmState.failed = Math.max(0, prewarmState.failed - 1);
            await processItem(item);
          }
        };
        await Promise.all(Array.from({ length: Math.min(4, retryKeys.length) }, retryWorker));
      }
    } catch (err) {
      prewarmState.error = err.message;
    } finally {
      prewarmState.running = false;
      prewarmState.finishedAt = new Date();
      invalidateFeatureCache();
    }
  })();

  return { started: true, status: getPrewarmStatus() };
}

// ---------- 云端兜底（可配置，无密钥自动跳过） ----------

async function cloudIdentify(buffer) {
  const apiUrl = process.env.CLOUD_VISION_API_URL;
  const apiKey = process.env.CLOUD_VISION_API_KEY;
  if (!apiUrl || !apiKey) return { enabled: false, candidates: [] };
  try {
    const form = new FormData();
    form.append('image', new Blob([buffer], { type: 'image/jpeg' }), 'card.jpg');
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(20000)
    });
    if (!res.ok) return { enabled: true, candidates: [], error: `HTTP ${res.status}` };
    const json = await res.json();
    return { enabled: true, candidates: Array.isArray(json.candidates) ? json.candidates : [] };
  } catch (err) {
    return { enabled: true, candidates: [], error: err.message };
  }
}

// ---------- 卡组截图：网格切片 + 图像特征匹配 ----------

// 投影峰值查找：局部最大 + 最小间距 + 幅度阈值
function findProjectionPeaks(profile, minDist, minProm) {
  const peaks = [];
  for (let i = 1; i < profile.length - 1; i++) {
    if (profile[i] > profile[i - 1] && profile[i] >= profile[i + 1] && profile[i] >= minProm) {
      if (!peaks.length || i - peaks[peaks.length - 1].i >= minDist) {
        peaks.push({ i, v: profile[i] });
      } else if (profile[i] > peaks[peaks.length - 1].v) {
        peaks[peaks.length - 1] = { i, v: profile[i] };
      }
    }
  }
  return peaks;
}

function smoothProfile(arr, k) {
  return arr.map((_, i) => {
    let s = 0, c = 0;
    for (let j = -k; j <= k; j++) {
      const p = i + j;
      if (p >= 0 && p < arr.length) { s += arr[p]; c++; }
    }
    return c ? s / c : 0;
  });
}

/**
 * 检测卡组截图中的规则卡图网格。
 * 返回 { cols:[x边界], rowSegments:[[y边界...], ...], cellW, cellH, scale }
 * 检测失败返回 null（调用方回退 OCR）。
 */
async function detectCardGrid(buffer) {
  const meta = await sharp(buffer).metadata();
  const W = meta.width || 0, H = meta.height || 0;
  if (W < 200 || H < 400) return null;

  const AW = 540;
  const scale = AW / W;
  const AH = Math.max(1, Math.round(H * scale));
  const { data, info } = await sharp(buffer)
    .resize(AW, AH, { fit: 'fill' }).greyscale().raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  const g = (x, y) => data[y * AW * ch + x * ch];
  const inRange = (v) => Number.isFinite(v);

  // 列检测：图像中段做 x 方向梯度投影
  const y0 = Math.floor(AH * 0.15), y1 = Math.floor(AH * 0.75);
  const colProf = new Float64Array(AW - 1);
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < AW - 1; x++) colProf[x] += Math.abs(g(x + 1, y) - g(x, y));
  }
  const colSm = smoothProfile(Array.from(colProf), 4);
  const colPeaks = findProjectionPeaks(colSm, Math.floor(AW * 0.12), Math.max(...colSm) * 0.25);
  const cols = colPeaks.map((p) => p.i);
  if (cols.length < 3) return null; // 至少 2 列才视为网格
  const colWidths = [];
  for (let i = 0; i < cols.length - 1; i++) colWidths.push(cols[i + 1] - cols[i]);
  const cellW = colWidths.reduce((a, b) => a + b, 0) / colWidths.length;
  if (!inRange(cellW) || cellW < 20) return null;

  // 行检测：列内中心区做 y 方向梯度投影
  const rowProf = new Float64Array(Math.max(1, AH - 1));
  for (let c = 0; c < cols.length - 1; c++) {
    const a = cols[c], b = cols[c + 1];
    const xa = Math.floor(a + (b - a) * 0.25), xb = Math.floor(a + (b - a) * 0.75);
    for (let y = 0; y < AH - 1; y++) {
      for (let x = xa; x < xb; x++) rowProf[y] += Math.abs(g(x, y + 1) - g(x, y));
    }
  }
  const rowSm = smoothProfile(Array.from(rowProf), 3);
  const rowPeaks = findProjectionPeaks(rowSm, Math.floor(AH * 0.03), Math.max(...rowSm) * 0.3);
  const peakIs = rowPeaks.map((p) => p.i);
  const peakMap = new Map(rowPeaks.map((p) => [p.i, p.v]));

  // 行高按卡图宽高比推断（SVE 卡约 宽:高 = 0.7）
  const rowH = cellW * 1.43;

  const findSegment = (minY, maxRows) => {
    let start = null, bestScore = 0, count = 0;
    for (const anchor of peakIs) {
      if (anchor < minY) continue;
      let n = 0, strength = 0;
      for (let k = 0; k < maxRows; k++) {
        const target = anchor + k * rowH;
        let nearest = null, nd = Infinity;
        for (const p of peakIs) {
          const d = Math.abs(p - target);
          if (d < nd) { nd = d; nearest = p; }
        }
        if (nearest !== null && nd < rowH * 0.18) { n++; strength += peakMap.get(nearest) || 0; }
      }
      const score = n * 1000 + strength;
      if (score > bestScore) { bestScore = score; count = n; start = anchor; }
    }
    if (start === null || count < 1) return null;
    const bounds = [];
    for (let k = 0; k <= count; k++) bounds.push(Math.round(start + k * rowH));
    return { bounds, end: bounds[bounds.length - 1] };
  };

  // 第一段：跳过顶部主战者大卡
  const seg1 = findSegment(Math.floor(AH * 0.15), 12);
  if (!seg1) return null;
  const rowSegments = [seg1.bounds];
  // 第二段：在明显间隔之后（进化卡组分区）
  const seg2 = findSegment(seg1.end + Math.floor(rowH * 0.5), 6);
  if (seg2) rowSegments.push(seg2.bounds);

  return { cols, rowSegments, cellW, cellH: rowH, scale };
}

/**
 * 批量识别卡组截图：网格切片 → 逐格图像特征匹配 → 聚合数量。
 * 检测失败或匹配过少时回退 OCR 文本通道。
 */
async function identifyDeckGrid(buffer, opts = {}) {
  const grid = await detectCardGrid(buffer);
  if (!grid) return null;

  const catalog = await getCatalog();
  const gameType = opts.gameType || 'shadowverse-evolve';
  const filteredCatalog = catalog.filter((it) => (it.gameType || []).includes(gameType));
  const catalogKeys = filteredCatalog.map((it) => it.itemNo || `${it.itemName}|${it.setName || ''}`);

  // 从 CardFeature 取该游戏的全量特征（pHash/直方图），按 itemNo 索引
  const feats = await CardFeature.find({ itemNo: { $in: catalogKeys } })
    .select('itemNo phash hist')
    .lean();
  const featByKey = new Map(feats.map((f) => [f.itemNo, f]));
  const catalogByKey = new Map(catalogKeys.map((k, i) => [k, filteredCatalog[i]]));
  if (featByKey.size === 0) return null;

  const featList = [...featByKey.entries()];
  const pad = 4; // 格内边距，避开边框
  const hits = [];

  for (const rowBounds of grid.rowSegments) {
    for (let r = 0; r < rowBounds.length - 1; r++) {
      const top = rowBounds[r], bottom = rowBounds[r + 1];
      for (let c = 0; c < grid.cols.length - 1; c++) {
        const left = grid.cols[c], right = grid.cols[c + 1];
        // 分析坐标 → 原图坐标
        const L = Math.round(left / grid.scale) + pad;
        const T = Math.round(top / grid.scale) + pad;
        const Wd = Math.round((right - left) / grid.scale) - pad * 2;
        const Ht = Math.round((bottom - top) / grid.scale) - pad * 2;
        if (Wd < 20 || Ht < 20) continue;

        let cellBuf;
        try {
          cellBuf = await sharp(buffer).extract({ left: L, top: T, width: Wd, height: Ht }).toBuffer();
        } catch { continue; }
        const feat = await extractFeatures(cellBuf);

        let best = null;
        for (const [key, f] of featList) {
          const ps = phashSimilarity(feat.phash, f.phash || []);
          const hs = histSimilarity(feat.hist, f.hist || []);
          const score = 0.9 * ps + 0.1 * hs;
          if (!best || score > best.score) best = { key, score, ps, hs };
        }
        // 低分格丢弃（二维码/标题/空白区）
        if (best && best.score >= 0.66) {
          const item = catalogByKey.get(best.key);
          if (item) hits.push({ item, score: best.score, row: r, col: c });
        }
      }
    }
  }

  if (hits.length < 5) return null; // 匹配太少，视为检测失败

  // 聚合：按卡名合并（同名不同版本视为同一张，避免数量被拆散），取最高分版本为代表
  const merged = new Map();
  for (const h of hits) {
    const key = normalizeText(h.item.itemName) || h.item.itemNo || String(h.item._id);
    const prev = merged.get(key);
    if (prev) {
      prev.count += 1;
      if (h.score > prev.bestScore) { prev.bestScore = h.score; prev.item = h.item; }
    } else {
      merged.set(key, { item: h.item, count: 1, bestScore: h.score });
    }
  }

  const LOW_CONF = 0.72;
  const cards = [...merged.values()]
    .map((h) => ({
      ...toCandidate(h.item, h.bestScore, 'grid'),
      count: h.count,
      occurrences: h.count,
      confidence: Math.round(h.bestScore * 1000) / 1000,
      lowConfidence: h.bestScore < LOW_CONF
    }))
    .sort((a, b) => b.count - a.count || b.confidence - a.confidence)
    .slice(0, 60);

  return {
    success: true,
    cards,
    ocrText: '',
    meta: {
      mode: 'grid',
      catalogCount: filteredCatalog.length,
      cloudEnabled: false,
      grid: {
        cols: grid.cols.length - 1,
        rows: grid.rowSegments.reduce((s, seg) => s + seg.length - 1, 0),
        cells: hits.length,
        cellW: Math.round(grid.cellW / grid.scale),
        cellH: Math.round(grid.cellH / grid.scale)
      }
    }
  };
}

// ---------- 主识别流程 ----------

function toCandidate(item, score, source) {
  return {
    itemNo: item.itemNo || '',
    itemName: item.itemName || '',
    gameType: item.gameType || [],
    itemType: item.itemType || '',
    rarity: item.rarity || '',
    originalRarity: item.originalRarity || '',
    manaCost: item.manaCost ?? 0,
    profession: item.profession || '',
    setName: item.setName || '',
    imageUrl: normalizeCardImage(item.images?.[0]) || '',
    score: Math.round(score * 1000) / 1000,
    matchSource: source,
    inventoryId: item._id ? String(item._id) : null
  };
}

/**
 * 识别上传图片，返回 Top N 候选卡。
 * @param {Buffer} buffer 上传图片
 * @param {object} opts { topN, useOcr, useImage, useCloud, gameType }
 */
async function identify(buffer, opts = {}) {
  const topN = Math.min(Math.max(Number(opts.topN) || 8, 1), 20);
  const useOcr = opts.useOcr !== false;
  const useImage = opts.useImage !== false;
  // 摄像头/实时识别传 fast=1：图像高置信时跳过耗时数秒的 OCR；不确定时仍走完整 OCR 兜底
  const fast = opts.fast === true || opts.fast === '1' || opts.fast === 'true';
  const catalog = await getCatalog();
  const filteredCatalog = opts.gameType
    ? catalog.filter((it) => (it.gameType || []).includes(opts.gameType))
    : catalog;

  const merged = new Map(); // key -> { item, score, ocrScore, imageScore, sources:Set }

  const addCandidate = (item, score, source) => {
    const key = item.itemNo || `${item.itemName}|${item.setName || ''}`;
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, {
        item,
        score,
        ocrScore: source === 'ocr' ? score : 0,
        imageScore: source === 'image' ? score : 0,
        sources: new Set([source])
      });
      return;
    }
    prev.sources.add(source);
    if (source === 'ocr') prev.ocrScore = Math.max(prev.ocrScore, score);
    if (source === 'image') prev.imageScore = Math.max(prev.imageScore, score);
    // 图像与 OCR 同时命中时，以更高的一侧作为展示分
    prev.score = Math.max(prev.ocrScore, prev.imageScore);
  };

  // 1) 图像特征比对（走内存索引，通常 100~300ms；先于 OCR，为 fast 模式创造跳过 OCR 的机会）
  let featureCount = 0;
  let imageBest = 0;
  let imageSecond = 0;
  let imageScored = false;
  if (useImage) {
    const featureIndex = await getFeatureIndex();
    featureCount = featureIndex.size;
    // 兜底：首次部署/索引被清空时惰性触发一次预处理，避免图像比对长期处于空库状态。
    if (featureCount === 0 && !prewarmState.running && Date.now() - autoPrewarmAt > 10 * 60 * 1000) {
      autoPrewarmAt = Date.now();
      prewarmFeatures();
    }
    if (featureCount > 0) {
      const windows = await extractMultiWindowFeatures(buffer);
      const imageResults = [];
      for (const item of filteredCatalog) {
        const key = item.itemNo || `${item.itemName}|${item.setName || ''}`;
        const feat = featureIndex.get(key);
        if (!feat) continue;
        const score = bestWindowSimilarity(windows, feat);
        if (score > 0.55) imageResults.push({ item, score });
      }
      imageResults.sort((a, b) => b.score - a.score);
      imageScored = true;
      imageBest = imageResults[0]?.score || 0;
      imageSecond = imageResults[1]?.score || 0;
      for (const r of imageResults.slice(0, topN * 2)) addCandidate(r.item, r.score, 'image');
    }
  }

  // 2) OCR 文本匹配：fast 且图像高置信时跳过；否则先主图 OCR，未强命中再补底部卡号
  let ocrText = '';
  let ocrMajorityHint = null;
  let ocrSkipped = false;
  let provisional = false;
  const applyOcrMatches = () => {
    const ocrMatches = matchByText(ocrText, filteredCatalog, topN * 2);
    if (ocrMatches.length) {
      // OCR 噪声常把短名匹配到多个 IP；候选里占多数的 IP 作为弱线索
      const counts = new Map();
      for (const r of ocrMatches.slice(0, 10)) {
        const g = r.item.gameType?.[0];
        if (g) counts.set(g, (counts.get(g) || 0) + 1);
      }
      const [topGame, count] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] || [];
      if (topGame && count >= 2) ocrMajorityHint = topGame;
    }
    for (const r of ocrMatches) addCandidate(r.item, r.score, 'ocr');
    return ocrMatches[0]?.score || 0;
  };
  if (useOcr) {
    const fastMatch = fast && imageScored ? classifyFastImageMatch(imageBest, imageSecond) : 'none';
    if (fastMatch !== 'none') {
      ocrSkipped = true;
      provisional = fastMatch === 'provisional';
    } else {
      try {
        ocrText = await recognizeTextPrimary(buffer);
        const bestOcr = applyOcrMatches();
        // 主图 OCR 已强命中时不再跑底部卡号识别（省一次 Tesseract）；不满足再补跑
        if (bestOcr < 0.9) {
          const bottomText = await recognizeTextBottom(buffer);
          if (bottomText) {
            ocrText += '\n' + bottomText;
            applyOcrMatches();
          }
        }
      } catch (err) {
        // OCR 失败降级到纯图像比对
      }
    }
  }

  const gameHint = detectGameHint(ocrText) || ocrMajorityHint;
  const ocrNorm = normalizeText(ocrText);
  const ocrNo = ocrNorm.toUpperCase().replace(/[^A-Z0-9]/g, '');

  // 3) 云端兜底：本地最高分偏低且已配置时启用
  let cloud = { enabled: false, candidates: [] };
  const localBest = Math.max(0, ...[...merged.values()].map((c) => c.score));
  if (opts.useCloud !== false && localBest < 0.6) {
    cloud = await cloudIdentify(buffer);
  }

  // 排序分与展示分分开：展示分保持原始相似度，排序时叠加图像证据/IP 线索/卡名具体度
  const ranked = [...merged.values()].map((c) => {
    const nameLen = normalizeText(c.item.itemName).length;
    const no = normalizeText(c.item.itemNo).toUpperCase().replace(/[^A-Z0-9]/g, '');
    let rank = c.score;
    if (c.imageScore > 0) rank += 0.15 + c.imageScore * 0.15;
    if (c.ocrScore > 0) rank += Math.min(0.06, nameLen * 0.008);
    if (gameHint && (c.item.gameType || []).includes(gameHint)) rank += 0.12;
    if (no && no.length >= 4 && ocrNo.includes(no)) rank += 0.1;
    return { ...c, rank, nameLen };
  });
  ranked.sort((a, b) =>
    b.rank - a.rank ||
    b.imageScore - a.imageScore ||
    b.nameLen - a.nameLen
  );
  const results = ranked
    .map((c) => toCandidate(c.item, c.score, [...c.sources].join('+')))
    .slice(0, topN);

  return {
    success: true,
    candidates: results,
    meta: {
      ocrText: ocrText.slice(0, 500),
      featureCount,
      cloudEnabled: cloud.enabled,
      localBest: Math.round(localBest * 1000) / 1000,
      fast,
      ocrSkipped,
      provisional,
      mode: ocrSkipped ? (provisional ? 'fast-image-provisional' : 'fast-image') : 'full'
    }
  };
}

/**
 * 批量识别卡组截图：OCR 提取所有文本 → 按行/滑窗匹配卡库 → 汇总候选与出现次数。
 * 卡组截图里每张卡很小，pHash 整图比对无意义，故以 OCR 文本匹配为主。
 * @returns {{ success, cards:[{item, occurrences, confidence}], ocrText }}
 */
async function identifyBatchOcr(buffer, opts = {}) {
  const catalog = await getCatalog();
  const filteredCatalog = opts.gameType
    ? catalog.filter((it) => (it.gameType || []).includes(opts.gameType))
    : catalog;
  const rawText = await recognizeTextRaw(buffer);

  // 逐行清洗后与卡库匹配；同时统计每张卡在文本中出现的次数作为建议数量
  const lines = String(rawText).split(/[\r\n]+/).map((l) => normalizeText(l)).filter((l) => l.length >= 2);
  const hitMap = new Map(); // key -> { item, count, bestScore }

  const consider = (queryLine) => {
    if (!queryLine || queryLine.length < 2) return;
    let best = null;
    for (const item of filteredCatalog) {
      const name = normalizeText(item.itemName);
      const no = normalizeText(item.itemNo);
      if (!name || name.length < 2) continue;
      let score = 0;
      if (queryLine === name || (no && queryLine === no)) score = 1;
      else if (queryLine.includes(name) && name.length >= 2) score = 0.95;
      else if (name.includes(queryLine) && queryLine.length >= 3) score = 0.88;
      else {
        const maxLen = Math.max(queryLine.length, name.length, 1);
        score = Math.max(0, 1 - editDistance(queryLine, name) / maxLen) * 0.75;
      }
      if (!best || score > best.score) best = { item, score };
    }
    if (best && best.score >= 0.8) {
      const key = best.item.itemNo || `${best.item.itemName}|${best.item.setName || ''}`;
      const prev = hitMap.get(key);
      if (prev) {
        prev.count += 1;
        prev.bestScore = Math.max(prev.bestScore, best.score);
      } else {
        hitMap.set(key, { item: best.item, count: 1, bestScore: best.score });
      }
    }
  };

  lines.forEach(consider);

  // 长行（整段卡名粘连）再按卡名在文本中直接查找一次，补充被换行拆断的卡名
  const joined = normalizeText(rawText);
  for (const item of filteredCatalog) {
    const name = normalizeText(item.itemName);
    if (name && name.length >= 3 && joined.includes(name)) {
      const key = item.itemNo || `${item.itemName}|${item.setName || ''}`;
      const occurrences = joined.split(name).length - 1;
      const prev = hitMap.get(key);
      if (!prev) {
        hitMap.set(key, { item, count: occurrences, bestScore: 0.95 });
      } else if (occurrences > prev.count) {
        prev.count = occurrences;
      }
    }
  }

  const cards = [...hitMap.values()]
    .map((h) => ({ ...toCandidate(h.item, h.bestScore, 'ocr'), occurrences: Math.max(1, h.count) }))
    .sort((a, b) => b.occurrences - a.occurrences || b.score - a.score)
    .slice(0, 60);

  return { success: true, cards, ocrText: rawText.slice(0, 2000), meta: { catalogCount: filteredCatalog.length, cloudEnabled: false, mode: 'ocr' } };
}

/**
 * 批量识别入口：优先网格切片+图像特征匹配（适合卡图网格截图），
 * 失败/无结果时回退 OCR 文本通道（适合文本清单截图）。
 */
async function identifyBatch(buffer, opts = {}) {
  if (opts.useGrid !== false) {
    try {
      const gridResult = await identifyDeckGrid(buffer, opts);
      if (gridResult) return gridResult;
    } catch (err) {
      console.warn('网格识别失败，回退 OCR:', err.message);
    }
  }
  return identifyBatchOcr(buffer, opts);
}

module.exports = {
  identify,
  identifyBatch,
  identifyBatchOcr,
  identifyDeckGrid,
  detectCardGrid,
  prewarmFeatures,
  getPrewarmStatus,
  getCatalog,
  invalidateCatalog,
  invalidateFeatureCache,
  isConfidentImageMatch,
  classifyFastImageMatch,
  FAST_IMAGE_MIN_SCORE,
  FAST_IMAGE_MIN_GAP,
  FAST_IMAGE_AMBIGUOUS_MIN,
  FAST_IMAGE_PROVISIONAL_SCORE,
  recognizeText,
  recognizeTextRaw,
  matchByText,
  detectGameHint,
  cloudIdentify,
  normalizeCardImage,
  fetchImageBuffer,
  terminateOcrWorker,
  getOcrWorker
};
