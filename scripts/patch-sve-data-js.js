/**
 * 把 sve-name-cn-map.json 的中文卡名回填到前端抽卡卡池源文件 data.js。
 * data.js 形如：window.CARD_DATA = [{...},{...}]
 * 只改 name 字段（含假名的日文名 → 中文），jp 保留日文原名。
 * 幂等：已替换过的再次执行不会变化。
 * 用法：node scripts/patch-sve-data-js.js
 */
const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, '..', 'frontend', 'public', 'sve-gacha', 'data.js');
const MAP_FILE = path.join(__dirname, 'sve-name-cn-map.json');

const rawMap = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8'));
const NAME_MAP = Object.fromEntries(Object.entries(rawMap).filter(([k]) => !k.startsWith('_')));

const PREFIX = 'window.CARD_DATA = ';
let src = fs.readFileSync(DATA_FILE, 'utf8').trim();
if (!src.startsWith(PREFIX)) throw new Error('data.js 格式与预期不符（缺少 window.CARD_DATA 前缀）');
let json = src.slice(PREFIX.length).replace(/;\s*$/, '');

const cards = JSON.parse(json);
const kana = /[ぁ-んァ-ヶ]/;
let patched = 0;
const remain = [];
for (const card of cards) {
  const name = card.name || '';
  if (!kana.test(name)) continue;
  const cn = NAME_MAP[name] || NAME_MAP[card.jp];
  if (cn) {
    card.name = cn;
    if (!card.jp) card.jp = name;
    patched++;
  } else {
    remain.push(name);
  }
}

fs.writeFileSync(DATA_FILE, PREFIX + JSON.stringify(cards) + ';\n', 'utf8');
console.log(`data.js 共 ${cards.length} 张卡，替换日文名 ${patched} 处`);
if (remain.length) {
  console.log(`仍有 ${[...new Set(remain)].length} 个未覆盖的日文名：`, [...new Set(remain)].slice(0, 20).join(' / '));
}
