/**
 * 构建本地卡图库：数据库导出 URL -> 回源下载 -> 转 WebP -> 生成前端映射表
 *
 * 用法：
 *   node scripts/build-card-library.cjs                # 全量构建（跳过已存在的图）
 *   node scripts/build-card-library.cjs --limit 200    # 只处理前 200 张（调试用）
 *   node scripts/build-card-library.cjs --force        # 覆盖已存在的图
 *   node scripts/build-card-library.cjs --thumbs-only  # 仅从已有主图生成缩略图（无需回源/数据库）
 *
 * 产物：
 *   public/card-library/<sha1>.webp        本地卡图（WebP）
 *   public/card-library-thumb/<sha1>.webp  220px 缩略图（中等卡图，约为主图 19%）
 *   public/card-library-micro/<sha1>.webp  120px 迷你图（40px 级小卡，约为主图 6%）
 *   public/card-library-map.json           URL -> 本地文件名 映射表（前端加载）
 *
 * 依赖：mongoose / dotenv（后端已有），sharp（新增 devDependency，仅构建时用）
 * 说明：图库目录与 map.json 都加入 .gitignore，不进 git；部署后在服务器执行本脚本生成。
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

let sharp;
try {
  sharp = require('sharp');
} catch {
  console.error('缺少 sharp，请先执行：npm install');
  process.exit(1);
}

const ROOT = path.resolve(__dirname, '..');
// 图库必须放在 frontend/public 下，Vite 构建时才会原样复制进 frontend/dist
const LIB_DIR = path.join(ROOT, 'frontend', 'public', 'card-library');
const DIST_LIB_DIR = path.join(ROOT, 'frontend', 'dist', 'card-library');
const THUMB_DIR = path.join(ROOT, 'frontend', 'public', 'card-library-thumb');
const DIST_THUMB_DIR = path.join(ROOT, 'frontend', 'dist', 'card-library-thumb');
const MICRO_DIR = path.join(ROOT, 'frontend', 'public', 'card-library-micro');
const DIST_MICRO_DIR = path.join(ROOT, 'frontend', 'dist', 'card-library-micro');
const MAP_FILE = path.join(ROOT, 'frontend', 'public', 'card-library-map.json');
const URL_FILE = path.join(ROOT, 'output', 'all-card-urls.txt');
const ALIAS_FILE = path.join(__dirname, 'card-url-aliases.json');

// 数据库里存错的 URL -> 源站真实 URL。下载用真实地址，但以错误 URL 的 SHA1 命名，
// 使前端拿到错误 URL 时也能命中本地图库（不必改数据库）。
let URL_ALIASES = {};
try {
  const aliasData = JSON.parse(fs.readFileSync(ALIAS_FILE, 'utf8'));
  URL_ALIASES = aliasData.aliases || {};
} catch {
  console.warn('[card-library] 未找到别名表，跳过 URL 别名');
}

const ALLOWED_HOSTS = new Set([
  'shadowverse-evolve.com',
  'en.shadowverse-evolve.com',
  'cdn.playloltcg.com',
]);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const MAX_CONCURRENT = 12;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const WEBP_QUALITY = 80;
const THUMB_VARIANTS = [
  { dir: MICRO_DIR, distDir: DIST_MICRO_DIR, width: 120, quality: 62 },
  { dir: THUMB_DIR, distDir: DIST_THUMB_DIR, width: 220, quality: 72 },
];

const args = process.argv.slice(2);
const argVal = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const LIMIT = Number(argVal('--limit', '0'));
const FORCE = args.includes('--force');
const THUMBS_ONLY = args.includes('--thumbs-only');

const sha1 = url => crypto.createHash('sha1').update(url).digest('hex');

// ---------- 1. 从数据库导出所有卡图 URL ----------
async function exportUrls() {
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const collections = await db.listCollections().toArray();
  const urls = new Set();

  const walk = v => {
    if (!v) return;
    if (typeof v === 'string') {
      if (/^https?:\/\//i.test(v)) {
        try {
          if (ALLOWED_HOSTS.has(new URL(v).hostname.toLowerCase())) urls.add(v);
        } catch {}
      }
      return;
    }
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (typeof v === 'object' && !(v instanceof Date)) Object.values(v).forEach(walk);
  };

  // 只扫描包含图片字段的集合，避免把头像/数据 URL 都卷进来
  const IMAGE_KEYS = /^(images?|imageRemote|image|coverImage|cardImage)$/i;
  for (const c of collections) {
    const docs = await db.collection(c.name).find({}).toArray();
    for (const d of docs) {
      for (const [k, v] of Object.entries(d)) {
        if (IMAGE_KEYS.test(k)) walk(v);
      }
    }
  }
  await mongoose.disconnect();

  fs.mkdirSync(path.dirname(URL_FILE), { recursive: true });
  fs.writeFileSync(URL_FILE, [...urls].sort().join('\n'));
  return [...urls].sort();
}

// ---------- 2. 与后端 imageProxy 一致的候选变体 ----------
function fallbackUrls(url) {
  // 关键：在原始字符串（decode 后）层面生成变体。
  // 若直接用 new URL(url).pathname，特殊字符（如 ⓢ）会被编码成 %E2%93%A2，
  // 导致字符串替换失效。这里先解码拿到真实 Unicode，最后再编码回去。
  let decoded;
  try { decoded = decodeURIComponent(url); } catch { decoded = url; }
  const parsed = new URL(decoded);
  const origin = parsed.origin;
  const fullPath = decoded.slice(origin.length);
  const slash = fullPath.lastIndexOf('/');
  const prefix = fullPath.slice(0, slash + 1);
  const file = fullPath.slice(slash + 1);
  const dir = prefix.split('/').filter(Boolean).pop() || '';
  const dirPrefix = prefix.slice(0, prefix.lastIndexOf(dir));

  const dot = file.lastIndexOf('.');
  const stem = dot > 0 ? file.slice(0, dot) : file;
  const ext = dot > 0 ? file.slice(dot) : '';

  const fileStems = new Set([stem]);
  if (stem.includes('-')) {
    fileStems.add(stem.replace(/-/g, '_'));
    fileStems.add(stem.replace(/-/g, ''));
  }
  if (/^[a-z]/.test(stem)) fileStems.add(stem.toUpperCase());
  // ⓢ 特殊字符：ldⓢ01 -> lds01（数据库里存错的历史命名）
  if (stem.includes('ⓢ')) {
    fileStems.add(stem.replace(/ⓢ/g, 's'));
    fileStems.add(stem.replace(/ⓢ/g, 'S'));
  }
  // 常见真实后缀：_front / -2 / re / 补零 等
  fileStems.add(stem + '_front');
  fileStems.add(stem + '-2');
  fileStems.add(stem + 're');

  const dirNames = new Set([dir]);
  if (/^[A-Z]+\d+[A-Z]$/.test(dir)) dirNames.add(dir.slice(0, -1) + dir.slice(-1).toLowerCase());
  const dsd = dir.match(/^(DSD\d+)[AB]$/);
  if (dsd) dirNames.add(dsd[1]);

  const candidates = [];
  const seen = new Set([`${dir}/${file}`]);
  const add = (d, f) => {
    const key = `${d}/${f}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(origin + encodeURI(`${dirPrefix}/${d}/${f}${ext}`));
  };
  for (const s of fileStems) add(dir, s);
  for (const d of dirNames) add(d, stem);
  for (const d of dirNames) for (const s of fileStems) add(d, s);
  return candidates;
}

async function fetchImage(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
      Referer: `https://${new URL(url).hostname}/`,
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(20000),
  });
  if (res.status >= 300 && res.status < 400) throw new Error('redirect');
  if (!res.ok || !res.body) throw new Error(`status ${res.status}`);
  const ct = res.headers.get('content-type') || '';
  if (!ct.startsWith('image/')) throw new Error('not image');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_IMAGE_BYTES) throw new Error('too large');
  return buf;
}

// ---------- 3. 生成 120px 迷你图 / 220px 缩略图（按展示尺寸分档，显著降低公网流量） ----------
async function generateThumb(name, { force = false } = {}) {
  const src = path.join(LIB_DIR, name);
  let created = false;
  let buf = null;
  for (const variant of THUMB_VARIANTS) {
    const out = path.join(variant.dir, name);
    // 已部署环境直接同步一份到 dist，避免仅为了缩略图重跑整次 Vite 构建（会重复复制 680MB 主图）
    const distOut = fs.existsSync(path.dirname(variant.distDir)) ? path.join(variant.distDir, name) : null;
    const ready = fs.existsSync(out) && fs.statSync(out).size > 0;
    const distReady = !distOut || (fs.existsSync(distOut) && fs.statSync(distOut).size > 0);
    if (!force && ready && distReady) continue;

    if (!buf) buf = await fs.promises.readFile(src);
    const img = await sharp(buf)
      .resize({ width: variant.width, withoutEnlargement: true })
      .webp({ quality: variant.quality, effort: 4 })
      .toBuffer();
    await fs.promises.mkdir(variant.dir, { recursive: true });
    await fs.promises.writeFile(out, img);
    if (distOut) {
      await fs.promises.mkdir(variant.distDir, { recursive: true });
      await fs.promises.writeFile(distOut, img);
    }
    created = true;
  }
  return created;
}

async function buildThumbsOnly() {
  const names = fs.readdirSync(LIB_DIR).filter(f => f.endsWith('.webp'));
  const total = names.length;
  const queue = [...names];
  let ok = 0, fail = 0, done = 0;
  const worker = async () => {
    while (queue.length) {
      const name = queue.shift();
      try {
        if (await generateThumb(name, { force: FORCE })) ok += 1;
      } catch {
        fail += 1;
      }
      done += 1;
      if (done % 500 === 0 || done === total) {
        console.log(`缩略图进度 ${done}/${total}  新增 ${ok} 失败 ${fail}`);
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  console.log(`\n缩略图完成：总数 ${total}，新增 ${ok}，失败 ${fail}`);
  for (const variant of THUMB_VARIANTS) {
    console.log(`档位 ${variant.width}px：${variant.dir}`);
    if (fs.existsSync(variant.distDir)) console.log(`已同步：${variant.distDir}`);
  }
}

// ---------- 4. 下载 + 转换（带并发队列） ----------
async function main() {
  fs.mkdirSync(LIB_DIR, { recursive: true });
  if (THUMBS_ONLY) return buildThumbsOnly();

  let urls;
  if (fs.existsSync(URL_FILE) && !args.includes('--refresh-urls')) {
    urls = fs.readFileSync(URL_FILE, 'utf8').split('\n').filter(Boolean);
    console.log(`复用已导出 URL：${urls.length} 条（--refresh-urls 可强制重导）`);
  } else {
    urls = await exportUrls();
    console.log(`数据库导出 URL：${urls.length} 条`);
  }
  if (LIMIT > 0) urls = urls.slice(0, LIMIT);

  let active = 0;
  const queue = [...urls];
  let ok = 0, skip = 0, fail = 0;
  const failedUrls = [];

  async function worker() {
    while (queue.length) {
      const url = queue.shift();
      const name = sha1(url) + '.webp';
      const out = path.join(LIB_DIR, name);
      if (!FORCE && fs.existsSync(out) && fs.statSync(out).size > 0) {
        skip += 1;
        continue;
      }
      let buf;
      // 若该 URL 在别名表中（数据库存错），直接用真实地址回源，省去无谓的 404 探测
      const alias = URL_ALIASES[url];
      if (alias) {
        try { buf = await fetchImage(alias); } catch (e) { /* 继续走原始/变体兜底 */ }
      }
      if (!buf) {
        try {
          buf = await fetchImage(url);
        } catch (e) {
          let last = e;
          for (const c of fallbackUrls(url)) {
            try { buf = await fetchImage(c); last = null; break; } catch (err) { last = err; }
          }
          if (!buf) { fail += 1; failedUrls.push(`${url} | ${last && last.message}`); continue; }
        }
      }
      try {
        const webp = await sharp(buf).webp({ quality: WEBP_QUALITY, effort: 4 }).toBuffer();
        await fs.promises.writeFile(out, webp);
        // 已部署环境直接同步一份主图到 dist，补库后无需重跑整次 Vite 构建（会重复复制 680MB 主图）
        const distOut = fs.existsSync(path.dirname(DIST_LIB_DIR)) ? path.join(DIST_LIB_DIR, name) : null;
        if (distOut) await fs.promises.writeFile(distOut, webp);
        await generateThumb(name, { force: FORCE });
        ok += 1;
      } catch (e) {
        fail += 1;
        failedUrls.push(`${url} | convert: ${e.message}`);
      }
      if ((ok + fail) % 100 === 0) {
        console.log(`进度 ${ok + fail + skip}/${urls.length}  成功 ${ok} 跳过 ${skip} 失败 ${fail}`);
      }
    }
  }

  const workers = Array.from({ length: MAX_CONCURRENT }, worker);
  await Promise.all(workers);

  // 只把成功落盘的 URL 写入映射表
  const map = {};
  for (const url of urls) {
    const name = sha1(url) + '.webp';
    const out = path.join(LIB_DIR, name);
    if (fs.existsSync(out) && fs.statSync(out).size > 0) map[url] = name;
  }
  fs.writeFileSync(MAP_FILE, JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), files: map }));

  console.log(`\n完成：成功 ${ok}，跳过 ${skip}，失败 ${fail}`);
  console.log(`本地图库：${LIB_DIR}`);
  console.log(`映射表：${MAP_FILE}（${Object.keys(map).length} 条）`);
  if (failedUrls.length) {
    fs.writeFileSync(path.join(ROOT, 'output', 'card-library-failed.txt'), failedUrls.join('\n'));
    console.log(`失败清单：output/card-library-failed.txt`);
  }
}

main().catch(e => { console.error(e.stack || e.message); process.exit(1); });
