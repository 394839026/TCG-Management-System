// 受保护路由组件 - 确保用户必须登录才能访问该路由
// 未登录时带上来源地址（?next=），登录成功后回到原页面（扫码取件、分享链接不再丢失）

import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { buildLoginPath } from '../lib/redirect'

interface ProtectedRouteProps {
  children: React.ReactNode
  /** 登录页路径：桌面默认 /login，移动壳传 /m/login */
  loginPath?: string
}

// 受保护路由组件
export function ProtectedRoute({ children, loginPath = '/login' }: ProtectedRouteProps) {
  const { isAuthenticated, isLoading } = useAuth()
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

  // 已认证 - 渲染子组件
  return <>{children}</>
}
