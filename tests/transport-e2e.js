// 快捷运输端到端冒烟测试：使用独立临时数据库，不触碰生产数据。
// 运行：node tests/transport-e2e.js（在服务器项目根目录执行）
const path = require('path');
const root = path.resolve(__dirname, '..');
process.env.NODE_ENV = 'test';
process.chdir(root);

const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
require('dotenv').config({ path: path.join(root, '.env') });

const MONGO_URI = (process.env.MONGODB_URI || '').replace(/\/[^/]*$/, '/tcg_transport_e2e');
const JWT_SECRET = process.env.JWT_SECRET || 'e2e-secret';

const User = require('../models/User');
const Shop = require('../models/Shop');
const TransportLine = require('../models/TransportLine');
const TransportTrip = require('../models/TransportTrip');

const assert = (cond, msg) => { if (!cond) throw new Error('断言失败: ' + msg); };

async function main() {
  await mongoose.connect(MONGO_URI);
  await mongoose.connection.db.dropDatabase();

  const admin = await User.create({
    username: 'e2e_tr_admin', email: 'transport_e2e@example.com',
    password: 'E2ePass123!', role: 'superadmin', inviteCode: 'E2E'
  });
  const outsider = await User.create({
    username: 'e2e_tr_other', email: 'transport_e2e_out@example.com',
    password: 'E2ePass123!', role: 'user', inviteCode: 'E2E'
  });
  const [shopA, shopB, shopC] = await Shop.create([
    { name: 'E2E 沉星之间', owner: admin._id },
    { name: 'E2E 中转站', owner: admin._id },
    { name: 'E2E 橙逯卡牌', owner: admin._id },
  ]);
  const token = jwt.sign({ id: String(admin._id), tokenVersion: admin.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });
  const outsiderToken = jwt.sign({ id: String(outsider._id), tokenVersion: outsider.tokenVersion || 0 }, JWT_SECRET, { expiresIn: '1h' });

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api/transport', require('../routes/transport'));
  const server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/api/transport`;
  const call = async (method, url, body, tk = token) => {
    const r = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await r.json();
    return { code: r.status, data };
  };

  try {
    // 1. 空列表
    let r = await call('GET', '/lines');
    assert(r.code === 200 && r.data.data.length === 0, '初始线路为空');

    // 2. 创建含中转点的定期线路
    r = await call('POST', '/lines', {
      name: 'E2E 午后班次', origin: shopA._id, destination: shopC._id,
      waypoints: [{ shop: shopB._id, travelMinutes: 30, dwellMinutes: 15 }],
      finalTravelMinutes: 40,
      cargoTypes: ['consignment', 'goods', 'manual'],
      scheduleMode: 'recurring',
      recurring: { type: 'weekly', weekdays: [0, 1, 2, 3, 4, 5, 6], time: '14:00' },
    });
    assert(r.code === 201, '创建线路: ' + JSON.stringify(r.data));
    const line = r.data.data;
    assert(line.waypoints.length === 1 && line.stops === undefined, '中转点保存');
    assert(line.nextDepartures?.length >= 3, '未来发车预览');

    // 3. 校验：重复门店 / 无权用户
    r = await call('POST', '/lines', {
      name: 'E2E 非法线路', origin: shopA._id, destination: shopC._id,
      waypoints: [{ shop: shopA._id, travelMinutes: 30 }],
    });
    assert(r.code === 400, '拒绝重复门店');
    r = await call('POST', '/lines', {
      name: 'E2E 越权线路', origin: shopA._id, destination: shopC._id,
    }, outsiderToken);
    assert(r.code === 403, '拒绝普通成员创建线路');

    // 4. 自定义发车权限（仅超管）+ 手动货物
    const departAt = new Date(Date.now() + 3600000).toISOString();
    r = await call('POST', '/trips', {
      lineId: line._id, departAt,
      cargo: [{ source: 'manual', name: 'E2E 越权班次', quantity: 1, unit: '箱' }],
    }, outsiderToken);
    assert(r.code === 403, '拒绝普通成员自定义发车');
    r = await call('POST', '/trips', {
      lineId: line._id, departAt,
      cargo: [{ source: 'manual', name: 'E2E 寄存盒', quantity: 3, unit: '箱' }],
      note: 'E2E 备注',
    });
    assert(r.code === 201, '创建班次: ' + JSON.stringify(r.data));
    const trip = r.data.data;
    assert(trip.stops.length === 3, '站点时间轴含起点/中转/终点');
    assert(trip.stops[0].role === 'origin' && trip.stops[1].role === 'waypoint' && trip.stops[2].role === 'destination', '站点角色');
    assert(trip.cargo.length === 1 && trip.cargo[0].quantity === 3, '货物清单');

    // 5. 发车（成员可参与既有班次） -> 中转点到站 -> 离站 -> 终点到站 -> 签收
    r = await call('POST', `/trips/${trip._id}/dispatch`, undefined, outsiderToken);
    assert(r.code === 200 && r.data.data.status === 'in_transit', '发车');
    r = await call('POST', `/trips/${trip._id}/stops/1/arrive`);
    assert(r.code === 200 && r.data.data.stops[1].status === 'arrived', '中转点到站');
    r = await call('POST', `/trips/${trip._id}/stops/1/depart`);
    assert(r.code === 200 && r.data.data.stops[1].status === 'departed', '中转点离站');
    r = await call('POST', `/trips/${trip._id}/stops/2/arrive`);
    assert(r.code === 200 && r.data.data.status === 'arrived', '终点到站');
    r = await call('POST', `/trips/${trip._id}/complete`);
    assert(r.code === 200 && r.data.data.status === 'completed', '终点签收');

    // 6. 定期调度去重
    const { generateScheduledTrips } = require('../services/transportScheduler');
    const slot = new Date('2027-01-02T06:00:00.000Z'); // 北京时间 14:00
    const first = await generateScheduledTrips(slot);
    const second = await generateScheduledTrips(slot);
    assert(first.created === 1 && second.created === 0, `定期调度去重 first=${first.created} second=${second.created}`);
    const scheduled = await TransportTrip.findOne({ line: line._id, departAt: slot });
    assert(scheduled && scheduled.stops.length === 3, '定期班次站点快照');

    // 7. 取消与概况
    r = await call('POST', `/trips/${scheduled._id}/cancel`);
    assert(r.code === 200 && r.data.data.status === 'cancelled', '取消班次');
    r = await call('GET', '/summary');
    assert(r.code === 200 && r.data.data.lineCount === 1, '概况统计');

    console.log('E2E_PASS: 线路/中转/自定义发车超管权限/定期调度/成员参与发车/到站离站/签收/取消全部通过');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
}

main().catch(e => { console.error('E2E_FAIL:', e.message); process.exit(1); });
