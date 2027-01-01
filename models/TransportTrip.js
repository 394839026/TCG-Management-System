const mongoose = require('mongoose');

// 站点快照：线路开通班次时固化站点顺序与门店名，后续修改线路不影响历史运单
const stopSchema = new mongoose.Schema({
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
  shopName: { type: String, trim: true, default: '' },
  role: { type: String, enum: ['origin', 'waypoint', 'destination'], required: true },
  // 起点的 plannedArrival 即计划发车时间；其余站点为预计到达时间
  plannedArrival: { type: Date, default: null },
  travelMinutes: { type: Number, default: 0 },
  dwellMinutes: { type: Number, default: 0 },
  status: {
    type: String,
    enum: ['pending', 'departed', 'arrived', 'skipped'],
    default: 'pending'
  },
  arrivedAt: { type: Date, default: null },
  departedAt: { type: Date, default: null },
  handledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  note: { type: String, trim: true, maxlength: 200, default: '' }
}, { _id: true });

// 货物清单快照：不改动原寄存单或店铺库存，仅记录本班次的装载/交付明细
const cargoItemSchema = new mongoose.Schema({
  source: { type: String, enum: ['consignment', 'goods', 'manual'], required: true },
  refId: { type: mongoose.Schema.Types.ObjectId, default: null },
  itemId: { type: mongoose.Schema.Types.ObjectId, default: null },
  consignmentNumber: { type: String, trim: true, default: '' },
  attachedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  attachedByName: { type: String, trim: true, default: '' },
  name: { type: String, required: true, trim: true },
  itemNo: { type: String, trim: true, default: '' },
  quantity: { type: Number, required: true, min: [1, '数量至少为 1'] },
  unit: { type: String, trim: true, default: '件' },
  note: { type: String, trim: true, maxlength: 200, default: '' }
}, { _id: true });

const transportTripSchema = new mongoose.Schema({
  line: { type: mongoose.Schema.Types.ObjectId, ref: 'TransportLine', default: null },
  tripNo: { type: String, unique: true, required: true, index: true },
  trackingCode: { type: String, unique: true, sparse: true, default: null },
  lineName: { type: String, trim: true, default: '' },
  origin: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
  destination: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
  stops: { type: [stopSchema], required: true },
  // 计划发车时间（北京时间口径由输入方给出绝对时刻）
  departAt: { type: Date, required: true },
  actualDepartAt: { type: Date, default: null },
  arrivedAt: { type: Date, default: null },
  status: {
    type: String,
    enum: ['scheduled', 'in_transit', 'arrived', 'completed', 'cancelled'],
    default: 'scheduled'
  },
  cargo: { type: [cargoItemSchema], default: [] },
  cargoTypes: { type: [String], enum: ['consignment', 'goods', 'manual'], default: [] },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  handledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

// 同一线路同一发车时刻只生成一班，避免定时扫描重复建单
transportTripSchema.index(
  { line: 1, departAt: 1 },
  { unique: true, partialFilterExpression: { line: { $type: 'objectId' } } }
);
transportTripSchema.index({ status: 1, departAt: -1 });
transportTripSchema.index({ origin: 1, departAt: -1 });
transportTripSchema.index({ destination: 1, departAt: -1 });

module.exports = mongoose.model('TransportTrip', transportTripSchema);
