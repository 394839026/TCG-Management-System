import { useAuth } from '@/contexts/AuthContext'
import { Permissions } from '@/services/auth'

type PermissionKey = keyof Permissions

export function usePermissions() {
  const { user } = useAuth()

  const hasPermission = (permission: PermissionKey): boolean => {
    // 超级管理员拥有所有权限
    if (user?.role === 'superadmin') {
      return true
    }

    // 管理员检查实际权限配置
    const permissions = user?.permissions
    if (!permissions) {
      // 默认所有权限为 true
      return true
    }

    return permissions[permission] ?? true
  }

  return {
    hasPermission,
    permissions: user?.permissions,
  }
}
