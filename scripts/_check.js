require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const users = await User.find({}).select('username email role level coins points').lean();
  console.log('用户数:', users.length);
  users.forEach(u => console.log(` - ${u.email} | ${u.username} | role=${u.role} | Lv${u.level || 0}`));
  const counts = {};
  for (const m of ['Bounty','CardType','InventoryItem','Team','Shop','Task','Deck']) {
    try { counts[m] = await require('../models/' + m).countDocuments(); } catch(e) { counts[m] = 'n/a'; }
  }
  console.log('数据量:', JSON.stringify(counts));
  await mongoose.disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });
