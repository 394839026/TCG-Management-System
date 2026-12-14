const mongoose = require('mongoose');

// 影之诗 Evolve 模拟抽卡卡池：来自并入的开源项目 data.js（6351 张卡）
// 图片地址只存官网原始 URL，加载时与卡册一致走 proxiedImageUrl + /api/image-proxy
const sveGachaCardSchema = new mongoose.Schema({
  cardId: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  name: String,
  jp: String,
  set: String,
  craft: String,
  type: String,
  race: String,
  rarity: String,
  cost: Number,
  atk: Number,
  hp: Number,
  artist: String,
  release: String,
  desc: String,
  imageRemote: String,
}, {
  timestamps: true,
});

sveGachaCardSchema.index({ craft: 1, set: 1 });
sveGachaCardSchema.index({ rarity: 1 });

module.exports = mongoose.model('SveGachaCard', sveGachaCardSchema);
