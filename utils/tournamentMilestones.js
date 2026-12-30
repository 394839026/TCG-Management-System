/**
 * 赛事「人数达标解锁奖励」分级激励工具（纯函数，前后端口径一致）
 * 规则：报名人数达到某档门槛即解锁该档；所有已解锁档位的奖励累进叠加，
 * 在发奖时由服务端权威叠加到每条发放记录（不依赖前端预览值）。
 */

const MAX_TIERS = 8
const MAX_PARTICIPANTS = 10000
const MAX_REWARD = 100000
const MAX_OTHER_REWARD = 300
const MAX_TOTAL_OTHER_REWARD = 600

function parseNonNegInt(raw, label) {
  if (raw === undefined || raw === null || raw === '') return 0
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 0 || value > MAX_REWARD) {
    throw new Error(`${label}必须为 0～${MAX_REWARD} 的整数`)
  }
  return value
}

function plainTier(tier) {
  if (!tier || typeof tier !== 'object') return null
  const base = typeof tier.toObject === 'function' ? tier.toObject() : tier
  return {
    minParticipants: Number(base.minParticipants) || 0,
    label: String(base.label || ''),
    description: String(base.description || ''),
    points: Number(base.points) || 0,
    coins: Number(base.coins) || 0,
    exp: Number(base.exp) || 0,
    otherReward: String(base.otherReward || ''),
  }
}

/** 校验并归一化超管配置的分级档位；按门槛升序返回 */
function parseMilestoneTiers(raw) {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw new Error('人数达标分级激励必须为数组')
  if (raw.length > MAX_TIERS) throw new Error(`人数达标分级激励最多 ${MAX_TIERS} 档`)

  const tiers = raw.map((item, i) => {
    const label = `第 ${i + 1} 档`
    const src = plainTier(item)
    if (!src) throw new Error(`${label}格式无效`)
    const minParticipants = Number(src.minParticipants)
    if (!Number.isInteger(minParticipants) || minParticipants < 1 || minParticipants > MAX_PARTICIPANTS) {
      throw new Error(`${label}达标人数必须为 1～${MAX_PARTICIPANTS} 的整数`)
    }
    const name = String(src.label || '').trim()
    if (!name || name.length > 40) throw new Error(`${label}名称必填且不超过 40 字`)
    const points = parseNonNegInt(src.points, `${label}积分`)
    const coins = parseNonNegInt(src.coins, `${label}星币`)
    const exp = parseNonNegInt(src.exp, `${label}经验`)
    const otherReward = String(src.otherReward || '').trim().slice(0, MAX_OTHER_REWARD)
    const description = String(src.description || '').trim().slice(0, MAX_OTHER_REWARD)
    if (points === 0 && coins === 0 && exp === 0 && !otherReward) {
      throw new Error(`${label}未填写任何解锁奖励`)
    }
    return { minParticipants, label: name, description, points, coins, exp, otherReward }
  })

  const sorted = [...tiers].sort((a, b) => a.minParticipants - b.minParticipants)
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].minParticipants === sorted[i - 1].minParticipants) {
      throw new Error('人数达标门槛不能重复')
    }
  }
  return sorted
}

/** 按当前有效报名人数计算解锁状态与累进加成 */
function computeMilestoneUnlock(tiers, participantCount) {
  const count = Math.max(0, Number(participantCount) || 0)
  const list = (Array.isArray(tiers) ? tiers : [])
    .map(plainTier)
    .filter(Boolean)
    .sort((a, b) => a.minParticipants - b.minParticipants)

  const bonus = { points: 0, coins: 0, exp: 0, otherReward: '' }
  const unlockedLabels = []
  const otherParts = []
  for (const tier of list) {
    const unlocked = count >= tier.minParticipants
    if (unlocked) {
      unlockedLabels.push(tier.label)
      bonus.points += Number(tier.points) || 0
      bonus.coins += Number(tier.coins) || 0
      bonus.exp += Number(tier.exp) || 0
      if (tier.otherReward) otherParts.push(tier.otherReward)
    }
  }
  bonus.otherReward = otherParts.join('；').slice(0, MAX_TOTAL_OTHER_REWARD)

  const next = list.find(t => count < t.minParticipants) || null
  return {
    participantCount: count,
    tiers: list.map(t => ({
      ...t,
      unlocked: count >= t.minParticipants,
      remaining: Math.max(0, t.minParticipants - count),
    })),
    unlockedLabels,
    unlockedCount: unlockedLabels.length,
    nextTier: next ? { ...next, remaining: next.minParticipants - count } : null,
    bonus,
  }
}

function formatMilestoneBonusText(bonus) {
  if (!bonus) return ''
  const parts = []
  if (Number(bonus.points) > 0) parts.push(`积分 +${bonus.points}`)
  if (Number(bonus.coins) > 0) parts.push(`星币 +${bonus.coins}`)
  if (Number(bonus.exp) > 0) parts.push(`经验 +${bonus.exp}`)
  if (bonus.otherReward) parts.push(bonus.otherReward)
  return parts.join('、')
}

module.exports = {
  MAX_TIERS,
  MAX_PARTICIPANTS,
  MAX_REWARD,
  MAX_OTHER_REWARD,
  MAX_TOTAL_OTHER_REWARD,
  parseMilestoneTiers,
  computeMilestoneUnlock,
  formatMilestoneBonusText,
}
