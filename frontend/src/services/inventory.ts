import apiClient from '../lib/api'
import axios from 'axios'

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api'

export interface RuneCardInfo {
  version: 'OGN' | 'SFD' | 'UNL' | 'P'
  cardNumber: string
}

export interface InventoryItem {
  _id?: string
  id: number | string
  itemName: string
  name?: string
  gameType?: string | string[]
  itemType: string
  rarity?: string
  originalRarity?: string
  quantity: number
  value: number
  condition?: string
  description?: string
  userId: string | number
  createdAt: string
  updatedAt: string
  runeCardInfo?: RuneCardInfo
  cardProperty?: string
  userQuantity?: number
  userBorrowedQuantity?: number
  userValue?: number
  userIsFavorite?: boolean
  userNotes?: string
  userInventoryId?: string
  images?: string[]
  acquisitionSource?: string
  acquisitionPrice?: number
  acquisitionDate?: string
  colorIdentity?: string[]
  profession?: string
  version?: string
  manaCost?: number
  keywords?: string[]
  itemNo?: string
  setName?: string
  language?: string
  storageLocation?: string
  tags?: string[]
}

// 全局卡牌库条目（构筑选卡用）
export interface PoolCard {
  id: string
  itemName: string
  itemNo: string
  itemCode: string
  rarity: string
  originalRarity: string
  gameType: string[]
  itemType: string
  cardProperty: string
  profession?: string
  setName?: string
  manaCost: number
  keywords: string[]
  colorIdentity: string[]
  tags?: string[]
  images: string[]
  description: string
  runeCardInfo?: RuneCardInfo | null
  isTemplate: boolean
  ownedQuantity: number
}

// 影之诗主战者库条目（对战工具「主战者识别」用）
export interface SveLeader {
  itemNo: string
  itemName: string
  profession: string
  setName: string
  images: string[]
  isLinkage: boolean
  linkageIp: string | null
}

export interface InventoryStats {
  totalItems: number
  totalQuantity: number
  totalValue: number
  itemTypes: number
  runeCount: number
  shadowverseEvolveCount?: number
  changes?: Record<string, any>
}

export const inventoryService = {
  getAll: async (params?: { 
    page?: number; 
    limit?: number; 
    search?: string; 
    sort?: string; 
    order?: 'asc' | 'desc';
    rarity?: string;
    gameType?: string;
    priceMin?: string;
    priceMax?: string;
    showZeroQuantity?: boolean | string;
    version?: string;
    itemType?: string;
    cardProperty?: string;
    colorIdentity?: string;
    profession?: string;
    setName?: string;
    rarityCode?: string;
    manaCost?: string;
  }) => {
    const response = await apiClient.get('/user-inventory', { params })
    return response.data
  },

  getAllTemplates: async (params?: { 
    page?: number; 
    limit?: number; 
    search?: string; 
    sort?: string; 
    order?: 'asc' | 'desc';
    rarity?: string;
    gameType?: string;
    version?: string;
    itemType?: string;
    cardProperty?: string;
  }) => {
    const response = await apiClient.get('/inventory', { 
      params: { ...params, allTemplates: 'true' } 
    })
    return response.data
  },

  getById: async (id: string) => {
    const response = await apiClient.get(`/inventory/${id}`)
    return response.data
  },

  // 全局卡牌库（构筑选卡，带当前用户拥有量）
  getSets: async (params?: { gameType?: string }) => {
    const response = await apiClient.get('/inventory/sets', { params })
    return response.data as { success: boolean; data: string[] }
  },

  getVersions: async (params?: { gameType?: string }) => {
    const response = await apiClient.get('/inventory/versions', { params })
    return response.data as { success: boolean; data: string[] }
  },

  getCardPool: async (params?: { gameType?: string; search?: string }) => {
    const response = await apiClient.get('/inventory/card-pool', { params })
    return response.data as { success: boolean; data: PoolCard[] }
  },

  // 影之诗主战者库（对战工具「主战者识别」用）
  getSveLeaders: async () => {
    const response = await apiClient.get('/inventory/sve-leaders')
    return response.data as { success: boolean; data: SveLeader[] }
  },

  create: async (data: Partial<InventoryItem>) => {
    const response = await apiClient.post('/inventory', data)
    return response.data
  },

  createTemplate: async (data: Partial<InventoryItem>) => {
    const response = await apiClient.post('/inventory', { ...data, isGlobalTemplate: true })
    return response.data
  },

  update: async (id: string, data: Partial<InventoryItem>) => {
    const response = await apiClient.put(`/inventory/${id}`, data)
    return response.data
  },

  updateUserInventory: async (itemId: string, data: { 
    quantity?: number; 
    value?: number; 
    isFavorite?: boolean; 
    notes?: string;
    acquisitionSource?: string;
    acquisitionPrice?: number;
    acquisitionDate?: string;
  }) => {
    const response = await apiClient.put(`/user-inventory/${itemId}`, data)
    return response.data
  },

  /** 拍照入库：填写本次新增数量，由后端在原库存上原子累加 */
  incrementUserInventory: async (itemId: string, quantity: number) => {
    const response = await apiClient.put(`/user-inventory/${itemId}/increment`, { quantity })
    return response.data
  },

  delete: async (id: string) => {
    const response = await apiClient.delete(`/inventory/${id}`)
    return response.data
  },

  clearAll: async () => {
    const response = await apiClient.delete('/user-inventory/clear-all')
    return response.data
  },
  
  clearAllTemplates: async () => {
    const response = await apiClient.delete('/inventory/clear-all', {
      params: { allTemplates: 'true' }
    })
    return response.data
  },

  getStats: async (): Promise<{ success: boolean; data: InventoryStats }> => {
    const response = await apiClient.get('/user-inventory/stats')
    return response.data
  },

  importExcel: async (file: File, isGlobalTemplate: boolean = false) => {
    const formData = new FormData()
    formData.append('file', file)
    const response = await apiClient.post('/inventory/import', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      params: isGlobalTemplate ? { isGlobalTemplate: 'true' } : {}
    })
    return response.data
  },

  downloadTemplate: async () => {
    const response = await axios.get(`${API_BASE_URL}/inventory/template`, {
      responseType: 'blob',
    })
    return response.data
  },

  exportExcel: async (allTemplates: boolean = false) => {
    // 导出接口需 superadmin 鉴权，必须使用带 Authorization 拦截器的 apiClient
    const response = await apiClient.get('/inventory/export', {
      responseType: 'blob',
      params: allTemplates ? { allTemplates: 'true' } : {}
    })
    return response.data
  },

  uploadImage: async (itemId: string, file: File) => {
    const formData = new FormData()
    formData.append('image', file)
    const response = await apiClient.post(`/inventory/${itemId}/image`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    return response.data
  },

  addImageByUrl: async (itemId: string, url: string) => {
    const response = await apiClient.post(`/inventory/${itemId}/image-url`, { url })
    return response.data
  },

  deleteImage: async (itemId: string) => {
    const response = await apiClient.delete(`/inventory/${itemId}/image`)
    return response.data
  },
}