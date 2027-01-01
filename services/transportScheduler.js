// 定期发车调度器：由 server.js 每分钟调用，按线路规则生成待装车班次。
// 同一线路同一发车时刻由唯一索引 + exists 双重去重，重复扫描不会生成重复班次。

const TransportLine = require('../models/TransportLine');
const TransportTrip = require('../models/TransportTrip');
const Shop = require('../models/Shop');
const { slotsInRange, buildStops, tripNoFor, trackingCode } = require('./transportUtils');

const LOOKBACK_MS = 10 * 60 * 1000;

async function generateScheduledTrips(now = new Date()) {
  const lines = await TransportLine.find({ enabled: true, scheduleMode: 'recurring' }).lean();
  if (!lines.length) return { scanned: 0, created: 0 };

  const shopIds = new Set();
  for (const line of lines) {
    shopIds.add(String(line.origin));
    shopIds.add(String(line.destination));
    for (const wp of line.waypoints || []) shopIds.add(String(wp.shop));
  }
  const shops = await Shop.find({ _id: { $in: [...shopIds] } }).select('name').lean();
  const shopNames = new Map(shops.map(s => [String(s._id), s.name]));
  const from = new Date(now.getTime() - LOOKBACK_MS);

  let scanned = 0;
  let created = 0;
  for (const line of lines) {
    const slots = slotsInRange(line, from, now);
    for (const departAt of slots) {
      scanned += 1;
      try {
        const exists = await TransportTrip.exists({ line: line._id, departAt });
        if (exists) continue;
        await TransportTrip.create({
          line: line._id,
          tripNo: tripNoFor(departAt),
          trackingCode: trackingCode(),
          lineName: line.name,
          origin: line.origin,
          destination: line.destination,
          stops: buildStops(line, departAt, shopNames),
          departAt,
          status: 'scheduled',
          cargo: [],
          cargoTypes: line.cargoTypes || [],
          createdBy: line.createdBy
        });
        created += 1;
      } catch (error) {
        if (error.code !== 11000) {
          console.error(`[快捷运输] 生成班次失败 line=${line._id}:`, error.message);
        }
      }
    }
    await TransportLine.updateOne({ _id: line._id }, { $set: { lastGeneratedAt: now } });
  }
  return { scanned, created };
}

module.exports = { generateScheduledTrips };
