/**
 * 补下别名表里的卡图（数据库存错 URL 的图），以错误 URL 的 SHA1 命名并写入映射表。
 * 通常在 build-card-library.cjs 之后执行；也可单独重复执行（会跳过已存在）。
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const LIB_DIR = path.join(ROOT, 'frontend', 'public', 'card-library');
const MAP_FILE = path.join(ROOT, 'frontend', 'public', 'card-library-map.json');
const ALIAS_FILE = path.join(__dirname, 'card-url-aliases.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const sha1 = url => crypto.createHash('sha1').update(url).digest('hex');

(async () => {
  const aliases = JSON.parse(fs.readFileSync(ALIAS_FILE, 'utf8')).aliases || {};
  const map = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8'));
  let ok = 0, skip = 0, fail = 0;

  for (const [wrong, right] of Object.entries(aliases)) {
    const name = sha1(wrong) + '.webp';
    const out = path.join(LIB_DIR, name);
    if (fs.existsSync(out) && fs.statSync(out).size > 0 && map.files[wrong]) {
      skip += 1;
      console.log('跳过（已存在）:', wrong.split('/').pop());
      continue;
    }
    try {
      const res = await fetch(right, {
        headers: { 'User-Agent': UA, Referer: `https://${new URL(right).hostname}/` },
        redirect: 'manual', signal: AbortSignal.timeout(15000),
      });
      if (!res.ok || !res.body) throw new Error(`status ${res.status}`);
      const ct = res.headers.get('content-type') || '';
      if (!ct.startsWith('image/')) throw new Error('not image');
      const buf = Buffer.from(await res.arrayBuffer());
      const webp = await sharp(buf).webp({ quality: 80, effort: 4 }).toBuffer();
      await fs.promises.writeFile(out, webp);
      map.files[wrong] = name;
      ok += 1;
      console.log('补图成功:', wrong.split('/').pop(), '->', name.slice(0, 10));
    } catch (e) {
      fail += 1;
      console.log('补图失败:', wrong.split('/').pop(), e.message);
    }
  }

  fs.writeFileSync(MAP_FILE, JSON.stringify(map));
  console.log(`\n完成：成功 ${ok} 跳过 ${skip} 失败 ${fail}，映射表 ${Object.keys(map.files).length} 条`);
  if (fail) process.exit(1);
})().catch(e => { console.error(e.stack); process.exit(1); });
