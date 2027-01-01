const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Shop = require('../models/Shop');
const Consignment = require('../models/Consignment');
const ShopInventoryItem = require('../models/ShopInventoryItem');
const InventoryItem = require('../models/Inventory');
const TransportLine = require('../models/TransportLine');
const TransportTrip = require('../models/TransportTrip');
const { protect } = require('../middleware/auth');
const {
  isAdmin,
  isSuperAdmin,
  parseHHmm,
  nextDepartures,
  buildStops,
  tripNoFor,
  trackingCode,
  scheduleLabel
} = require('../services/transportUtils');

const CARGO_SOURCES = ['consignment', 'goods', 'manual'];
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const isValidId = v => mongoose.Types.ObjectId.isValid(v);

async function shopNameMap() {
  const shops = await Shop.find({}, 'name').lean();
  return new Map(shops.map(s => [String(s._id), s.name]));
}

// 班次状态变化时同步寄存单上的挂接记录状态
async function syncConsignmentLinks(tripId, status) {
  if (!tripId || !status) return;
  try {
    await Consignment.updateMany(
      { 'transportLinks.trip': tripId },
      { $set: { 'transportLinks.$.status': status } }
    );
  } catch (error) {
    console.error('[快捷运输] 同步寄存挂接状态失败:', error.message);
  }
}

// 成员可主动挂接自己的寄存单；管理员可代成员挂接
function canAccessConsignment(consignment, user) {
  if (!consignment || !user) return false;
  if (isAdmin(user)) return true;
  return String(consignment.depositor) === String(user._id)
    || (consignment.preferredRecipient && String(consignment.preferredRecipient) === String(user._id));
}

function decorateLine(line, names, count = 4) {
  const obj = line.toObject ? line.toObject() : { ...line };
  obj.originName = names.get(String(obj.origin)) || '';
  obj.destinationName = names.get(String(obj.destination)) || '';
  obj.waypoints = (obj.waypoints || []).map(w => ({
    ...w,
    shopName: names.get(String(w.shop)) || ''
  }));
  obj.scheduleLabel = scheduleLabel(obj);
  obj.nextDepartures = nextDepartures(obj, count).map(d => d.toISOString());
  return obj;
}

function decorateTrip(trip, names) {
  const obj = trip.toObject ? trip.toObject() : { ...trip };
  obj.originName = names.get(String(obj.origin)) || '';
  obj.destinationName = names.get(String(obj.destination)) || '';
  obj.stops = (obj.stops || []).map(s => ({
    ...s,
    shopName: s.shopName || names.get(String(s.shop)) || ''
  }));
  return obj;
}

// 校验并规范化线路输入
async function validateLineInput(body, user) {
  const name = String(body.name || '').trim();
  if (name.length < 2 || name.length > 80) {
    return { error: '线路名称需要 2-80 个字符' };
  }
  const { origin, destination } = body;
  if (!isValidId(origin) || !isValidId(destination)) {
    return { error: '请选择有效的起点与终点牌店' };
  }
  if (String(origin) === String(destination)) {
    return { error: '终点牌店不能与起点相同' };
  }
  if (!isSuperAdmin(user)) {
    return { error: '运输通道仅由超级管理员建立，成员可自由参与' };
  }
  const shops = await Shop.find({ _id: { $in: [origin, destination] } }).select('_id name').lean();
  if (shops.length !== 2) return { error: '起点或终点牌店不存在' };

  const rawWaypoints = Array.isArray(body.waypoints) ? body.waypoints : [];
  if (rawWaypoints.length > 8) return { error: '中转点最多支持 8 个' };
  const seen = new Set([String(origin), String(destination)]);
  const waypoints = [];
  for (const wp of rawWaypoints) {
    if (!isValidId(wp.shop)) return { error: '中转点门店无效' };
    const key = String(wp.shop);
    if (seen.has(key)) return { error: '起点、中转点与终点不能重复选择同一门店' };
    seen.add(key);
    const travelMinutes = Number(wp.travelMinutes ?? 45);
    const dwellMinutes = Number(wp.dwellMinutes ?? 15);
    if (!Number.isFinite(travelMinutes) || travelMinutes < 1 || travelMinutes > 1440) {
      return { error: '中转行驶时长需在 1-1440 分钟之间' };
    }
    if (!Number.isFinite(dwellMinutes) || dwellMinutes < 0 || dwellMinutes > 480) {
      return { error: '中转停留时长需在 0-480 分钟之间' };
    }
    waypoints.push({
      shop: key,
      travelMinutes,
      dwellMinutes,
      note: String(wp.note || '').trim().slice(0, 200)
    });
  }
  const wpShops = await Shop.find({ _id: { $in: waypoints.map(w => w.shop) } }).select('_id').lean();
  if (wpShops.length !== waypoints.length) return { error: '存在无效的中转门店' };

  const finalTravelMinutes = Number(body.finalTravelMinutes ?? 45);
  if (!Number.isFinite(finalTravelMinutes) || finalTravelMinutes < 1 || finalTravelMinutes > 1440) {
    return { error: '末段行驶时长需在 1-1440 分钟之间' };
  }

  const cargoTypes = Array.isArray(body.cargoTypes) && body.cargoTypes.length
    ? [...new Set(body.cargoTypes.filter(t => CARGO_SOURCES.includes(t)))]
    : ['consignment', 'goods'];
  if (!cargoTypes.length) return { error: '请至少选择一种承运货物类别' };

  const scheduleMode = body.scheduleMode === 'custom' ? 'custom' : 'recurring';
  const recurring = {
    type: body.recurring?.type === 'interval' ? 'interval' : 'weekly',
    weekdays: Array.isArray(body.recurring?.weekdays)
      ? [...new Set(body.recurring.weekdays.map(Number).filter(d => WEEKDAYS.includes(d)))]
      : [1, 2, 3, 4, 5],
    time: String(body.recurring?.time || '14:00').trim(),
    everyHours: Number(body.recurring?.everyHours ?? 24),
    anchorAt: body.recurring?.anchorAt ? new Date(body.recurring.anchorAt) : null
  };
  let customAt = null;
  if (scheduleMode === 'custom') {
    customAt = body.customAt ? new Date(body.customAt) : null;
    if (!customAt || Number.isNaN(customAt.getTime())) return { error: '请选择有效的自定义发车时间' };
  } else if (recurring.type === 'weekly') {
    if (!parseHHmm(recurring.time)) return { error: '发车时刻格式应为 HH:mm' };
    if (!recurring.weekdays.length) return { error: '请至少选择一个发车星期' };
  } else {
    if (!Number.isFinite(recurring.everyHours) || recurring.everyHours < 1 || recurring.everyHours > 168) {
      return { error: '发车间隔需在 1-168 小时之间' };
    }
  }
  if (recurring.anchorAt && Number.isNaN(recurring.anchorAt.getTime())) {
    return { error: '间隔发车基准时间无效' };
  }

  return {
    value: {
      name,
      origin,
      destination,
      waypoints,
      finalTravelMinutes,
      cargoTypes,
      scheduleMode,
      recurring,
      customAt,
      note: String(body.note || '').trim().slice(0, 500)
    }
  };
}

// 校验并生成货物清单快照（不修改原寄存单或店铺库存）
async function resolveCargo(rawItems, line, originShopId) {
  const input = Array.isArray(rawItems) ? rawItems : [];
  if (input.length > 200) throw new Error('单班次货物条目不能超过 200 条');
  const allowed = line.cargoTypes || ['consignment', 'goods', 'manual'];
  const resolved = [];
  for (const item of input) {
    const source = String(item.source || '');
    if (!allowed.includes(source)) {
      throw new Error(`当前线路不支持承运「${source === 'consignment' ? '寄存卡牌' : source === 'goods' ? '店铺货物' : '手动条目'}」`);
    }
    const quantity = Number(item.quantity ?? 1);
    if (!Number.isInteger(quantity) || quantity < 1) throw new Error('货物数量必须为正整数');

    if (source === 'manual') {
      const name = String(item.name || '').trim();
      if (!name) throw new Error('手动登记条目需要填写名称');
      resolved.push({
        source,
        name: name.slice(0, 100),
        quantity,
        unit: String(item.unit || '件').trim().slice(0, 20) || '件',
        note: String(item.note || '').trim().slice(0, 200)
      });
      continue;
    }

    if (!isValidId(item.refId)) throw new Error('货物来源标识无效');
    if (source === 'consignment') {
      const c = await Consignment.findById(item.refId).lean();
      if (!c) throw new Error('所选寄存清单不存在');
      const ci = (c.items || []).find(i => String(i._id) === String(item.itemId));
      if (!ci) throw new Error('所选寄存物品不存在');
      const remaining = Number(ci.quantity || 0) - Number(ci.transferredQuantity || 0);
      if (quantity > remaining) throw new Error(`「${ci.name}」剩余可运数量为 ${remaining}`);
      resolved.push({
        source,
        refId: c._id,
        consignmentNumber: c.consignmentNumber,
        name: ci.name,
        itemNo: ci.itemNo || '',
        quantity,
        unit: '件',
        note: String(item.note || '').trim().slice(0, 200)
      });
    } else {
      const g = await ShopInventoryItem.findById(item.refId).lean();
      if (!g || String(g.shop) !== String(originShopId)) {
        throw new Error('所选店铺货物不存在或不属于起点牌店');
      }
      if (quantity > Number(g.quantity || 0)) {
        throw new Error(`「${g.customItem?.name || ''}」库存不足`);
      }
      let itemName = g.customItem?.name || '';
      if (!itemName && g.template) {
        const tpl = await InventoryItem.findById(g.template).select('itemName').lean();
        itemName = tpl?.itemName || '店铺卡牌';
      }
      resolved.push({
        source,
        refId: g._id,
        name: itemName || '店铺卡牌',
        itemNo: String(item.itemNo || '').trim().slice(0, 60),
        quantity,
        unit: g.customItem?.unit || '件',
        note: String(item.note || '').trim().slice(0, 200)
      });
    }
  }
  return resolved;
}

// ==================== 线路管理 ====================

// 获取所有运输线路（含站点名称与未来发车预览）
router.get('/lines', protect, async (req, res) => {
  try {
    const lines = await TransportLine.find({}).sort({ createdAt: -1 }).lean();
    const names = await shopNameMap();
    res.json({ success: true, data: lines.map(l => decorateLine(l, names)) });
  } catch (error) {
    console.error('获取运输线路失败:', error);
    res.status(500).json({ message: '获取运输线路失败' });
  }
});

// 创建运输线路
router.post('/lines', protect, async (req, res) => {
  try {
    if (!isSuperAdmin(req.user)) {
      return res.status(403).json({ message: '运输通道仅由超级管理员建立，成员可自由参与' });
    }
    const checked = await validateLineInput(req.body, req.user);
    if (checked.error) return res.status(400).json({ message: checked.error });
    const line = await TransportLine.create({ ...checked.value, createdBy: req.user._id });
    const names = await shopNameMap();
    res.status(201).json({ success: true, data: decorateLine(line, names) });
  } catch (error) {
    console.error('创建运输线路失败:', error);
    res.status(500).json({ message: '创建运输线路失败' });
  }
});

// 更新运输线路
router.put('/lines/:id', protect, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: '线路标识无效' });
    const existing = await TransportLine.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: '运输线路不存在' });
    if (!isSuperAdmin(req.user)) {
      return res.status(403).json({ message: '仅超级管理员可维护运输通道' });
    }
    const checked = await validateLineInput(req.body, req.user);
    if (checked.error) return res.status(400).json({ message: checked.error });
    Object.assign(existing, checked.value);
    await existing.save();
    const names = await shopNameMap();
    res.json({ success: true, data: decorateLine(existing, names) });
  } catch (error) {
    console.error('更新运输线路失败:', error);
    res.status(500).json({ message: '更新运输线路失败' });
  }
});

// 启停线路
router.patch('/lines/:id/toggle', protect, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: '线路标识无效' });
    const line = await TransportLine.findById(req.params.id);
    if (!line) return res.status(404).json({ message: '运输线路不存在' });
    if (!isSuperAdmin(req.user)) {
      return res.status(403).json({ message: '仅超级管理员可启停运输通道' });
    }
    line.enabled = typeof req.body.enabled === 'boolean' ? req.body.enabled : !line.enabled;
    await line.save();
    const names = await shopNameMap();
    res.json({ success: true, data: decorateLine(line, names) });
  } catch (error) {
    console.error('启停运输线路失败:', error);
    res.status(500).json({ message: '启停运输线路失败' });
  }
});

// 预览未来发车时刻
router.get('/lines/:id/preview', protect, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: '线路标识无效' });
    const line = await TransportLine.findById(req.params.id).lean();
    if (!line) return res.status(404).json({ message: '运输线路不存在' });
    const count = Math.min(Math.max(Number(req.query.count) || 6, 1), 20);
    res.json({
      success: true,
      data: nextDepartures(line, count).map(d => d.toISOString()),
      scheduleLabel: scheduleLabel(line)
    });
  } catch (error) {
    console.error('预览发车时刻失败:', error);
    res.status(500).json({ message: '预览发车时刻失败' });
  }
});

// 删除运输线路（历史班次保留快照）
router.delete('/lines/:id', protect, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: '线路标识无效' });
    const line = await TransportLine.findById(req.params.id);
    if (!line) return res.status(404).json({ message: '运输线路不存在' });
    if (!isSuperAdmin(req.user)) {
      return res.status(403).json({ message: '仅超级管理员可删除运输通道' });
    }
    await line.deleteOne();
    res.json({ success: true, message: '运输线路已删除，历史班次仍可查询' });
  } catch (error) {
    console.error('删除运输线路失败:', error);
    res.status(500).json({ message: '删除运输线路失败' });
  }
});

// ==================== 班次运单 ====================

// 概况统计
router.get('/summary', protect, async (req, res) => {
  try {
    const now = new Date();
    const p = new Date(now.getTime() + 8 * 3600000);
    const dayStart = new Date(Date.UTC(p.getUTCFullYear(), p.getUTCMonth(), p.getUTCDate()) - 8 * 3600000);
    const dayEnd = new Date(dayStart.getTime() + 86400000);
    const [lineCount, activeLines, running, todayCount, pendingSign] = await Promise.all([
      TransportLine.countDocuments({}),
      TransportLine.countDocuments({ enabled: true }),
      TransportTrip.countDocuments({ status: 'in_transit' }),
      TransportTrip.countDocuments({ departAt: { $gte: dayStart, $lt: dayEnd } }),
      TransportTrip.countDocuments({ status: 'arrived' })
    ]);
    res.json({
      success: true,
      data: { lineCount, activeLines, running, todayCount, pendingSign }
    });
  } catch (error) {
    console.error('获取运输概况失败:', error);
    res.status(500).json({ message: '获取运输概况失败' });
  }
});

// 班次列表
router.get('/trips', protect, async (req, res) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = String(req.query.status);
    if (req.query.line && isValidId(req.query.line)) filter.line = req.query.line;
    if (req.query.shop && isValidId(req.query.shop)) {
      filter.$or = [
        { origin: req.query.shop },
        { destination: req.query.shop },
        { 'stops.shop': req.query.shop }
      ];
    }
    const limit = Math.min(Math.max(Number(req.query.limit) || 80, 1), 200);
    const trips = await TransportTrip.find(filter).sort({ departAt: -1, createdAt: -1 }).limit(limit).lean();
    const names = await shopNameMap();
    res.json({ success: true, data: trips.map(t => decorateTrip(t, names)) });
  } catch (error) {
    console.error('获取运输班次失败:', error);
    res.status(500).json({ message: '获取运输班次失败' });
  }
});

// 班次详情
router.get('/trips/:id', protect, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: '班次标识无效' });
    const trip = await TransportTrip.findById(req.params.id).lean();
    if (!trip) return res.status(404).json({ message: '运输班次不存在' });
    const names = await shopNameMap();
    res.json({ success: true, data: decorateTrip(trip, names) });
  } catch (error) {
    console.error('获取运输班次详情失败:', error);
    res.status(500).json({ message: '获取运输班次详情失败' });
  }
});

// 手动/自定义发车（基于线路生成班次，支持自定义发车时间与货物清单；仅超级管理员）
router.post('/trips', protect, async (req, res) => {
  try {
    if (!isSuperAdmin(req.user)) {
      return res.status(403).json({ message: '仅超级管理员可自定义发车，成员可参与既有班次并挂接寄存订单' });
    }
    const { lineId, departAt, cargo, note } = req.body || {};
    if (!isValidId(lineId)) return res.status(400).json({ message: '请选择运输线路' });
    const line = await TransportLine.findById(lineId);
    if (!line) return res.status(404).json({ message: '运输线路不存在' });
    
    const planned = departAt ? new Date(departAt) : (line.customAt || new Date());
    if (Number.isNaN(planned.getTime())) return res.status(400).json({ message: '发车时间无效' });

    const manifest = await resolveCargo(cargo, line, line.origin);
    const names = await shopNameMap();
    // 自定义发车时间与线路已存在班次冲突时，允许同线路的手动班次？统一按去重处理
    const existing = await TransportTrip.findOne({ line: line._id, departAt: planned });
    if (existing) {
      if (manifest.length && !existing.cargo?.length) {
        existing.cargo = manifest;
        existing.cargoTypes = [...new Set(manifest.map(c => c.source))];
        if (note) existing.note = String(note).trim().slice(0, 500);
        await existing.save();
        return res.json({ success: true, data: decorateTrip(existing, names), message: '已为既有班次补充货物清单' });
      }
      return res.status(409).json({ message: '该发车时刻已有班次，请选择其他时间或直接编辑既有班次' });
    }
    const trip = await TransportTrip.create({
      line: line._id,
      tripNo: tripNoFor(planned),
      trackingCode: trackingCode(),
      lineName: line.name,
      origin: line.origin,
      destination: line.destination,
      stops: buildStops(line, planned, names),
      departAt: planned,
      status: 'scheduled',
      cargo: manifest,
      cargoTypes: [...new Set(manifest.map(c => c.source))],
      note: String(note || '').trim().slice(0, 500),
      createdBy: req.user._id
    });
    res.status(201).json({ success: true, data: decorateTrip(trip, names) });
  } catch (error) {
    console.error('创建运输班次失败:', error);
    if (error.message && !error.message.includes('CastError')) {
      return res.status(400).json({ message: error.message });
    }
    res.status(500).json({ message: '创建运输班次失败' });
  }
});

// 更新班次货物清单（发车前）
router.put('/trips/:id/cargo', protect, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: '班次标识无效' });
    const trip = await TransportTrip.findById(req.params.id);
    if (!trip) return res.status(404).json({ message: '运输班次不存在' });
    if (trip.status !== 'scheduled') return res.status(400).json({ message: '已发车班次不可修改货物清单' });
    const line = trip.line
      ? await TransportLine.findById(trip.line).lean()
      : { cargoTypes: trip.cargoTypes };
    const manifest = await resolveCargo(req.body.cargo, line || { cargoTypes: trip.cargoTypes }, trip.origin);
    trip.cargo = manifest;
    trip.cargoTypes = [...new Set(manifest.map(c => c.source))];
    if (typeof req.body.note === 'string') trip.note = req.body.note.trim().slice(0, 500);
    await trip.save();
    const names = await shopNameMap();
    res.json({ success: true, data: decorateTrip(trip, names) });
  } catch (error) {
    console.error('更新班次货物清单失败:', error);
    res.status(400).json({ message: error.message || '更新货物清单失败' });
  }
});

// 发车：scheduled -> in_transit
router.post('/trips/:id/dispatch', protect, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: '班次标识无效' });
    const trip = await TransportTrip.findById(req.params.id);
    if (!trip) return res.status(404).json({ message: '运输班次不存在' });
    if (trip.status !== 'scheduled') return res.status(400).json({ message: '仅待发车班次可执行发车' });
    const now = new Date();
    trip.status = 'in_transit';
    trip.actualDepartAt = now;
    trip.handledBy = req.user._id;
    if (trip.stops[0]) {
      trip.stops[0].status = 'departed';
      trip.stops[0].departedAt = now;
      trip.stops[0].handledBy = req.user._id;
    }
    await trip.save();
    await syncConsignmentLinks(trip._id, 'in_transit');
    const names = await shopNameMap();
    res.json({ success: true, data: decorateTrip(trip, names) });
  } catch (error) {
    console.error('发车失败:', error);
    res.status(500).json({ message: '发车失败' });
  }
});

// 站点到站登记（含中转点与终点）
router.post('/trips/:id/stops/:index/arrive', protect, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: '班次标识无效' });
    const index = Number(req.params.index);
    const trip = await TransportTrip.findById(req.params.id);
    if (!trip) return res.status(404).json({ message: '运输班次不存在' });
    if (trip.status !== 'in_transit') return res.status(400).json({ message: '班次未处于运输中' });
    const stop = trip.stops[index];
    if (!stop || index === 0) return res.status(400).json({ message: '无效的到站站点' });
    if (stop.status !== 'pending') return res.status(400).json({ message: '该站点已登记到站' });
    const now = new Date();
    stop.status = 'arrived';
    stop.arrivedAt = now;
    stop.handledBy = req.user._id;
    if (req.body?.note) stop.note = String(req.body.note).trim().slice(0, 200);
    if (stop.role === 'destination') {
      trip.status = 'arrived';
      trip.arrivedAt = now;
      trip.handledBy = req.user._id;
    }
    await trip.save();
    const names = await shopNameMap();
    res.json({ success: true, data: decorateTrip(trip, names) });
  } catch (error) {
    console.error('站点到站登记失败:', error);
    res.status(500).json({ message: '站点到站登记失败' });
  }
});

// 中转点离站继续
router.post('/trips/:id/stops/:index/depart', protect, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: '班次标识无效' });
    const index = Number(req.params.index);
    const trip = await TransportTrip.findById(req.params.id);
    if (!trip) return res.status(404).json({ message: '运输班次不存在' });
    if (trip.status !== 'in_transit') return res.status(400).json({ message: '班次未处于运输中' });
    const stop = trip.stops[index];
    if (!stop || stop.role !== 'waypoint') return res.status(400).json({ message: '仅中转点支持离站操作' });
    if (stop.status !== 'arrived') return res.status(400).json({ message: '请先登记到站' });
    stop.status = 'departed';
    stop.departedAt = new Date();
    stop.handledBy = req.user._id;
    if (req.body?.note) stop.note = String(req.body.note).trim().slice(0, 200);
    await trip.save();
    const names = await shopNameMap();
    res.json({ success: true, data: decorateTrip(trip, names) });
  } catch (error) {
    console.error('中转离站登记失败:', error);
    res.status(500).json({ message: '中转离站登记失败' });
  }
});

// 终点签收完成
router.post('/trips/:id/complete', protect, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: '班次标识无效' });
    const trip = await TransportTrip.findById(req.params.id);
    if (!trip) return res.status(404).json({ message: '运输班次不存在' });
    if (trip.status === 'completed' || trip.status === 'cancelled') {
      return res.status(400).json({ message: '该班次已结束' });
    }
    const now = new Date();
    trip.status = 'completed';
    trip.arrivedAt = trip.arrivedAt || now;
    trip.handledBy = req.user._id;
    for (const s of trip.stops) {
      if (s.role === 'destination' && s.status === 'pending') {
        s.status = 'arrived';
        s.arrivedAt = now;
        s.handledBy = req.user._id;
      } else if (s.status === 'pending') {
        s.status = 'skipped';
      }
    }
    await trip.save();
    await syncConsignmentLinks(trip._id, 'completed');
    const names = await shopNameMap();
    res.json({ success: true, data: decorateTrip(trip, names) });
  } catch (error) {
    console.error('班次签收失败:', error);
    res.status(500).json({ message: '班次签收失败' });
  }
});

// 取消班次
router.post('/trips/:id/cancel', protect, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: '班次标识无效' });
    const trip = await TransportTrip.findById(req.params.id);
    if (!trip) return res.status(404).json({ message: '运输班次不存在' });
    if (trip.status !== 'scheduled' && trip.status !== 'in_transit') {
      return res.status(400).json({ message: '仅待发车或运输中班次可取消' });
    }
    trip.status = 'cancelled';
    trip.handledBy = req.user._id;
    if (req.body?.note) trip.note = String(req.body.note).trim().slice(0, 500);
    await trip.save();
    await syncConsignmentLinks(trip._id, 'cancelled');
    const names = await shopNameMap();
    res.json({ success: true, data: decorateTrip(trip, names) });
  } catch (error) {
    console.error('取消班次失败:', error);
    res.status(500).json({ message: '取消班次失败' });
  }
});

// 删除班次（管理员清理测试数据）
router.delete('/trips/:id', protect, async (req, res) => {
  try {
    if (!isSuperAdmin(req.user)) return res.status(403).json({ message: '仅超级管理员可删除班次' });
    if (!isValidId(req.params.id)) return res.status(400).json({ message: '班次标识无效' });
    const result = await TransportTrip.deleteOne({ _id: req.params.id });
    if (!result.deletedCount) return res.status(404).json({ message: '运输班次不存在' });
    res.json({ success: true, message: '班次已删除' });
  } catch (error) {
    console.error('删除班次失败:', error);
    res.status(500).json({ message: '删除班次失败' });
  }
});

// ==================== 成员主动挂接寄存订单 ====================

// 计算各寄存单条目当前已挂接（未取消）的数量
async function linkedQuantityMap(consignments) {
  const ids = consignments.map(c => String(c._id));
  const others = await Consignment.find({
    _id: { $in: ids },
    'transportLinks.status': { $in: ['attached', 'in_transit', 'completed'] }
  }).select('transportLinks').lean();
  const map = new Map();
  for (const doc of others) {
    const key = String(doc._id);
    for (const link of doc.transportLinks || []) {
      if (!['attached', 'in_transit', 'completed'].includes(link.status)) continue;
      for (const it of link.items || []) {
        const k = `${key}:${String(it.itemId)}`;
        map.set(k, (map.get(k) || 0) + Number(it.quantity || 0));
      }
    }
  }
  return map;
}

function attachableItemsOf(consignment, linked) {
  const key = String(consignment._id);
  return (consignment.items || []).map(i => {
    const transferred = Number(i.transferredQuantity || 0);
    const inTransport = linked.get(`${key}:${String(i._id)}`) || 0;
    return {
      ...(i.toObject ? i.toObject() : i),
      transferredQuantity: transferred,
      inTransportQuantity: inTransport,
      attachableQuantity: Math.max(0, Number(i.quantity || 0) - transferred - inTransport)
    };
  }).filter(i => i.attachableQuantity > 0);
}

// 可挂接的寄存订单 + 开放中的运输通道 + 待装车班次
router.get('/attachable', protect, async (req, res) => {
  try {
    const query = { status: { $in: ['pending', 'partial'] } };
    if (!isAdmin(req.user)) {
      query.$or = [
        { depositor: req.user._id },
        { preferredRecipient: req.user._id }
      ];
    }
    const consignments = await Consignment.find(query).sort({ createdAt: -1 }).limit(100).lean();
    const linked = await linkedQuantityMap(consignments);
    const data = consignments.map(c => ({
      ...c,
      attachableItems: attachableItemsOf(c, linked),
      transportLinks: c.transportLinks || []
    })).filter(c => c.attachableItems.length || (c.transportLinks || []).some(l => l.status === 'attached' || l.status === 'in_transit'));

    const lines = await TransportLine.find({ enabled: true }).sort({ createdAt: -1 }).lean();
    const names = await shopNameMap();
    const scheduled = await TransportTrip.find({ status: 'scheduled' }).sort({ departAt: 1 }).limit(100).lean();
    res.json({
      success: true,
      data,
      lines: lines.map(l => decorateLine(l, names, 2)),
      scheduledTrips: scheduled.map(t => decorateTrip(t, names))
    });
  } catch (error) {
    console.error('获取可挂接寄存订单失败:', error);
    res.status(500).json({ message: '获取可挂接寄存订单失败' });
  }
});

// 成员主动将寄存订单条目挂到运输通道（可指定待发车班次，未指定则自动匹配下一班）
router.post('/attach', protect, async (req, res) => {
  try {
    const { lineId, consignmentId, items, tripId, note } = req.body || {};
    if (!isValidId(lineId) || !isValidId(consignmentId)) {
      return res.status(400).json({ message: '请选择有效的运输通道与寄存订单' });
    }
    const line = await TransportLine.findById(lineId);
    if (!line || !line.enabled) return res.status(400).json({ message: '运输通道不存在或已停用' });
    if (!(line.cargoTypes || []).includes('consignment')) {
      return res.status(400).json({ message: '该运输通道不支持承运寄存卡牌' });
    }
    const consignment = await Consignment.findById(consignmentId);
    if (!consignment) return res.status(404).json({ message: '寄存订单不存在' });
    if (!canAccessConsignment(consignment, req.user)) {
      return res.status(403).json({ message: '只能挂接本人名下或指定给本人的寄存订单' });
    }
    if (!['pending', 'partial'].includes(consignment.status)) {
      return res.status(400).json({ message: '该寄存订单已结束，无法挂接运输' });
    }
    const linked = await linkedQuantityMap([consignment]);
    const available = new Map(attachableItemsOf(consignment, linked).map(i => [String(i._id), i]));

    const requested = Array.isArray(items) && items.length
      ? items
      : [...available.values()].map(i => ({ itemId: String(i._id), quantity: i.attachableQuantity }));
    if (!requested.length) return res.status(400).json({ message: '该寄存订单没有可挂接的剩余物品' });

    const chosen = [];
    for (const r of requested) {
      const entry = available.get(String(r.itemId));
      if (!entry) return res.status(400).json({ message: '所选寄存物品不存在或已全部挂接运输' });
      const qty = Number(r.quantity ?? entry.attachableQuantity);
      if (!Number.isInteger(qty) || qty < 1 || qty > entry.attachableQuantity) {
        return res.status(400).json({ message: `「${entry.name}」可挂接数量为 ${entry.attachableQuantity}` });
      }
      available.set(String(r.itemId), { ...entry, attachableQuantity: entry.attachableQuantity - qty });
      chosen.push({ itemId: entry._id, name: entry.name, itemNo: entry.itemNo || '', quantity: qty });
    }

    // 确定目标班次
    let trip;
    if (tripId) {
      if (!isValidId(tripId)) return res.status(400).json({ message: '班次标识无效' });
      trip = await TransportTrip.findById(tripId);
      if (!trip || String(trip.line) !== String(line._id)) return res.status(400).json({ message: '所选班次不属于该运输通道' });
      if (trip.status !== 'scheduled') return res.status(400).json({ message: '仅待发车班次可挂接寄存订单' });
    } else {
      const now = new Date();
      trip = await TransportTrip.findOne({ line: line._id, status: 'scheduled', departAt: { $gte: now } }).sort({ departAt: 1 });
      if (!trip) trip = await TransportTrip.findOne({ line: line._id, status: 'scheduled' }).sort({ departAt: -1 });
    }
    const names = await shopNameMap();
    let createdTrip = false;
    if (!trip) {
      const upcoming = nextDepartures(line, 1)[0];
      const departAt = upcoming && upcoming.getTime() > Date.now() + 5 * 60000
        ? upcoming : new Date(Date.now() + 30 * 60000);
      try {
        trip = await TransportTrip.create({
          line: line._id,
          tripNo: tripNoFor(departAt),
          trackingCode: trackingCode(),
          lineName: line.name,
          origin: line.origin,
          destination: line.destination,
          stops: buildStops(line, departAt, names),
          departAt,
          status: 'scheduled',
          cargo: [],
          cargoTypes: line.cargoTypes || [],
          createdBy: req.user._id
        });
        createdTrip = true;
      } catch (error) {
        if (error.code === 11000) {
          return res.status(409).json({ message: '该时刻已有班次，请刷新后重试或指定待发车班次' });
        }
        throw error;
      }
    }

    // 合并进班次货物清单（同一寄存单同一条目累加数量）
    for (const it of chosen) {
      const existing = trip.cargo.find(c =>
        c.source === 'consignment' && String(c.refId) === String(consignment._id) && String(c.itemId) === String(it.itemId)
      );
      if (existing) {
        existing.quantity += it.quantity;
      } else {
        trip.cargo.push({
          source: 'consignment',
          refId: consignment._id,
          itemId: it.itemId,
          consignmentNumber: consignment.consignmentNumber,
          name: it.name,
          itemNo: it.itemNo,
          quantity: it.quantity,
          unit: '件',
          note: String(note || '成员主动挂接').trim().slice(0, 200),
          attachedBy: req.user._id,
          attachedByName: req.user.username || ''
        });
      }
    }
    if (!trip.cargoTypes.includes('consignment')) trip.cargoTypes.push('consignment');
    if (note && !createdTrip) trip.note = String(note).trim().slice(0, 500);
    await trip.save();

    consignment.transportLinks.push({
      line: line._id,
      lineName: line.name,
      trip: trip._id,
      tripNo: trip.tripNo,
      trackingCode: trip.trackingCode,
      items: chosen.map(it => ({ itemId: it.itemId, name: it.name, quantity: it.quantity })),
      status: 'attached',
      attachedBy: req.user._id,
      attachedByName: req.user.username || ''
    });
    await consignment.save();

    res.json({
      success: true,
      message: createdTrip ? '已挂接寄存订单并生成待发车班次' : '已挂接寄存订单到待发车班次',
      data: { trip: decorateTrip(trip, names), consignment }
    });
  } catch (error) {
    console.error('挂接寄存订单失败:', error);
    res.status(500).json({ message: '挂接寄存订单失败' });
  }
});

// 发车前主动解绑寄存挂接
router.post('/detach', protect, async (req, res) => {
  try {
    const { consignmentId, linkId } = req.body || {};
    if (!isValidId(consignmentId) || !isValidId(linkId)) {
      return res.status(400).json({ message: '参数无效' });
    }
    const consignment = await Consignment.findById(consignmentId);
    if (!consignment) return res.status(404).json({ message: '寄存订单不存在' });
    if (!canAccessConsignment(consignment, req.user)) {
      return res.status(403).json({ message: '无权操作该寄存订单的运输挂接' });
    }
    const link = (consignment.transportLinks || []).find(l => String(l._id) === String(linkId));
    if (!link) return res.status(404).json({ message: '挂接记录不存在' });
    if (link.status !== 'attached') return res.status(400).json({ message: '仅待发车的挂接可解绑' });
    const trip = await TransportTrip.findById(link.trip);
    if (!trip || trip.status !== 'scheduled') {
      return res.status(400).json({ message: '班次已发车或不存在，无法解绑' });
    }
    for (const it of link.items || []) {
      const cargo = trip.cargo.find(c =>
        c.source === 'consignment'
        && String(c.refId) === String(consignment._id)
        && String(c.itemId) === String(it.itemId)
      );
      if (!cargo) continue;
      cargo.quantity -= Number(it.quantity || 0);
      if (cargo.quantity <= 0) trip.cargo.pull(cargo._id);
    }
    if (!trip.cargo.some(c => c.source === 'consignment')) {
      trip.cargoTypes = trip.cargoTypes.filter(t => t !== 'consignment');
    }
    await trip.save();
    link.status = 'cancelled';
    await consignment.save();
    const names = await shopNameMap();
    res.json({ success: true, message: '已解绑寄存挂接', data: { trip: decorateTrip(trip, names), consignment } });
  } catch (error) {
    console.error('解绑寄存挂接失败:', error);
    res.status(500).json({ message: '解绑寄存挂接失败' });
  }
});

module.exports = router;
