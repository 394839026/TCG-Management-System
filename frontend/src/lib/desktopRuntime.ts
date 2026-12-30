/**
 * 桌面端（Tauri）运行时识别与 API 基址。
 * 网页版始终使用相对 /api；桌面端加载本地 dist，需指向线上服务地址。
 */
export function isDesktopRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export function desktopApiOrigin(): string {
  if (!isDesktopRuntime()) return ''
  return typeof __DESKTOP_API_BASE__ === 'string' ? __DESKTOP_API_BASE__.replace(/\/+$/, '') : ''
}

export function resolveApiBase(): string {
  const origin = desktopApiOrigin()
  return origin ? `${origin}/api` : '/api'
}
