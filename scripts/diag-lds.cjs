const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const cols = await db.listCollections().toArray();
  for (const c of cols) {
    const docs = await db.collection(c.name).find({}).toArray();
    for (const d of docs) {
      const s = JSON.stringify(d);
      if (s.includes('ldⓢ01') || s.includes('lds01')) {
        console.log('集合:', c.name, '_id:', d._id);
        for (const [k, v] of Object.entries(d)) {
          if (typeof v === 'string' && (v.includes('ldⓢ') || v.includes('lds'))) console.log('  字段', k, '=', v);
          if (Array.isArray(v)) for (const x of v) if (typeof x === 'string' && (x.includes('ldⓢ') || x.includes('lds'))) console.log('  字段', k, '[] =', x);
        }
      }
    }
  }
  await mongoose.disconnect();
})().catch(e => { console.error(e.stack); process.exit(1); });
