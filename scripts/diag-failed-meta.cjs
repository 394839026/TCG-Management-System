const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const col = db.collection('svegachacards');
  const targets = ['cp01-p33', 'cp03-004', 'cp03-124', 'cp03-sl04', 'etd01-002', 'csd02a-ld', 'csd02b-ld', 'csd02c-ld', 'bp03-u03'];
  for (const t of targets) {
    const docs = await col.find({ imageRemote: { $regex: t, $options: 'i' } }).limit(3).toArray();
    console.log('===', t);
    for (const d of docs) {
      console.log('  ', JSON.stringify({
        cardId: d.cardId, cardNo: d.cardNo, name: d.name, cardName: d.cardName,
        setCode: d.setCode, imageRemote: d.imageRemote,
      }));
    }
  }
  await mongoose.disconnect();
})().catch(e => { console.error(e.stack); process.exit(1); });
