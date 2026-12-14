/**
 * 诊断失败的卡图：在原始字符串层面尝试 URL 变体（避免 URL 对象编码导致 ⓢ 替换失效）
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function variants(rawUrl) {
  // 关键：用 decodeURIComponent 拿到原始 Unicode 文件名（ⓢ），在字符串层面替换
  let decoded;
  try { decoded = decodeURIComponent(rawUrl); } catch { decoded = rawUrl; }
  const u = new URL(decoded);
  const origin = u.origin;
  const fullPath = decoded.slice(origin.length); // 未编码的路径，ⓢ 保留原样
  const slash = fullPath.lastIndexOf('/');
  const prefix = fullPath.slice(0, slash + 1);
  const file = fullPath.slice(slash + 1);
  const dot = file.lastIndexOf('.');
  const stem = dot > 0 ? file.slice(0, dot) : file;

  const stems = new Set([stem]);
  // 连字符/下划线互换
  if (stem.includes('-')) stems.add(stem.replace(/-/g, '_'));
  if (stem.includes('_')) stems.add(stem.replace(/_/g, '-'));
  // 大小写
  stems.add(stem.toUpperCase()); stems.add(stem.toLowerCase());
  // ⓢ 系列：cdp 编号 ldⓢ01 -> lds01 / ld_s01 / ld-s01 等
  if (stem.includes('ⓢ')) {
    stems.add(stem.replace(/ⓢ/g, 's'));
    stems.add(stem.replace(/ⓢ/g, 'S'));
    stems.add(stem.replace(/ⓢ/g, '_s'));
    stems.add(stem.replace(/ⓢ/g, '-s'));
    stems.add(stem.replace(/ⓢ/g, ''));
  }
  // _front / _back 后缀（sl 卡、普通卡常见）
  for (const s of [...stems]) {
    stems.add(s + '_front');
    stems.add(s + '_back');
  }
  // u 系列：u03 -> u3 / u-03 / u_03
  const um = stem.match(/^(.+-u)0(\d+)$/);
  if (um) stems.add(`${um[1]}${um[2]}`);

  const urls = new Set();
  for (const s of stems) {
    // 编码回 URL（ⓢ 等字符需 percent-encode）
    const encoded = encodeURI(prefix + s + '.png');
    urls.add(origin + encoded);
  }
  return [...urls];
}

async function isImage(url) {
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, Referer: `https://${new URL(url).hostname}/`, Accept: 'image/*' },
      redirect: 'manual', signal: AbortSignal.timeout(10000),
    });
    if (!r.ok || !r.body) return false;
    const ct = r.headers.get('content-type') || '';
    if (!ct.startsWith('image/')) return false;
    const reader = r.body.getReader();
    const { value } = await reader.read();
    await reader.cancel();
    const magic = Buffer.from(value || []).subarray(0, 4).toString('hex');
    return magic.startsWith('89504e47') || magic.startsWith('ffd8') || magic.startsWith('52494646');
  } catch { return false; }
}

(async () => {
  const lines = fs.readFileSync(path.join(ROOT, 'output/card-library-failed.txt'), 'utf8').split('\n').filter(Boolean);
  const results = [];
  let found = 0;
  for (const line of lines) {
    const url = line.split(' | ')[0];
    const cands = variants(url);
    let hit = null;
    for (let i = 0; i < cands.length && !hit; i += 8) {
      const chunk = cands.slice(i, i + 8);
      const rs = await Promise.all(chunk.map(async u => ({ u, ok: await isImage(u) })));
      hit = rs.find(x => x.ok);
    }
    if (hit) {
      found++;
      console.log(`✅ ${url}`);
      console.log(`   -> ${hit.u}`);
      results.push({ original: url, found: hit.u });
    } else {
      console.log(`❌ ${url} (${cands.length} 变体全失败)`);
    }
  }
  fs.writeFileSync(path.join(ROOT, 'output/card-library-recovered.json'), JSON.stringify(results, null, 2));
  console.log(`\n找回 ${found}/${lines.length} 张`);
})().catch(e => { console.error(e.stack); process.exit(1); });
