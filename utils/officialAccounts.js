// 官方小程序 / APP 账号按游戏 IP 分组绑定与匹配工具
// 兼容旧版单组 officialId / officialNickname 字段

const MAX_OFFICIAL_ACCOUNTS = 20
const OFFICIAL_GAME_OPTIONS = ['影之诗进化对决', '宝可梦', '符文战场', '数码宝贝']

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function normalizeGame(game) {
  const g = String(game || '').trim().toLowerCase().replace(/\s+/g, '')
  // 兼容历史简称「影之诗」与官方项目名「影之诗进化对决」
  return g === '影之诗' ? '影之诗进化对决' : g
}

function isSupportedOfficialGame(game) {
  const g = normalizeGame(game)
  return OFFICIAL_GAME_OPTIONS.some(option => normalizeGame(option) === g)
}

// 清洗 /api/auth/profile 提交的 officialAccounts，防止白名单数组内混入额外字段
// strict=true 时拒绝四项之外的游戏 IP
function sanitizeOfficialAccounts(raw, { strict = false } = {}) {
  if (!Array.isArray(raw)) return null
  const seen = new Set()
  const cleaned = []
  for (const item of raw.slice(0, MAX_OFFICIAL_ACCOUNTS)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const game = typeof item.game === 'string' ? item.game.trim().slice(0, 40) : ''
    const officialId = typeof item.officialId === 'string' ? item.officialId.trim().slice(0, 64) : ''
    const officialNickname = typeof item.officialNickname === 'string' ? item.officialNickname.trim().slice(0, 40) : ''
    if (!game && !officialId && !officialNickname) continue
    if (game && strict && !isSupportedOfficialGame(game)) {
      throw new Error(`仅支持绑定以下游戏 IP：${OFFICIAL_GAME_OPTIONS.join(' / ')}`)
    }
    const key = normalizeGame(game)
    if (key) {
      if (seen.has(key)) continue
      seen.add(key)
    }
    cleaned.push({ game, officialId, officialNickname })
  }
  return cleaned
}

// 按赛事项目 IP 选择最合适的官方账号
function pickOfficialAccount(user, game) {
  const accounts = Array.isArray(user?.officialAccounts) ? user.officialAccounts : []
  const g = normalizeGame(game)
  if (g) {
    const exact = accounts.find(a => normalizeGame(a?.game) === g)
    if (exact) return exact
  }
  const generic = accounts.find(a => !normalizeGame(a?.game))
  if (generic) return generic
  // 仅绑定一组时可作为通用账号回退；多组且未命中对应 IP 时不随意猜测
  if (accounts.length === 1) return accounts[0]
  if (!accounts.length && (user?.officialId || user?.officialNickname)) {
    return { game: '', officialId: user.officialId || '', officialNickname: user.officialNickname || '' }
  }
  return null
}

// 在赛事名单中展示用户：officialId / officialNickname 按赛事项目选取，officialAccounts 保留完整列表
function decorateOfficialUser(user, game) {
  if (!user) return user
  const obj = user.toObject ? user.toObject() : { ...user }
  const picked = pickOfficialAccount(obj, game)
  obj.officialId = picked?.officialId || ''
  obj.officialNickname = picked?.officialNickname || ''
  obj.officialAccounts = Array.isArray(obj.officialAccounts) ? obj.officialAccounts : []
  return obj
}

// 供模糊搜索 $or 使用的 officialAccounts 条件
function officialSearchClauses(q) {
  const re = new RegExp(escapeRegex(q), 'i')
  return [
    { 'officialAccounts.officialId': re },
    { 'officialAccounts.officialNickname': re },
    { 'officialAccounts.game': re },
  ]
}

// 供名单精确解析使用的 officialAccounts 条件
// 只按官方 ID / 昵称精确匹配，不按 game 匹配：粘贴游戏 IP 名（如「宝可梦」）时
// 不应把绑定该 IP 的全部用户误判为同一人，也不应挤占 MAX_ITEMS 查询结果配额。
function officialExactClauses(exactRes) {
  return [
    { 'officialAccounts.officialId': { $in: exactRes } },
    { 'officialAccounts.officialNickname': { $in: exactRes } },
  ]
}

function matchesOfficialExact(user, lower) {
  const accounts = Array.isArray(user?.officialAccounts) ? user.officialAccounts : []
  return accounts.some(a =>
    String(a?.officialId || '').toLowerCase() === lower ||
    String(a?.officialNickname || '').toLowerCase() === lower
  )
}

module.exports = {
  MAX_OFFICIAL_ACCOUNTS,
  OFFICIAL_GAME_OPTIONS,
  escapeRegex,
  normalizeGame,
  isSupportedOfficialGame,
  sanitizeOfficialAccounts,
  pickOfficialAccount,
  decorateOfficialUser,
  officialSearchClauses,
  officialExactClauses,
  matchesOfficialExact,
}
