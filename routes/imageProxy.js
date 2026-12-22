const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dns = require('dns/promises');
const net = require('net');

// 可选的图片转码兜底：新入库的卡图若尚未跑 build-card-library.cjs 本地化，
// 代理会把源站 1~2MB 的 PNG 压成 WebP，避免单张图打满低带宽公网。
// sharp 为可选依赖，缺失时自动跳过转码，保持原链路可用。
let sharp;
try {
  sharp = require('sharp');
} catch {
  sharp = null;
}
const MIN_OPTIMIZE_BYTES = 200 * 1024;
const OPTIMIZE_MAX_WIDTH = 1000;

async function optimizeImage(result) {
  if (!sharp || !result) return result;
  if (result.contentType === 'image/webp' || result.buffer.length < MIN_OPTIMIZE_BYTES) return result;
  if (!/^image\/(png|jpeg|jpg)$/i.test(result.contentType)) return result;
  try {
    const optimized = await sharp(result.buffer)
      .resize({ width: OPTIMIZE_MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: 80, effort: 4 })
      .toBuffer();
    if (optimized.length >= result.buffer.length * 0.9) return result;
    return { contentType: 'image/webp', buffer: optimized };
  } catch {
    return result;
  }
}

const router = express.Router();

// 允许代理的卡图域名，避免被当作开放代理使用
const ALLOWED_HOSTS = new Set([
  'shadowverse-evolve.com',
  'en.shadowverse-evolve.com',
  'cdn.playloltcg.com',
]);

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// 白名单域名若被 DNS 劫持/重绑定到内网地址，代理会成为内网探测跳板。
// 回源前解析全部地址并拒绝私网/环回/链路本地/元数据地址。
function isPrivateAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const parts = address.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    if (parts[0] === 192 && parts[1] === 0 && parts[2] === 0) return true;
    return false;
  }
  if (family === 6) {
    const lower = address.toLowerCase();
    return lower === '::1' || lower === '::' || lower.startsWith('fc') ||
      lower.startsWith('fd') || lower.startsWith('fe80') || lower.startsWith('::ffff:127.');
  }
  return true;
}

async function assertPublicHost(hostname) {
  const addresses = await dns.lookup(hostname, { all: true });
  if (!addresses.length || addresses.some(a => isPrivateAddress(a.address))) {
    throw new Error('不允许代理内网地址');
  }
}

// 三级缓存：内存热缓存 -> 磁盘持久缓存 -> 上游源站
// 卡池 6351 张图全部放内存会占几个 GB，因此内存只留少量热点，其余落盘。
const CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 256;
const MAX_DISK_ENTRIES = 5000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
// 回源并发：从 16 提到 32，缩短冷图批量加载的排队时间。
// 上限受源站承受能力约束——再高容易触发限流/封禁，故不再往上加。
// 命中缓存的请求不进此队列（直接内存/磁盘返回），因此该值只影响冷图回源。
const MAX_CONCURRENT = 32;
const CACHE_DIR = path.resolve(__dirname, '../output/image-cache');
fs.mkdirSync(CACHE_DIR, { recursive: true });

let active = 0;
const queue = [];
const cache = new Map();
const inflight = new Map();
const notFound = new Map();
const variantHints = new Map(); // 盒名目录 -> 正确的文件名/目录变体，避免每张图都先 404 一次
let diskWrites = 0;

// 给无 TTL 的提示 Map 加上限，防止长期运行内存缓慢增长
const MAX_HINT_ENTRIES = 2000;
function setBounded(map, key, value) {
  if (map.size >= MAX_HINT_ENTRIES && !map.has(key)) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function pump() {
  while (active < MAX_CONCURRENT && queue.length > 0) {
    const job = queue.shift();
    active += 1;
    job().finally(() => {
      active -= 1;
      pump();
    });
  }
}

function fetchImage(url) {
  return new Promise((resolve, reject) => {
    queue.push(async () => {
      try {
        const upstream = await fetch(url, {
          headers: {
            'User-Agent': UA,
            Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
            Referer: `https://${new URL(url).hostname}/`,
          },
          redirect: 'manual', // 禁止跟随重定向，避免白名单域名 302 到内网
          signal: AbortSignal.timeout(15000),
        });

        if (upstream.status >= 300 && upstream.status < 400) {
          throw new Error('源站重定向已拒绝');
        }
        if (upstream.status === 404) throw new Error('源站返回 404');
        if (!upstream.ok || !upstream.body) {
          throw new Error(`源站返回 ${upstream.status}`);
        }

        const contentType = upstream.headers.get('content-type') || 'image/png';
        if (!contentType.startsWith('image/')) {
          throw new Error('源站返回的不是图片');
        }
        const declared = Number(upstream.headers.get('content-length') || 0);
        if (declared > MAX_IMAGE_BYTES) throw new Error('图片过大');

        const reader = upstream.body.getReader();
        const chunks = [];
        let size = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > MAX_IMAGE_BYTES) {
            await reader.cancel();
            throw new Error('图片过大');
          }
          chunks.push(Buffer.from(value));
        }
        resolve({ buffer: Buffer.concat(chunks), contentType });
      } catch (error) {
        reject(error);
      }
    });
    pump();
  });
}

// 生成卡图地址的候选变体，覆盖两类历史数据问题：
//  1) 早期卡图用连字符（bp01-t12.png），源站实际文件用下划线（bp01_t12.png）
//  2) 联动盒目录大小写与源站不一致：库中 CSD02A/B/C、CSD03A/B 用全大写，
//     源站要求首字母大写（CSD02a）；DSD01A/B 源站统一放在 DSD01 目录下
function fallbackUrls(url) {
  const parsed = new URL(url);
  const segments = parsed.pathname.split('/');
  const file = segments.pop() || '';
  const dir = segments.pop() || ''; // 盒名目录，如 CSD02A / DSD01A / BP22
  const prefix = segments.join('/');

  const fileNames = new Set();
  if (file.includes('-')) {
    fileNames.add(file.replace('-', '_'));
    fileNames.add(file.replace(/-/g, '_'));
  }
  // SD01~SD06 等职业主战盒：源站文件名主体大写但扩展名仍小写
  // 库中为 sd02-001.png，源站为 SD02-001.png
  if (/^[a-z]/.test(file)) {
    const dot = file.lastIndexOf('.');
    const stem = dot > 0 ? file.slice(0, dot) : file;
    const ext = dot > 0 ? file.slice(dot) : '';
    fileNames.add(stem.toUpperCase() + ext);
  }

  const dirNames = new Set();
  // CSD02A -> CSD02a, CSD03B -> CSD03b（末位 A-Z 转小写）
  if (/^[A-Z]+\d+[A-Z]$/.test(dir)) dirNames.add(dir.slice(0, -1) + dir.slice(-1).toLowerCase());
  // DSD01A / DSD01B -> DSD01（源站不分子目录，文件名本身带 a/b）
  const dsd = dir.match(/^(DSD\d+)[AB]$/);
  if (dsd) dirNames.add(dsd[1]);

  const originalFile = file;
  const originalDir = dir;
  const candidates = [];
  const seen = new Set([`${originalDir}/${originalFile}`]);
  const add = (d, f) => {
    const key = `${d}/${f}`;
    if (seen.has(key)) return;
    seen.add(key);
    const candidate = new URL(parsed.toString());
    candidate.pathname = `${prefix}/${d}/${f}`;
    candidates.push(candidate.toString());
  };

  for (const f of fileNames) add(originalDir, f);
  for (const d of dirNames) add(d, originalFile);
  // 组合：盒名变体 × 文件名变体（如 DSD01A/csd01a-001.png -> DSD01/csd01a_001.png）
  for (const d of dirNames) for (const f of fileNames) add(d, f);

  return candidates;
}

function dirKey(url) {
  const parts = new URL(url).pathname.split('/');
  return parts.slice(0, -1).join('/');
}

// 判断命中的地址相对原始地址属于哪种变体，供同盒其它卡图优先使用
function variantKey(originalUrl, hitUrl) {
  if (originalUrl === hitUrl) return 'original';
  const a = new URL(originalUrl);
  const b = new URL(hitUrl);
  const aParts = a.pathname.split('/');
  const bParts = b.pathname.split('/');
  const aFile = aParts.pop();
  const bFile = bParts.pop();
  if (aParts.join('/') !== bParts.join('/')) return `dir:${bParts[bParts.length - 1]}`;
  if (aFile.replace(/-/g, '_') === bFile) return 'underscore';
  if (aFile.toUpperCase() === bFile) return 'uppercase';
  return 'file';
}

function orderedCandidates(url) {
  const all = [url, ...fallbackUrls(url)];
  const hint = variantHints.get(dirKey(url));
  if (!hint) return all;
  const match = all.filter(u => variantKey(url, u) === hint);
  const rest = all.filter(u => variantKey(url, u) !== hint);
  return match.concat(rest);
}

function setCache(url, result) {
  cache.set(url, { ...result, expires: Date.now() + CACHE_TTL });
  if (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
}

function diskPath(url) {
  return path.join(CACHE_DIR, crypto.createHash('sha1').update(url).digest('hex'));
}

async function readDisk(url) {
  const file = diskPath(url);
  try {
    const stat = await fs.promises.stat(file);
    if (Date.now() - stat.mtimeMs > CACHE_TTL) return null;
    const data = await fs.promises.readFile(file);
    const sep = data.indexOf(0x0a);
    if (sep < 0) return null;
    const result = {
      contentType: data.slice(0, sep).toString(),
      buffer: data.slice(sep + 1),
    };
    fs.promises.utimes(file, new Date(), new Date()).catch(() => {});
    return result;
  } catch {
    return null;
  }
}

async function writeDisk(url, result) {
  const file = diskPath(url);
  try {
    await fs.promises.writeFile(file, Buffer.concat([Buffer.from(result.contentType + '\n'), result.buffer]));
    diskWrites += 1;
    if (diskWrites % 100 === 0) void pruneDisk();
  } catch (error) {
    console.warn('[image-proxy] 磁盘缓存写入失败:', error.message);
  }
}

async function pruneDisk() {
  try {
    const files = await fs.promises.readdir(CACHE_DIR);
    if (files.length <= MAX_DISK_ENTRIES) return;
    const stats = await Promise.all(files.map(async name => {
      const file = path.join(CACHE_DIR, name);
      try { return { file, mtime: (await fs.promises.stat(file)).mtimeMs }; } catch { return null; }
    }));
    const valid = stats.filter(Boolean).sort((a, b) => a.mtime - b.mtime);
    for (const item of valid.slice(0, valid.length - MAX_DISK_ENTRIES)) {
      await fs.promises.unlink(item.file).catch(() => {});
    }
  } catch (error) {
    console.warn('[image-proxy] 磁盘缓存清理失败:', error.message);
  }
}

async function getImage(url) {
  const cached = cache.get(url);
  if (cached && cached.expires > Date.now()) return cached;

  if (inflight.has(url)) return inflight.get(url);
  const task = (async () => {
    const disk = await readDisk(url);
    if (disk) {
      setCache(url, disk);
      return disk;
    }

    // 回源前校验解析结果，避免白名单域名指向内网；缓存命中不会走到这里
    await assertPublicHost(new URL(url).hostname);

    const candidates = orderedCandidates(url);
    let lastError;

    for (const candidate of candidates) {
      if (notFound.has(candidate) && notFound.get(candidate) > Date.now()) {
        lastError = new Error('源站返回 404');
        continue;
      }
      try {
        const result = await fetchImage(candidate);
        setCache(url, result);
        void writeDisk(candidate, result);
        setBounded(variantHints, dirKey(url), variantKey(url, candidate));
        return result;
      } catch (error) {
        if (error.message.includes('404')) {
          setBounded(notFound, candidate, Date.now() + 10 * 60 * 1000);
          lastError = error;
          continue;
        }
        // 非 404（超时/5xx）直接换下一个候选，避免同一地址重试造成双倍延迟
        lastError = error;
      }
    }

    throw lastError || new Error('图片不可用');
  })();

  inflight.set(url, task);
  try {
    const result = await task;
    const optimized = await optimizeImage(result);
    if (optimized !== result) setCache(url, optimized);
    return optimized;
  } finally {
    inflight.delete(url);
  }
}

// @route   GET /api/image-proxy?url=<encoded>
// @desc    卡图代理：源站对无浏览器 UA 的请求返回 404，后端带正常 UA 取图后转发并缓存
// @access  Public
// 说明：此处刻意不加 IP 限流。卡池页一次会渲染上千张卡图，按 IP 限流（如 120/min）
// 会让超出部分返回 429，<img> 收到非图片响应即触发 onError，表现为卡图大面积显示占位图。
// 防护改由：域名白名单 + 禁止重定向 + 三级缓存 + 上游并发队列(32) + 单图大小上限承担。
router.get('/', async (req, res) => {
  try {
    const rawUrl = req.query.url;
    if (typeof rawUrl !== 'string' || !rawUrl) {
      return res.status(400).json({ message: '缺少图片地址' });
    }

    let target;
    try {
      target = new URL(rawUrl);
    } catch {
      return res.status(400).json({ message: '图片地址无效' });
    }

    if (target.protocol !== 'https:' || !ALLOWED_HOSTS.has(target.hostname.toLowerCase())) {
      return res.status(400).json({ message: '不允许代理该图片地址' });
    }

    const { buffer, contentType } = await getImage(target.toString());

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.setHeader('X-Image-Proxy', 'hit');
    return res.send(buffer);
  } catch (error) {
    console.error('图片代理失败:', error.message);
    return res.status(502).json({ message: '图片代理失败' });
  }
});

module.exports = router;
