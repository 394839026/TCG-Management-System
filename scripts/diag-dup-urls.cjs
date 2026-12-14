const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const TARGETS = ['BP03-U03', 'BP03-U04', 'BP03-U06', 'CP01-P33', 'CP03-004', 'CP03-124', 'CP03-SL04', 'ETD01-002',
  'BP03-LD(S)01', 'BP04-LD(S)01', 'BP06-LD(S)01', 'BP06-LD(S)02',
  'CSD02A-LD(S)01', 'CSD02B-LD(S)01', 'CSD02C-LD(S)01', 'BP02-SL03', 'BP08-SL03', 'BP08-003', 'BP20-P50'];

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  const col = db.collection('svegachacards');
  for (const id of TARGETS) {
    const docs = await col.find({ cardId: id }).toArray();
    console.log(`=== ${id} (${docs.length} 条)`);
    for (const d of docs) console.log('   ', d.imageRemote);
  }
  await mongoose.disconnect();
})().catch(e => { console.error(e.stack); process.exit(1); });
