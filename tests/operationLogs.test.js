const test = require('node:test')
const assert = require('node:assert/strict')
const mongoose = require('mongoose')
const OperationLog = require('../models/OperationLog')
const {
  sanitizePayload,
  deriveModule,
  describeAction,
  shouldCapture,
  buildRequestSummary,
} = require('../middleware/operationLog')
const { buildFilter, serializeLog } = require('../routes/operationLogs')

const uid = '507f1f77bcf86cd799439011'

test('操作日志模型：字段与枚举校验', () => {
  const doc = new OperationLog({
    user: uid,
    username: 'alice',
    userRole: 'admin',
    method: 'POST',
    path: '/api/orders',
    module: 'orders',
    action: '创建 · 订单',
    category: 'admin',
    statusCode: 200,
    success: true,
  })
  assert.equal(doc.validateSync(), undefined)
  assert.equal(doc.success, true)
  assert.equal(doc.durationMs, 0)

  assert.ok(new OperationLog({ method: 'TRACE', path: '/api/x', module: 'x', action: 'x', statusCode: 200 }).validateSync().errors.method)
  assert.ok(new OperationLog({ method: 'POST', path: '/api/x', module: 'x', action: 'x', statusCode: 200, category: 'evil' }).validateSync().errors.category)
})

test('请求摘要脱敏：密码/令牌/兑换码/图片数据与超长字段', () => {
  const input = {
    username: 'alice',
    password: 'SuperSecret123',
    newPassword: 'AnotherSecret',
    token: 'jwt-value',
    inviteCode: 'CODE-123',
    code: 'REDEEM-999',
    image: 'data:image/png;base64,AAAA',
    longText: 'x'.repeat(500),
    items: Array.from({ length: 15 }, (_, i) => ({ id: i, apiKey: 'k' + i })),
    nested: { deep: { deeper: { deepest: { secret: 'x' } } } },
  }
  const clean = sanitizePayload(input)
  assert.equal(clean.username, 'alice')
  assert.equal(clean.password, '***')
  assert.equal(clean.newPassword, '***')
  assert.equal(clean.token, '***')
  assert.equal(clean.inviteCode, '***')
  assert.equal(clean.code, '***')
  assert.equal(clean.image, '[图片/二进制数据]')
  assert.ok(clean.longText.endsWith('…(已截断)'))
  assert.equal(clean.items.length, 11)
  assert.equal(clean.items[0].apiKey, '***')
  assert.ok(clean.items[10].includes('+5项'))
  assert.deepEqual(clean.nested.deep.deeper, '[嵌套已省略]')

  const serialized = JSON.stringify(clean)
  assert.ok(!serialized.includes('SuperSecret123'))
  assert.ok(!serialized.includes('jwt-value'))
  assert.ok(!serialized.includes('REDEEM-999'))
})

test('模块与动作派生：认证与嵌套订单路径', () => {
  assert.equal(deriveModule('/api/auth/login'), 'auth')
  assert.equal(deriveModule('/api/shops/abc123/orders'), 'orders')
  assert.equal(deriveModule('/api/user-inventory/add'), 'user-inventory')
  assert.equal(describeAction('POST', '/api/auth/login', 'auth'), '用户登录')
  assert.equal(describeAction('POST', '/api/auth/logout', 'auth'), '退出登录')
  assert.equal(describeAction('DELETE', '/api/feedback/admin/1', 'feedback'), '删除 · 意见反馈')
  assert.equal(describeAction('POST', '/api/preorders/1/approve', 'preorders'), '审批通过 · 预定接龙')
  assert.equal(describeAction('PUT', '/api/shops/1', 'shops'), '更新 · 店铺')
})

test('采集范围：写操作与越权/异常 GET 才落库，健康与事件流排除', () => {
  const req = (method, path) => ({ method, path })
  assert.equal(shouldCapture(req('POST', '/api/orders'), 201), true)
  assert.equal(shouldCapture(req('DELETE', '/api/shops/1'), 200), true)
  assert.equal(shouldCapture(req('GET', '/api/orders'), 200), false)
  assert.equal(shouldCapture(req('GET', '/api/orders/mine'), 403), true)
  assert.equal(shouldCapture(req('GET', '/api/orders/mine'), 500), true)
  assert.equal(shouldCapture(req('GET', '/api/health'), 500), false)
  assert.equal(shouldCapture(req('POST', '/api/activity'), 200), false)
  assert.equal(shouldCapture(req('POST', '/api/image-proxy'), 200), false)
})

test('子路由路径还原：finish 阶段 req.path 被剥离前缀时仍按原始完整路径采集', () => {
  const req = { method: 'POST', path: '/login', __opLogFullPath: '/api/auth/login' }
  assert.equal(shouldCapture(req, 200), true)
  const reqExcluded = { method: 'POST', path: '/health', __opLogFullPath: '/api/health' }
  assert.equal(shouldCapture(reqExcluded, 200), false)
})

test('请求摘要组装：空 body 返回 null，参数与 query 均纳入', () => {
  assert.equal(buildRequestSummary({ body: {}, params: {}, query: {} }), null)
  const summary = buildRequestSummary({
    body: { title: '反馈', password: 'xxx' },
    params: { id: '123' },
    query: { page: '2' },
  })
  assert.equal(summary.body.password, '***')
  assert.equal(summary.params.id, '123')
  assert.equal(summary.query.page, '2')
})

test('查询过滤：用户/模块/结果/日期/关键词与正则转义', () => {
  const filter = buildFilter({
    userId: uid,
    module: 'orders',
    category: 'admin',
    success: 'true',
    method: 'post',
    from: '2026-12-01',
    to: '2026-12-30',
    keyword: 'a.*b',
  })
  assert.equal(String(filter.user), uid)
  assert.equal(filter.module, 'orders')
  assert.equal(filter.category, 'admin')
  assert.equal(filter.success, true)
  assert.equal(filter.method, 'POST')
  assert.ok(filter.createdAt.$gte instanceof Date)
  assert.ok(filter.createdAt.$lte instanceof Date)
  assert.ok(filter.$or[0].username.source.includes('a\\.\\*b'))

  // 非法 userId / category / success 不得进入查询条件，避免 CastError
  const bad = buildFilter({ userId: 'not-an-id', category: 'hack', success: 'maybe', from: 'invalid' })
  assert.equal(bad.user, undefined)
  assert.equal(bad.category, undefined)
  assert.equal(bad.success, undefined)
  assert.equal(bad.createdAt, undefined)
})

test('日志序列化：补齐 id 契约', () => {
  const serialized = serializeLog({
    _id: new mongoose.Types.ObjectId(uid),
    method: 'POST',
    path: '/api/orders',
    module: 'orders',
    action: '创建 · 订单',
    category: 'write',
    statusCode: 200,
    success: true,
  })
  assert.equal(serialized.id, uid)
  assert.equal(serialized.username, '')
  assert.equal(serialized.requestSummary, null)
})
