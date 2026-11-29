import { Navigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { usePermissions } from '../hooks/usePermissions'
import { Permissions } from '../services/auth'

interface PermissionProtectedRouteProps {
  children: React.ReactNode
  permission?: keyof Permissions
}

export function PermissionProtectedRoute({ children, permission }: PermissionProtectedRouteProps) {
  const { isAuthenticated, isLoading } = useAuth()
  const { hasPermission } = usePermissions()

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  // 如果没有指定权限，或者用户有该权限，则允许访问
  if (!permission || hasPermission(permission)) {
    return <>{children}</>
  }

  // 无权限显示访问拒绝页面
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="text-center">
        <div className="text-6xl mb-4">🚫</div>
        <h1 className="text-2xl font-bold text-red-600 mb-2">访问被拒绝</h1>
        <p className="text-gray-500">您没有权限访问此页面</p>
      </div>
    </div>
  )
}
