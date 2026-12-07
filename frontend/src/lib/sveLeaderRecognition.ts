import type { SveLeader } from '@/services/inventory'
import { proxiedImageUrl } from '@/lib/image'

/**
 * 影之诗主战者图像识别（纯前端）。
 * 原理：对每张官方主战者卡图提取「感知哈希 dHash + 颜色直方图」特征，
 * 用户上传图片后提取同样特征，按相似度排序返回 Top 候选，供用户确认。
 * 不依赖任何外部 AI / OCR 服务，可离线运行。
 *
 * 特征缓存到 localStorage（按主战者数量 + 版本做 key），避免每次重新下载 129 张卡图。
 */

const CACHE_VERSION = 'v1'
const CACHE_KEY_PREFIX = `sve-leader-features-${CACHE_VERSION}-`
const HASH_SIZE = 16 // 16x16 灰度 → dHash 位串长度 16*15 = 240
const HIST_BINS = 512 // 8x8x8 颜色直方图

export interface LeaderFeature {
  itemNo: string
  itemName: string
  profession: string
  setName: string
  isLinkage: boolean
  linkageIp: string | null
  imageUrl: string
  hash: number[] // 0/1 数组，长度 HASH_SIZE*(HASH_SIZE-1)
  hist: number[] // 归一化颜色直方图，长度 HIST_BINS
}

export interface RecognitionResult {
  leader: SveLeader
  score: number // 0~1，越高越相似
}

/**
 * 把图片 URL 画到离屏 canvas，提取 dHash + 颜色直方图。
 * 图片需同源（经 /api/image-proxy 代理），否则 canvas 会被污染导致读取像素失败。
 */
async function extractFeatures(src: string): Promise<{ hash: number[]; hist: number[] }> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.decoding = 'async'
  img.src = src
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error(`图片加载失败: ${src.slice(0, 80)}`))
  })

  const canvas = document.createElement('canvas')
  canvas.width = HASH_SIZE
  canvas.height = HASH_SIZE
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('无法创建 canvas 上下文')

  ctx.drawImage(img, 0, 0, HASH_SIZE, HASH_SIZE)
  const data = ctx.getImageData(0, 0, HASH_SIZE, HASH_SIZE).data

  // 灰度数组
  const gray: number[] = []
  const hist = new Array<number>(HIST_BINS).fill(0)
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    gray.push(0.299 * r + 0.587 * g + 0.114 * b)
    // 8x8x8 量化直方图
    const ri = Math.min(7, r >> 5), gi = Math.min(7, g >> 5), bi = Math.min(7, b >> 5)
    hist[(ri << 6) | (gi << 3) | bi] += 1
  }
  // 归一化直方图
  const histTotal = HASH_SIZE * HASH_SIZE || 1
  for (let i = 0; i < hist.length; i++) hist[i] /= histTotal

  // dHash：比较相邻像素灰度
  const hash: number[] = []
  for (let y = 0; y < HASH_SIZE; y++) {
    for (let x = 0; x < HASH_SIZE - 1; x++) {
      hash.push(gray[y * HASH_SIZE + x] > gray[y * HASH_SIZE + x + 1] ? 1 : 0)
    }
  }
  return { hash, hist }
}

/** 读取缓存的特征（若主战者数量一致则命中） */
function readCache(leaders: SveLeader[]): LeaderFeature[] | null {
  try {
    const raw = localStorage.getItem(`${CACHE_KEY_PREFIX}${leaders.length}`)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length !== leaders.length) return null
    return parsed as LeaderFeature[]
  } catch {
    return null
  }
}

function writeCache(leaders: SveLeader[], features: LeaderFeature[]) {
  try {
    localStorage.setItem(`${CACHE_KEY_PREFIX}${leaders.length}`, JSON.stringify(features))
  } catch {
    // localStorage 空间不足时忽略，下次重新计算
  }
}

/**
 * 预处理所有主战者卡图特征（带缓存）。
 * onProgress 回调用于展示加载进度。
 */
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
        const { hash, hist } = await extractFeatures(imageUrl)
        features.push({
          itemNo: leader.itemNo, itemName: leader.itemName, profession: leader.profession,
          setName: leader.setName, isLinkage: leader.isLinkage, linkageIp: leader.linkageIp,
          imageUrl, hash, hist,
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

/** 计算两个特征的综合相似度（0~1） */
function similarity(a: { hash: number[]; hist: number[] }, b: { hash: number[]; hist: number[] }): number {
  // dHash 汉明距离相似度
  let diff = 0
  const len = Math.min(a.hash.length, b.hash.length)
  for (let i = 0; i < len; i++) if (a.hash[i] !== b.hash[i]) diff++
  const hashSim = len ? 1 - diff / len : 0

  // 颜色直方图余弦相似度
  let dot = 0, na = 0, nb = 0
  const hlen = Math.min(a.hist.length, b.hist.length)
  for (let i = 0; i < hlen; i++) {
    dot += a.hist[i] * b.hist[i]
    na += a.hist[i] * a.hist[i]
    nb += b.hist[i] * b.hist[i]
  }
  const histSim = na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0

  // 加权：dHash 主导结构相似，直方图辅助色彩分布
  return Math.max(0, Math.min(1, 0.75 * hashSim + 0.25 * histSim))
}

/** 识别用户上传的图片，返回 Top N 候选（按相似度降序） */
export async function recognizeLeader(
  file: File,
  leaders: SveLeader[],
  features: LeaderFeature[],
  topN = 5,
): Promise<RecognitionResult[]> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('读取上传图片失败'))
    reader.readAsDataURL(file)
  })
  const target = await extractFeatures(dataUrl)

  const byNo = new Map(features.map(f => [f.itemNo, f]))
  const scored: RecognitionResult[] = []
  for (const leader of leaders) {
    const feat = byNo.get(leader.itemNo)
    if (!feat) continue
    scored.push({ leader, score: similarity(target, feat) })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, topN)
}
