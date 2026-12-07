import type { SveLeader } from '@/services/inventory'
import { proxiedImageUrl } from '@/lib/image'

/**
 * 影之诗主战者图像识别（纯前端，OCR 的兜底方案）。
 *
 * 改进点（相对 v1）：
 * - pHash（DCT 低频哈希）替代 dHash：对缩放、压缩、轻微色偏更鲁棒。
 * - 多窗口匹配：对用户上传图提取「整图 + 多个裁剪窗口」特征，覆盖卡图只占局部的截图场景。
 * - 缓存 key 基于卡库内容指纹（v2），避免个别卡图加载失败时缓存永不命中。
 * - 官方卡图 URL 由后端规范化（Ⓢ→s），此处 129 张均能加载。
 */

const CACHE_VERSION = 'v2'
const CACHE_KEY_PREFIX = `sve-leader-features-${CACHE_VERSION}-`
const PHASH_SIZE = 32   // DCT 输入尺寸
const PHASH_LOW = 8     // 取低频 8x8 → 64 位
const HIST_BINS = 512   // 8x8x8 颜色直方图

export interface LeaderFeature {
  itemNo: string
  itemName: string
  profession: string
  setName: string
  isLinkage: boolean
  linkageIp: string | null
  imageUrl: string
  phash: number[] // 64 位 pHash（0/1）
  hist: number[]  // 归一化颜色直方图（512）
}

export interface RecognitionResult {
  leader: SveLeader
  score: number // 0~1，越高越相似
}

/** DCT-II 系数（32x32，预先计算一次） */
const DCT_COS: number[][] = (() => {
  const N = PHASH_SIZE
  const cos: number[][] = []
  for (let u = 0; u < N; u++) {
    cos[u] = []
    for (let x = 0; x < N; x++) cos[u][x] = Math.cos((2 * x + 1) * u * Math.PI / (2 * N))
  }
  return cos
})()

/** 从 canvas 提取 pHash + 颜色直方图 */
function extractFromCanvas(canvas: HTMLCanvasElement): { phash: number[]; hist: number[] } {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('无法创建 canvas 上下文')
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  const n = canvas.width * canvas.height

  // 灰度 + 直方图
  const gray = new Float64Array(n)
  const hist = new Array<number>(HIST_BINS).fill(0)
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    gray[p] = 0.299 * r + 0.587 * g + 0.114 * b
    const ri = Math.min(7, r >> 5), gi = Math.min(7, g >> 5), bi = Math.min(7, b >> 5)
    hist[(ri << 6) | (gi << 3) | bi] += 1
  }
  for (let i = 0; i < hist.length; i++) hist[i] /= n || 1

  // 8x8 低频 DCT
  const low: number[] = []
  for (let v = 0; v < PHASH_LOW; v++) {
    for (let u = 0; u < PHASH_LOW; u++) {
      let sum = 0
      for (let y = 0; y < PHASH_SIZE; y++) {
        for (let x = 0; x < PHASH_SIZE; x++) {
          sum += gray[y * PHASH_SIZE + x] * DCT_COS[u][x] * DCT_COS[v][y]
        }
      }
      low.push(sum)
    }
  }
  // 与中位数比较生成 64 位哈希
  const sorted = [...low].sort((a, b) => a - b)
  const median = (sorted[31] + sorted[32]) / 2
  const phash = low.map(v => (v > median ? 1 : 0))
  return { phash, hist }
}

/** 加载图片并画到 32x32 canvas */
async function loadAndDraw(src: string): Promise<HTMLCanvasElement> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.decoding = 'async'
  img.src = src
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error(`图片加载失败: ${src.slice(0, 80)}`))
  })
  const canvas = document.createElement('canvas')
  canvas.width = PHASH_SIZE
  canvas.height = PHASH_SIZE
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('无法创建 canvas 上下文')
  ctx.drawImage(img, 0, 0, PHASH_SIZE, PHASH_SIZE)
  return canvas
}

/** 从图片 URL 提取整图特征 */
async function extractFeatures(src: string): Promise<{ phash: number[]; hist: number[] }> {
  return extractFromCanvas(await loadAndDraw(src))
}

/**
 * 对上传图提取多个窗口的特征（整图 + 中央裁剪 + 四角窗口），
 * 覆盖「卡图只占截图局部」「带白边」等场景。
 */
async function extractMultiWindowFeatures(file: File): Promise<{ phash: number[]; hist: number[] }[]> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('读取上传图片失败'))
    reader.readAsDataURL(file)
  })
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = () => reject(new Error('图片解码失败'))
    i.src = dataUrl
  })
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  const canvas = document.createElement('canvas')
  canvas.width = PHASH_SIZE
  canvas.height = PHASH_SIZE
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('无法创建 canvas 上下文')

  // 裁剪窗口定义（相对坐标）：整图、中央、以及 3x3 九宫格中的中心行/列区域
  const windows: [number, number, number, number][] = [
    [0, 0, 1, 1],           // 整图
    [0.1, 0.1, 0.8, 0.8],   // 中央 80%
    [0.2, 0.2, 0.6, 0.6],   // 中央 60%
    [0, 0, 0.5, 1],         // 左半
    [0.5, 0, 0.5, 1],       // 右半
    [0, 0, 1, 0.5],         // 上半
    [0, 0.5, 1, 0.5],       // 下半
  ]
  const result: { phash: number[]; hist: number[] }[] = []
  for (const [rx, ry, rw, rh] of windows) {
    ctx.clearRect(0, 0, PHASH_SIZE, PHASH_SIZE)
    ctx.drawImage(img, rx * w, ry * h, rw * w, rh * h, 0, 0, PHASH_SIZE, PHASH_SIZE)
    result.push(extractFromCanvas(canvas))
  }
  return result
}

/** 基于卡库内容生成缓存 key（避免数量相同但内容变化导致缓存不失效） */
function contentFingerprint(leaders: SveLeader[]): string {
  const sig = leaders.map(l => `${l.itemNo}:${l.images?.[0] || ''}`).join('|')
  let hash = 5381
  for (let i = 0; i < sig.length; i++) hash = ((hash << 5) + hash + sig.charCodeAt(i)) | 0
  return `${leaders.length}-${(hash >>> 0).toString(36)}`
}

function readCache(leaders: SveLeader[]): LeaderFeature[] | null {
  try {
    const raw = localStorage.getItem(`${CACHE_KEY_PREFIX}${contentFingerprint(leaders)}`)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length === 0) return null
    // 校验首项带 phash（v2 结构）
    if (!parsed[0]?.phash) return null
    return parsed as LeaderFeature[]
  } catch {
    return null
  }
}

function writeCache(leaders: SveLeader[], features: LeaderFeature[]) {
  try {
    localStorage.setItem(`${CACHE_KEY_PREFIX}${contentFingerprint(leaders)}`, JSON.stringify(features))
    // 清理旧版本/旧指纹缓存，避免 localStorage 膨胀
    const prefix = `sve-leader-features-`
    const currentKey = `${CACHE_KEY_PREFIX}${contentFingerprint(leaders)}`
    Object.keys(localStorage)
      .filter(k => k.startsWith(prefix) && k !== currentKey)
      .forEach(k => localStorage.removeItem(k))
  } catch {
    // localStorage 空间不足时忽略
  }
}

/** 预处理所有主战者卡图特征（带缓存） */
export async function prepareLeaderFeatures(
  leaders: SveLeader[],
  onProgress?: (done: number, total: number) => void,
): Promise<LeaderFeature[]> {
  const cached = readCache(leaders)
  if (cached) {
    onProgress?.(leaders.length, leaders.length)
    return cached
  }

  const features: LeaderFeature[] = []
  const CONCURRENCY = 6
  let index = 0
  let done = 0

  const worker = async () => {
    while (index < leaders.length) {
      const leader = leaders[index++]
      const imageUrl = proxiedImageUrl(leader.images?.[0])
      if (!imageUrl) {
        done++; onProgress?.(done, leaders.length)
        continue
      }
      try {
        const { phash, hist } = await extractFeatures(imageUrl)
        features.push({
          itemNo: leader.itemNo, itemName: leader.itemName, profession: leader.profession,
          setName: leader.setName, isLinkage: leader.isLinkage, linkageIp: leader.linkageIp,
          imageUrl, phash, hist,
        })
      } catch {
        // 单张卡图失败不影响整体
      }
      done++; onProgress?.(done, leaders.length)
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, leaders.length) }, worker))
  writeCache(leaders, features)
  return features
}

/** pHash 汉明距离相似度（0~1） */
function phashSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length)
  if (!len) return 0
  let diff = 0
  for (let i = 0; i < len; i++) if (a[i] !== b[i]) diff++
  return 1 - diff / len
}

/** 颜色直方图余弦相似度 */
function histSimilarity(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0
  const hlen = Math.min(a.length, b.length)
  for (let i = 0; i < hlen; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0
}

/** 单特征相似度：pHash 主导 + 颜色直方图辅助 */
function featureSimilarity(a: { phash: number[]; hist: number[] }, b: { phash: number[]; hist: number[] }): number {
  const ps = phashSimilarity(a.phash, b.phash)
  const hs = histSimilarity(a.hist, b.hist)
  return Math.max(0, Math.min(1, 0.8 * ps + 0.2 * hs))
}

/** 识别用户上传的图片，返回 Top N 候选（按相似度降序） */
export async function recognizeLeader(
  file: File,
  leaders: SveLeader[],
  features: LeaderFeature[],
  topN = 5,
): Promise<RecognitionResult[]> {
  const windows = await extractMultiWindowFeatures(file)
  const byNo = new Map(features.map(f => [f.itemNo, f]))
  const scored: RecognitionResult[] = []
  for (const leader of leaders) {
    const feat = byNo.get(leader.itemNo)
    if (!feat) continue
    // 取所有窗口中的最高相似度
    let best = 0
    for (const w of windows) {
      const s = featureSimilarity(w, feat)
      if (s > best) best = s
    }
    scored.push({ leader, score: best })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, topN)
}
