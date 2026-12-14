/* 诊断：统计所有卡图 URL 的分布（集合 / 域名 / 数量） */
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { ALLOWED_HOSTS } = (() => {
  try {
    const src = require('fs').readFileSync(path.resolve(__dirname, '../routes/imageProxy.js'), 'utf8');
    const m = src.match(/ALLOWED_HOSTS = new Set\(\[([\s\S]*?)\]\)/);
    const hosts = m ? [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]) : [];
    return { ALLOWED_HOSTS: new Set(hosts) };
  } catch { return { ALLOWED_HOSTS: new Set() }; }
})();

function collectUrls(doc, out) {
  if (!doc || typeof doc !== 'object') return;
  for (const [k, v] of Object.entries(doc)) {
    if (typeof v === 'string' && /^https?:\/\//i.test(v)) {
      out.push(v);
    } else if (Array.isArray(v)) {
      for (const item of v) {
        if (typeof item === 'string') {
          if (/^https?:\/\//i.test(item)) out.push(item);
        } else if (item && typeof item === 'object') {
          collectUrls(item, out);
        }
      }
    } else if (v && typeof v === 'object' && !(v instanceof Date) && !('_id' in v && typeof v._id === 'string' && v._id.length === 24)) {
      // 浅层嵌套再走一层即可，避免把 ObjectId 展开
      collectUrls(v, out);
    }
  }
}

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const collections = (await db.listCollections().toArray()).map(c => c.name);

  const result = {};
  const allUrls = new Set();
  const hostCount = {};

  for (const name of collections) {
    const docs = await db.collection(name).find({}).toArray();
    const urls = [];
    for (const d of docs) collectUrls(d, urls);
    if (!urls.length) continue;
    const proxy = urls.filter(u => {
      try { return ALLOWED_HOSTS.has(new URL(u).hostname.toLowerCase()); } catch { return false; }
    });
    result[name] = { docs: docs.length, urlCount: urls.length, proxyCount: proxy.length, sample: proxy.slice(0, 3) };
    for (const u of proxy) allUrls.add(u);
  }

  for (const u of allUrls) {
    try {
      const h = new URL(u).hostname.toLowerCase();
      hostCount[h] = (hostCount[h] || 0) + 1;
    } catch {}
  }

  console.log('=== 集合分布（有代理域名的图） ===');
  for (const [name, info] of Object.entries(result)) {
    console.log(`${name}: docs=${info.docs} urls=${info.urlCount} proxy=${info.proxyCount}`);
    info.sample.forEach(s => console.log('   ', s));
  }
  console.log('=== 域名分布 ===');
  console.log(hostCount);
  console.log('=== 去重后代理图总数 ===', allUrls.size);
  require('fs').writeFileSync(
    path.resolve(__dirname, '../output/all-card-urls.txt'),
    [...allUrls].sort().join('\n')
  );
  console.log('已写出 output/all-card-urls.txt');
  await mongoose.disconnect();
})().catch(e => { console.error(e.stack || e.message); process.exit(1); });
