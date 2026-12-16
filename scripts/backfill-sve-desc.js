/**
 * 用最新 sve-cn.csv 回填影之诗卡的效果文字（desc_cn）。
 * 覆盖两处：抽卡静态数据 data.js、抽卡卡池数据库 SveGachaCard。
 * 只回填 CSV 中有效果文字的卡；CSV 无效果的卡保持原样，不写入空值。
 *
 * 用法：node scripts/backfill-sve-desc.js [csv路径]
 * 默认 CSV：F:/瑶光的房间/卡表/sve-cn.csv
 */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const SveGachaCard = require('../models/SveGachaCard');

dotenv.config();

const DEFAULT_CSV = 'F:/瑶光的房间/卡表/sve-cn.csv';
const DATA_FILE = path.join(__dirname, '..', 'frontend', 'public', 'sve-gacha', 'data.js');

function parseCSV(text) {
  const rows = [];
  let row = []; let field = ''; let inQuotes = false;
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

(async () => {
  const csvPath = process.argv[2] || DEFAULT_CSV;
  if (!fs.existsSync(csvPath)) throw new Error(`CSV 文件不存在: ${csvPath}`);
  const rows = parseCSV(fs.readFileSync(csvPath, 'utf8'));

  // cardno -> desc_cn（只保留有效果的）
  const descMap = new Map();
  rows.forEach(r => {
    const desc = (r.desc_cn || '').trim();
    if (r.cardno && desc) descMap.set(r.cardno, desc);
  });
  console.log(`CSV 有效果卡的映射：${descMap.size} 条`);

  // 1) 回填 data.js
  const source = fs.readFileSync(DATA_FILE, 'utf8');
  const sandbox = { window: {} };
  new Function('window', source)(sandbox.window);
  const cards = sandbox.window.CARD_DATA;
  if (!Array.isArray(cards)) throw new Error('data.js 中未找到 CARD_DATA');

  let dataUpdated = 0;
  cards.forEach(card => {
    const desc = descMap.get(card.id);
    if (desc && desc !== card.desc) { card.desc = desc; dataUpdated += 1; }
  });
  if (dataUpdated > 0) {
    fs.writeFileSync(DATA_FILE, `window.CARD_DATA = ${JSON.stringify(cards)};\n`, 'utf8');
  }
  console.log(`data.js 回填效果：${dataUpdated} 张`);

  // 2) 回填数据库 SveGachaCard（按 cardId 逐条，只更新有效果且值不同的）
  if (!process.env.MONGODB_URI) {
    console.warn('未配置 MONGODB_URI，跳过数据库回填');
    return;
  }
  await mongoose.connect(process.env.MONGODB_URI);
  const ops = [];
  for (const [cardId, desc] of descMap) {
    ops.push({
      updateOne: {
        filter: { cardId, desc: { $ne: desc } },
        update: { $set: { desc } },
      },
    });
  }
  const result = await SveGachaCard.bulkWrite(ops, { ordered: false });
  const totalGacha = await SveGachaCard.countDocuments({});
  const withDesc = await SveGachaCard.countDocuments({ desc: { $exists: true, $nin: ['', null] } });
  console.log(`SveGachaCard 回填效果：修改 ${result.modifiedCount} 张`);
  console.log(`抽卡卡池现有 ${totalGacha} 张，其中 ${withDesc} 张带效果文字`);

  await mongoose.disconnect();
})().catch(error => {
  console.error('回填失败:', error);
  process.exit(1);
});
