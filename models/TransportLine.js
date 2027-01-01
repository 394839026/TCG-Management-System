const mongoose = require('mongoose');

// 中转点：按数组顺序途经，travelMinutes 为「从上一站行驶到本站」的预计时长，
// dwellMinutes 为本站装卸停留时长。
const waypointSchema = new mongoose.Schema({
  shop: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Shop',
    required: [true, '中转门店是必填项']
  },
  travelMinutes: {
    type: Number,
    min: [1, '行驶时长至少为 1 分钟'],
    max: [1440, '行驶时长最多为 1440 分钟'],
    default: 45
  },
  dwellMinutes: {
    type: Number,
    min: [0, '停留时长不能为负数'],
    max: [480, '停留时长最多为 480 分钟'],
    default: 15
  },
  note: { type: String, trim: true, maxlength: 200, default: '' }
}, { _id: true });

const transportLineSchema = new mongoose.Schema({
  // 线路名称，例如「仓山 → 鼓楼 · 每日午后班次」
  name: {
    type: String,
    required: [true, '线路名称是必填项'],
    trim: true,
    minlength: [2, '线路名称至少需要 2 个字符'],
    maxlength: [80, '线路名称不能超过 80 个字符']
  },
  // 起点牌店
  origin: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Shop',
    required: [true, '起点牌店是必填项']
  },
  // 终点牌店
  destination: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Shop',
    required: [true, '终点牌店是必填项']
  },
  // 有序中转点
  waypoints: { type: [waypointSchema], default: [] },
  // 从最后一个中转点（或起点）到终点的预计行驶分钟
  finalTravelMinutes: {
    type: Number,
    min: [1, '行驶时长至少为 1 分钟'],
    max: [1440, '行驶时长最多为 1440 分钟'],
    default: 45
  },
  // 允许装载的货物类别：consignment 寄存卡牌 / goods 店铺货物 / manual 手动登记
  cargoTypes: {
    type: [String],
    enum: ['consignment', 'goods', 'manual'],
    default: ['consignment', 'goods']
  },
  // 发车方式：recurring 定期 / custom 自定义单次
  scheduleMode: {
    type: String,
    enum: ['recurring', 'custom'],
    default: 'recurring'
  },
  recurring: {
    // weekly 按星期与固定时刻 / interval 每隔 N 小时
    type: { type: String, enum: ['weekly', 'interval'], default: 'weekly' },
    // 0 = 周日，1 = 周一 ... 6 = 周六（按北京时间）
    weekdays: { type: [Number], default: [1, 2, 3, 4, 5] },
    // HH:mm（北京时间）
    time: { type: String, default: '14:00' },
    everyHours: { type: Number, min: [1, '发车间隔至少 1 小时'], max: [168, '发车间隔最多 168 小时'], default: 24 },
    anchorAt: { type: Date, default: null }
  },
  // custom 模式下的自定义发车时间
  customAt: { type: Date, default: null },
  enabled: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  lastGeneratedAt: { type: Date, default: null }
}, { timestamps: true });

transportLineSchema.index({ enabled: 1, scheduleMode: 1 });
transportLineSchema.index({ createdBy: 1, createdAt: -1 });

module.exports = mongoose.model('TransportLine', transportLineSchema);
