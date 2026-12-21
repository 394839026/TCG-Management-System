const mongoose = require('mongoose');

// 卡牌图像特征缓存：按 itemNo 存储预计算的 pHash + 颜色直方图。
// 全卡池近万张图不适合浏览器端现算，故在后端预处理一次并持久化，
// 识别时只加载紧凑特征向量做比对，避免重复下载/解码卡图。
const cardFeatureSchema = new mongoose.Schema({
  itemNo: {
    type: String,
    required: true,
    unique: true,
    index: true,
    trim: true
  },
  itemId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Inventory',
    index: true
  },
  itemName: String,
  gameType: [String],
  imageUrl: String,
  // 64 位 pHash（0/1 数组）
  phash: [Number],
  // 8x8x8 = 512 维归一化颜色直方图
  hist: [Number],
  // 源图内容指纹（URL + 尺寸），用于检测卡图更新后重新提取
  sourceHash: String,
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
}, { timestamps: true });

// 全量比对需要一次扫描全部特征，建立 itemNo 唯一索引足够
cardFeatureSchema.index({ updatedAt: -1 });

module.exports = mongoose.model('CardFeature', cardFeatureSchema);
