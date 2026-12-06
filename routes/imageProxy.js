const express = require('express');

const router = express.Router();

// 允许代理的卡图域名，避免被当作开放代理使用
const ALLOWED_HOSTS = new Set([
  'shadowverse-evolve.com',
  'en.shadowverse-evolve.com',
  'cdn.playloltcg.com',
]);

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// 同一张卡图只向上游取一次；列表页几十张卡并发时不打爆源站
const cache = new Map();
const CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_CONCURRENT = 4;
let active = 0;
const queue = [];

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
          signal: AbortSignal.timeout(20000),
        });

        if (upstream.status >= 300 && upstream.status < 400) {
          throw new Error('源站重定向已拒绝');
        }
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

function setCache(url, result) {
  cache.set(url, { ...result, expires: Date.now() + CACHE_TTL });
  if (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
}

async function getImage(url) {
  const cached = cache.get(url);
  if (cached && cached.expires > Date.now()) return cached;

  const candidates = [url, ...fallbackUrls(url)];
  let lastError;

  for (const candidate of candidates) {
    try {
      const result = await fetchImage(candidate);
      setCache(url, result);
      return result;
    } catch (error) {
      // 只有 404 才尝试下一个文件名；超时/5xx 直接重试同一地址
      if (error.message.includes('404')) {
        lastError = error;
        continue;
      }
      try {
        const result = await fetchImage(candidate);
        setCache(url, result);
        return result;
      } catch (retryError) {
        lastError = retryError;
      }
    }
  }

  throw lastError || new Error('图片不可用');
}

// @route   GET /api/image-proxy?url=<encoded>
// @desc    卡图代理：源站对无浏览器 UA 的请求返回 404，后端带正常 UA 取图后转发并缓存
// @access  Public
// 说明：此处刻意不加 IP 限流。卡池页一次会渲染上千张卡图，按 IP 限流（如 120/min）
// 会让超出部分返回 429，<img> 收到非图片响应即触发 onError，表现为卡图大面积显示占位图。
// 防护改由：域名白名单 + 禁止重定向 + 内存缓存 + 上游并发队列(4) + 单图大小上限承担。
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
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.setHeader('X-Image-Proxy', 'hit');
    return res.send(buffer);
  } catch (error) {
    console.error('图片代理失败:', error.message);
    return res.status(502).json({ message: '图片代理失败' });
  }
});

module.exports = router;
