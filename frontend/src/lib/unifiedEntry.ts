import { useAuth } from '@/contexts/AuthContext'

export const DEFAULT_ENTRY_PATH = '/dashboard'

/**
 * 统一入口回跳目标白名单校验：仅允许站内相对路径，防止开放重定向。
 * 后续接入其他功能或网页时，可通过 /portal?next=/xxx 或 /login?next=/xxx 复用同一登录态。
 */
export function sanitizeNextPath(next?: string | null): string {
  if (!next || typeof next !== 'string') return DEFAULT_ENTRY_PATH
  const path = next.trim()
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('\\') ||
    /^\/[a-zA-Z][a-zA-Z0-9+.-]*:/.test(path) ||
    path.includes('\r') ||
    path.includes('\n')
  ) {
    return DEFAULT_ENTRY_PATH
  }
  return path
}

export function getLoginUrl(next?: string | null): string {
  return `/login?next=${encodeURIComponent(sanitizeNextPath(next))}`
}

/**
 * 统一登录态入口：已登录直接前往目标页（默认星轨仪表板），未登录先去统一登录页并携带回跳目标。
 * 官网、门户页及后续其他网页共用此逻辑，避免二次登录。
 */
export function useUnifiedEntry(next?: string | null) {
  const { isAuthenticated, isLoading, user } = useAuth()
  const target = sanitizeNextPath(next)
  return {
    isAuthenticated,
    isLoading,
    user,
    target,
    destination: isAuthenticated ? target : getLoginUrl(target),
  }
}
