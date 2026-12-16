const ProductRelease = require('../models/ProductRelease')
const ProductReleaseFollow = require('../models/ProductReleaseFollow')
const Notification = require('../models/Notification')

const DAY_MS = 24 * 60 * 60 * 1000
const TYPE_LABELS = {
  booster: '补充包',
  box: '礼盒',
  starter: '预组',
  collab: '联动',
  promo: 'promo',
  other: '其他',
}

// 按自然日计算距离发售还有几天（今天 = 0）
function daysUntil(date, now) {
  const d = new Date(date)
  const a = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  const b = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  return Math.round((b - a) / DAY_MS)
}

// 发售提醒：提前 3 天内 + 发售当天，各发送一次（用 remindersSent 去重）
// 返回 { scanned, sent } 便于日志与测试观察
async function sendReleaseReminders() {
  const now = new Date()
  const follows = await ProductReleaseFollow.find({})
    .populate({
      path: 'release',
      match: { status: 'planned' },
    })
    .populate('user', 'username')

  let sent = 0
  let scanned = 0

  for (const follow of follows) {
    const release = follow.release
    if (!release || !follow.user) continue
    scanned++

    const diff = daysUntil(release.releaseDate, now)
    // 超过 3 天不提醒；过期 1 天以上跳过（避免历史数据补发）
    if (diff > 3 || diff < -1) continue

    const key = diff <= 0 ? '0d' : '3d'
    if (follow.remindersSent && follow.remindersSent.get && follow.remindersSent.get(key)) continue

    const typeLabel = TYPE_LABELS[release.type] || '产品'
    const when = diff <= 0 ? '今天' : `还有 ${diff} 天`
    try {
      await Notification.create({
        recipient: follow.user._id,
        type: 'product_release_reminder',
        title: `【发售提醒】${release.name}`,
        content: `你关注的${typeLabel}「${release.name}」${when}发售（${release.releaseDate.toLocaleDateString('zh-CN')}）。`,
        data: { releaseId: release._id, timepoint: key, releaseDate: release.releaseDate },
      })
      if (!follow.remindersSent) follow.remindersSent = new Map()
      follow.remindersSent.set(key, new Date())
      await follow.save()
      sent++
    } catch (err) {
      console.error('[发售提醒] 发送失败:', err.message)
    }
  }

  return { scanned, sent }
}

module.exports = { sendReleaseReminders, daysUntil }
