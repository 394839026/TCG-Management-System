// 登录回跳工具：只接受站内绝对路径，避免开放重定向
// 用法：
//   ProtectedRoute  -> buildLoginPath('/login', location.pathname, location.search)
//   LoginPage       -> const next = safeNext(searchParams.get('next'), '/dashboard'); navigate(next, { replace: true })
//   401 拦截器      -> window.location.href = buildLoginPath(loginPath, pathname, search)

export const DEFAULT_AFTER_LOGIN = '/dashboard'

/** 只允许站内路径；非法值一律回退到 fallback */
export function safeNext(raw: string | null | undefined, fallback: string = DEFAULT_AFTER_LOGIN): string {
  if (!raw) return fallback
  let value = String(raw).trim()
  try {
    value = decodeURIComponent(value)
  } catch {
    // 非法的百分号编码，保留原值交给下面的校验
  }
  if (!value.startsWith('/')) return fallback
  if (value.startsWith('//') || value.startsWith('/\\')) return fallback
  if (value.includes('://') || /[\r\n\t]/.test(value)) return fallback
  // 登录页本身不再作为 next，避免登录后原地打转
  if (value === '/login' || value.startsWith('/login?') || value.startsWith('/login/')) return fallback
  if (value === '/m/login' || value.startsWith('/m/login?') || value.startsWith('/m/login/')) return fallback
  return value
}

/** 生成登录页地址：/login?next=%2Fdecks%2F123（/m 下传 /m/login） */
export function buildLoginPath(loginPath: string, pathname: string, search = ''): string {
  const target = pathname + search
  if (!target || target === '/' || target === loginPath) return loginPath
  return `${loginPath}?next=${encodeURIComponent(target)}`
}

/** 当前地址（含 query 与 hash），供 401 拦截器使用 */
export function currentPathWithSearch(): string {
  if (typeof window === 'undefined') return '/'
  return window.location.pathname + window.location.search + window.location.hash
}
