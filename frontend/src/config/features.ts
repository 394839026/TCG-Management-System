// 前端功能开关：与后端 FEATURE_GACHA_ENABLED 配套使用
const isEnabled = (value?: string) =>
  ['true', '1', 'on', 'yes'].includes(String(value ?? 'false').toLowerCase())

export const featureFlags = {
  gacha: isEnabled(import.meta.env.VITE_FEATURE_GACHA_ENABLED),
}

// 暂时隐藏的游戏 IP，逗号分隔；改空即可恢复显示
const hiddenGames = String(import.meta.env.VITE_HIDDEN_GAMES ?? 'digimon,pokemon')
  .split(',')
  .map(game => game.trim())
  .filter(Boolean)

const hiddenGameSet = new Set(hiddenGames)

export const isGameVisible = (game?: string) => !game || !hiddenGameSet.has(game)
