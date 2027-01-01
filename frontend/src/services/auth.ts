import apiClient, { getApiToken, setApiToken } from '../lib/api'
import { disconnectRealtimeSync } from '../lib/realtimeControl'

export interface LoginData {
  email: string
  password: string
}

export interface RegisterData {
  username: string
  email: string
  password: string
  inviteCode?: string
}

export interface ChangePasswordData {
  currentPassword: string
  newPassword: string
}

export interface Permissions {
  teams: boolean
  shops: boolean
  decks: boolean
  inventory: boolean
  marketplace: boolean
  analytics: boolean
  messages: boolean
  friends: boolean
  favorites: boolean
}

export interface OfficialAccount {
  game: string
  officialId: string
  officialNickname: string
}

export interface User {
  _id: string
  uid: string
  username: string
  email: string
  role: string
  createdAt?: string
  avatar?: string
  bio?: string
  officialAccounts?: OfficialAccount[]
  officialId?: string
  officialNickname?: string
  level?: number
  exp?: number
  points?: number
  coins?: number
  expNeeded?: number
  expProgress?: number
  canCheckIn?: boolean
  totalCheckIns?: number
  lastCheckInDate?: string
  /** 下次每日签到重置时刻（北京时间 0:00:00，ISO UTC） */
  checkInResetAt?: string
  reputation?: {
    average: number
    count: number
    dealCount: number
    positiveRate: number
  }
  permissions?: Permissions
  inviteCode?: string
  /** 是否已具备星轨访问权限（老用户豁免 / 管理员免激活 / 已核销邀请码） */
  starOrbitAccess?: boolean
}

export interface AuthResponse {
  success: boolean
  message: string
  token: string
  user: User
}

export const authService = {
  getProfile: async (): Promise<{ success: boolean; data: User }> => {
    const response = await apiClient.get('/auth/me')
    return response.data
  },

  login: async (data: LoginData): Promise<AuthResponse> => {
    const response = await apiClient.post('/auth/login', data)
    // Backend returns { success: true, data: { _id, username, email, token } }
    const backendData = response.data.data
    return {
      success: response.data.success,
      message: response.data.message || '登录成功',
      token: backendData.token,
      user: {
        _id: backendData._id,
        uid: backendData.uid || '',
        username: backendData.username,
        email: backendData.email,
        role: backendData.role || 'user',
        avatar: backendData.avatar || '',
        bio: backendData.bio || '',
        level: backendData.level || 1,
        exp: backendData.exp || 0,
        points: backendData.points || 0,
        coins: backendData.coins || 0,
        inviteCode: backendData.inviteCode || '',
        starOrbitAccess: backendData.starOrbitAccess ?? true,
      }
    }
  },

  checkInviteCode: async (code: string): Promise<{ success: boolean; valid: boolean; message: string }> => {
    const response = await apiClient.get('/auth/invite-code/check', { params: { code } })
    return response.data
  },

  /** 已登录用户填写邀请码解锁星轨（原子核销，一次性） */
  activate: async (inviteCode: string): Promise<{ success: boolean; message: string; data: { inviteCode: string; starOrbitAccess: boolean } }> => {
    const response = await apiClient.post('/auth/activate', { inviteCode })
    return response.data
  },

  register: async (data: RegisterData): Promise<AuthResponse> => {
    const response = await apiClient.post('/auth/register', data)
    // Backend returns { success: true, data: { _id, username, email, token } }
    const backendData = response.data.data
    return {
      success: response.data.success,
      message: response.data.message || '注册成功',
      token: backendData.token,
      user: {
        _id: backendData._id,
        uid: backendData.uid || '',
        username: backendData.username,
        email: backendData.email,
        role: backendData.role || 'user',
        avatar: backendData.avatar || '',
        bio: backendData.bio || '',
        level: backendData.level || 1,
        exp: backendData.exp || 0,
        points: backendData.points || 0,
        coins: backendData.coins || 0,
        inviteCode: backendData.inviteCode || '',
        starOrbitAccess: backendData.starOrbitAccess ?? true,
      }
    }
  },

  logout: () => {
    // 先切断内存 token、SSE 长连接与所有在途请求，再清持久化凭据，确保旧 token 不再被带出
    setApiToken(null)
    disconnectRealtimeSync()
    try {
      localStorage.removeItem('token')
      localStorage.removeItem('user')
      sessionStorage.removeItem('token')
      sessionStorage.removeItem('user')
    } catch { /* 隐私模式下存储不可用，内存 token 已清除 */ }
  },

  getCurrentUser: (): User | null => {
    const userStr = localStorage.getItem('user')
    if (!userStr || userStr === 'undefined' || userStr === 'null') {
      return null
    }
    try {
      return JSON.parse(userStr)
    } catch (error) {
      console.error('Failed to parse user from localStorage:', error)
      localStorage.removeItem('user')
      return null
    }
  },

  getToken: (): string | null => {
    const token = getApiToken()
    if (!token || token === 'undefined' || token === 'null') {
      return null
    }
    return token
  },

  setAuth: (token: string | null | undefined, user: User) => {
    // 登出后若页面异步刷新资料才返回，不得用空 token 或旧凭据复活登录态
    if (!token || token === 'null' || token === 'undefined') return
    setApiToken(token)
    localStorage.setItem('token', token)
    localStorage.setItem('user', JSON.stringify(user))
  },

  isAuthenticated: (): boolean => {
    return !!getApiToken()
  },

  getUsers: async (): Promise<{ success: boolean; count: number; data: User[] }> => {
    const response = await apiClient.get('/auth/users')
    return response.data
  },

  updateUserRole: async (userId: string, role: string): Promise<{ success: boolean; message: string; data: User }> => {
    const response = await apiClient.put(`/auth/users/${userId}/role`, { role })
    return response.data
  },

  deleteUser: async (userId: string): Promise<{ success: boolean; message: string }> => {
    const response = await apiClient.delete(`/auth/users/${userId}`)
    return response.data
  },

  registerUserByAdmin: async (data: Omit<RegisterData, 'inviteCode'> & { role?: string }): Promise<{ success: boolean; message: string; data: User }> => {
    const response = await apiClient.post('/auth/admin/register', data)
    return response.data
  },

  changePassword: async (data: ChangePasswordData): Promise<{ success: boolean; message: string }> => {
    const response = await apiClient.put('/auth/change-password', data)
    return response.data
  },

  // 更新个人资料（白名单字段：username / bio / avatar / officialAccounts / officialId / officialNickname，不含 email）
  updateProfile: async (data: Partial<Pick<User, 'username' | 'bio' | 'avatar' | 'officialAccounts' | 'officialId' | 'officialNickname'>>): Promise<{ success: boolean; message: string; data: User }> => {
    const response = await apiClient.put('/auth/profile', data)
    return response.data
  },
}
