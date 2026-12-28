const test = require('node:test')
const assert = require('node:assert/strict')
const Feedback = require('../models/Feedback')
const Notification = require('../models/Notification')
const {
  serializeFeedback,
  validateSubmit,
  checkRateLimit,
  CATEGORIES,
  STATUSES,
} = require('../routes/feedback')

const uid = '507f1f77bcf86cd799439011'

test('反馈模型：渠道、状态、举报对象类型均在枚举内', () => {
  assert.deepEqual(CATEGORIES, ['report', 'bug', 'suggestion', 'other'])
  assert.deepEqual(STATUSES, ['pending', 'processing', 'resolved', 'rejected'])

  const f = new Feedback({ user: uid, category: 'bug', title: '页面报错', content: '打开背包时白屏' })
  assert.equal(f.validateSync(), undefined)
  assert.equal(f.status, 'pending')

  assert.ok(new Feedback({ user: uid, title: 'x', content: 'y' }).validateSync().errors.category)
  assert.ok(new Feedback({ user: uid, category: 'unknown', title: 'x', content: 'y' }).validateSync().errors.category)
  assert.ok(new Feedback({ user: uid, category: 'bug', title: 'x', content: 'y', status: 'done' }).validateSync().errors.status)
  assert.ok(new Feedback({ user: uid, category: 'report', title: 'x', content: 'y', targetType: 'invalid' }).validateSync().errors.targetType)
})

test('反馈提交校验：长度、渠道、举报对象与页面链接', () => {
  assert.ok(validateSubmit({ category: 'invalid', title: '标题', content: '详细描述内容' }).error)
  assert.ok(validateSubmit({ category: 'bug', title: 'a', content: '详细描述内容' }).error)
  assert.ok(validateSubmit({ category: 'bug', title: '有效标题', content: '短' }).error)

  const ok = validateSubmit({ category: 'bug', title: '背包白屏', content: '进入背包页面后显示空白', pageUrl: '/backpack' })
  assert.equal(ok.error, undefined)
  assert.equal(ok.data.pageUrl, '/backpack')

  // 危险协议链接应被拒绝
  assert.ok(validateSubmit({ category: 'bug', title: '背包白屏', content: '进入背包页面后显示空白', pageUrl: 'javascript:alert(1)' }).error)
  assert.equal(validateSubmit({ category: 'suggestion', title: '增加筛选', content: '希望能按颜色筛选卡牌', pageUrl: 'https://example.com/a' }).error, undefined)

  // 举报必须指定对象类型与标识/名称
  assert.ok(validateSubmit({ category: 'report', title: '举报用户', content: '该用户恶意刷屏', targetType: 'user' }).error)
  assert.ok(validateSubmit({ category: 'report', title: '举报用户', content: '该用户恶意刷屏', targetId: '123' }).error)
  const report = validateSubmit({
    category: 'report',
    title: '举报用户',
    content: '该用户恶意刷屏',
    targetType: 'user',
    targetName: 'baduser',
  })
  assert.equal(report.error, undefined)
  assert.equal(report.data.targetType, 'user')
  assert.equal(report.data.targetName, 'baduser')
  // 非举报渠道不写入举报字段
  assert.equal(ok.data.targetType, undefined)
})

test('反馈防刷：同一用户 60 秒内最多提交 5 条', () => {
  const user = '507f1f77bcf86cd799439099'
  for (let i = 0; i < 5; i++) assert.equal(checkRateLimit(user), true)
  assert.equal(checkRateLimit(user), false)
})

test('反馈序列化：lean 文档补齐前端契约所需的 id 字段', () => {
  const raw = { _id: uid, title: '背包白屏', category: 'bug', user: '507f1f77bcf86cd799439012' }
  const out = serializeFeedback(raw)
  assert.equal(out.id, uid)
  assert.equal(out.title, '背包白屏')
  // 空值安全
  assert.equal(serializeFeedback(null), null)
  // Mongoose 文档（toObject）同样补齐
  const doc = new Feedback({ user: uid, category: 'suggestion', title: '增加筛选', content: '希望按稀有度筛选' })
  const fromDoc = serializeFeedback(doc)
  assert.equal(fromDoc.id, String(doc._id))
  assert.equal(fromDoc.title, '增加筛选')
})

test('通知类型包含 feedback_reply', () => {
  const n = new Notification({
    recipient: uid,
    type: 'feedback_reply',
    title: '反馈处理通知（已解决）',
    content: '已修复',
    data: { feedbackId: '507f1f77bcf86cd799439012', status: 'resolved' },
  })
  assert.equal(n.validateSync(), undefined)
})
