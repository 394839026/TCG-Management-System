/**
 * 核验：数据库里所有卡图 URL 是否都能在本地图库映射表中命中。
 * 输出未命中的 URL（这些图前端会回退到代理）。
 */
const path = require('path');
const fs = require('fs');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const ROOT = path.resolve(__dirname, '..');
const MAP_FILE = path.join(ROOT, 'frontend', 'public', 'card-library-map.json');
const URL_FILE = path.join(ROOT, 'output', 'all-card-urls.txt');
const ALLOWED_HOSTS = new Set(['shadowverse-evolve.com', 'en.shadowverse-evolve.com', 'cdn.playloltcg.com']);

function collect(v, out) {
  if (!v) return;
  if (typeof v === 'string') {
    if (/^https?:\/\//i.test(v)) {
      try { if (ALLOWED_HOSTS.has(new URL(v).hostname.toLowerCase())) out.add(v); } catch {}
    }
    return;
  }
  if (Array.isArray(v)) { v.forEach(x => collect(x, out)); return; }
  if (typeof v === 'object' && !(v instanceof Date)) Object.values(v).forEach(x => collect(x, out));
}

(async () => {
  const map = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8'));
  const mapKeys = new Set(Object.keys(map.files));

  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const cols = await db.listCollections().toArray();
  const dbUrls = new Set();
  const IMAGE_KEYS = /^(images?|imageRemote|image|coverImage|cardImage)$/i;
  for (const c of cols) {
    const docs = await db.collection(c.name).find({}).toArray();
    for (const d of docs) {
      for (const [k, v] of Object.entries(d)) if (IMAGE_KEYS.test(k)) collect(v, dbUrls);
    }
  }
  await mongoose.disconnect();

  const norm = u => { try { return new URL(u).toString(); } catch { return u; } };
  const missing = [...dbUrls].filter(u => !mapKeys.has(u) && !mapKeys.has(norm(u)));
  console.log('数据库卡图 URL（去重）:', dbUrls.size);
  console.log('映射表条数:', mapKeys.size);
  console.log('未命中（会走代理）:', missing.length);
  missing.slice(0, 30).forEach(u => console.log('  ', u));
  fs.writeFileSync(path.join(ROOT, 'output', 'card-library-missing.txt'), missing.join('\n'));
})().catch(e => { console.error(e.stack); process.exit(1); });
