const mongoose = require('mongoose');

const userInventorySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  inventoryItemId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'InventoryItem',
    required: true
  },
  quantity: {
    type: Number,
    required: [true, '数量是必填项'],
    min: [0, '数量不能为负数'],
    default: 0
  },
  value: {
    type: Number,
    min: [0, '价值不能为负数'],
    default: 0
  },
  // 从战队借入的数量（与自有数量分开记录，便于归还时精确扣回）
  borrowedQuantity: {
    type: Number,
    min: [0, '借用数量不能为负数'],
    default: 0
  },
  isFavorite: {
    type: Boolean,
    default: false
  },
  notes: {
    type: String,
    trim: true,
    maxlength: [500, '备注不能超过500个字符']
  },
  acquisitionSource: {
    type: String,
    trim: true,
    maxlength: [100, '获取来源不能超过100个字符']
  },
  acquisitionPrice: {
    type: Number,
    min: [0, '获取价格不能为负数']
  },
  acquisitionDate: {
    type: Date
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

userInventorySchema.pre('save', function() {
  this.updatedAt = new Date();
});

userInventorySchema.index({ userId: 1 });
userInventorySchema.index({ inventoryItemId: 1 });
userInventorySchema.index({ userId: 1, inventoryItemId: 1 }, { unique: true });
// GET /api/user-inventory 列表按用户过滤并按 createdAt 倒序
userInventorySchema.index({ userId: 1, createdAt: -1 });
// 退回/清理时按 inventoryItemId 过滤并回读 userId（覆盖查询，避免回表）
userInventorySchema.index({ inventoryItemId: 1, userId: 1 });

module.exports = mongoose.model('UserInventory', userInventorySchema);