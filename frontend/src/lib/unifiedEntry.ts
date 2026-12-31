import { useAuth } from '@/contexts/AuthContext'
import {
  ACCOUNT_CENTER_PATH,
  BUSINESS_LOGIN_PATH,
  DEFAULT_LOGIN_RETURN_PATH,
  getOfficialLoginUrl,
  isOfficialPath,
  OFFICIAL_PATHS,
  WORKSPACE_PATH,
} from './officialPaths'

export { ACCOUNT_CENTER_PATH, BUSINESS_LOGIN_PATH, DEFAULT_LOGIN_RETURN_PATH, getOfficialLoginUrl, isOfficialPath, OFFICIAL_PATHS, WORKSPACE_PATH }

export const DEFAULT_ENTRY_PATH = '/dashboard'

/**
 * 统一入口回跳目标白名单校验：仅允许站内相对路径，防止开放重定向。
 * 默认回退星轨仪表板（供星轨登录/激活链路使用）；官网侧入口显式传官网回退路径。
 * 后续接入其他功能或网页时，可通过 /portal?next=/xxx 或 /business-login?next=/xxx 复用同一登录态。
 */
export function sanitizeNextPath(next?: string | null, fallback: string = DEFAULT_ENTRY_PATH): string {
  if (!next || typeof next !== 'string') return fallback
  const path = next.trim()
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('\\') ||
    /^\/[a-zA-Z][a-zA-Z0-9+.-]*:/.test(path) ||
    path.includes('\r') ||
    path.includes('\n')
  ) {
    return fallback
  }
  return path
}

/** 星轨登录页（赛博风格）：进入星轨或激活页的登录入口 */
export function getLoginUrl(next?: string | null): string {
  return `/login?next=${encodeURIComponent(sanitizeNextPath(next))}`
}

/** 官网通用业务登录页：面向官网各业务线的统一账号登录 / 注册，默认回退官网首页而非星轨 */
export function getBusinessLoginUrl(returnTo?: string | null): string {
  return getOfficialLoginUrl(returnTo)
}

/**
 * 仅登录入口：登录后回到来源页（默认官网 /），不自动进入星轨。
 * 登录与进入星轨是两个独立动作，同一登录态可供后续其他功能/网页复用。
 */
export function getLoginOnlyUrl(returnTo?: string | null): string {
  return getBusinessLoginUrl(returnTo || DEFAULT_LOGIN_RETURN_PATH)
}

/**
 * 统一入口：分别提供「进入星轨」与「仅登录」两个目标地址。
 * - entryDestination：已登录直达目标页（默认星轨仪表板），未登录先登录并回跳目标页
 * - loginDestination：仅完成登录并回到来源页，不自动进入星轨
 * 官网、门户页及后续其他网页共用同一登录态，避免二次登录。
 */
export function useUnifiedEntry(next?: string | null, loginReturnTo = DEFAULT_LOGIN_RETURN_PATH) {
  const { isAuthenticated, isLoading, user } = useAuth()
  const target = sanitizeNextPath(next)
  // 已登录但尚未填写邀请码：进入星轨先走激活页，激活成功后回跳目标页
  const needsActivation = isAuthenticated && user?.starOrbitAccess === false
  const entryDestination = needsActivation
    ? `/activate?next=${encodeURIComponent(target)}`
    : isAuthenticated ? target : getLoginUrl(target)
  const loginDestination = getLoginOnlyUrl(loginReturnTo)
  return {
    isAuthenticated,
    isLoading,
    user,
    target,
    needsActivation,
    destination: entryDestination,
    entryDestination,
    loginDestination,
  }
}
