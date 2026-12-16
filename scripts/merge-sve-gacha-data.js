/**
 * 把新版影之诗卡表中的 CP05 与 PR 卡并入模拟抽卡卡池 data.js。
 * 用法：node scripts/merge-sve-gacha-data.js [csv路径]
 * 默认 CSV：F:/瑶光的房间/卡表/sve-cn.csv
 * 只追加卡池里尚不存在的卡；已有的卡片保持原样。
 * GBF 是 CP05 联动的独立稀有度（与 LG 同档），直接保留代号 GBF，不做降级。
 */
const fs = require('fs');
const path = require('path');

const DEFAULT_CSV = 'F:/瑶光的房间/卡表/sve-cn.csv';
const DATA_FILE = path.join(__dirname, '..', 'frontend', 'public', 'sve-gacha', 'data.js');
const NAME_MAP_FILE = path.join(__dirname, 'sve-name-cn-map.json');
const NAME_CN_MAP = fs.existsSync(NAME_MAP_FILE)
  ? Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(NAME_MAP_FILE, 'utf8'))).filter(([k]) => !k.startsWith('_')))
  : {};
const VALID_RARITIES = new Set(['BR', 'BR_P', 'SR', 'SR_P', 'GR', 'GR_P', 'LG', 'GBF', 'PR', 'SL', 'UR', 'SP', 'SSP']);
const NEW_SETS = new Set(['CP05', 'PR']);

function parseCSV(text) {
  const rows = []; let row = []; let field = ''; let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch !== '\r') field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const headers = (rows.shift() || []).map(h => h.replace(/^\uFEFF/, '').trim());
  return rows.filter(r => r.some(c => c && c.trim())).map(r => Object.fromEntries(headers.map((h, i) => [h, (r[i] || '').trim()])));
}

function statValue(raw) {
  return ['', '-', '-1'].includes(String(raw ?? '').trim()) ? -1 : Number(raw);
}

function toGachaCard(row) {
  const jp = row.name_jp || '';
  const rarity = row.rarity;
  return {
    id: row.cardno,
    name: row.name_cn || NAME_CN_MAP[jp] || jp,
    jp,
    set: row.set,
    craft: row.craft || '',
    type: row.type || '',
    race: row.race || '',
    rarity,
    cost: Number.isFinite(Number(row.cost)) ? Number(row.cost) : 0,
    atk: statValue(row.atk),
    hp: statValue(row.hp),
    artist: row.artist || '',
    release: row.release || '',
    desc: row.desc_cn || '',
    image: `thumbs/${row.cardno}.webp`,
    imageRemote: row.image || '',
  };
}

function main() {
  const csvPath = process.argv[2] || DEFAULT_CSV;
  if (!fs.existsSync(csvPath)) throw new Error(`CSV 文件不存在: ${csvPath}`);
  const rows = parseCSV(fs.readFileSync(csvPath, 'utf8'));

  const source = fs.readFileSync(DATA_FILE, 'utf8');
  const sandbox = { window: {} };
  new Function('window', source)(sandbox.window);
  const cards = sandbox.window.CARD_DATA;
  if (!Array.isArray(cards)) throw new Error('data.js 中未找到 CARD_DATA');
  const existingIds = new Set(cards.map(c => c.id));

  const additions = rows
    .filter(r => NEW_SETS.has(r.set) && !existingIds.has(r.cardno))
    .map(toGachaCard)
    .filter(c => c.name && c.id && c.imageRemote && VALID_RARITIES.has(c.rarity));

  if (!additions.length) {
    console.log('抽卡卡池已是最新，无需追加');
    return;
  }

  const merged = [...cards, ...additions];
  fs.writeFileSync(DATA_FILE, `window.CARD_DATA = ${JSON.stringify(merged)};\n`, 'utf8');
  const sets = {};
  additions.forEach(c => { sets[c.set] = (sets[c.set] || 0) + 1; });
  console.log(`抽卡卡池追加 ${additions.length} 张：${JSON.stringify(sets)}`);
  console.log(`data.js 现有卡片总数：${merged.length}`);
}

try {
  main();
} catch (error) {
  console.error('合并抽卡卡池失败:', error);
  process.exit(1);
}
