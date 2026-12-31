import { useEffect } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { getOfficialLoginUrl, WORKSPACE_PATH } from '@/lib/officialPaths'
import { isDesktopRuntime } from '@/lib/desktopRuntime'
import { mapOfficialUser, setUser } from '@/sandglass/api/client'
import SandglassApp from '@/sandglass/App'
import { AuthGate } from '@/sandglass/components/AuthGate'
import { installDesktopContextMenu } from '@/sandglass/platform/contextMenu'
import { installFontPreference } from '@/sandglass/platform/fonts'
import { installOverlayScrollbar } from '@/sandglass/platform/overlayScrollbar'
import '@/sandglass/index.css'

/**
 * 星图 · StarAtlas 工作台官网入口。
 * - 复用官网统一登录态（localStorage.token），未登录回官网通用业务登录页
 * - 外层 #sandglass-root 承载全部主题变量与样式作用域，不影响官网其他页面
 */
export function StarAtlasPage() {
  const { isAuthenticated, isLoading, user } = useAuth()
  const desktop = isDesktopRuntime()

  useEffect(() => {
    installDesktopContextMenu()
    installOverlayScrollbar()
    return installFontPreference()
  }, [])

  useEffect(() => {
    if (isAuthenticated && user) setUser(mapOfficialUser(user))
  }, [isAuthenticated, user])

  useEffect(() => {
    // 桌面端支持未登录离线使用；网页版仍要求登录
    if (!desktop && !isLoading && !isAuthenticated) {
      window.location.replace(getOfficialLoginUrl(WORKSPACE_PATH))
    }
  }, [desktop, isAuthenticated, isLoading])

  if (!desktop && (isLoading || !isAuthenticated)) {
    return (
      <div
        id="sandglass-root"
        data-theme="dark"
        data-motif="starAtlas"
        className="flex h-screen w-screen items-center justify-center text-sm text-slate-300"
        style={{ background: '#0c0d12' }}
      >
        正在加载星图工作台…
      </div>
    )
  }

  return (
    <div id="sandglass-root" data-theme="dark" data-motif="starAtlas">
      <AuthGate>
        <SandglassApp />
      </AuthGate>
    </div>
  )
}
