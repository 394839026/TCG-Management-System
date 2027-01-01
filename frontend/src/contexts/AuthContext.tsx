// 认证上下文 - 管理用户认证状态和提供认证相关功能

import { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { authService, User } from '../services/auth'
import { beijingDayKey, checkInResetTime } from '../lib/checkInReset'

// 认证上下文类型定义
interface AuthContextType {
  user: User | null // 当前用户信息
  token: string | null // 认证token
  login: (email: string, password: string) => Promise<void> // 登录函数
  register: (username: string, email: string, password: string, inviteCode?: string) => Promise<void> // 注册函数（邀请码选填）
  refreshProfile: () => Promise<User | null> // 刷新当前用户资料（激活后同步权限状态）
  logout: () => void // 登出函数
  isAuthenticated: boolean // 是否已认证
  isLoading: boolean // 是否正在加载认证状态
  setUser: (user: User | null) => void // 更新用户信息
  changePassword: (currentPassword: string, newPassword: string) => Promise<void> // 修改密码函数
}

// 创建认证上下文
const AuthContext = createContext<AuthContextType | undefined>(undefined)

// 认证提供者组件 - 包裹应用并提供认证状态
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  // 用户状态
  const [user, setUser] = useState<User | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  // 认证代次：登录/登出时递增，防止旧的异步 getProfile() 回写把已登出用户重新设为登录态
  const authEpochRef = useRef(0)

  // 初始化认证状态 - 从localStorage恢复用户信息
  useEffect(() => {
    const initAuth = async () => {
      try {
        // 尝试从localStorage获取存储的用户和token
        const storedUser = authService.getCurrentUser()
        const storedToken = authService.getToken()
        
        // 如果存在已存储的认证信息，则恢复认证状态
        if (storedUser && storedToken) {
          // 确保用户对象包含所有必需字段，特别是新增的 coins 字段
          const normalizedUser = {
            ...storedUser,
            coins: storedUser.coins ?? 0,
            points: storedUser.points ?? 0,
            exp: storedUser.exp ?? 0,
            level: storedUser.level ?? 1,
          }
          setUser(normalizedUser)
          setToken(storedToken)
          
          // 从后端刷新用户信息，获取完整的等级数据
          const epoch = authEpochRef.current
          try {
            const profileResponse = await authService.getProfile()
            // 期间若发生登出/切换账号，丢弃这次过期响应
            if (epoch === authEpochRef.current && profileResponse.success) {
              const updatedUser = profileResponse.data
              authService.setAuth(storedToken, updatedUser)
              setUser(updatedUser)
            }
          } catch (error) {
            console.error('Failed to refresh user profile:', error)
          }
        }
      } catch (error) {
        console.error('Failed to restore auth from localStorage:', error)
        // 清除无效的认证信息
        localStorage.removeItem('user')
        localStorage.removeItem('token')
      }
      // 完成认证初始化
      setIsLoading(false)
    }
    
    initAuth()
  }, [])

  // 登录函数
  const login = async (email: string, password: string) => {
    try {
      const response = await authService.login({ email, password })

      if (response.success) {
        authEpochRef.current += 1
        // 切换账号时清空上一账号的查询缓存，避免 5 分钟 staleTime 内串号显示旧群聊/消息
        queryClient.clear()
        // 首先存储到localStorage，以便随后的 getProfile 能带上 token
        authService.setAuth(response.token, response.user)
        setToken(response.token)
        // 登录响应不含 permissions 等完整字段，立即拉取 /auth/me 补齐，避免权限判断滞后
        let fullUser = response.user
        try {
          const profile = await authService.getProfile()
          if (profile?.success && profile.data) {
            fullUser = { ...response.user, ...profile.data, permissions: profile.data.permissions }
            authService.setAuth(response.token, fullUser)
          }
        } catch (e) {
          console.warn('AuthContext: 登录后拉取完整资料失败，使用登录响应', e)
        }
        // 同步更新React状态
        setUser(fullUser)
        // 使用setTimeout确保状态更新完成
        return new Promise<void>((resolve) => {
          setTimeout(() => {
            console.log('AuthContext: Auth state updated successfully')
            resolve()
          }, 0)
        })
      } else {
        throw new Error(response.message || '登录失败')
      }
    } catch (error) {
      console.error('AuthContext: Login error:', error)
      throw error
    }
  }

  // 注册函数
  const register = async (username: string, email: string, password: string, inviteCode?: string) => {
    try {
      const response = await authService.register({ username, email, password, inviteCode: inviteCode?.trim() || undefined })

      if (response.success) {
        authEpochRef.current += 1
        // 切换账号时清空上一账号的查询缓存，避免 5 分钟 staleTime 内串号显示旧群聊/消息
        queryClient.clear()
        // 首先存储到localStorage，以便随后的 getProfile 能带上 token
        authService.setAuth(response.token, response.user)
        setToken(response.token)
        // 注册登录响应同样不含完整字段，立即补齐
        let fullUser = response.user
        try {
          const profile = await authService.getProfile()
          if (profile?.success && profile.data) {
            fullUser = { ...response.user, ...profile.data, permissions: profile.data.permissions }
            authService.setAuth(response.token, fullUser)
          }
        } catch (e) {
          console.warn('AuthContext: 注册后拉取完整资料失败，使用注册响应', e)
        }
        setUser(fullUser)
        console.log('AuthContext: Auth state updated successfully')
        
        // 返回Promise，确保状态更新完成后再执行后续操作
        return new Promise<void>((resolve) => {
          setTimeout(() => {
            console.log('AuthContext: Register promise resolved')
            resolve()
          }, 0)
        })
      } else {
        throw new Error(response.message || '注册失败')
      }
    } catch (error) {
      console.error('AuthContext: Register error:', error)
      throw error
    }
  }

  // 登出函数
  const logout = () => {
    // 递增代次，令所有在途的 initAuth / getProfile 回调失效
    authEpochRef.current += 1
    // 异步上报登出事件供后台操作日志留痕；不阻塞本地凭据清理
    if (token) {
      void fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {})
    }
    // 同步清除内存 token、中止所有在途 axios 请求与持久化凭据，
    // 再取消/清空 React Query 缓存，避免任何旧 token 请求继续发往后端
    authService.logout()
    void queryClient.cancelQueries()
    queryClient.clear()
    setUser(null)
    setToken(null)
  }

  // 刷新当前用户资料（邀请码激活后同步 starOrbitAccess 状态）
  const refreshProfile = async (): Promise<User | null> => {
    try {
      const profile = await authService.getProfile()
      if (profile?.success && profile.data) {
        const merged = { ...(user || {}), ...profile.data, permissions: profile.data.permissions } as User
        if (token) authService.setAuth(token, merged)
        setUser(merged)
        return merged
      }
    } catch (error) {
      console.error('AuthContext: refreshProfile error:', error)
    }
    return null
  }

  // 每日签到在北京时间 0:00:00 重置：到点自动同步 canCheckIn，页面无需刷新
  useEffect(() => {
    if (!token || isLoading) return
    let disposed = false
    let midnightTimer: number | undefined
    let pollTimer: number | undefined
    let currentDay = beijingDayKey()

    const syncAtMidnight = async () => {
      const epoch = authEpochRef.current
      try {
        const profile = await authService.getProfile()
        if (!disposed && epoch === authEpochRef.current && profile?.success && profile.data) {
          authService.setAuth(token, profile.data)
          setUser(profile.data)
          void queryClient.invalidateQueries({ queryKey: ['tasks'] })
        }
      } catch (error) {
        console.error('AuthContext: midnight check-in refresh failed:', error)
      }
    }

    const schedule = () => {
      const target = checkInResetTime(user?.checkInResetAt)
      const delay = Math.max(100, Math.min(target - Date.now() + 100, 2147483647))
      midnightTimer = window.setTimeout(() => {
        currentDay = beijingDayKey()
        void syncAtMidnight()
        schedule()
      }, delay)
    }
    schedule()
    pollTimer = window.setInterval(() => {
      const day = beijingDayKey()
      if (day !== currentDay) {
        currentDay = day
        void syncAtMidnight()
        schedule()
      }
    }, 30000)
    return () => {
      disposed = true
      if (midnightTimer !== undefined) window.clearTimeout(midnightTimer)
      if (pollTimer !== undefined) window.clearInterval(pollTimer)
    }
  }, [token, isLoading])

  // 更新用户信息函数
  const updateUser = (newUser: User | null) => {
    setUser(newUser)
    if (newUser && token) {
      authService.setAuth(token, newUser)
    }
  }

  // 修改密码函数
  const changePassword = async (currentPassword: string, newPassword: string) => {
    try {
      const response = await authService.changePassword({ currentPassword, newPassword })
      if (!response.success) {
        throw new Error(response.message || '密码修改失败')
      }
    } catch (error) {
      console.error('AuthContext: Change password error:', error)
      throw error
    }
  }

  // 提供认证上下文给子组件
  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        login,
        register,
        refreshProfile,
        logout,
        isAuthenticated: !!user && !!token,
        isLoading,
        setUser: updateUser,
        changePassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

// 认证钩子 - 用于在组件中访问认证上下文
export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
