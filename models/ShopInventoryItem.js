const mongoose = require('mongoose');

const shopInventoryItemSchema = new mongoose.Schema({
  shop: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Shop',
    required: [true, '店铺是必填项']
  },
  // 卡牌商品关联全局库存模板；自定义商品（非卡牌）不占用模板，改由 customItem 承载
  template: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'InventoryItem',
    default: null
  },
  customItem: {
    name: { type: String, trim: true, maxlength: 100, default: '' },
    description: { type: String, trim: true, maxlength: 500, default: '' },
    category: { type: String, trim: true, maxlength: 40, default: '其他' },
    imageUrl: { type: String, trim: true, maxlength: 500, default: '' },
    unit: { type: String, trim: true, maxlength: 20, default: '件' }
  },
  quantity: {
    type: Number,
    required: [true, '数量是必填项'],
    min: [0, '数量不能为负数'],
    default: 1
  },
  price: {
    type: Number,
    required: [true, '价格是必填项'],
    min: [0, '价格不能为负数'],
    default: 0
  },
  addedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, '添加人是必填项']
  },
  source: {
    type: String,
    enum: ['personal_inventory', 'purchase', 'trade', 'other', 'custom'],
    default: 'personal_inventory'
  },
  sourceNote: {
    type: String,
    default: ''
  },
  isListed: {
    type: Boolean,
    default: true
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

// 校验：卡牌商品必须有 template，自定义商品必须有名称，二者互斥
shopInventoryItemSchema.pre('validate', function () {
  if (this.template) {
    if (this.customItem?.name) {
      throw new Error('卡牌商品不能同时填写自定义商品信息');
    }
  } else if (!this.customItem?.name) {
    throw new Error('库存模板或自定义商品名称至少填写一项');
  }
});

// 索引优化：唯一约束仅作用于有 template 的卡牌商品，避免多个自定义商品 template=null 冲突
shopInventoryItemSchema.index({ shop: 1 });
shopInventoryItemSchema.index({ template: 1 });
shopInventoryItemSchema.index(
  { shop: 1, template: 1 },
  { unique: true, partialFilterExpression: { template: { $type: 'objectId' } } }
);
shopInventoryItemSchema.index({ shop: 1, 'customItem.name': 1 });

module.exports = mongoose.model('ShopInventoryItem', shopInventoryItemSchema);
