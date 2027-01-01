const mongoose = require('mongoose');

// 玩家寄存单：玩家创建寄存清单，管理员按编号转交给接收人。
// 物品来源分三种：
//   manual（手动填写，仅台账记录）
//   inventory（从卡册选卡，寄存时锁定库存、转交时过户）
//   deck（从我的卡组选择，寄存时保存卡组码快照，转交时在接收人名下凭码还原为一份新卡组，不动实体库存）
const consignmentItemSchema = new mongoose.Schema({
  source: {
    type: String,
    enum: ['manual', 'inventory', 'deck'],
    default: 'manual'
  },
  // 卡册来源：指向 InventoryItem 模板；手动/卡组来源为空
  inventoryItemId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'InventoryItem',
    default: null
  },
  // 卡组来源：原卡组 ID 与卡组码快照（TCG1:...），转交时凭码还原
  deckId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Deck',
    default: null
  },
  deckCode: { type: String, default: '' },
  deckGame: { type: String, default: '' },
  deckType: { type: String, default: 'deck' },
  deckProfession: { type: String, default: '' },
  deckTotalCards: { type: Number, default: 0 },
  // 物品快照（手动来源为填写值，卡册来源取自模板），保证清单长期可读
  name: {
    type: String,
    required: [true, '物品名称是必填项'],
    trim: true
  },
  itemNo: { type: String, trim: true, default: '' },
  rarity: { type: String, trim: true, default: '' },
  itemType: { type: String, trim: true, default: '' },
  gameType: { type: [String], default: [] },
  images: { type: [String], default: [] },
  description: { type: String, trim: true, default: '' },
  quantity: {
    type: Number,
    required: [true, '数量是必填项'],
    min: [1, '数量至少为1']
  },
  // 已转交数量，支持部分转交
  transferredQuantity: {
    type: Number,
    min: [0, '已转交数量不能为负数'],
    default: 0
  }
}, { _id: true });

const transferRecordSchema = new mongoose.Schema({
  // 接收人（手动来源可留空，仅记录转交动作）
  recipient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  recipientName: { type: String, trim: true, default: '' },
  // 本次转交的物品明细：itemId 指向寄存单 items 子文档
  items: [{
    itemId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: String,
    quantity: { type: Number, min: [1, '数量至少为1'] }
  }],
  note: { type: String, trim: true, default: '' },
  // 转交时填写的联系方式（可选，例如接收人电话/微信）
  contact: { type: String, trim: true, default: '' },
  transferredBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  transferredByName: { type: String, trim: true, default: '' },
  transferredAt: { type: Date, default: Date.now }
}, { _id: true, timestamps: true });

// 主动挂接的运输通道/班次记录：只记录关联关系与物品快照，不改动寄存单原有数量与转交状态
const transportLinkSchema = new mongoose.Schema({
  line: { type: mongoose.Schema.Types.ObjectId, ref: 'TransportLine', default: null },
  lineName: { type: String, trim: true, default: '' },
  trip: { type: mongoose.Schema.Types.ObjectId, ref: 'TransportTrip', required: true },
  tripNo: { type: String, trim: true, default: '' },
  trackingCode: { type: String, trim: true, default: '' },
  items: [{
    itemId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: String,
    quantity: { type: Number, min: [1, '数量至少为1'] }
  }],
  // attached 已挂接待发车 / in_transit 运输中 / completed 已签收 / cancelled 已解绑或取消
  status: {
    type: String,
    enum: ['attached', 'in_transit', 'completed', 'cancelled'],
    default: 'attached'
  },
  attachedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  attachedByName: { type: String, trim: true, default: '' },
  attachedAt: { type: Date, default: Date.now }
}, { _id: true });

const consignmentSchema = new mongoose.Schema({
  // 清单编号，全局唯一，玩家和管理员均凭此查询
  consignmentNumber: {
    type: String,
    unique: true,
    required: true,
    index: true
  },
  // 寄存码：收件方凭此码或二维码领取；唯一、便于口头/手输
  // sparse：旧数据无寄存码（null）不进唯一索引，避免多条 null 冲突
  pickupCode: {
    type: String,
    unique: true,
    sparse: true,
    default: null,
    index: true
  },
  // 寄存人
  depositor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, '寄存人是必填项']
  },
  depositorName: { type: String, trim: true, default: '' },
  // 创建时可选的系统内接收人；管理员转交时默认带出（仍可修改）
  preferredRecipient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  preferredRecipientName: { type: String, trim: true, default: '' },
  items: {
    type: [consignmentItemSchema],
    validate: { validator: v => Array.isArray(v) && v.length > 0, message: '寄存物品不能为空' }
  },
  // pending 待转交 / partial 部分转交 / completed 全部转交 / cancelled 已取消 / expired 已过期
  status: {
    type: String,
    enum: ['pending', 'partial', 'completed', 'cancelled', 'expired'],
    default: 'pending'
  },
  note: { type: String, trim: true, default: '' },
  // 寄存人填写的联系方式（可选）
  contact: { type: String, trim: true, default: '' },
  // 转交期限：默认30天，创建时按 deadlineDays 计算 expiresAt；到期未转交完成视为过期
  deadlineDays: {
    type: Number,
    min: [1, '期限至少为1天'],
    max: [365, '期限最多为365天'],
    default: 30
  },
  expiresAt: { type: Date, default: null },
  expiredAt: { type: Date, default: null },
  transfers: { type: [transferRecordSchema], default: [] },
  transportLinks: { type: [transportLinkSchema], default: [] },
  cancelledAt: { type: Date, default: null },
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

// 玩家查自己的清单（按时间倒序）、管理员全量查询、按状态过滤
consignmentSchema.index({ depositor: 1, createdAt: -1 });
consignmentSchema.index({ status: 1, createdAt: -1 });
// 过期扫描：查出未处理完成且已到期的清单
consignmentSchema.index({ status: 1, expiresAt: 1 });

module.exports = mongoose.model('Consignment', consignmentSchema);
