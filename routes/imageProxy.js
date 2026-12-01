const express = require('express');
const { rateLimit } = require('../middleware/concurrencyControl');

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

// CSV 中部分早期卡图用连字符（bp01-t12.png），源站实际文件用下划线（bp01_t12.png）
function fallbackUrls(url) {
  const parsed = new URL(url);
  const segments = parsed.pathname.split('/');
  const file = segments.pop() || '';
  if (!file.includes('-')) return [];

  const names = new Set([
    file.replace('-', '_'),
    file.replace(/-/g, '_'),
  ]);

  return [...names].map(name => {
    const candidate = new URL(parsed.toString());
    candidate.pathname = `${segments.join('/')}/${name}`;
    return candidate.toString();
  });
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
router.get('/', rateLimit({ windowMs: 60 * 1000, max: 120, message: '图片请求过于频繁' }), async (req, res) => {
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
