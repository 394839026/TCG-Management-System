// 官网路由常量与判定（无 React 依赖，供 API 拦截器与统一入口共用）
// 官网侧的登录态与错误回跳统一留在官网，不回退到星轨应用。

export const DEFAULT_LOGIN_RETURN_PATH = '/'
export const BUSINESS_LOGIN_PATH = '/business-login'
export const ACCOUNT_CENTER_PATH = '/account'
export const WORKSPACE_PATH = '/sandglass'

export const OFFICIAL_PATHS = [
  DEFAULT_LOGIN_RETURN_PATH,
  '/portal',
  BUSINESS_LOGIN_PATH,
  ACCOUNT_CENTER_PATH,
  '/app-download',
  WORKSPACE_PATH,
] as const

export function isOfficialPath(pathname?: string | null): boolean {
  if (!pathname || typeof pathname !== 'string') return false
  const clean = pathname.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/'
  return (OFFICIAL_PATHS as readonly string[]).includes(clean)
}

/** 官网通用业务登录地址：仅允许站内路径，默认回退官网首页，绝不回退星轨 */
export function getOfficialLoginUrl(returnTo?: string | null): string {
  const raw = returnTo && typeof returnTo === 'string' ? returnTo.trim() : ''
  const safe =
    raw.startsWith('/') &&
    !raw.startsWith('//') &&
    !raw.includes('\\') &&
    !/[\r\n]/.test(raw)
      ? raw
      : DEFAULT_LOGIN_RETURN_PATH
  return `${BUSINESS_LOGIN_PATH}?next=${encodeURIComponent(safe)}`
}
