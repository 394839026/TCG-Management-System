import apiClient from '@/lib/api'

// 卡牌图片识别服务：与后端 /api/recognition 对接。
// 四个场景（以图搜卡/识别入库/群聊标注/卡组导入）共用 identify()。

export interface RecognizedCandidate {
  itemNo: string
  itemName: string
  gameType: string[]
  itemType: string
  rarity: string
  originalRarity: string
  manaCost: number
  profession: string
  setName: string
  imageUrl: string
  score: number
  matchSource: string
  inventoryId: string | null
}

export interface RecognizeMeta {
  ocrText: string
  featureCount: number
  cloudEnabled: boolean
  localBest: number
  fast?: boolean
  ocrSkipped?: boolean
  /** 图像中等置信先返回候选，等待后台完整 OCR 精修 */
  provisional?: boolean
  mode?: 'fast-image' | 'fast-image-provisional' | 'full'
}

export interface RecognizeResult {
  success: boolean
  candidates: RecognizedCandidate[]
  meta: RecognizeMeta
}

export interface RecognitionHealth {
  ocrReady: boolean
  featureCount: number
  catalogCount: number
  cloudEnabled: boolean
}

export const recognitionService = {
  /** 上传图片识别卡牌 */
  identify: async (
    file: File,
    options?: { topN?: number; gameType?: string; useOcr?: boolean; useImage?: boolean; useCloud?: boolean; fast?: boolean }
  ): Promise<RecognizeResult> => {
    const formData = new FormData()
    formData.append('image', file)
    if (options?.topN) formData.append('topN', String(options.topN))
    if (options?.gameType) formData.append('gameType', options.gameType)
    if (options?.useOcr === false) formData.append('useOcr', 'false')
    if (options?.useImage === false) formData.append('useImage', 'false')
    if (options?.useCloud === false) formData.append('useCloud', 'false')
    if (options?.fast) formData.append('fast', '1')
    // 显式 multipart，避免 axios 全局 application/json 头把 FormData 序列化错误
    const response = await apiClient.post('/recognition/identify', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000
    })
    return response.data as RecognizeResult
  },

  /** 上传卡组截图批量识别卡牌 */
  identifyBatch: async (file: File, options?: { gameType?: string }): Promise<{
    success: boolean
    cards: Array<RecognizedCandidate & {
      occurrences: number
      count?: number
      confidence?: number
      lowConfidence?: boolean
    }>
    ocrText: string
    meta: {
      catalogCount: number
      cloudEnabled: boolean
      mode?: 'grid' | 'ocr'
      grid?: { cols: number; rows: number; cells: number; cellW: number; cellH: number }
    }
  }> => {
    const formData = new FormData()
    formData.append('image', file)
    if (options?.gameType) formData.append('gameType', options.gameType)
    const response = await apiClient.post('/recognition/identify-batch', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000
    })
    return response.data
  },

  /** 识别服务健康状态 */
  health: async (): Promise<RecognitionHealth> => {
    const response = await apiClient.get('/recognition/health')
    return response.data?.data || response.data
  },

  /** 查询特征预处理进度 */
  prewarmStatus: async () => {
    const response = await apiClient.get('/recognition/prewarm/status')
    return response.data
  },

  /** 触发特征预处理（管理员） */
  prewarm: async () => {
    const response = await apiClient.post('/recognition/prewarm')
    return response.data
  }
}
