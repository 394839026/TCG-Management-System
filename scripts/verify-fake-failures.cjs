/**
 * 精确核验那 11 张「假失败」卡图：
 *   - 错误 URL（inventoryitems.images 里的简写）能否命中本地映射表
 *   - 命中的 WebP 文件是否真实存在、格式合法
 *   - 与卡池正确 URL 对应的图是否为同一张（像素级对比）
 * 同时顺带核验 7 张 ldⓢ 真失败图。
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const MAP_FILE = path.join(ROOT, 'frontend', 'public', 'card-library-map.json');
const ALIAS_FILE = path.join(__dirname, 'card-url-aliases.json');
const LIB_DIR = path.join(ROOT, 'frontend', 'public', 'card-library');

const map = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8')).files;
const aliases = JSON.parse(fs.readFileSync(ALIAS_FILE, 'utf8')).aliases;

const short = u => u.replace('https://shadowverse-evolve.com/wordpress/wp-content/images/cardlist/', '');
const norm = u => { try { return new URL(u).toString(); } catch { return u; } };

function readWebp(name) {
  if (!name) return null;
  const p = path.join(LIB_DIR, name);
  if (!fs.existsSync(p)) return null;
  const buf = fs.readFileSync(p);
  const webp = buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP';
  return { buf, webp, sizeKB: Math.round(buf.length / 1024) };
}

(async () => {
  const fake = [], real = [];
  for (const [wrong, right] of Object.entries(aliases)) {
    (wrong.includes('ⓢ') ? real : fake).push([wrong, right]);
  }

  let pass = 0, fail = 0;
  async function check(label, list) {
    console.log(`\n=== ${label}（${list.length} 条）===`);
    for (const [wrong, right] of list) {
      // 前端真实命中逻辑：libraryMap[parsed.toString()] || libraryMap[rawUrl]
      const hitByRaw = !!map[wrong];
      const hitByNorm = !!map[norm(wrong)];
      const hitFrontend = hitByRaw || hitByNorm;
      const wrongImg = readWebp(map[wrong] || map[norm(wrong)]);
      const rightImg = readWebp(map[right]);

      // 像素级对比：确认错误 URL 命中的图 == 卡池正确 URL 的图
      let samePixels = null;
      if (wrongImg && rightImg && wrongImg.webp && rightImg.webp) {
        try {
          const a = await sharp(wrongImg.buf).raw().toBuffer({ resolveWithObject: true });
          const b = await sharp(rightImg.buf).raw().toBuffer({ resolveWithObject: true });
          samePixels = a.info.width === b.info.width && a.info.height === b.info.height && a.data.equals(b.data);
        } catch { samePixels = false; }
      }

      // 核心判定：错误 URL 能命中本地图库且 WebP 合法。
      // 假失败额外要求「与卡池正确图像素一致」；真失败（ldⓢ）数据库里本就没有正确 URL 条目，不强制。
      const isFake = wrong.includes('ⓢ') === false;
      const coreOk = hitFrontend && !!wrongImg && wrongImg.webp;
      const compareOk = isFake ? (!!rightImg && rightImg.webp && samePixels === true) : true;
      const ok = coreOk && compareOk;
      ok ? pass++ : fail++;
      console.log(
        `${ok ? 'PASS' : 'FAIL'} | ${short(wrong).padEnd(28)} -> ${short(right).padEnd(30)} ` +
        `命中=${hitFrontend ? (hitByRaw ? '原始' : '规范化') : '否'} ` +
        `错误图=${wrongImg ? (wrongImg.webp ? wrongImg.sizeKB + 'KB' : '格式错') : '缺'} ` +
        `正确图=${rightImg ? (rightImg.webp ? rightImg.sizeKB + 'KB' : '格式错') : '缺'} ` +
        `同图=${samePixels === true ? '是' : samePixels === false ? '否' : '未知'}`
      );
    }
  }

  await check('11 张假失败（简写错误 URL）', fake);
  await check('7 张 ldⓢ 真失败', real);

  console.log(`\n合计：PASS ${pass} / FAIL ${fail}`);
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error(e.stack); process.exit(1); });
