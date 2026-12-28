import { ReactNode, useEffect, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { MOBILE_BREAKPOINT, isMobilePath, toMobilePath } from './routes'

const flagOn = (v: unknown) => ['true', '1', 'on', 'yes'].includes(String(v ?? '').toLowerCase())

/**
 * 构建期开关：VITE_MOBILE_UI=true 时注册 /m 路由（原生 APP 壳专用）。
 * 关闭（默认）时 /m 路由不存在。
 */
export const MOBILE_UI_ENABLED = flagOn(import.meta.env.VITE_MOBILE_UI)

/**
 * 窄屏自动分流开关：默认关闭。
 * 手机/平板浏览器访问站点时应显示桌面 Web 的响应式适配界面，
 * 只有显式设置 VITE_MOBILE_AUTO_REDIRECT=true（如原生 APP 壳内嵌）时才自动 replace 到 /m。
 */
export const MOBILE_AUTO_REDIRECT = flagOn(import.meta.env.VITE_MOBILE_AUTO_REDIRECT)

/** 视口是否窄于 768（matchMedia 监听，不随桌面侧边栏逻辑联动） */
export function useIsNarrow(breakpoint: number = MOBILE_BREAKPOINT): boolean {
  const [narrow, setNarrow] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia(`(max-width: ${breakpoint - 1}px)`).matches : false,
  )

  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpoint - 1}px)`)
    const onChange = () => setNarrow(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [breakpoint])

  return narrow
}

/**
 * 入口分流：仅在 MOBILE_AUTO_REDIRECT=true 时，窄屏 + 当前不在 /m 才 replace 到同义移动路径。
 * 默认关闭：手机/平板浏览器继续走桌面 Web 的响应式适配界面；/m 仍可通过 URL 直接访问（APP 壳）。
 * - 用渲染期 <Navigate>（而不是 useEffect）：桌面路由树不挂载，桌面守卫不会抢先把
 *   next 写成桌面路径（例如 /marketplace 应到 /m/login?next=%2Fm%2Fmarket，而不是 next=%2Fmarketplace）
 * - 用 replace：返回键不会回到一个又立刻跳走的桌面页
 * - ?desktop=1：强制看桌面版，不跳转
 * - 只在 /m 之外生效；/m 永不反向跳
 * 必须放在 <BrowserRouter> 内，并包住整个 <Routes>。
 */
export function MobileEntry({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation()
  const narrow = useIsNarrow()

  if (
    MOBILE_UI_ENABLED &&
    MOBILE_AUTO_REDIRECT &&
    narrow &&
    !isMobilePath(pathname) &&
    new URLSearchParams(search).get('desktop') !== '1'
  ) {
    return <Navigate to={toMobilePath(pathname, search)} replace />
  }
  return <>{children}</>
}
