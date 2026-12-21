// 前端功能开关：与后端 FEATURE_GACHA_ENABLED 配套使用
const isEnabled = (value?: string) =>
  ['true', '1', 'on', 'yes'].includes(String(value ?? 'false').toLowerCase())

export const featureFlags = {
  gacha: isEnabled(import.meta.env.VITE_FEATURE_GACHA_ENABLED),
  // 以图搜卡 / 拍照入库暂不开放给普通用户；后端以 RECOGNITION_ADMIN_ONLY 同步控制。
  recognitionAdminOnly: isEnabled(import.meta.env.VITE_RECOGNITION_ADMIN_ONLY ?? 'true'),
}

// 暂时隐藏的游戏 IP，逗号分隔；改空即可恢复显示
const hiddenGames = String(import.meta.env.VITE_HIDDEN_GAMES ?? 'digimon,pokemon')
  .split(',')
  .map(game => game.trim())
  .filter(Boolean)

const hiddenGameSet = new Set(hiddenGames)

export const isGameVisible = (game?: string) => !game || !hiddenGameSet.has(game)

/** 管理员专属品类：仅出现在「我的卡册」中，普通玩家不可见 */
const adminOnlyGames = new Set(['material'])

export const isAdminRole = (role?: string) => role === 'admin' || role === 'superadmin'

/** 当前角色是否可以查看该游戏类型（叠加隐藏 IP 与管理员专属限制） */
export const canViewGameType = (game?: string, role?: string) =>
  isGameVisible(game) && (!game || !adminOnlyGames.has(game) || isAdminRole(role))

/** 当前用户是否可以使用卡册页的以图搜卡 / 拍照入库入口 */
export const canUseInventoryRecognition = (role?: string) =>
  !featureFlags.recognitionAdminOnly || role === 'admin' || role === 'superadmin'
