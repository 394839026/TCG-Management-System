import type { MobileTab } from '@/components/mobile'

/** 移动壳的断点：与 useResponsive 的 640 / 1024 不同，移动入口只用 768 单断点 */
export const MOBILE_BREAKPOINT = 768

/**
 * 全站唯一的一份「桌面路径 → 移动路径」映射。
 * 新增页面只改这里；未命中的路径回 /m 首页（P1 逐页补）。
 * 规则顺序：具体路径在前，通配在后。
 */
export const MOBILE_ROUTE_MAP: Array<[RegExp, string]> = [
  [/^\/$/, '/m'],
  [/^\/dashboard$/, '/m'],
  [/^\/inventory$/, '/m/album'],
  [/^\/decks$/, '/m/album?seg=decks'],
  [/^\/decks\/([^/]+)$/, '/m/decks/$1'],
  [/^\/backpack$/, '/m/album?seg=bag'],
  [/^\/marketplace$/, '/m/market'],
  [/^\/marketplace\/history$/, '/m/market/history'],
  [/^\/messages$/, '/m/messages'],
  [/^\/pickup(?:\/([^/]+))?\/?$/, '/m/pickup/$1'],
  [/^\/consignments$/, '/m/consignments'],
  [/^\/settings$/, '/m/settings'],
  [/^\/orders$/, '/m/orders'],
  [/^\/favorites$/, '/m/favorites'],
  [/^\/friends$/, '/m/friends'],
  [/^\/teams$/, '/m/teams'],
  [/^\/team-invites$/, '/m/team-invites'],
  [/^\/user-inventory\/([^/]+)$/, '/m/user-inventory/$1'],
  [/^\/deck-building$/, '/m/deck-building'],
  [/^\/announcements$/, '/m/announcements'],
  [/^\/bounties$/, '/m/bounties'],
  [/^\/tasks$/, '/m/tasks'],
  [/^\/battle-tools(?:\/(rune|shadowverse))?$/, '/m/battle-tools/$1'],
  [/^\/rune-battle-calculator$/, '/m/battle-tools/rune'],
  [/^\/(?:gacha|sve-gacha)$/, '/m/gacha'],
  [/^\/platform-store$/, '/m/platform-store'],
  [/^\/product-releases$/, '/m/product-releases'],
  [/^\/shops$/, '/m/shops'],
  [/^\/shops\/([^/]+)\/dashboard$/, '/m/shops/$1/dashboard'],
  [/^\/shops\/([^/]+)\/decks$/, '/m/shops/$1/decks'],
  [/^\/shops\/([^/]+)\/management$/, '/m/shops/$1/management'],
  [/^\/teams\/([^/]+)$/, '/m/teams/$1'],
  [/^\/teams\/([^/]+)\/inventory$/, '/m/teams/$1/inventory'],
  [/^\/teams\/([^/]+)\/decks$/, '/m/teams/$1/decks'],
  [/^\/analytics$/, '/m/analytics'],
  [/^\/permissions$/, '/m/permissions'],
  [/^\/inventory-data-management$/, '/m/inventory-data-management'],
  [/^\/card-type-management$/, '/m/card-type-management'],
  [/^\/bounty-management$/, '/m/bounty-management'],
  [/^\/task-management$/, '/m/task-management'],
  [/^\/platform-store-management$/, '/m/platform-store-management'],
  [/^\/gacha-probability$/, '/m/gacha-probability'],
  [/^\/music-management$/, '/m/music-management'],
  [/^\/group-chats$/, '/m/group-chats'],
  [/^\/login$/, '/m/login'],
]

/**
 * 是否在移动壳路径下：`/m` 或 `/m/...`。
 * 不能只用 startsWith('/m')——那会把 /marketplace、/messages、/marketplace/history 也当成移动路径，
 * 导致窄屏入口不分流、401 时跳错登录页。
 */
export function isMobilePath(pathname: string): boolean {
  return pathname === '/m' || pathname.startsWith('/m/')
}

/** 桌面路径 → 移动路径；query 原样保留（目标本身带 ? 时用 & 拼接） */
export function toMobilePath(pathname: string, search = ''): string {
  for (const [re, to] of MOBILE_ROUTE_MAP) {
    const m = pathname.match(re)
    if (!m) continue
    const target = to.replace(/\$1/g, m[1] ?? '').replace(/\/+$/, '') || '/m'
    if (!search) return target
    return target + (target.includes('?') ? '&' : '?') + search.replace(/^\?/, '')
  }
  return '/m'
}

/** 主 Tab 对应的路径（TabBar onTabChange 用） */
export const TAB_PATH: Record<MobileTab, string> = {
  home: '/m',
  album: '/m/album',
  market: '/m/market',
  messages: '/m/messages',
  me: '/m/me',
}

/** 当前路径落在哪个主 Tab 上；二级页归到最近的 Tab，供 TabBar 高亮 */
export function tabFromPath(pathname: string): MobileTab {
  if (pathname.startsWith('/m/album') || pathname.startsWith('/m/decks') || pathname.startsWith('/m/deck-building') || pathname.startsWith('/m/user-inventory')) return 'album'
  // 店铺属于交易生态，归「星网」；其余二级页（成长工具 / 战队 / 管理）归「我的」
  if (pathname.startsWith('/m/market') || pathname.startsWith('/m/shops')) return 'market'
  if (pathname.startsWith('/m/messages') || pathname.startsWith('/m/group-chats')) return 'messages'
  if (pathname.startsWith('/m/')) return 'me'
  return 'home'
}

/** 二级页：隐藏 TabBar。五个主 Tab 路径之外一律视为二级页，新增页面无需再维护此列表 */
export function isSecondaryPath(pathname: string): boolean {
  if (!isMobilePath(pathname)) return false
  return !Object.values(TAB_PATH).includes(pathname)
}
