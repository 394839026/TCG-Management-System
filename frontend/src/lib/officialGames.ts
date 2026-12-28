// 官方账号绑定与赛事项目支持的游戏 IP（与后端 utils/officialAccounts.js 保持一致）
export const OFFICIAL_GAME_OPTIONS = ['影之诗进化对决', '宝可梦', '符文战场', '数码宝贝'] as const

export function normalizeOfficialGame(game?: string): string {
  const g = String(game || '').trim().toLowerCase().replace(/\s+/g, '')
  // 兼容历史简称「影之诗」与官方项目名「影之诗进化对决」
  return g === '影之诗' ? '影之诗进化对决' : g
}

export function isSupportedOfficialGame(game?: string): boolean {
  const g = normalizeOfficialGame(game)
  return OFFICIAL_GAME_OPTIONS.some(option => normalizeOfficialGame(option) === g)
}

// 编辑历史绑定/赛事时，若旧值不在四项内则临时补入选项，避免保存时静默丢失
export function gameOptionsWithLegacy(current?: string): string[] {
  if (current && !isSupportedOfficialGame(current)) return [...OFFICIAL_GAME_OPTIONS, current]
  return [...OFFICIAL_GAME_OPTIONS]
}
