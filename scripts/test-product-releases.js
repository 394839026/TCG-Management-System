/* 产品发售日历 E2E 验证（运行后清理自身创建的数据） */
const BASE = 'http://localhost:8000/api'

async function login(email) {
  const r = await fetch(`${BASE}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'Test@123456' }),
  })
  const j = await r.json()
  return j.data.token
}

async function req(method, path, token, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  })
  let data = null
  try { data = await res.json() } catch (_) {}
  return { status: res.status, data }
}

let pass = 0, fail = 0
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name} ${detail ? '→ ' + JSON.stringify(detail) : ''}`) }
}

;(async () => {
  const admin = await login('admin@tcg.dev')
  const player = await login('player@tcg.dev')
  const dealer = await login('dealer@tcg.dev')

  console.log('\n[1] 权限校验')
  const playerCreate = await req('POST', '/product-releases', player, { name: '越权测试', releaseDate: '2030-01-01' })
  check('普通用户不能新增发售 (403)', playerCreate.status === 403, { status: playerCreate.status, body: playerCreate.data })

  console.log('\n[2] 管理员新增')
  const d = new Date(); d.setDate(d.getDate() + 2)
  const dateStr = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
  const created = await req('POST', '/product-releases', admin, {
    name: 'E2E测试补充包', releaseDate: dateStr, type: 'booster', series: '测试系列',
    description: '自动测试', tags: ['测试', 'E2E'],
  })
  check('新增成功 (201)', created.status === 201, created.data)
  const id = created.data?.data?._id
  check('返回 _id', !!id, created.data)

  console.log('\n[3] 列表与筛选')
  const list = await req('GET', '/product-releases', player)
  check('玩家可查看列表', list.status === 200 && Array.isArray(list.data.data), list.data)
  check('列表含新数据', list.data.data.some(r => r._id === id))
  const month = dateStr.slice(0, 7)
  const byMonth = await req('GET', `/product-releases?month=${month}`, player)
  check('按月筛选生效', byMonth.status === 200 && byMonth.data.data.some(r => r._id === id), byMonth.data)
  const byType = await req('GET', '/product-releases?type=booster', player)
  check('按类型筛选生效', byType.status === 200 && byType.data.data.every(r => r.type === 'booster'))

  console.log('\n[4] 关注 / 取消关注')
  const fav = await req('POST', `/product-releases/${id}/follow`, player)
  check('玩家关注成功', fav.status === 200, fav.data)
  const mine = await req('GET', '/product-releases/my-follows', player)
  check('我的关注含该条', mine.status === 200 && mine.data.data.some(r => r._id === id), mine.data)
  const flagged = await req('GET', '/product-releases', player)
  const target = flagged.data.data.find(r => r._id === id)
  check('isFollowed 标记正确', target?.isFollowed === true, target)
  const dup = await req('POST', `/product-releases/${id}/follow`, player)
  check('重复关注不报错(幂等)', dup.status === 200, dup.data)
  const unfav = await req('DELETE', `/product-releases/${id}/follow`, player)
  check('取消关注成功', unfav.status === 200, unfav.data)

  console.log('\n[5] 更新 / 详情')
  const updated = await req('PUT', `/product-releases/${id}`, admin, { name: 'E2E测试补充包-改', status: 'released' })
  check('更新成功', updated.status === 200 && updated.data.data.name.includes('改'), updated.data)
  const detail = await req('GET', `/product-releases/${id}`, player)
  check('详情可读', detail.status === 200 && detail.data.data._id === id)

  console.log('\n[6] 发售提醒逻辑')
  const { sendReleaseReminders, daysUntil } = require('../services/productReleaseReminder')
  const today = new Date()
  const in2 = new Date(today.getTime() + 2 * 86400000)
  const far = new Date(today.getTime() + 10 * 86400000)
  check('daysUntil: 今天=0', daysUntil(today, today) === 0)
  check('daysUntil: 2天后=2', daysUntil(in2, today) === 2)
  check('daysUntil: 10天后=10', daysUntil(far, today) === 10)

  console.log('\n[7] 删除与清理')
  await req('POST', `/product-releases/${id}/follow`, dealer)
  const deleted = await req('DELETE', `/product-releases/${id}`, admin)
  check('删除成功', deleted.status === 200, deleted.data)
  const afterDel = await req('GET', `/product-releases/${id}`, player)
  check('删除后详情 404', afterDel.status === 404, afterDel.data)
  const dealerMine = await req('GET', '/product-releases/my-follows', dealer)
  check('删除后关联关注被清理', !dealerMine.data.data.some(r => r._id === id), dealerMine.data)

  console.log(`\n=== 结果: ${pass} 通过 / ${fail} 失败 ===`)
  process.exit(fail === 0 ? 0 : 1)
})().catch(e => { console.error('测试异常:', e); process.exit(1) })
