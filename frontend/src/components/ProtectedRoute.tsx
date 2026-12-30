// 受保护路由组件 - 确保用户必须登录且已具备星轨访问权限才能访问该路由
// 未登录时带上来源地址（?next=），登录成功后回到原页面（扫码取件、分享链接不再丢失）
// 已登录但未填写邀请码时跳转激活页，激活成功后自动回到原页面

import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { buildLoginPath, safeNext } from '../lib/redirect'

interface ProtectedRouteProps {
  children: React.ReactNode
  /** 登录页路径：桌面默认 /login，移动壳传 /m/login */
  loginPath?: string
  /** 星轨激活页路径 */
  activatePath?: string
}

// 受保护路由组件
export function ProtectedRoute({ children, loginPath = '/login', activatePath = '/activate' }: ProtectedRouteProps) {
  const { isAuthenticated, isLoading, user } = useAuth()
  const location = useLocation()

  // 认证加载中 - 显示加载动画
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    )
  }

  // 未认证 - 重定向到登录页，并记住原本要去的地址
  if (!isAuthenticated) {
    return <Navigate to={buildLoginPath(loginPath, location.pathname, location.search)} replace />
  }

  // 已登录但未激活星轨（新注册且未填写邀请码）- 引导填写邀请码，激活后回到原地址
  if (user?.starOrbitAccess === false) {
    const next = safeNext(location.pathname + location.search, '/dashboard')
    return <Navigate to={`${activatePath}?next=${encodeURIComponent(next)}`} replace />
  }

  // 已认证且具备访问权限 - 渲染子组件
  return <>{children}</>
}
