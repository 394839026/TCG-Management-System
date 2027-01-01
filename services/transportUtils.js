// 快捷运输公共工具：北京时间口径的发车时刻推算、站点时间轴生成与权限判定。
// 统一以 +08:00 计算星期与 HH:mm，避免服务器 UTC 时区造成的偏差。

const OFFSET_MS = 8 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const TRIP_NO_PREFIX = 'YS';

function isAdmin(user) {
  return Boolean(user && (user.role === 'admin' || user.role === 'superadmin'));
}

// 运输通道（线路）的建立与维护权限仅归超级管理员
function isSuperAdmin(user) {
  return Boolean(user && user.role === 'superadmin');
}

// 管理员、店主或具备库存管理权限的店员可管理该门店相关运输
async function canManageShop(user, shopId) {
  if (!user || !shopId) return false;
  if (isAdmin(user)) return true;
  const Shop = require('../models/Shop');
  const shop = await Shop.findById(shopId).lean();
  if (!shop) return false;
  if (String(shop.owner) === String(user._id)) return true;
  const employee = (shop.employees || []).find(e =>
    String(typeof e.user === 'object' ? e.user._id : e.user) === String(user._id)
  );
  if (!employee) return false;
  return employee.role === 'owner' || employee.role === 'operator' || employee.permissions?.canManageInventory === true;
}

function toBeijingParts(date) {
  const shifted = new Date(date.getTime() + OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes()
  };
}

function beijingToUtc(year, month, day, hour, minute) {
  return new Date(Date.UTC(year, month, day, hour, minute) - OFFSET_MS);
}

function parseHHmm(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || '').trim());
  if (!match) return null;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function formatBeijing(date) {
  if (!date) return '';
  const p = toBeijingParts(new Date(date));
  const pad = n => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month + 1)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`;
}

function weeklySlots(line, from, to) {
  const t = parseHHmm(line.recurring?.time);
  if (!t) return [];
  const weekdays = Array.isArray(line.recurring?.weekdays) ? line.recurring.weekdays : [];
  if (!weekdays.length) return [];
  const slots = [];
  const start = new Date(from.getTime() - 2 * 86400000);
  const end = new Date(to.getTime() + 2 * 86400000);
  const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  while (cursor <= end && slots.length < 400) {
    const shifted = new Date(cursor.getTime() + OFFSET_MS);
    const y = shifted.getUTCFullYear(), m = shifted.getUTCMonth(), d = shifted.getUTCDate();
    if (weekdays.includes(shifted.getUTCDay())) {
      const at = beijingToUtc(y, m, d, t.hour, t.minute);
      if (at >= from && at <= to) slots.push(at);
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return slots;
}

function intervalSlots(line, from, to) {
  const hours = Number(line.recurring?.everyHours);
  if (!Number.isFinite(hours) || hours < 1) return [];
  const step = Math.round(hours * 60 * MINUTE_MS);
  const anchor = line.recurring?.anchorAt
    ? new Date(line.recurring.anchorAt).getTime()
    : (line.createdAt ? new Date(line.createdAt).getTime() : from.getTime());
  const k = from <= anchor ? 0 : Math.ceil((from - anchor) / step);
  const slots = [];
  let at = anchor + k * step;
  while (at <= to && slots.length < 400) {
    if (at >= from) slots.push(new Date(at));
    at += step;
  }
  return slots;
}

// 返回落在 [from, to] 区间内的发车时刻
function slotsInRange(line, from, to) {
  if (line.scheduleMode === 'custom') {
    const at = line.customAt ? new Date(line.customAt) : null;
    return at && at >= from && at <= to ? [at] : [];
  }
  if (line.recurring?.type === 'interval') return intervalSlots(line, from, to);
  return weeklySlots(line, from, to);
}

// 返回从 from 之后的 count 个发车时刻（用于前端预览）
function nextDepartures(line, count = 6, from = new Date()) {
  if (line.scheduleMode === 'custom') {
    const at = line.customAt ? new Date(line.customAt) : null;
    return at && at > from ? [at] : [];
  }
  if (line.recurring?.type === 'interval') {
    const after = new Date(from.getTime() + 1000);
    return intervalSlots(line, after, new Date(after.getTime() + 400 * 60 * MINUTE_MS)).slice(0, count);
  }
  const t = parseHHmm(line.recurring?.time);
  if (!t) return [];
  const weekdays = Array.isArray(line.recurring?.weekdays) ? line.recurring.weekdays : [];
  const result = [];
  const base = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  for (let offset = 0; offset < 45 && result.length < count; offset++) {
    const cursor = new Date(base.getTime() + offset * 86400000);
    const shifted = new Date(cursor.getTime() + OFFSET_MS);
    if (!weekdays.includes(shifted.getUTCDay())) continue;
    const at = beijingToUtc(
      shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), t.hour, t.minute
    );
    if (at > from) result.push(at);
  }
  return result;
}

// 根据线路与计划发车时间生成站点时间轴快照
function buildStops(line, departAt, shopNames = new Map()) {
  const nameOf = id => shopNames.get(String(id)) || '';
  const stops = [{
    shop: line.origin,
    shopName: nameOf(line.origin),
    role: 'origin',
    plannedArrival: new Date(departAt),
    travelMinutes: 0,
    dwellMinutes: 0,
    status: 'pending'
  }];
  let cursor = new Date(departAt).getTime();
  for (const wp of line.waypoints || []) {
    cursor += Number(wp.travelMinutes || 45) * MINUTE_MS;
    stops.push({
      shop: wp.shop,
      shopName: nameOf(wp.shop),
      role: 'waypoint',
      plannedArrival: new Date(cursor),
      travelMinutes: Number(wp.travelMinutes || 45),
      dwellMinutes: Number(wp.dwellMinutes || 0),
      note: wp.note || '',
      status: 'pending'
    });
    cursor += Number(wp.dwellMinutes || 0) * MINUTE_MS;
  }
  const finalTravel = Number(line.finalTravelMinutes || 45);
  cursor += finalTravel * MINUTE_MS;
  stops.push({
    shop: line.destination,
    shopName: nameOf(line.destination),
    role: 'destination',
    plannedArrival: new Date(cursor),
    travelMinutes: finalTravel,
    dwellMinutes: 0,
    status: 'pending'
  });
  return stops;
}

function tripNoFor(date = new Date()) {
  const p = toBeijingParts(date);
  const pad = n => String(n).padStart(2, '0');
  const day = `${p.year}${pad(p.month + 1)}${pad(p.day)}`;
  const rand = Math.floor(Math.random() * 900000 + 100000);
  return `${TRIP_NO_PREFIX}-${day}-${rand}`;
}

function trackingCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function scheduleLabel(line) {
  if (line.scheduleMode === 'custom') {
    return `自定义 · ${formatBeijing(line.customAt)}`;
  }
  if (line.recurring?.type === 'interval') {
    return `定期 · 每 ${line.recurring.everyHours} 小时`;
  }
  const map = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const days = (line.recurring?.weekdays || []).slice().sort((a, b) => a - b).map(d => map[d] || '').join('、');
  return `定期 · ${days || '未设星期'} ${line.recurring?.time || '14:00'}`;
}

module.exports = {
  isAdmin,
  isSuperAdmin,
  canManageShop,
  toBeijingParts,
  beijingToUtc,
  parseHHmm,
  formatBeijing,
  slotsInRange,
  nextDepartures,
  buildStops,
  tripNoFor,
  trackingCode,
  scheduleLabel
};
