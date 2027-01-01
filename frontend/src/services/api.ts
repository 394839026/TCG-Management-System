import apiClient from '../lib/api'

export const api = apiClient

// ==================== 音乐播放器 ====================
export interface Music {
  _id: string
  title: string
  artist: string
  filePath: string
  fileSize: number
  duration?: number
  uploadedBy: any
  isActive: boolean
  playCount: number
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export const musicService = {
  // 获取音乐列表（所有用户）
  getMusicList: async () => {
    const response = await apiClient.get('/music/list')
    return response.data
  },

  // 获取所有音乐（管理员）
  getAllMusicAdmin: async () => {
    const response = await apiClient.get('/music/admin/list')
    return response.data
  },

  // 上传音乐（管理员）
  uploadMusic: async (formData: FormData) => {
    const response = await apiClient.post('/music/upload', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    })
    return response.data
  },

  // 删除音乐（管理员）
  deleteMusic: async (id: string) => {
    const response = await apiClient.delete(`/music/${id}`)
    return response.data
  },

  // 切换音乐启用状态（管理员）
  toggleMusicActive: async (id: string) => {
    const response = await apiClient.put(`/music/${id}/toggle`)
    return response.data
  },

  // 增加播放次数
  incrementPlayCount: async (id: string) => {
    const response = await apiClient.post(`/music/${id}/play`)
    return response.data
  },
}

export interface DonationRecord {
  _id?: string
  type: 'points' | 'item'
  donor: { _id: string; username: string; avatar?: string } | string
  amount?: number
  item?: string | {
    _id: string
    itemName?: string
    name?: string
    itemCode?: string
    itemType?: string
    rarity?: string
    originalRarity?: string
    gameType?: string | string[]
    images?: string[]
    colorIdentity?: string[]
    profession?: string
    runeCardInfo?: { cardNumber?: string; version?: string }
  }
  itemName?: string
  quantity?: number
  message?: string
  donatedAt: string
}

export interface InvestmentRecord {
  _id?: string
  description: string
  amount: number
  type: 'income' | 'expense'
  date: string
  recordedBy?: string | { _id: string; username: string }
}

export interface Team {
  _id?: string
  id: number | string
  name: string
  description?: string
  logo?: string
  owner: string | number
  members: Array<{ user: string | number; role: string; username?: string }>
  settings?: { isPublic: boolean; allowJoinRequests?: boolean }
  totalPoints?: number
  currentPoints?: number
  fundPool?: number
  donationRecords?: DonationRecord[]
  investmentRecords?: InvestmentRecord[]
  signingStats?: { totalSigningFees?: number; totalSponsorshipRevenue?: number; activePlayerCount?: number; activeSponsorCount?: number }
  signedPlayers?: any[]
  sponsors?: any[]
  groupChat?: string | { _id: string; name: string }
  createdAt: string
  updatedAt?: string
}

export const teamService = {
  getAll: async (params?: { page?: number; limit?: number; search?: string }) => {
    const response = await apiClient.get('/teams', { params })
    return response.data
  },

  // 获取用户所属的战队
  getMyTeams: async () => {
    const response = await apiClient.get('/teams/my')
    return response.data
  },

  getById: async (id: string) => {
    const response = await apiClient.get(`/teams/${id}`)
    return response.data
  },

  create: async (data: Partial<Team>) => {
    const response = await apiClient.post('/teams', data)
    return response.data
  },

  update: async (id: string, data: Partial<Team>) => {
    const response = await apiClient.put(`/teams/${id}`, data)
    return response.data
  },

  delete: async (id: string) => {
    const response = await apiClient.delete(`/teams/${id}`)
    return response.data
  },

  joinTeam: async (teamId: string, message?: string) => {
    const response = await apiClient.post(`/teams/${teamId}/members`, { message })
    return response.data
  },

  getJoinRequests: async (teamId: string) => {
    const response = await apiClient.get(`/teams/${teamId}/members/requests`)
    return response.data
  },

  getMyJoinRequests: async () => {
    const response = await apiClient.get('/teams/my-join-requests')
    return response.data
  },

  handleJoinRequest: async (teamId: string, requestId: string, action: 'approve' | 'reject') => {
    const response = await apiClient.put(`/teams/${teamId}/members/requests/${requestId}`, { action })
    return response.data
  },

  sendInvite: async (teamId: string, identifier: string, message?: string) => {
    const response = await apiClient.post(`/teams/${teamId}/invite`, { identifier, message })
    return response.data
  },

  getTeamInvites: async (teamId: string) => {
    const response = await apiClient.get(`/teams/${teamId}/invites`)
    return response.data
  },

  getMyInvites: async () => {
    const response = await apiClient.get('/teams/my-invites')
    return response.data
  },

  acceptInvite: async (inviteId: string) => {
    const response = await apiClient.put(`/teams/invites/${inviteId}/accept`)
    return response.data
  },

  rejectInvite: async (inviteId: string) => {
    const response = await apiClient.put(`/teams/invites/${inviteId}/reject`)
    return response.data
  },

  transferLeader: async (teamId: string, newLeaderId: string) => {
    const response = await apiClient.put(`/teams/${teamId}/transfer-leader`, { newLeaderId })
    return response.data
  },

  removeMember: async (teamId: string, memberId: string) => {
    const response = await apiClient.delete(`/teams/${teamId}/members/${memberId}`)
    return response.data
  },

  leaveTeam: async (teamId: string) => {
    const response = await apiClient.delete(`/teams/${teamId}/members/me`)
    return response.data
  },

  donatePoints: async (teamId: string, amount: number, message?: string) => {
    const response = await apiClient.post(`/teams/${teamId}/donate`, { amount, message })
    return response.data
  },

  getDonations: async (teamId: string) => {
    const response = await apiClient.get(`/teams/${teamId}/donations`)
    return response.data
  },

  getInvestments: async (teamId: string) => {
    const response = await apiClient.get(`/teams/${teamId}/investments`)
    return response.data
  },

  addInvestment: async (teamId: string, data: {
    description: string
    amount: number
    type: 'income' | 'expense'
    date?: string
  }) => {
    const response = await apiClient.post(`/teams/${teamId}/investments`, data)
    return response.data
  },

  createGroupChat: async (teamId: string) => {
    const response = await apiClient.post(`/teams/${teamId}/create-group-chat`)
    return response.data
  },
  
  // ==================== 战队签约管理 ====================
  // 获取签约选手
  getSignedPlayers: async (teamId: string) => {
    const response = await apiClient.get(`/teams/${teamId}/signing/players`)
    return response.data
  },
  
  // 签约选手
  signPlayer: async (teamId: string, data: {
    playerId: string
    position?: string
    contractStart?: string
    contractEnd?: string
    salary?: number
    notes?: string
  }) => {
    const response = await apiClient.post(`/teams/${teamId}/signing/player`, data)
    return response.data
  },
  
  // 解约选手
  releasePlayer: async (teamId: string, playerId: string) => {
    const response = await apiClient.delete(`/teams/${teamId}/signing/players/${playerId}`)
    return response.data
  },
  
  // 获取赞助商
  getSponsors: async (teamId: string) => {
    const response = await apiClient.get(`/teams/${teamId}/signing/sponsors`)
    return response.data
  },
  
  // 添加赞助商
  addSponsor: async (teamId: string, data: {
    name: string
    description?: string
    sponsorshipAmount?: number
    contractStart?: string
    contractEnd?: string
    website?: string
    contactInfo?: string
    notes?: string
  }) => {
    const response = await apiClient.post(`/teams/${teamId}/signing/sponsor`, data)
    return response.data
  },
  
  // 移除赞助商
  removeSponsor: async (teamId: string, sponsorId: string) => {
    const response = await apiClient.delete(`/teams/${teamId}/signing/sponsors/${sponsorId}`)
    return response.data
  },
  
  // 获取签约店铺
  getSignedShops: async (teamId: string) => {
    const response = await apiClient.get(`/teams/${teamId}/signing/shops`)
    return response.data
  },

  // 获取待战队审批的签约申请
  getPendingSignRequests: async (teamId: string) => {
    const response = await apiClient.get(`/teams/${teamId}/signing/pending-requests`)
    return response.data
  },

  // 同意店铺签约申请
  approveSignRequest: async (shopId: string, teamId: string) => {
    const response = await apiClient.post(`/shops/${shopId}/signing/team/${teamId}/approve`)
    return response.data
  },

  // 拒绝店铺签约申请
  rejectSignRequest: async (shopId: string, teamId: string, reason?: string) => {
    const response = await apiClient.post(`/shops/${shopId}/signing/team/${teamId}/reject`, { reason })
    return response.data
  },

  // 同意店铺续签申请
  approveRenewalRequest: async (shopId: string, teamId: string) => {
    const response = await apiClient.post(`/shops/${shopId}/signing/teams/${teamId}/renewal/approve`)
    return response.data
  },

  // 拒绝店铺续签申请
  rejectRenewalRequest: async (shopId: string, teamId: string, reason?: string) => {
    const response = await apiClient.post(`/shops/${shopId}/signing/teams/${teamId}/renewal/reject`, { reason })
    return response.data
  },

  // 获取战队合约列表
  getTeamContracts: async (teamId: string) => {
    const response = await apiClient.get(`/teams/${teamId}/contracts`)
    return response.data
  },

  // 下载战队合约
  downloadTeamContract: async (teamId: string, shopId: string) => {
    const response = await apiClient.get(`/teams/${teamId}/contracts/${shopId}/download`, {
      responseType: 'blob',
    })
    return response
  },
}

export interface TeamInventoryItem {
  _id: string
  itemName: string
  itemCode?: string
  itemType: string
  rarity: string
  quantity: number
  value: number
  condition?: string
  description?: string
  gameType?: string | string[]
  originalRarity?: string
  images?: string[]
  colorIdentity?: string[]
  profession?: string
  cardProperty?: string
  runeCardInfo?: { cardNumber?: string; version?: string }
  itemNo?: string
  setName?: string
  language?: string
  manaCost?: number
  keywords?: string[]
  tags?: string[]
  version?: string
  storageLocation?: string
  acquisitionSource?: string
  sharedAt?: string
  isAvailable?: boolean
  borrowedBy?: string
  borrowedAt?: string
  returnDate?: string
  addedBy?: string
}

export interface TeamInventoryStats {
  totalItems: number
  availableItems: number
  borrowedItems: number
}

export interface DonationRequest {
  _id: string
  item: TeamInventoryItem | null
  itemId: string
  addedBy: { _id: string; username: string; email?: string } | string
  quantity: number
  requestDate: string
  status: 'pending' | 'approved' | 'rejected'
  handledBy?: string
  handledDate?: string
  note?: string
}

// 战队库存借用申请 / 借用记录（后端已返回完整 item 与用户信息）
export interface TeamBorrowRequest {
  _id: string
  item: TeamInventoryItem | null
  itemName: string
  quantity: number
  requestedBy: { _id: string; username: string; email?: string } | string
  requestDate: string
  status: 'pending' | 'approved' | 'rejected'
  handledBy?: { _id: string; username: string } | string
  handledDate?: string
  returnDate?: string
  note?: string
}

export interface TeamBorrowRecord {
  _id: string
  item: TeamInventoryItem | null
  itemName: string
  quantity: number
  borrowedBy: { _id: string; username: string; email?: string } | string
  borrowedAt: string
  returnedAt?: string
  returnDate?: string
  status: 'borrowed' | 'returned'
  note?: string
}

export const teamInventoryService = {
  getTeamInventory: async (teamId: string, params?: { search?: string; rarity?: string; itemType?: string }) => {
    const response = await apiClient.get(`/team-inventory/${teamId}/inventory`, { params })
    return response.data
  },

  // 获取捐赠申请
  getDonationRequests: async (teamId: string, status?: string) => {
    const response = await apiClient.get(`/team-inventory/${teamId}/donation-requests`, { params: { status } })
    return response.data
  },

  // 处理捐赠申请
  handleDonationRequest: async (teamId: string, requestId: string, action: 'approve' | 'reject') => {
    const response = await apiClient.post(`/team-inventory/${teamId}/donation-requests/${requestId}/handle`, { action })
    return response.data
  },

  // 撤回捐赠申请
  withdrawDonationRequest: async (teamId: string, requestId: string) => {
    const response = await apiClient.delete(`/team-inventory/${teamId}/donation-requests/${requestId}`)
    return response.data
  },

  addToTeamInventory: async (teamId: string, inventoryItemId: string, quantity?: number) => {
    const response = await apiClient.post(`/team-inventory/${teamId}/inventory`, { inventoryItemId, quantity })
    return response.data
  },

  removeFromTeamInventory: async (teamId: string, itemId: string) => {
    const response = await apiClient.delete(`/team-inventory/${teamId}/inventory/${itemId}`)
    return response.data
  },

  borrowItem: async (teamId: string, itemId: string, returnDate?: string) => {
    const response = await apiClient.put(`/team-inventory/${teamId}/inventory/${itemId}/borrow`, { returnDate })
    return response.data
  },

  returnInventoryItem: async (teamId: string, itemId: string) => {
    const response = await apiClient.put(`/team-inventory/${teamId}/inventory/${itemId}/return`)
    return response.data
  },

  getMyBorrows: async (teamId: string) => {
    const response = await apiClient.get(`/team-inventory/${teamId}/inventory/my-borrows`)
    return response.data
  },
  createBorrowRequest: async (teamId: string, data: {
    inventoryItemId: string,
    quantity?: number,
    note?: string,
    returnDate?: string
  }) => {
    const response = await apiClient.post(`/team-inventory/${teamId}/borrow-requests`, data)
    return response.data
  },
  getBorrowRequests: async (teamId: string, status?: string) => {
    const params = status ? { status } : undefined
    const response = await apiClient.get(`/team-inventory/${teamId}/borrow-requests`, { params })
    return response.data
  },
  handleBorrowRequest: async (teamId: string, requestId: string, action: 'approve' | 'reject') => {
    const response = await apiClient.post(`/team-inventory/${teamId}/borrow-requests/${requestId}/handle`, { action })
    return response.data
  },
  getBorrowRecords: async (teamId: string, status?: string) => {
    const params = status ? { status } : undefined
    const response = await apiClient.get(`/team-inventory/${teamId}/borrow-records`, { params })
    return response.data
  },
  returnItem: async (teamId: string, recordId: string) => {
    const response = await apiClient.post(`/team-inventory/${teamId}/borrow-records/${recordId}/return`)
    return response.data
  },
}

// ==================== 战队构筑共享 ====================
export interface TeamDeckBorrowRequest {
  _id: string
  deck: Deck | string
  deckName: string
  requestedBy: any
  requestDate: string
  status: 'pending' | 'approved' | 'rejected'
  handledBy?: any
  handledDate?: string
  returnDate?: string
  note?: string
}

export interface TeamDeckBorrowRecord {
  _id: string
  deck: Deck | string
  deckName: string
  borrowedBy: any
  borrowedAt: string
  returnedAt?: string
  returnDate?: string
  status: 'borrowed' | 'returned'
  note?: string
}

export interface TeamSharedDeck extends Deck {
  sharedAt?: string
  isAvailable?: boolean
  borrowedBy?: any
  borrowedAt?: string
  returnDate?: string
  addedBy?: any
}

export interface TeamDeckStats {
  totalDecks: number
  availableDecks: number
  borrowedDecks: number
}

export const teamDeckService = {
  // 获取战队共享构筑列表
  getTeamDecks: async (teamId: string) => {
    const response = await apiClient.get(`/team-decks/${teamId}/decks`)
    return response.data
  },

  // 添加构筑到战队共享
  addDeckToTeam: async (teamId: string, deckId: string) => {
    const response = await apiClient.post(`/team-decks/${teamId}/decks`, { deckId })
    return response.data
  },

  // 从战队共享移除构筑
  removeDeckFromTeam: async (teamId: string, deckId: string) => {
    const response = await apiClient.delete(`/team-decks/${teamId}/decks/${deckId}`)
    return response.data
  },

  // 创建构筑借用申请
  createDeckBorrowRequest: async (teamId: string, data: {
    deckId: string
    note?: string
    returnDate?: string
  }) => {
    const response = await apiClient.post(`/team-decks/${teamId}/deck-borrow-requests`, data)
    return response.data
  },

  // 获取构筑借用申请列表
  getDeckBorrowRequests: async (teamId: string, status?: string) => {
    const params = status ? { status } : undefined
    const response = await apiClient.get(`/team-decks/${teamId}/deck-borrow-requests`, { params })
    return response.data
  },

  // 处理构筑借用申请
  handleDeckBorrowRequest: async (teamId: string, requestId: string, action: 'approve' | 'reject') => {
    const response = await apiClient.post(`/team-decks/${teamId}/deck-borrow-requests/${requestId}/handle`, { action })
    return response.data
  },

  // 获取构筑借用记录
  getDeckBorrowRecords: async (teamId: string, status?: string) => {
    const params = status ? { status } : undefined
    const response = await apiClient.get(`/team-decks/${teamId}/deck-borrow-records`, { params })
    return response.data
  },

  // 归还构筑
  returnDeck: async (teamId: string, recordId: string) => {
    const response = await apiClient.post(`/team-decks/${teamId}/deck-borrow-records/${recordId}/return`)
    return response.data
  },

  // 获取我的构筑借用记录
  getMyDeckBorrows: async (teamId: string) => {
    const response = await apiClient.get(`/team-decks/${teamId}/decks/my-borrows`)
    return response.data
  },
}

export type ShopType = 'physical' | 'online' | 'virtual';

export interface Shop {
  _id: string
  name: string
  description?: string
  type: ShopType
  location?: {
    address: string
    city: string
    province: string
    postalCode: string
  }
  logo?: string
  coverImage?: string
  contactInfo?: {
    phone: string
    email: string
    website: string
    socialMedia: {
      wechat: string
      qq: string
    }
  }
  businessHours?: {
    openTime: string
    closeTime: string
    workdays: string[]
  }
  owner: string
  employees: Array<{ user: string | null; role: string; permissions?: { canManageInventory?: boolean; canRecordSales?: boolean; canViewReports?: boolean; canManageEmployees?: boolean } }>
  shelves?: Array<{ _id?: string; name: string; description?: string; location?: string; capacity: number; items?: any[] }>
  settings?: { isPublic: boolean }
  financialStats?: { totalRevenue: number; totalExpenses: number }
  createdAt: string
}

export const shopService = {
  getAll: async (params?: { page?: number; limit?: number }) => {
    const response = await apiClient.get('/shops', { params })
    return response.data
  },

  getById: async (id: string) => {
    const response = await apiClient.get(`/shops/${id}`)
    return response.data
  },

  create: async (data: Partial<Shop>) => {
    const response = await apiClient.post('/shops', data)
    return response.data
  },

  update: async (id: string, data: Partial<Shop>) => {
    const response = await apiClient.put(`/shops/${id}`, data)
    return response.data
  },

  delete: async (id: string) => {
    const response = await apiClient.delete(`/shops/${id}`)
    return response.data
  },

  getDashboard: async (id: string) => {
    const response = await apiClient.get(`/shops/${id}/dashboard`)
    return response.data
  },

  getSales: async (id: string, params?: { saleType?: string; startDate?: string; endDate?: string }) => {
    const response = await apiClient.get(`/shops/${id}/sales`, { params })
    return response.data
  },

  getInventory: async (shopId: string, params?: { search?: string; rarity?: string; itemType?: string }) => {
    const response = await apiClient.get(`/shops/${shopId}/inventory`, { params })
    return response.data
  },

  addToInventory: async (shopId: string, inventoryItemId: string, quantity?: number) => {
    const response = await apiClient.post(`/shops/${shopId}/inventory`, { inventoryItemId, quantity });
    return response.data;
  },

  addCustomItem: async (shopId: string, data: {
    name: string
    price: number
    quantity: number
    description?: string
    category?: string
    imageUrl?: string
    unit?: string
    shelfId?: string
  }) => {
    const response = await apiClient.post(`/shops/${shopId}/inventory/custom`, data);
    return response.data;
  },

  removeFromInventory: async (shopId: string, itemId: string) => {
    const response = await apiClient.delete(`/shops/${shopId}/inventory/${itemId}`)
    return response.data
  },

  updateInventoryItem: async (shopId: string, itemId: string, data: any) => {
    const response = await apiClient.put(`/shops/${shopId}/inventory/${itemId}`, data)
    return response.data
  },

  toggleListed: async (shopId: string, itemId: string, isListed: boolean) => {
    const response = await apiClient.put(`/shops/${shopId}/inventory/${itemId}/toggle-listed`, { isListed })
    return response.data
  },

  getInventoryStats: async (shopId: string) => {
    const response = await apiClient.get(`/shops/${shopId}/inventory/stats`)
    return response.data
  },

  getEmployees: async (shopId: string) => {
    const response = await apiClient.get(`/shops/${shopId}/employees`)
    return response.data
  },

  addEmployee: async (shopId: string, email: string, role: string) => {
    const response = await apiClient.post(`/shops/${shopId}/employees`, { email, role })
    return response.data
  },

  removeEmployee: async (shopId: string, employeeId: string) => {
    const response = await apiClient.delete(`/shops/${shopId}/employees/${employeeId}`)
    return response.data
  },

  updateEmployeeRole: async (shopId: string, employeeId: string, role: string) => {
    const response = await apiClient.put(`/shops/${shopId}/employees/${employeeId}/role`, { role })
    return response.data
  },

  // 货架管理
  getShelves: async (shopId: string) => {
    const response = await apiClient.get(`/shops/${shopId}/shelves`)
    return response.data
  },

  createShelf: async (shopId: string, data: { name: string; description?: string; capacity?: number }) => {
    const response = await apiClient.post(`/shops/${shopId}/shelves`, data)
    return response.data
  },

  updateShelf: async (shopId: string, shelfId: string, data: { name?: string; description?: string; capacity?: number }) => {
    const response = await apiClient.put(`/shops/${shopId}/shelves/${shelfId}`, data)
    return response.data
  },

  deleteShelf: async (shopId: string, shelfId: string) => {
    const response = await apiClient.delete(`/shops/${shopId}/shelves/${shelfId}`)
    return response.data
  },

  addItemToShelf: async (shopId: string, shelfId: string, data: { inventoryItemId: string; quantity?: number; position?: string }) => {
    const response = await apiClient.post(`/shops/${shopId}/shelves/${shelfId}/items`, data)
    return response.data
  },

  updateShelfItem: async (shopId: string, shelfId: string, itemId: string, data: { quantity?: number; position?: string }) => {
    const response = await apiClient.put(`/shops/${shopId}/shelves/${shelfId}/items/${itemId}`, data)
    return response.data
  },

  removeItemFromShelf: async (shopId: string, shelfId: string, itemId: string) => {
    const response = await apiClient.delete(`/shops/${shopId}/shelves/${shelfId}/items/${itemId}`)
    return response.data
  },
  
  // ==================== 店铺签约管理 ====================
  // 签约战队
  signTeam: async (shopId: string, data: {
    teamId: string
    sponsorshipAmount?: number
    sponsorshipType?: string
    contractStart?: string
    contractEnd?: string
    benefits?: string
    notes?: string
    contract?: File
  }) => {
    const formData = new FormData()
    Object.entries(data).forEach(([key, value]) => {
      if (value === undefined || value === null || value === '') return
      formData.append(key, value as any)
    })
    const response = await apiClient.post(`/shops/${shopId}/signing/team`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    })
    return response.data
  },

  // 撤销待审批的签约申请
  cancelSignTeamRequest: async (shopId: string, teamId: string) => {
    const response = await apiClient.delete(`/shops/${shopId}/signing/team/${teamId}/request`)
    return response.data
  },
  
  // 获取签约战队列表
  getSignedTeams: async (shopId: string) => {
    const response = await apiClient.get(`/shops/${shopId}/signing/teams`)
    return response.data
  },
  
  // 更新签约战队
  updateSignedTeam: async (shopId: string, teamId: string, data: any) => {
    const response = await apiClient.put(`/shops/${shopId}/signing/teams/${teamId}`, data)
    return response.data
  },
  
  // 发起解除签约（7天倒计时）
  terminateSignedTeam: async (shopId: string, teamId: string, reason?: string) => {
    const response = await apiClient.delete(`/shops/${shopId}/signing/teams/${teamId}`, { data: { reason } })
    return response.data
  },

  // 取消解除签约
  cancelTermination: async (shopId: string, teamId: string) => {
    const response = await apiClient.post(`/shops/${shopId}/signing/teams/${teamId}/cancel-termination`)
    return response.data
  },

  // 发起一键续签
  requestRenewal: async (shopId: string, teamId: string, renewalDays: number) => {
    const response = await apiClient.post(`/shops/${shopId}/signing/teams/${teamId}/renewal`, { renewalDays })
    return response.data
  },

  // 撤销续签申请
  cancelRenewal: async (shopId: string, teamId: string) => {
    const response = await apiClient.delete(`/shops/${shopId}/signing/teams/${teamId}/renewal`)
    return response.data
  },

  // 上传战队合约
  uploadTeamContract: async (shopId: string, teamId: string, formData: FormData) => {
    const response = await apiClient.post(`/shops/${shopId}/signing/teams/${teamId}/contract`, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    })
    return response.data
  },

  // 删除战队合约
  deleteTeamContract: async (shopId: string, teamId: string) => {
    const response = await apiClient.delete(`/shops/${shopId}/signing/teams/${teamId}/contract`)
    return response.data
  },
}

export interface Deck {
  _id: string;
  name: string;
  game: string;
  type?: 'building' | 'deck';
  format?: string;
  description?: string;
  tags?: string[];
  owner: string;
  // 新格式
  legend?: Array<{ card: string; quantity: number; slot?: string }>;
  mainDeck?: Array<{ card: string; quantity: number; slot?: string }>;
  sideDeck?: Array<{ card: string; quantity: number; slot?: string }>;
  battlefield?: Array<{ card: string; quantity: number; slot?: string }>;
  runes?: Array<{ card: string; quantity: number; slot?: string }>;
  tokens?: Array<{ card: string; quantity: number; slot?: string }>;
  // 旧格式兼容
  cards?: Array<{ card: string; quantity: number; sideboard?: boolean }>;
  isPublic: boolean;
  builtFromInventory?: boolean;
  // 影之诗联动主战所选的卡组职业
  deckProfession?: string;
  // 前端复制卡组时的临时标记：副本不与原卡组共享库存占用
  isCopy?: boolean;
  likes: string[];
  stats?: { winRate: number; matches: number };
  createdAt: string;
  updatedAt: string;
}

/** 借用卡组卡表条目的卡牌快照（后端聚合时附带，避免前端卡池去重导致 ID 对不上） */
export interface BorrowedCardInfo {
  itemName: string
  itemNo: string
  itemCode: string
  images: string[]
  rarity: string
  originalRarity: string
  gameType: string[]
  itemType: string
  profession: string
  cardProperty: string
}

/** 借用卡组分区条目：在通用条目基础上附带卡牌快照 */
export type BorrowedDeckSlotEntry = { card: string; quantity: number; slot?: string; cardInfo?: BorrowedCardInfo | null }

/** 借用卡组：后端聚合的只读虚拟条目，不复制原卡组 */
export interface BorrowedDeck extends Deck {
  legend?: BorrowedDeckSlotEntry[]
  mainDeck?: BorrowedDeckSlotEntry[]
  sideDeck?: BorrowedDeckSlotEntry[]
  battlefield?: BorrowedDeckSlotEntry[]
  runes?: BorrowedDeckSlotEntry[]
  tokens?: BorrowedDeckSlotEntry[]
  cards?: BorrowedDeckSlotEntry[]
  sourceDeckId: string
  isBorrowed: true
  isReadonly: true
  borrowSource: 'team' | 'shop'
  borrowSourceId: string
  borrowSourceName: string
  borrowRecordId: string
  borrowedAt: string
  returnDate?: string
  borrowNote?: string
  borrowedFromUser?: { _id: string; username: string; avatar?: string } | null
}

export const deckService = {
  getAll: async (params?: { page?: number; limit?: number; game?: string }) => {
    const response = await apiClient.get('/decks', { params })
    return response.data
  },

  // 我借用的卡组（战队 + 店铺），以只读条目并入「我的卡组」
  getBorrowed: async () => {
    const response = await apiClient.get('/decks/borrowed')
    return response.data as { success: boolean; data: BorrowedDeck[] }
  },

  getPublic: async (params?: { page?: number; limit?: number; game?: string; format?: string }) => {
    const response = await apiClient.get('/decks/public', { params })
    return response.data
  },

  getUsage: async () => {
    const response = await apiClient.get('/decks/usage')
    return response.data as { success: boolean; data: { usage: Record<string, number>; totalUsed: number } }
  },

  getById: async (id: string) => {
    const response = await apiClient.get(`/decks/${id}`)
    return response.data
  },

  // 导出卡组码（构筑与卡组通用）
  getCode: async (id: string) => {
    const response = await apiClient.get(`/decks/${id}/code`)
    return response.data as { success: boolean; data: { code: string; name: string; game: string; type: string } }
  },

  // 解析卡组码为可创建的卡组数据
  parseCode: async (code: string) => {
    const response = await apiClient.post('/decks/parse-code', { code })
    return response.data as {
      success: boolean
      data: {
        deck: Partial<Deck>
        resolvedCards: number
        missingCards: string[]
        totalCards: number
      }
    }
  },

  create: async (data: Partial<Deck>) => {
    const response = await apiClient.post('/decks', data)
    return response.data
  },

  update: async (id: string, data: Partial<Deck>) => {
    const response = await apiClient.put(`/decks/${id}`, data)
    return response.data
  },

  delete: async (id: string) => {
    const response = await apiClient.delete(`/decks/${id}`)
    return response.data
  },

  like: async (id: string) => {
    const response = await apiClient.post(`/decks/${id}/like`)
    return response.data
  },

  unlike: async (id: string) => {
    const response = await apiClient.delete(`/decks/${id}/like`)
    return response.data
  },
}

// ===== 店铺共享卡组 =====
export interface ShopSharedDeck extends Deck {
  sharedAt?: string
  isAvailable?: boolean
  borrowedBy?: { _id: string; username: string } | string
  borrowedAt?: string
  returnDate?: string
  addedBy?: { _id: string; username: string } | string
  // my-borrows 接口返回：当前用户未归还的借用记录 ID，供借用者自行归还
  borrowRecordId?: string | null
}

export interface ShopDeckStats {
  totalDecks: number
  availableDecks: number
  borrowedDecks: number
}

export interface ShopDeckBorrowRequest {
  _id: string
  deck: Deck | string | null
  deckName: string
  requestedBy: { _id: string; username: string } | string
  requestDate: string
  status: 'pending' | 'approved' | 'rejected'
  handledBy?: { _id: string; username: string } | string
  handledDate?: string
  returnDate?: string
  note?: string
}

export interface ShopDeckBorrowRecord {
  _id: string
  deck: Deck | string | null
  deckName: string
  borrowedBy: { _id: string; username: string } | string
  borrowedAt: string
  returnedAt?: string
  returnDate?: string
  status: 'borrowed' | 'returned'
  note?: string
}

export const shopDeckService = {
  // 查看店铺共享卡组（玩家可读）
  getShopDecks: async (shopId: string) => {
    const response = await apiClient.get(`/shop-decks/${shopId}/decks`)
    return response.data as { success: boolean; data: ShopSharedDeck[]; stats: ShopDeckStats }
  },

  // 添加卡组到店铺共享（店主/管理员工）
  addDeckToShop: async (shopId: string, deckId: string) => {
    const response = await apiClient.post(`/shop-decks/${shopId}/decks`, { deckId })
    return response.data
  },

  // 从店铺共享移除卡组
  removeDeckFromShop: async (shopId: string, deckId: string) => {
    const response = await apiClient.delete(`/shop-decks/${shopId}/decks/${deckId}`)
    return response.data
  },

  // 创建借用申请（玩家）
  createBorrowRequest: async (shopId: string, data: { deckId: string; note?: string; returnDate?: string }) => {
    const response = await apiClient.post(`/shop-decks/${shopId}/deck-borrow-requests`, data)
    return response.data
  },

  // 借用申请列表（店主/管理员工）
  getBorrowRequests: async (shopId: string, status?: string) => {
    const response = await apiClient.get(`/shop-decks/${shopId}/deck-borrow-requests`, {
      params: status ? { status } : undefined
    })
    return response.data as { success: boolean; data: ShopDeckBorrowRequest[] }
  },

  // 处理借用申请
  handleBorrowRequest: async (shopId: string, requestId: string, action: 'approve' | 'reject') => {
    const response = await apiClient.post(`/shop-decks/${shopId}/deck-borrow-requests/${requestId}/handle`, { action })
    return response.data
  },

  // 借用记录（店主/管理员工）
  getBorrowRecords: async (shopId: string, status?: string) => {
    const response = await apiClient.get(`/shop-decks/${shopId}/deck-borrow-records`, {
      params: status ? { status } : undefined
    })
    return response.data as { success: boolean; data: ShopDeckBorrowRecord[] }
  },

  // 归还卡组
  returnDeck: async (shopId: string, recordId: string) => {
    const response = await apiClient.post(`/shop-decks/${shopId}/deck-borrow-records/${recordId}/return`)
    return response.data
  },

  // 我借用的店铺卡组
  getMyBorrows: async (shopId: string) => {
    const response = await apiClient.get(`/shop-decks/${shopId}/decks/my-borrows`)
    return response.data as { success: boolean; data: Deck[] }
  },
}

/** 发布/编辑星网挂单时可选的库存条目 */
export interface TradeAvailableInventoryItem {
  _id: string
  id: string
  itemName: string
  name?: string
  itemType?: string
  images?: string[]
  rarity?: string
  originalRarity?: string
  gameType?: string[]
  itemNo?: string
  itemCode?: string
  condition?: string
  value: number
  /** 剩余可自由挂单数量（已扣除其他挂单占用，且不含借用卡） */
  availableQuantity: number
  /** 编辑挂单时，当前这张挂单已占用的数量 */
  reservedByCurrentListing: number
  /** 编辑时可用于该表单的总数 = remaining + reserved */
  listableQuantity: number
}

export interface TradeListing {
  _id: string
  orderNumber: string
  seller: string | { _id: string; username: string; avatar?: string; reputation?: Reputation }
  type: 'sell' | 'buy' | 'trade'
  items: Array<{
    item?: string
    itemName?: string
    quantity: number
    condition?: string
    /** 后端附加的商品详情快照（图片/稀有度/游戏类型等），用于订单卡片展示 */
    detail?: {
      _id?: string
      itemName?: string
      images?: string[]
      rarity?: string
      originalRarity?: string
      gameType?: string[]
      itemNo?: string
      itemCode?: string
      condition?: string
      value?: number
      description?: string
      foil?: boolean
      setName?: string
      language?: string
    } | null
  }>
  requestedItems?: Array<{ itemName: string; quantity: number }>
  price: number
  status: 'active' | 'pending' | 'completed' | 'cancelled'
  buyer?: string | null
  confirmedBy?: string | null
  completedAt?: string | null
  views: number
  interestedUsers: string[]
  expiresAt?: string
  createdAt: string
}

/** 用户交易信誉（信用账本） */
export interface Reputation {
  average: number
  count: number
  dealCount: number
  positiveRate: number
}

/** 交易评价 */
export interface Review {
  _id: string
  listing: string
  from: { _id: string; username: string; avatar?: string } | string
  to: string
  role: 'buyer_to_seller' | 'seller_to_buyer'
  rating: number
  aspects?: {
    descriptionMatch?: number | null
    shippingSpeed?: number | null
    communication?: number | null
    paymentPromptness?: number | null
  }
  comment: string
  hidden: boolean
  createdAt: string
}

/** 待评价的成交 */
export interface PendingReview {
  _id: string
  orderNumber: string
  itemName: string
  role: 'seller' | 'buyer'
  counterpartId: string
  completedAt: string
}

export const tradeService = {
  getListings: async (params?: { page?: number; limit?: number; type?: string; search?: string }) => {
    const response = await apiClient.get('/trade/listings', { params })
    return response.data
  },

  getListing: async (id: string) => {
    const response = await apiClient.get(`/trade/listings/${id}`)
    return response.data
  },

  create: async (data: Partial<TradeListing>) => {
    const response = await apiClient.post('/trade/listings', data)
    return response.data
  },

  update: async (id: string, data: Partial<TradeListing>) => {
    const response = await apiClient.put(`/trade/listings/${id}`, data)
    return response.data
  },

  delete: async (id: string) => {
    const response = await apiClient.delete(`/trade/listings/${id}`)
    return response.data
  },

  cancel: async (id: string) => {
    const response = await apiClient.put(`/trade/listings/${id}/cancel`)
    return response.data
  },

  respond: async (id: string) => {
    const response = await apiClient.post(`/trade/listings/${id}/respond`)
    return response.data
  },

  getMyListings: async () => {
    const response = await apiClient.get('/trade/my-listings')
    return response.data
  },

  getStats: async () => {
    const response = await apiClient.get('/trade/stats')
    return response.data
  },

  // 发布/编辑挂单时可选的库存（只返回实际拥有的卡，编辑时加回当前挂单占用）
  getAvailableInventory: async (excludeListingId?: string) => {
    const response = await apiClient.get('/trade/available-inventory', {
      params: excludeListingId ? { excludeListingId } : undefined
    })
    return response.data as { success: boolean; data: TradeAvailableInventoryItem[] }
  },

  // 当前用户被星网挂单占用的卡牌数量（编辑时排除自身挂单）
  getUsage: async (excludeListingId?: string) => {
    const response = await apiClient.get('/trade/usage', {
      params: excludeListingId ? { excludeListingId } : undefined
    })
    return response.data as { success: boolean; data: { usage: Record<string, number>; totalUsed: number } }
  },

  // ===== 信誉评价系统 =====
  confirmDeal: async (id: string, data: { buyerId?: string; asBuyer?: boolean }) => {
    const response = await apiClient.post(`/trade/listings/${id}/confirm-deal`, data)
    return response.data
  },

  submitReview: async (id: string, data: {
    rating: number
    aspects?: Record<string, number>
    comment?: string
  }) => {
    const response = await apiClient.post(`/trade/listings/${id}/reviews`, data)
    return response.data
  },

  getPendingReviews: async () => {
    const response = await apiClient.get('/trade/reviews/me/pending')
    return response.data as { success: boolean; count: number; data: PendingReview[] }
  },

  getUserReviews: async (userId: string, params?: { page?: number; limit?: number }) => {
    const response = await apiClient.get(`/trade/reviews/user/${userId}`, { params })
    return response.data as { success: boolean; total: number; data: Review[] }
  },
}

export interface TradeMessage {
  _id: string
  conversationId: string
  sender: { _id: string; username: string; avatar?: string }
  content: string
  createdAt: string
  read: boolean
}

export interface Conversation {
  _id: string
  conversationId?: string
  participants: Array<{ _id: string; username: string; avatar?: string }>
  listingId?: string
  lastMessage?: TradeMessage
  unreadCount: number
  createdAt: string
  updatedAt: string
}

export const messageService = {
  getConversations: async () => {
    const response = await apiClient.get('/trade/messages/conversations')
    return response.data
  },

  getMessages: async (conversationId: string) => {
    const response = await apiClient.get(`/trade/messages/conversation/${conversationId}`)
    return response.data
  },

  sendMessage: async (conversationId: string, content: string) => {
    const response = await apiClient.post(`/trade/messages/conversation/${conversationId}`, { content })
    return response.data
  },

  createConversation: async (listingId: string) => {
    const response = await apiClient.post('/trade/messages/conversations', { listingId })
    return response.data
  },

  markAsRead: async (conversationId: string) => {
    const response = await apiClient.put(`/trade/messages/conversations/${conversationId}/read`)
    return response.data
  },

  markAllAsRead: async () => {
    const response = await apiClient.put('/trade/messages/read-all')
    return response.data
  },

  getUnreadCount: async () => {
    const response = await apiClient.get('/trade/messages/unread-count')
    return response.data
  },
}

export interface Friend {
  _id: string
  userId: string
  friendId: string
  friend: { _id: string; username: string; avatar?: string }
  status: 'pending' | 'accepted'
  createdAt: string
}

export interface FriendRequest {
  _id: string
  from: { _id: string; username: string; avatar?: string }
  to: string
  status: 'pending' | 'accepted' | 'rejected'
  createdAt: string
}

export const friendService = {
  getFriends: async () => {
    const response = await apiClient.get('/friends')
    return response.data
  },

  getRequests: async () => {
    const response = await apiClient.get('/friends/requests')
    return response.data
  },

  getRequestCount: async () => {
    const response = await apiClient.get('/friends/requests/count')
    return response.data
  },

  sendRequest: async (userId: string) => {
    const response = await apiClient.post('/friends/requests', { userId })
    return response.data
  },

  acceptRequest: async (requestId: string) => {
    const response = await apiClient.put(`/friends/requests/${requestId}/accept`)
    return response.data
  },

  rejectRequest: async (requestId: string) => {
    const response = await apiClient.put(`/friends/requests/${requestId}/reject`)
    return response.data
  },

  removeFriend: async (friendId: string) => {
    const response = await apiClient.delete(`/friends/${friendId}`)
    return response.data
  },

  searchUsers: async (query: string) => {
    const response = await apiClient.get('/friends/search', { params: { query } })
    return response.data
  },
}

export interface AnalyticsData {
  overall: { totalItems: number; totalQuantity: number; totalValue: number; avgValue: number }
  byRarity: Array<{ _id: string; count: number; totalValue: number }>
  byType: Array<{ _id: string; count: number; totalValue: number }>
}

export const analyticsService = {
  // 平台用户数据分析（管理员）
  getPlatformUsers: async () => {
    const response = await apiClient.get('/analytics/platform-users')
    return response.data
  },

  // 平台全业务数据总览（管理员）
  getPlatformOverview: async () => {
    const response = await apiClient.get('/analytics/platform-overview')
    return response.data
  },

  getInventory: async (): Promise<{ success: boolean; data: AnalyticsData }> => {
    const response = await apiClient.get('/analytics/inventory')
    return response.data
  },

  getValueTrend: async (period?: string) => {
    const response = await apiClient.get('/analytics/value-trend', { params: { period } })
    return response.data
  },

  getSpending: async () => {
    const response = await apiClient.get('/analytics/spending')
    return response.data
  },

  getTrades: async () => {
    const response = await apiClient.get('/analytics/trades')
    return response.data
  },
}

export interface Notification {
  _id: string
  recipient: string
  type: 'welcome' | 'friend_request' | 'friend_accepted' | 'system' | 'trade' | 'order_created' | 'order_cancelled' | 'order_confirmed' | 'order_completed' | 'group_invite' | 'team_invite' | 'inventory_view_request' | 'inventory_view_accepted' | 'inventory_view_rejected' | 'level_up' | 'check_in' | 'task_reward' | 'points_change' | 'bounty_reward' | 'trade_review_received' | 'product_release_reminder' | 'shop_sign_request' | 'shop_sign_accepted' | 'shop_sign_rejected' | 'shop_sign_terminate_request' | 'shop_sign_terminate_cancelled' | 'shop_sign_terminate_effective' | 'shop_sign_renew_request' | 'shop_sign_renew_accepted' | 'shop_sign_renew_rejected'
  title: string
  content: string
  isRead: boolean
  data: Record<string, any>
  createdAt: string
  updatedAt: string
}

export const notificationService = {
  getNotifications: async (params?: { page?: number; limit?: number }) => {
    const response = await apiClient.get('/notifications', { params })
    return response.data
  },

  getUnreadCount: async () => {
    const response = await apiClient.get('/notifications/unread-count')
    return response.data
  },

  create: async (data: { type: string; title: string; content: string; recipientEmail?: string; relatedId?: string }) => {
    const response = await apiClient.post('/notifications', data)
    return response.data
  },

  markAsRead: async (notificationId: string) => {
    const response = await apiClient.put(`/notifications/${notificationId}/read`)
    return response.data
  },

  markAllAsRead: async () => {
    const response = await apiClient.put('/notifications/read-all')
    return response.data
  },

  deleteNotification: async (notificationId: string) => {
    const response = await apiClient.delete(`/notifications/${notificationId}`)
    return response.data
  },
}

export interface Announcement {
  _id: string
  title: string
  content: string
  type: 'update' | 'announcement' | 'important' | 'event'
  priority: 'low' | 'normal' | 'high' | 'urgent'
  isPinned: boolean
  isActive: boolean
  createdBy: string | { _id: string; username: string; avatar?: string }
  tags?: string[]
  views?: number
  expiresAt?: string
  createdAt: string
  updatedAt: string
}

export const announcementService = {
  getAnnouncements: async (params?: { page?: number; limit?: number; type?: string; isActive?: string }) => {
    const response = await apiClient.get('/announcements', { params })
    return response.data
  },

  getAnnouncement: async (id: string) => {
    const response = await apiClient.get(`/announcements/${id}`)
    return response.data
  },

  createAnnouncement: async (data: {
    title: string
    content: string
    type?: string
    priority?: string
    isPinned?: boolean
    tags?: string[]
    expiresAt?: string
  }) => {
    const response = await apiClient.post('/announcements', data)
    return response.data
  },

  updateAnnouncement: async (id: string, data: {
    title?: string
    content?: string
    type?: string
    priority?: string
    isPinned?: boolean
    isActive?: boolean
    tags?: string[]
    expiresAt?: string
  }) => {
    const response = await apiClient.put(`/announcements/${id}`, data)
    return response.data
  },

  deleteAnnouncement: async (id: string) => {
    const response = await apiClient.delete(`/announcements/${id}`)
    return response.data
  },
}

export const favoriteService = {
  getFavorites: async () => {
    const response = await apiClient.get('/favorites')
    return response.data
  },

  addFavorite: async (listingId: string) => {
    const response = await apiClient.post(`/favorites/${listingId}`)
    return response.data
  },

  removeFavorite: async (listingId: string) => {
    const response = await apiClient.delete(`/favorites/${listingId}`)
    return response.data
  },

  checkFavorite: async (listingId: string) => {
    const response = await apiClient.get(`/favorites/check/${listingId}`)
    return response.data
  },
}

// ===== 产品发售日历 =====
export interface ProductRelease {
  _id: string
  name: string
  releaseDate: string
  type: 'booster' | 'box' | 'starter' | 'collab' | 'promo' | 'other'
  series?: string
  imageUrl?: string
  description?: string
  purchaseUrl?: string
  tags?: string[]
  status: 'planned' | 'released' | 'cancelled'
  createdBy?: string | { _id: string; username: string }
  isFollowed?: boolean
  createdAt: string
  updatedAt: string
}

export const productReleaseService = {
  getReleases: async (params?: { month?: string; type?: string; status?: string }) => {
    const response = await apiClient.get('/product-releases', { params })
    return response.data
  },

  getRelease: async (id: string) => {
    const response = await apiClient.get(`/product-releases/${id}`)
    return response.data
  },

  getMyFollows: async () => {
    const response = await apiClient.get('/product-releases/my-follows')
    return response.data
  },

  createRelease: async (data: {
    name: string
    releaseDate: string
    type?: string
    series?: string
    imageUrl?: string
    description?: string
    purchaseUrl?: string
    tags?: string[]
    status?: string
  }) => {
    const response = await apiClient.post('/product-releases', data)
    return response.data
  },

  updateRelease: async (id: string, data: Partial<{
    name: string
    releaseDate: string
    type: string
    series: string
    imageUrl: string
    description: string
    purchaseUrl: string
    tags: string[]
    status: string
  }>) => {
    const response = await apiClient.put(`/product-releases/${id}`, data)
    return response.data
  },

  deleteRelease: async (id: string) => {
    const response = await apiClient.delete(`/product-releases/${id}`)
    return response.data
  },

  follow: async (id: string) => {
    const response = await apiClient.post(`/product-releases/${id}/follow`)
    return response.data
  },

  unfollow: async (id: string) => {
    const response = await apiClient.delete(`/product-releases/${id}/follow`)
    return response.data
  },
}

// ===== 新品预定接龙 =====
export interface PreorderTier {
  label: string
  deadline: string
  capacity: number
  minLevel: number
  rewardPoints: number
  rewardCoins: number
  costPoints?: number
  costCoins?: number
  maxPerUser?: number
  note?: string
  usedCount?: number
  remaining?: number | null
}

export interface PreorderSpecialRules {
  maxTotalPerUser: number
  allowCancel: boolean
}

export interface PreorderEntry {
  _id: string
  campaign: string | { _id: string; title: string; productName: string; type?: 'normal' | 'special'; specialRules?: PreorderSpecialRules; imageUrl?: string; releaseDate?: string; status?: string; createdBy?: string }
  user: string | { _id: string; username: string; avatar?: string; level?: number }
  tierIndex: number
  serialNo: number
  quantity?: number
  rewardSnapshot?: {
    points: number
    coins: number
    minLevel: number
    tierLabel: string
    deadline?: string
  }
  costSnapshot?: { points: number; coins: number }
  paid?: { points: number; coins: number }
  refunded?: { points: number; coins: number }
  status: 'pending' | 'fulfilled' | 'rejected' | 'cancelled'
  granted?: { points: number; coins: number }
  fulfilledAt?: string
  rejectReason?: string
  createdAt: string
  updatedAt: string
}

export interface PreorderCampaign {
  _id: string
  title: string
  productName: string
  type?: 'normal' | 'special'
  specialRules?: PreorderSpecialRules
  gameType?: string
  description?: string
  imageUrl?: string
  releaseDate?: string | null
  linkedRelease?: string | null
  status: 'draft' | 'active' | 'closed' | 'cancelled'
  tiers: PreorderTier[]
  activeTier?: (PreorderTier & { index: number }) | null
  myEntries?: PreorderEntry[]
  stats?: { totalJoined: number; totalPeople?: number }
  myEntry?: PreorderEntry | null
  entries?: PreorderEntry[]
  serialCounter?: number
  createdBy?: string | { _id: string; username: string; avatar?: string }
  createdAt: string
  updatedAt: string
}

export const preorderService = {
  getCampaigns: async (params?: { status?: string; keyword?: string; mine?: string; type?: string }) => {
    const response = await apiClient.get('/preorders', { params })
    return response.data as { success: boolean; count: number; data: PreorderCampaign[] }
  },

  getCampaign: async (id: string) => {
    const response = await apiClient.get(`/preorders/${id}`)
    return response.data as { success: boolean; data: PreorderCampaign }
  },

  getEntries: async (id: string) => {
    const response = await apiClient.get(`/preorders/${id}/entries`)
    return response.data as { success: boolean; count: number; data: PreorderEntry[] }
  },

  getMyPending: async () => {
    const response = await apiClient.get('/preorders/my-pending')
    return response.data as { success: boolean; count: number; data: PreorderEntry[] }
  },

  getPendingEntries: async () => {
    const response = await apiClient.get('/preorders/pending-entries')
    return response.data as { success: boolean; count: number; data: PreorderEntry[] }
  },

  createCampaign: async (data: {
    title: string
    productName: string
    type?: 'normal' | 'special'
    specialRules?: PreorderSpecialRules
    gameType?: string
    description?: string
    imageUrl?: string
    releaseDate?: string | null
    linkedRelease?: string | null
    status?: string
    tiers: PreorderTier[]
  }) => {
    const response = await apiClient.post('/preorders', data)
    return response.data as { success: boolean; message: string; data: PreorderCampaign }
  },

  updateCampaign: async (id: string, data: Partial<{
    title: string
    productName: string
    type: 'normal' | 'special'
    specialRules: PreorderSpecialRules
    gameType: string
    description: string
    imageUrl: string
    releaseDate: string | null
    status: string
    tiers: PreorderTier[]
  }>) => {
    const response = await apiClient.put(`/preorders/${id}`, data)
    return response.data as { success: boolean; message: string; data: PreorderCampaign }
  },

  deleteCampaign: async (id: string) => {
    const response = await apiClient.delete(`/preorders/${id}`)
    return response.data as { success: boolean; message: string }
  },

  join: async (id: string, quantity = 1, tierIndex?: number) => {
    const response = await apiClient.post(`/preorders/${id}/join`, { quantity, ...(tierIndex !== undefined ? { tierIndex } : {}) })
    return response.data as { success: boolean; message: string; data: PreorderEntry }
  },

  changeQuantity: async (id: string, quantity: number, entryId?: string) => {
    const response = await apiClient.post(`/preorders/${id}/quantity`, { quantity, ...(entryId ? { entryId } : {}) })
    return response.data as { success: boolean; message: string; data: PreorderEntry }
  },

  leave: async (id: string, entryId?: string) => {
    const response = await apiClient.post(`/preorders/${id}/leave`, entryId ? { entryId } : {})
    return response.data as { success: boolean; message: string }
  },

  fulfill: async (entryId: string, data: {
    action: 'approve' | 'reject'
    points?: number
    coins?: number
    reason?: string
  }) => {
    const response = await apiClient.post(`/preorders/entries/${entryId}/fulfill`, data)
    return response.data as { success: boolean; message: string; data: PreorderEntry }
  },
}

export interface OrderItem {
  shopInventoryItem: string | {
    _id: string
    template?: {
      _id: string
      itemName: string
      rarity?: string
      itemType?: string
      gameType?: string[]
      images?: string[]
      runeCardInfo?: {
        version?: string
        cardNumber?: string
      }
    }
  }
  quantity: number
  price: number
  itemName: string
  itemSnapshot?: {
    rarity?: string
    itemType?: string
    gameType?: string[]
    images?: string[]
    runeCardInfo?: {
      version?: string
      cardNumber?: string
    }
  }
}

export interface Order {
  _id: string
  orderNumber: string
  user: string | { _id: string; username: string; email?: string }
  shop: string | { _id: string; name: string; logo?: string }
  items: OrderItem[]
  totalAmount: number
  status: 'pending' | 'confirmed' | 'completed' | 'cancelled'
  notes?: string
  groupChat?: string
  cancelReason?: string
  confirmedBy?: string
  confirmedAt?: string
  completedBy?: string
  completedAt?: string
  cancelledBy?: string
  cancelledAt?: string
  createdAt: string
  updatedAt: string
}

export const orderService = {
  createOrder: async (shopId: string, data: {
    items: Array<{ shopInventoryItemId: string; quantity: number }>
    notes?: string
  }) => {
    const response = await apiClient.post(`/shops/${shopId}/orders`, data)
    return response.data
  },

  getMyOrders: async (params?: { status?: string; page?: number; limit?: number }) => {
    const response = await apiClient.get('/orders', { params })
    return response.data
  },

  getOrderById: async (orderId: string) => {
    const response = await apiClient.get(`/orders/${orderId}`)
    return response.data
  },

  cancelOrder: async (orderId: string, reason?: string) => {
    const response = await apiClient.put(`/orders/${orderId}/cancel`, { reason })
    return response.data
  },

  confirmOrder: async (shopId: string, orderId: string) => {
    const response = await apiClient.put(`/shops/${shopId}/orders/${orderId}/confirm`)
    return response.data
  },

  completeOrder: async (shopId: string, orderId: string) => {
    const response = await apiClient.put(`/shops/${shopId}/orders/${orderId}/complete`)
    return response.data
  },

  getShopOrders: async (shopId: string, params?: { status?: string; page?: number; limit?: number }) => {
    const response = await apiClient.get(`/shops/${shopId}/orders/shop/list`, { params })
    return response.data
  },
}

export interface ShopConversation {
  _id: string
  shop: {
    _id: string
    name: string
    logo?: string
    employees?: Array<{ user: { _id: string; username: string }; role: string }>
  }
  customer: {
    _id: string
    username: string
    avatar?: string
  }
  lastMessage?: {
    content: string
    sender: { _id: string; username: string }
    createdAt: string
  }
  unreadCount: number
  createdAt: string
  updatedAt: string
  isShopConversation: boolean
}

export interface ShopMessage {
  _id: string
  conversation: string
  sender: { _id: string; username: string; avatar?: string }
  content: string
  isRead: string[]
  createdAt: string
}

export const shopMessageService = {
  getConversations: async () => {
    const response = await apiClient.get('/shop-messages/conversations')
    return response.data
  },

  getConversationMessages: async (conversationId: string) => {
    const response = await apiClient.get(`/shop-messages/conversations/${conversationId}`)
    return response.data
  },

  sendMessage: async (conversationId: string, content: string) => {
    const response = await apiClient.post(`/shop-messages/conversations/${conversationId}`, { content })
    return response.data
  },

  contactShop: async (shopId: string, initialMessage?: string) => {
    const response = await apiClient.post(`/shop-messages/contact/${shopId}`, { initialMessage })
    return response.data
  },

  getUnreadCount: async () => {
    const response = await apiClient.get('/shop-messages/unread-count')
    return response.data
  },
}

// 群聊相关接口
export interface GroupChat {
  _id: string
  name: string
  description?: string
  icon?: string
  creator: { _id: string; username: string; avatar?: string }
  members: Array<{
    user: { _id: string; username: string; avatar?: string }
    role: 'owner' | 'admin' | 'member'
    joinedAt: string
    muted: boolean
  }>
  lastMessage?: {
    content: string
    sender: { _id: string; username: string }
    createdAt: string
  }
  type: 'system' | 'team' | 'custom'
  level: number
  isPublic: boolean
  maxMembers: number
  createdAt: string
  updatedAt: string
  unreadCount?: number
  team?: { _id: string; name: string; logo?: string }
}

export interface GroupLevelConfig {
  name: string
  maxMembers: number
  icon: string
  description: string
}

export interface GroupMessage {
  _id: string
  seq?: number
  sender: { _id: string; username: string; avatar?: string }
  content: string
  readBy: string[]
  type?: 'text' | 'image' | 'system'
  recognizedCards?: Array<{
    itemNo: string
    itemName: string
    imageUrl: string
    score: number
    gameType: string[]
  }>
  createdAt: string
}

export const groupChatService = {
  // 获取用户的群聊列表
  getMyGroups: async (params?: { page?: number; limit?: number }) => {
    // 默认取满 100 条，避免群聊较多时战队群被第一页 20 条截断
    const response = await apiClient.get('/group-chats', { params: { limit: 100, ...params } })
    return response.data
  },

  // 获取所有群聊（管理员）
  getAllGroups: async (params?: { page?: number; limit?: number }) => {
    const response = await apiClient.get('/group-chats/all', { params })
    return response.data
  },

  // 获取群聊详情
  getGroup: async (groupId: string) => {
    const response = await apiClient.get(`/group-chats/${groupId}`)
    return response.data
  },

  // 创建群聊（管理员）
  createGroup: async (data: {
    name: string
    description?: string
    icon?: string
    type?: string
    isPublic?: boolean
    maxMembers?: number
    memberIds?: string[]
  }) => {
    const response = await apiClient.post('/group-chats', data)
    return response.data
  },

  // 更新群聊信息
  updateGroup: async (
    groupId: string,
    data: {
      name?: string
      description?: string
      icon?: string
      isPublic?: boolean
      maxMembers?: number
      settings?: any
    }
  ) => {
    const response = await apiClient.put(`/group-chats/${groupId}`, data)
    return response.data
  },

  // 删除群聊
  deleteGroup: async (groupId: string) => {
    const response = await apiClient.delete(`/group-chats/${groupId}`)
    return response.data
  },

  // 删除所有群聊（仅超级管理员）
  deleteAllGroups: async () => {
    const response = await apiClient.delete('/group-chats/all')
    return response.data
  },

  // 添加成员
  addMembers: async (groupId: string, userIds: string[]) => {
    const response = await apiClient.post(`/group-chats/${groupId}/members`, { userIds })
    return response.data
  },

  // 更新成员权限
  updateMember: async (
    groupId: string,
    userId: string,
    data: { role?: string; muted?: boolean }
  ) => {
    const response = await apiClient.put(`/group-chats/${groupId}/members/${userId}`, data)
    return response.data
  },

  // 移除成员
  removeMember: async (groupId: string, userId: string) => {
    const response = await apiClient.delete(`/group-chats/${groupId}/members/${userId}`)
    return response.data
  },

  // 发送消息
  sendMessage: async (groupId: string, content: string) => {
    const response = await apiClient.post(`/group-chats/${groupId}/messages`, { content })
    return response.data
  },

  // 发送图片（multipart/form-data，后端字段名为 image）
  // 必须显式覆盖全局的 application/json 默认头，否则 axios 会把 FormData 当 JSON 处理，后端收不到文件
  sendImage: async (groupId: string, file: File) => {
    const formData = new FormData()
    formData.append('image', file)
    const response = await apiClient.post(`/group-chats/${groupId}/images`, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    })
    return response.data
  },

  // 获取消息
  getMessages: async (groupId: string, params?: { page?: number; limit?: number }) => {
    const response = await apiClient.get(`/group-chats/${groupId}/messages`, { params })
    return response.data
  },

  // 获取群聊等级配置
  getLevelConfig: async () => {
    const response = await apiClient.get('/group-chats/level-config')
    return response.data
  },

  // 标记单个群聊消息为已读
  markAsRead: async (groupId: string) => {
    const response = await apiClient.put(`/group-chats/${groupId}/read`)
    return response.data
  },

  // 标记所有群聊消息为已读
  markAllAsRead: async () => {
    const response = await apiClient.put('/group-chats/read-all')
    return response.data
  },
}

export interface Task {
  _id: string
  name: string
  description?: string
  type: 'daily' | 'weekly' | 'achievement' | 'one-time'
  category: 'inventory' | 'trade' | 'deck' | 'shop' | 'social' | 'other'
  target: {
    action: string
    value: number
    inventoryItemId?: string
    cardType?: string
    gameType?: string
  }
  rewards: {
    exp: number
    points: number
    coins: number
  }
  isActive: boolean
  sortOrder: number
  createdAt: string
  updatedAt: string
  userProgress?: UserTaskProgress
}

export interface UserTaskProgress {
  _id: string
  userId: string
  taskId: string
  progress: number
  status: 'not-started' | 'in-progress' | 'completed' | 'claimed'
  completedAt?: string
  claimedAt?: string
  periodStart: string
  periodEnd?: string
}

export const taskService = {
  // 获取所有任务
  getTasks: async () => {
    const response = await apiClient.get('/tasks')
    return response.data
  },

  // 获取我的任务进度
  getMyTasks: async () => {
    const response = await apiClient.get('/tasks/my')
    return response.data
  },

  // 领取任务奖励
  claimReward: async (taskId: string) => {
    const response = await apiClient.post(`/tasks/${taskId}/claim`)
    return response.data
  },

  // 更新任务进度
  updateProgress: async (action: string, data?: any) => {
    const response = await apiClient.post(`/tasks/progress/${action}`, data)
    return response.data
  },

  // 初始化默认任务（管理员）
  initDefaultTasks: async () => {
    const response = await apiClient.post('/tasks/init-default')
    return response.data
  },

  // ==================== 管理员接口 ====================
  // 获取所有任务（管理员）
  getAllTasksAdmin: async () => {
    const response = await apiClient.get('/tasks/admin/all')
    return response.data
  },

  // 创建新任务
  createTask: async (data: Partial<Task>) => {
    const response = await apiClient.post('/tasks/admin', data)
    return response.data
  },

  // 更新任务
  updateTask: async (id: string, data: Partial<Task>) => {
    const response = await apiClient.put(`/tasks/admin/${id}`, data)
    return response.data
  },

  // 删除任务
  deleteTask: async (id: string) => {
    const response = await apiClient.delete(`/tasks/admin/${id}`)
    return response.data
  },
}

// ==================== 悬赏令 ====================
export interface Bounty {
  _id: string
  type?: 'task' | 'buyout' | 'batch' | 'consign'
  buyout?: { cardName?: string; cardNo?: string; gameType?: string; condition?: string; quantity?: number; note?: string; image?: string }
  consign?: { itemName?: string; itemType?: string; quantity?: number; note?: string; image?: string; rewardPerPerson?: number }
  items?: Array<{
    cardName?: string; cardNo?: string; gameType?: string; condition?: string; note?: string; image?: string
    quantity: number; unitReward: number
  }>
  shareStats?: Array<{
    index: number; quantity: number; unitReward: number; taken: number; completed: number; remaining: number
    cardName?: string; cardNo?: string; gameType?: string; condition?: string; image?: string
  }>
  escrow?: { currency: 'points' | 'coins'; amount: number; deductedAt?: string; refundedAmount?: number; refundedAt?: string }
  title: string
  description?: string
  category: 'inventory' | 'trade' | 'deck' | 'social' | 'achievement' | 'other'
  difficulty: 'easy' | 'medium' | 'hard' | 'expert'
  eligibility: {
    minLevel: number
    maxLevel: number
    requiredRoles?: string[]
    requiredTeams?: string[]
    allowedUsers?: string[]
    excludeUsers?: string[]
    maxParticipants: number
    onePerUser: boolean
  }
  target: {
    action: string
    value: number
    inventoryItemId?: string
    cardType?: string
    gameType?: string
  }
  rewards: {
    exp: number
    points: number
    coins: number
    customRewards?: Array<{ type: string; itemId?: string; name?: string; description?: string; quantity?: number }>
  }
  timeLimit?: number
  isFeatured: boolean
  isActive: boolean
  sortOrder: number
  totalParticipants: number
  totalCompleted: number
  createdBy?: any
  userProgress?: {
    status: string
    progress: number
    [key: string]: any
  } | null
  userShares?: Array<{
    _id: string
    itemIndex?: number
    shareReward?: number
    status: string
    note?: string
    [key: string]: any
  }>
  eligible?: boolean
  eligibilityReason?: string
  createdAt: string
  updatedAt: string
}

export const bountyService = {
  // 获取所有可用悬赏令（含我的进度与资格）
  getBounties: async () => {
    const response = await apiClient.get('/bounties')
    return response.data
  },

  // 获取我的悬赏令
  getMyBounties: async () => {
    const response = await apiClient.get('/bounties/my')
    return response.data
  },

  // 接取悬赏令（批量买取需传 itemIndex 指定条目）
  acceptBounty: async (bountyId: string, itemIndex?: number) => {
    const response = await apiClient.post(`/bounties/${bountyId}/accept`, itemIndex === undefined ? undefined : { itemIndex })
    return response.data
  },

  // 更新悬赏令进度
  updateProgress: async (action: string, data?: any) => {
    const response = await apiClient.post(`/bounties/progress/${action}`, data)
    return response.data
  },

  // 领取悬赏令奖励
  claimReward: async (bountyId: string) => {
    const response = await apiClient.post(`/bounties/${bountyId}/claim`)
    return response.data
  },

  // ===== 买取型悬赏 =====
  publishBatchBounty: async (data: any) => {
    const response = await apiClient.post('/bounties/batch', data)
    return response.data
  },
  publishBounty: async (data: any) => {
    const response = await apiClient.post('/bounties', data)
    return response.data
  },
  // 发布代售任务（仅超级管理员）
  publishConsignBounty: async (data: any) => {
    const response = await apiClient.post('/bounties/consign', data)
    return response.data
  },
  getPublishedBounties: async () => {
    const response = await apiClient.get('/bounties/published')
    return response.data
  },
  getSubmissions: async (bountyId: string) => {
    const response = await apiClient.get(`/bounties/submissions/${bountyId}`)
    return response.data
  },
  submitProof: async (bountyId: string, data: { note?: string; proofImages?: string[]; submissionId?: string }) => {
    const response = await apiClient.post(`/bounties/${bountyId}/submit`, data)
    return response.data
  },
  confirmBounty: async (bountyId: string, data: { submissionId: string; reviewNote?: string }) => {
    const response = await apiClient.post(`/bounties/${bountyId}/confirm`, data)
    return response.data
  },
  rejectBounty: async (bountyId: string, data: { submissionId: string; reviewNote?: string }) => {
    const response = await apiClient.post(`/bounties/${bountyId}/reject`, data)
    return response.data
  },
  cancelBounty: async (bountyId: string) => {
    const response = await apiClient.post(`/bounties/${bountyId}/cancel`)
    return response.data
  },

  // ==================== 管理员接口 ====================
  getAllBountiesAdmin: async () => {
    const response = await apiClient.get('/bounties/admin/all')
    return response.data
  },

  getBountyAdmin: async (id: string) => {
    const response = await apiClient.get(`/bounties/admin/${id}`)
    return response.data
  },

  createBounty: async (data: Partial<Bounty>) => {
    const response = await apiClient.post('/bounties/admin', data)
    return response.data
  },

  updateBounty: async (id: string, data: Partial<Bounty>) => {
    const response = await apiClient.put(`/bounties/admin/${id}`, data)
    return response.data
  },

  deleteBounty: async (id: string) => {
    const response = await apiClient.delete(`/bounties/admin/${id}`)
    return response.data
  },
}

// ==================== 平台商店 ====================
export interface PlatformStoreItem {
  _id: string
  itemName: string
  description?: string
  itemType: 'inventory_item' | 'points' | 'exp' | 'badge' | 'title' | 'physical_item' | 'digital_item' | 'coupon' | 'membership' | 'invite_code' | 'other'
  currencyType: 'points' | 'coins'
  price: number
  inventoryItem?: any
  stock: number
  itemQuantity: number
  redeemedCount: number
  limitPerUser: number
  allowedFor?: 'personal' | 'team' | 'both'
  isPhysical?: boolean
  validFrom?: string
  validUntil?: string
  isActive: boolean
  sortOrder: number
  image?: string
  tags?: string[]
  createdBy?: any
  createdAt: string
  updatedAt: string
}

export interface PlatformStoreRedemption {
  _id: string
  userId: string
  storeItem: PlatformStoreItem
  itemName: string
  currencyType: 'points' | 'coins'
  price: number
  quantity: number
  status: 'pending' | 'completed' | 'failed' | 'refunded'
  userInventoryItem?: any
  notes?: string
  createdAt: string
}

export const platformStoreService = {
  // 获取所有有效的商店物品
  getStoreItems: async () => {
    const response = await apiClient.get('/platform-store')
    return response.data
  },

  // 获取单个商店物品详情
  getStoreItemById: async (id: string) => {
    const response = await apiClient.get(`/platform-store/${id}`)
    return response.data
  },

  // 兑换商店物品
  redeemStoreItem: async (id: string, quantity: number = 1) => {
    const response = await apiClient.post(`/platform-store/${id}/redeem`, { quantity })
    return response.data
  },

  // 战队兑换商店物品
  teamRedeemStoreItem: async (teamId: string, id: string, quantity: number = 1) => {
    const response = await apiClient.post(`/platform-store/${id}/team-redeem`, { teamId, quantity })
    return response.data
  },

  // 获取用户的兑换记录
  getMyRedemptions: async () => {
    const response = await apiClient.get('/platform-store/redemptions/my')
    return response.data
  },

  // 获取战队的兑换记录
  getTeamRedemptions: async (teamId: string) => {
    const response = await apiClient.get(`/platform-store/redemptions/team/${teamId}`)
    return response.data
  },

  // ==================== 管理员接口 ====================
  // 获取所有商店物品（管理员）
  getAllStoreItemsAdmin: async () => {
    const response = await apiClient.get('/platform-store/admin/all')
    return response.data
  },

  // 创建商店物品
  createStoreItem: async (data: Partial<PlatformStoreItem>) => {
    const response = await apiClient.post('/platform-store', data)
    return response.data
  },

  // 更新商店物品
  updateStoreItem: async (id: string, data: Partial<PlatformStoreItem>) => {
    const response = await apiClient.put(`/platform-store/${id}`, data)
    return response.data
  },

  // 删除商店物品
  deleteStoreItem: async (id: string) => {
    const response = await apiClient.delete(`/platform-store/${id}`)
    return response.data
  },

  // 获取邀请码列表与统计（管理员）
  getAdminInviteCodes: async (params?: { status?: string; search?: string }) => {
    const response = await apiClient.get('/platform-store/admin/invite-codes', { params })
    return response.data
  },

  // 撤销未使用的邀请码（管理员）
  revokeInviteCode: async (id: string) => {
    const response = await apiClient.post(`/platform-store/admin/invite-codes/${id}/revoke`)
    return response.data
  },
}

// ==================== 抽卡系统 ====================
export const gachaService = {
  // 消耗金币
  spendCoins: async (amount: number) => {
    const response = await apiClient.post('/gacha/spend', { amount })
    return response.data
  },
  
  // 增加金币
  addCoins: async (amount: number) => {
    const response = await apiClient.post('/gacha/add', { amount })
    return response.data
  },
  
  // 获取礼物状态
  getGiftStatus: async () => {
    const response = await apiClient.get('/gacha/gift/status')
    return response.data
  },
  
  // 领取礼物
  claimGift: async () => {
    const response = await apiClient.post('/gacha/gift/claim')
    return response.data
  },

  // 将抽卡结果领取到电子卡册（按卡牌模板去重）
  claimInventory: async (cardIds: string[]) => {
    const response = await apiClient.post('/gacha-user/claim-inventory', { cardIds })
    return response.data
  },
}

// ==================== 抽卡概率管理 ====================
export interface RarityProbability {
  rarityId: string
  rarityName: string
  probability: number
  color: string
  bgColor: string
  borderColor: string
  glowColor: string
}

export interface GachaProbabilityConfig {
  _id?: string
  name: string
  description?: string
  isActive?: boolean
  rarities: RarityProbability[]
  createdBy?: string
  createdAt?: string
  updatedAt?: string
}

export const gachaProbabilityService = {
  // 获取当前激活的概率配置
  getActiveConfig: async () => {
    const response = await apiClient.get('/gacha-probability')
    return response.data
  },
  
  // 获取所有配置列表（管理员）
  getAllConfigs: async () => {
    const response = await apiClient.get('/gacha-probability/admin/all')
    return response.data
  },
  
  // 获取单个配置（管理员）
  getConfig: async (id: string) => {
    const response = await apiClient.get(`/gacha-probability/admin/${id}`)
    return response.data
  },
  
  // 创建新配置（管理员）
  createConfig: async (data: Partial<GachaProbabilityConfig>) => {
    const response = await apiClient.post('/gacha-probability', data)
    return response.data
  },
  
  // 更新配置（管理员）
  updateConfig: async (id: string, data: Partial<GachaProbabilityConfig>) => {
    const response = await apiClient.put(`/gacha-probability/${id}`, data)
    return response.data
  },
  
  // 删除配置（管理员）
  deleteConfig: async (id: string) => {
    const response = await apiClient.delete(`/gacha-probability/${id}`)
    return response.data
  },
  
  // 激活配置（管理员）
  activateConfig: async (id: string) => {
    const response = await apiClient.post(`/gacha-probability/${id}/activate`)
    return response.data
  },
}

// ==================== 卡片类型管理 ====================

export interface CardType {
  _id: string
  name: string
  gameType: string
  cardProperty?: string
  description?: string
  createdAt: string
  updatedAt: string
}

export const cardTypeService = {
  getAll: async (params?: { search?: string; gameType?: string; cardProperty?: string }) => {
    const response = await apiClient.get('/card-types', { params })
    return response.data
  },
  
  getById: async (id: string) => {
    const response = await apiClient.get(`/card-types/${id}`)
    return response.data
  },
  
  create: async (data: { name: string; gameType: string; cardProperty?: string; description?: string }) => {
    const response = await apiClient.post('/card-types', data)
    return response.data
  },
  
  update: async (id: string, data: { name?: string; gameType?: string; cardProperty?: string; description?: string }) => {
    const response = await apiClient.put(`/card-types/${id}`, data)
    return response.data
  },
  
  delete: async (id: string) => {
    const response = await apiClient.delete(`/card-types/${id}`)
    return response.data
  },

  /** 下载 Excel 导入模板 */
  downloadTemplate: async () => {
    const response = await apiClient.get('/card-types/template', { responseType: 'blob' })
    return response.data as Blob
  },

  /** 导出当前卡牌类型（可按游戏筛选） */
  exportExcel: async (gameType?: string) => {
    const response = await apiClient.get('/card-types/export', {
      params: gameType ? { gameType } : undefined,
      responseType: 'blob'
    })
    return response.data as Blob
  },

  /** 导入 Excel（仅超级管理员） */
  importExcel: async (file: File) => {
    const formData = new FormData()
    formData.append('file', file)
    const response = await apiClient.post('/card-types/import', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    })
    return response.data as {
      success: boolean
      message: string
      data: {
        created: number
        updated: number
        unchanged: number
        failed: number
        errors: { row: number; error: string }[]
      }
    }
  },

  /** 同步系统现有卡牌类型到管理端（仅超级管理员） */
  syncSystemTypes: async () => {
    const response = await apiClient.post('/card-types/sync')
    return response.data as {
      success: boolean
      message: string
      data: { created: number; unchanged: number; total: number }
    }
  },
}

// ==================== 抽卡用户数据 ====================

// 单次抽卡结果
export interface SingleDrawResult {
  rarityId: string
  rarityName: string
  cardName?: string
  cardId?: string
  isPity?: boolean
}

// 模拟抽卡记录
export interface GachaSimulationRecord {
  _id: string
  userId: string
  configId: string
  configName: string
  drawCount: number
  results: Array<{
    rarityId: string
    rarityName: string
    count: number
    percentage: number
    expectedPercentage: number
    difference: number
  }>
  detailedResults?: SingleDrawResult[]
  note?: string
  tags?: string[]
  pityCount?: number
  isRealGacha: boolean
  createdAt: string
  updatedAt: string
}

// 收集物品
export interface CollectedItem {
  itemType: 'card' | 'badge' | 'title' | 'other'
  itemId: string
  itemName: string
  rarity?: string
  count: number
  firstObtainedAt: string
  lastObtainedAt: string
  source: 'gacha' | 'store' | 'task' | 'trade' | 'gift' | 'other'
  sourceDetail?: string
  note?: string
}

// 收集分类
export interface CollectionCategory {
  categoryId?: string
  categoryName: string
  totalItems: number
  collectedItems: number
  completionPercentage: number
  items: CollectedItem[]
}

// 用户收集进度
export interface UserCollectionProgress {
  _id: string
  userId: string
  totalCollected: number
  totalUnique: number
  categories: CollectionCategory[]
  allItems: CollectedItem[]
  gachaStats: {
    totalDraws: number
    totalSpent: number
    rarityStats: Array<{ rarityId: string; rarityName: string; count: number }>
    recentDraws: Array<{ rarityId: string; rarityName: string; cardName: string; drawTime: string }>
  }
  achievements: Array<{ achievementId: string; name: string; description: string; unlockedAt: string }>
  customData?: any
  createdAt: string
  updatedAt: string
}

// 抽卡统计
export interface GachaUserStats {
  totalDraws: number
  totalSpent: number
  rarityStats: Array<{ rarityId: string; rarityName: string; count: number }>
  recentDraws: Array<{ rarityId: string; rarityName: string; cardName: string; drawTime: string }>
  totalCollected: number
  totalUnique: number
}

export const gachaUserService = {
  // ==================== 模拟抽卡记录相关 ====================
  
  // 保存模拟抽卡记录
  saveSimulation: async (data: {
    configId: string
    configName: string
    drawCount: number
    results: any[]
    detailedResults?: SingleDrawResult[]
    note?: string
    tags?: string[]
    isRealGacha?: boolean
  }) => {
    const response = await apiClient.post('/gacha-user/simulation', data)
    return response.data
  },
  
  // 获取模拟抽卡记录列表
  getSimulations: async (params?: {
    page?: number
    limit?: number
    configId?: string
  }) => {
    const response = await apiClient.get('/gacha-user/simulation', { params })
    return response.data
  },
  
  // 获取单条抽卡记录详情
  getSimulation: async (id: string) => {
    const response = await apiClient.get(`/gacha-user/simulation/${id}`)
    return response.data
  },
  
  // 删除抽卡记录
  deleteSimulation: async (id: string) => {
    const response = await apiClient.delete(`/gacha-user/simulation/${id}`)
    return response.data
  },
  
  // ==================== 用户收集进度相关 ====================
  
  // 获取用户收集进度
  getCollection: async () => {
    const response = await apiClient.get('/gacha-user/collection')
    return response.data
  },
  
  // 添加收集物品
  addCollectedItem: async (item: Partial<CollectedItem>) => {
    const response = await apiClient.post('/gacha-user/collection/item', item)
    return response.data
  },
  
  // 更新收集物品
  updateCollectedItem: async (itemId: string, data: Partial<CollectedItem>) => {
    const response = await apiClient.put(`/gacha-user/collection/item/${itemId}`, data)
    return response.data
  },
  
  // 删除收集物品
  deleteCollectedItem: async (itemId: string) => {
    const response = await apiClient.delete(`/gacha-user/collection/item/${itemId}`)
    return response.data
  },
  
  // ==================== 统计相关 ====================
  
  // 获取用户抽卡统计
  getStats: async () => {
    const response = await apiClient.get('/gacha-user/stats')
    return response.data
  },
}

// ==================== 库存查看申请 ====================
export interface InventoryViewRequest {
  _id: string
  requester: { _id: string; username: string; avatar?: string }
  owner: { _id: string; username: string; avatar?: string }
  status: 'pending' | 'accepted' | 'rejected' | 'expired'
  message?: string
  expiresAt: string
  createdAt: string
  updatedAt: string
}

export const inventoryViewRequestService = {
  // 获取我收到的申请
  getMyReceivedRequests: async () => {
    const response = await apiClient.get('/inventory-view-requests/me/received')
    return response.data
  },

  // 获取我发送的申请
  getMySentRequests: async () => {
    const response = await apiClient.get('/inventory-view-requests/me/sent')
    return response.data
  },

  // 发送申请
  sendRequest: async (userId: string, message?: string) => {
    const response = await apiClient.post('/inventory-view-requests', { userId, message })
    return response.data
  },

  // 接受申请
  acceptRequest: async (requestId: string) => {
    const response = await apiClient.put(`/inventory-view-requests/${requestId}/accept`)
    return response.data
  },

  // 拒绝申请
  rejectRequest: async (requestId: string) => {
    const response = await apiClient.put(`/inventory-view-requests/${requestId}/reject`)
    return response.data
  },

  // 删除申请
  deleteRequest: async (requestId: string) => {
    const response = await apiClient.delete(`/inventory-view-requests/${requestId}`)
    return response.data
  },

  // 检查是否可以查看某用户库存
  checkCanView: async (userId: string) => {
    const response = await apiClient.get(`/inventory-view-requests/me/can-view/${userId}`)
    return response.data
  },

  // 获取查看权限详情
  getPermission: async (userId: string) => {
    const response = await apiClient.get(`/inventory-view-requests/me/permission/${userId}`)
    return response.data
  },

  // 获取未处理申请数量
  getPendingCount: async () => {
    const response = await apiClient.get('/inventory-view-requests/me/received/count')
    return response.data
  },
}

// ==================== 查看他人库存 ====================
export const userInventoryService = {
  // 查看他人库存
  getUserInventory: async (userId: string, params?: any) => {
    const response = await apiClient.get(`/user-inventory/user/${userId}`, { params })
    return response.data
  },
}

// ==================== 玩家寄存转交 ====================
export interface ConsignmentItem {
  _id?: string
  source: 'manual' | 'inventory' | 'deck'
  inventoryItemId?: string
  deckId?: string
  deckCode?: string
  deckGame?: string
  deckType?: string
  deckProfession?: string
  deckTotalCards?: number
  name: string
  itemNo?: string
  rarity?: string
  itemType?: string
  gameType?: string[]
  images?: string[]
  description?: string
  quantity: number
  transferredQuantity: number
  // 凭码领取页返回的可领数量（quantity - transferredQuantity）
  remaining?: number
}

export interface ConsignmentTransfer {
  _id?: string
  recipient?: string | null
  recipientName?: string
  items: Array<{ itemId: string; name: string; quantity: number; source?: string }>
  note?: string
  contact?: string
  transferredBy: string
  transferredByName?: string
  transferredAt: string
}

export interface Consignment {
  _id: string
  consignmentNumber: string
  pickupCode?: string | null
  depositor: string
  depositorName?: string
  preferredRecipient?: string | null
  preferredRecipientName?: string
  items: ConsignmentItem[]
  status: 'pending' | 'partial' | 'completed' | 'cancelled' | 'expired'
  note?: string
  contact?: string
  deadlineDays?: number
  expiresAt?: string | null
  expiredAt?: string | null
  transfers: ConsignmentTransfer[]
  transportLinks?: AttachTransportLink[]
  createdAt: string
  updatedAt: string
  cancelledAt?: string | null
}

export const consignmentService = {
  // 创建寄存清单（玩家）
  create: async (data: {
    items: Array<{
      source: 'manual' | 'inventory' | 'deck'
      quantity: number
      name?: string
      inventoryItemId?: string
      deckId?: string
      itemNo?: string
      rarity?: string
      itemType?: string
      gameType?: string[]
      images?: string[]
      description?: string
    }>
    note?: string
    recipient?: string
    contact?: string
    deadlineDays?: number
  }) => {
    const response = await apiClient.post('/consignments', data)
    return response.data as { success: boolean; message: string; data: Consignment }
  },

  // 系统内用户候选（创建时指定接收人 / 转交时选择共用）
  getRecipients: async (q?: string) => {
    const response = await apiClient.get('/consignments/recipients', { params: q ? { q } : undefined })
    return response.data as {
      success: boolean
      data: Array<{ _id: string; username: string; avatar?: string }>
    }
  },

  // 查询清单列表（玩家看自己，管理员看全部）
  list: async (params?: { number?: string; status?: string; q?: string; page?: number; limit?: number }) => {
    const response = await apiClient.get('/consignments', { params })
    return response.data as {
      success: boolean
      data: Consignment[]
      total: number
      pagination: { page: number; limit: number; total: number }
    }
  },

  // 按编号精确查询
  getByNumber: async (number: string) => {
    const response = await apiClient.get(`/consignments/number/${encodeURIComponent(number)}`)
    return response.data as { success: boolean; data: Consignment }
  },

  // 管理员转交
  transfer: async (id: string, data: {
    items: Array<{ itemId: string; quantity: number }>
    recipient?: string
    recipientName?: string
    note?: string
    contact?: string
  }) => {
    const response = await apiClient.post(`/consignments/${id}/transfer`, data)
    return response.data as { success: boolean; message: string; data: Consignment }
  },

  // 凭寄存码查询可领取的清单（领取页用）
  getByCode: async (code: string) => {
    const response = await apiClient.get(`/consignments/code/${encodeURIComponent(code)}`)
    return response.data as {
      success: boolean
      data: Consignment & { items: Array<ConsignmentItem & { remaining: number }> }
      canClaim: boolean
      isOwner: boolean
      isAdmin: boolean
    }
  },

  // 凭寄存码自助领取（领取人=当前用户；管理员可指定 recipient 代领）
  pickup: async (data: {
    code: string
    items: Array<{ itemId: string; quantity: number }>
    recipient?: string
    contact?: string
    note?: string
  }) => {
    const response = await apiClient.post('/consignments/pickup', data)
    return response.data as { success: boolean; message: string; data: Consignment }
  },

  // 管理员手动触发过期清单处理
  runExpire: async () => {
    const response = await apiClient.post('/consignments/expire/run')
    return response.data as {
      success: boolean
      message: string
      data: { scanned: number; expired: number; returned: number }
    }
  },

  // 取消清单
  cancel: async (id: string) => {
    const response = await apiClient.post(`/consignments/${id}/cancel`)
    return response.data as { success: boolean; message: string; data: Consignment }
  },
}

export interface TournamentRegistration {
  _id: string
  tournament: string
  user: string | TournamentCandidate
  status: 'active' | 'cancelled'
  note: string
  registeredAt: string
  rewarded?: boolean
}

export interface TournamentMilestoneTier {
  minParticipants: number
  label: string
  description?: string
  points: number
  coins: number
  exp: number
  otherReward: string
}

export interface TournamentMilestoneStatus {
  participantCount: number
  tiers: Array<TournamentMilestoneTier & { unlocked: boolean; remaining: number }>
  unlockedLabels: string[]
  unlockedCount: number
  nextTier: (TournamentMilestoneTier & { remaining: number }) | null
  bonus: { points: number; coins: number; exp: number; otherReward: string }
}

export interface Tournament {
  _id: string
  title: string
  game: string
  description: string
  eventDate: string | null
  registrationDeadline: string | null
  capacity: number
  minLevel: number
  status: 'active' | 'closed'
  milestoneTiers?: TournamentMilestoneTier[]
  milestones?: TournamentMilestoneStatus
  createdBy?: string
  createdAt: string
  updatedAt: string
  stats?: { count: number; points: number; coins: number; exp: number; registrationCount?: number }
  registration?: {
    deadline: string | null
    capacity: number
    minLevel: number
    usedCount: number
    remaining: number | null
    open: boolean
    reason: string
  }
  myRegistration?: TournamentRegistration | null
}

export interface OfficialAccount {
  game: string
  officialId: string
  officialNickname: string
}

export interface TournamentCandidate {
  _id: string
  username: string
  email?: string
  avatar?: string
  level: number
  points: number
  coins: number
  officialAccounts?: OfficialAccount[]
  officialId?: string
  officialNickname?: string
}

export interface TournamentGrantItem {
  userId: string
  tierLabel?: string
  rank?: number | null
  points?: number
  coins?: number
  exp?: number
  otherReward?: string
  note?: string
}

export interface TournamentRewardRecord {
  _id: string
  tournament: string | Tournament
  user: string | TournamentCandidate
  batchId: string
  tierLabel: string
  rank: number | null
  points: number
  coins: number
  exp: number
  otherReward: string
  milestoneLabels?: string[]
  milestoneBonus?: { points: number; coins: number; exp: number; otherReward: string }
  note: string
  grantedAt: string
}

export const tournamentService = {
  getTournaments: async () => {
    const response = await apiClient.get('/tournaments')
    return response.data as { success: boolean; data: Tournament[] }
  },

  createTournament: async (data: {
    title: string
    game?: string
    description?: string
    eventDate?: string | null
    registrationDeadline?: string | null
    capacity?: number
    minLevel?: number
    milestoneTiers?: TournamentMilestoneTier[]
    status?: 'active' | 'closed'
  }) => {
    const response = await apiClient.post('/tournaments', data)
    return response.data as { success: boolean; message: string; data: Tournament }
  },

  updateTournament: async (id: string, data: Partial<{
    title: string
    game: string
    description: string
    eventDate: string | null
    registrationDeadline: string | null
    capacity: number
    minLevel: number
    milestoneTiers?: TournamentMilestoneTier[]
    status: 'active' | 'closed'
  }>) => {
    const response = await apiClient.put(`/tournaments/${id}`, data)
    return response.data as { success: boolean; message: string; data: Tournament }
  },

  deleteTournament: async (id: string) => {
    const response = await apiClient.delete(`/tournaments/${id}`)
    return response.data as { success: boolean; message: string }
  },

  getCandidates: async (q = '', game = '') => {
    const response = await apiClient.get('/tournaments/candidates', { params: { q, game } })
    return response.data as { success: boolean; data: TournamentCandidate[] }
  },

  resolveUsers: async (names: string[], game = '') => {
    const response = await apiClient.post('/tournaments/resolve', { names, game })
    return response.data as {
      success: boolean
      data: { matches: { query: string; user: TournamentCandidate }[]; missing: string[] }
    }
  },

  getRegistrations: async (id: string) => {
    const response = await apiClient.get(`/tournaments/${id}/registrations`)
    return response.data as { success: boolean; count: number; data: TournamentRegistration[] }
  },

  register: async (id: string, note = '') => {
    const response = await apiClient.post(`/tournaments/${id}/register`, { note })
    return response.data as { success: boolean; message: string; data: TournamentRegistration }
  },

  importRegistrations: async (id: string, names: string[]) => {
    const response = await apiClient.post(`/tournaments/${id}/registrations/import`, { names })
    return response.data as {
      success: boolean
      message: string
      data: {
        added: string[]
        reactivated: string[]
        skipped: string[]
        unmatched: string[]
        totalActive: number
      }
    }
  },

  unregister: async (id: string) => {
    const response = await apiClient.post(`/tournaments/${id}/unregister`)
    return response.data as { success: boolean; message: string }
  },

  getRewards: async (id: string) => {
    const response = await apiClient.get(`/tournaments/${id}/rewards`)
    return response.data as { success: boolean; data: TournamentRewardRecord[] }
  },

  grantRewards: async (id: string, batchId: string, items: TournamentGrantItem[]) => {
    const response = await apiClient.post(`/tournaments/${id}/grant`, { batchId, items })
    return response.data as {
      success: boolean
      message: string
      data: { count: number; totalPoints: number; totalCoins: number; totalExp: number }
    }
  },

  getMyRewards: async () => {
    const response = await apiClient.get('/tournaments/my-rewards')
    return response.data as {
      success: boolean
      data: TournamentRewardRecord[]
      stats: { totalCount: number; totalPoints: number; totalCoins: number; totalExp: number; unreadCount: number }
      lastViewAt: string | null
    }
  },

  markRead: async () => {
    const response = await apiClient.post('/tournaments/my-rewards/read')
    return response.data as { success: boolean; message: string }
  },
}

export type AvatarScope = 'user' | 'shop' | 'team'

export const avatarService = {
  // 上传头像：服务端统一压缩裁切为 256x256 WebP，返回可访问 URL
  upload: async (file: File, scope: AvatarScope = 'user'): Promise<{
    success: boolean
    message: string
    data: { url: string; scope: AvatarScope; width: number; height: number; size: number }
  }> => {
    const formData = new FormData()
    formData.append('avatar', file)
    formData.append('scope', scope)
    const response = await apiClient.post('/avatars/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    })
    return response.data
  },
}

// ==================== 意见反馈 / 举报 / Bug / 建议 ====================
export type FeedbackCategory = 'report' | 'bug' | 'suggestion' | 'other'
export type FeedbackStatus = 'pending' | 'processing' | 'resolved' | 'rejected'
export type FeedbackTargetType = 'user' | 'shop' | 'team' | 'listing' | 'order' | 'message' | 'other'

export interface FeedbackItem {
  id: string
  user: { id: string; username: string; avatar?: string; level?: number } | string
  category: FeedbackCategory
  title: string
  content: string
  targetType?: FeedbackTargetType
  targetId?: string
  targetName?: string
  pageUrl?: string
  contact?: string
  status: FeedbackStatus
  adminReply?: string
  handledBy?: { id: string; username: string } | string | null
  handledAt?: string | null
  createdAt: string
  updatedAt: string
}

export interface FeedbackSubmitPayload {
  category: FeedbackCategory
  title: string
  content: string
  targetType?: FeedbackTargetType
  targetId?: string
  targetName?: string
  pageUrl?: string
  contact?: string
}

export interface FeedbackAdminStats {
  total: number
  pending: number
  processing: number
  resolved: number
  rejected: number
  byCategory: Record<FeedbackCategory, number>
}

export const feedbackService = {
  submit: async (payload: FeedbackSubmitPayload) => {
    const response = await apiClient.post('/feedback', payload)
    return response.data as { success: boolean; message: string; data: FeedbackItem }
  },

  getMine: async (params?: { category?: FeedbackCategory | ''; page?: number; limit?: number }) => {
    const response = await apiClient.get('/feedback/mine', { params })
    return response.data as {
      success: boolean
      data: FeedbackItem[]
      total: number
      page: number
      limit: number
    }
  },

  getAdminList: async (params?: {
    category?: FeedbackCategory | ''
    status?: FeedbackStatus | ''
    q?: string
    page?: number
    limit?: number
  }) => {
    const response = await apiClient.get('/feedback/admin', { params })
    return response.data as {
      success: boolean
      data: FeedbackItem[]
      total: number
      page: number
      limit: number
      stats: FeedbackAdminStats
    }
  },

  update: async (id: string, payload: { status?: FeedbackStatus; adminReply?: string }) => {
    const response = await apiClient.patch(`/feedback/admin/${id}`, payload)
    return response.data as { success: boolean; message: string; data: FeedbackItem }
  },

  remove: async (id: string) => {
    const response = await apiClient.delete(`/feedback/admin/${id}`)
    return response.data as { success: boolean; message: string }
  },
}

export type OperationLogCategory = 'auth' | 'write' | 'admin' | 'security'
export type OperationLogMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface OperationLogItem {
  id: string
  user: string | null
  username: string
  userRole: string
  method: OperationLogMethod
  path: string
  module: string
  action: string
  category: OperationLogCategory
  statusCode: number
  success: boolean
  durationMs: number
  ip: string
  userAgent: string
  requestSummary: Record<string, unknown> | null
  errorMessage: string
  createdAt: string
}

export interface OperationLogStats {
  todayTotal: number
  todayFailed: number
  todayActiveUsers: number
  trend: { date: string; total: number; failed: number }[]
  topModules: { module: string; count: number }[]
}

export interface OperationLogQuery {
  page?: number
  limit?: number
  userId?: string
  module?: string
  category?: OperationLogCategory | ''
  success?: 'true' | 'false' | ''
  method?: OperationLogMethod | ''
  from?: string
  to?: string
  keyword?: string
}

export const operationLogService = {
  getList: async (params?: OperationLogQuery) => {
    const response = await apiClient.get('/operation-logs', { params })
    return response.data as {
      success: boolean
      data: OperationLogItem[]
      pagination: { page: number; limit: number; total: number; totalPages: number }
    }
  },
  getStats: async () => {
    const response = await apiClient.get('/operation-logs/stats')
    return response.data as { success: boolean; data: OperationLogStats }
  },
  getMine: async (params?: OperationLogQuery) => {
    const response = await apiClient.get('/operation-logs/mine', { params })
    return response.data as {
      success: boolean
      data: OperationLogItem[]
      pagination: { page: number; limit: number; total: number; totalPages: number }
    }
  },
}

// ==================== 快捷运输（星轨） ====================
export interface TransportWaypoint {
  shop: string
  shopName?: string
  travelMinutes: number
  dwellMinutes: number
  note?: string
}

export interface TransportLine {
  _id: string
  name: string
  origin: string
  originName?: string
  destination: string
  destinationName?: string
  waypoints: TransportWaypoint[]
  finalTravelMinutes: number
  cargoTypes: Array<'consignment' | 'goods' | 'manual'>
  scheduleMode: 'recurring' | 'custom'
  recurring: {
    type: 'weekly' | 'interval'
    weekdays: number[]
    time: string
    everyHours: number
    anchorAt?: string | null
  }
  customAt?: string | null
  enabled: boolean
  createdBy: string
  note?: string
  scheduleLabel?: string
  nextDepartures?: string[]
  lastGeneratedAt?: string | null
  createdAt?: string
  updatedAt?: string
}

export interface TransportStop {
  _id?: string
  shop: string
  shopName: string
  role: 'origin' | 'waypoint' | 'destination'
  plannedArrival: string
  travelMinutes: number
  dwellMinutes: number
  status: 'pending' | 'departed' | 'arrived' | 'skipped'
  arrivedAt?: string | null
  departedAt?: string | null
  handledBy?: string | null
  note?: string
}

export interface TransportCargoItem {
  _id?: string
  source: 'consignment' | 'goods' | 'manual'
  refId?: string | null
  itemId?: string | null
  consignmentNumber?: string
  attachedBy?: string | null
  attachedByName?: string
  name: string
  itemNo?: string
  quantity: number
  unit?: string
  note?: string
}

export interface AttachTransportLink {
  _id: string
  line?: string | null
  lineName: string
  trip: string
  tripNo: string
  trackingCode?: string
  items: { itemId: string; name: string; quantity: number }[]
  status: 'attached' | 'in_transit' | 'completed' | 'cancelled'
  attachedBy?: string | null
  attachedByName?: string
  attachedAt: string
}

export interface AttachableItem {
  _id: string
  name: string
  itemNo?: string
  quantity: number
  transferredQuantity: number
  inTransportQuantity: number
  attachableQuantity: number
}

export interface AttachableConsignment {
  _id: string
  consignmentNumber: string
  depositorName?: string
  status: string
  items: any[]
  attachableItems: AttachableItem[]
  transportLinks: AttachTransportLink[]
  createdAt: string
}

export interface AttachableResponse {
  success: boolean
  data: AttachableConsignment[]
  lines: TransportLine[]
  scheduledTrips: TransportTrip[]
}

export interface TransportTrip {
  _id: string
  line?: string | null
  tripNo: string
  trackingCode?: string | null
  lineName?: string
  origin: string
  originName?: string
  destination: string
  destinationName?: string
  stops: TransportStop[]
  departAt: string
  actualDepartAt?: string | null
  arrivedAt?: string | null
  status: 'scheduled' | 'in_transit' | 'arrived' | 'completed' | 'cancelled'
  cargo: TransportCargoItem[]
  cargoTypes: string[]
  note?: string
  createdBy: string
  handledBy?: string | null
  createdAt?: string
  updatedAt?: string
}

export interface TransportSummary {
  lineCount: number
  activeLines: number
  running: number
  todayCount: number
  pendingSign: number
}

export const transportService = {
  getLines: async () => {
    const response = await apiClient.get('/transport/lines')
    return response.data as { success: boolean; data: TransportLine[] }
  },
  createLine: async (data: Partial<TransportLine>) => {
    const response = await apiClient.post('/transport/lines', data)
    return response.data as { success: boolean; data: TransportLine }
  },
  updateLine: async (id: string, data: Partial<TransportLine>) => {
    const response = await apiClient.put(`/transport/lines/${id}`, data)
    return response.data as { success: boolean; data: TransportLine }
  },
  toggleLine: async (id: string, enabled: boolean) => {
    const response = await apiClient.patch(`/transport/lines/${id}/toggle`, { enabled })
    return response.data as { success: boolean; data: TransportLine }
  },
  deleteLine: async (id: string) => {
    const response = await apiClient.delete(`/transport/lines/${id}`)
    return response.data as { success: boolean; message: string }
  },
  getSummary: async () => {
    const response = await apiClient.get('/transport/summary')
    return response.data as { success: boolean; data: TransportSummary }
  },
  getTrips: async (params?: { status?: string; line?: string; shop?: string; limit?: number }) => {
    const response = await apiClient.get('/transport/trips', { params })
    return response.data as { success: boolean; data: TransportTrip[] }
  },
  getTrip: async (id: string) => {
    const response = await apiClient.get(`/transport/trips/${id}`)
    return response.data as { success: boolean; data: TransportTrip }
  },
  createTrip: async (data: {
    lineId: string
    departAt?: string
    cargo?: TransportCargoItem[]
    note?: string
  }) => {
    const response = await apiClient.post('/transport/trips', data)
    return response.data as { success: boolean; data: TransportTrip; message?: string }
  },
  updateCargo: async (id: string, cargo: TransportCargoItem[], note?: string) => {
    const response = await apiClient.put(`/transport/trips/${id}/cargo`, { cargo, note })
    return response.data as { success: boolean; data: TransportTrip }
  },
  dispatch: async (id: string) => {
    const response = await apiClient.post(`/transport/trips/${id}/dispatch`)
    return response.data as { success: boolean; data: TransportTrip }
  },
  arriveStop: async (id: string, index: number, note?: string) => {
    const response = await apiClient.post(`/transport/trips/${id}/stops/${index}/arrive`, { note })
    return response.data as { success: boolean; data: TransportTrip }
  },
  departStop: async (id: string, index: number, note?: string) => {
    const response = await apiClient.post(`/transport/trips/${id}/stops/${index}/depart`, { note })
    return response.data as { success: boolean; data: TransportTrip }
  },
  complete: async (id: string) => {
    const response = await apiClient.post(`/transport/trips/${id}/complete`)
    return response.data as { success: boolean; data: TransportTrip }
  },
  cancel: async (id: string, note?: string) => {
    const response = await apiClient.post(`/transport/trips/${id}/cancel`, { note })
    return response.data as { success: boolean; data: TransportTrip }
  },
  getAttachable: async () => {
    const response = await apiClient.get('/transport/attachable')
    return response.data as AttachableResponse
  },
  attachConsignment: async (data: {
    lineId: string
    consignmentId: string
    items?: { itemId: string; quantity: number }[]
    tripId?: string
    note?: string
  }) => {
    const response = await apiClient.post('/transport/attach', data)
    return response.data as { success: boolean; message?: string; data: { trip: TransportTrip; consignment: any } }
  },
  detachConsignment: async (consignmentId: string, linkId: string) => {
    const response = await apiClient.post('/transport/detach', { consignmentId, linkId })
    return response.data as { success: boolean; message?: string; data: { trip: TransportTrip; consignment: any } }
  },
}
