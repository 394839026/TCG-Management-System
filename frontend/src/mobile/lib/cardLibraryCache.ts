/**
 * 卡图缓存：默认「按需缓存」——每张卡图首次联网加载后自动写入应用沙箱，
 * 下次直接读本地；仅在用户主动选择时才整包下载（首启不强推）。
 *
 * - 只用于 Capacitor 原生壳；网页端一律走网络，行为不变
 * - Filesystem.downloadFile 直接写盘，不占用 JS 内存
 * - cachedNames 在启动时由 readdir 扫描重建，proxiedImageUrl 同步判断
 * - 下载完成后广播 card-library-ready，ProxiedCardImage 会自动重算 URL
 */
import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'

const PUBLIC_BASE = (import.meta.env.VITE_PUBLIC_URL as string | undefined)?.replace(/\/$/, '') || ''
const ROOT = 'card-library'
const MAP_FILE = `${ROOT}/card-library-map.json`
const READY_FILE = `${ROOT}/READY`
const PROGRESS_FILE = `${ROOT}/progress.json`
const CONCURRENCY = 4

export type CachePhase = 'idle' | 'scanning' | 'on-demand' | 'downloading' | 'ready' | 'paused' | 'error'

export interface CacheProgress {
  phase: CachePhase
  /** 映射表里的卡图总数 */
  total: number
  /** 已缓存到沙箱的张数 */
  done: number
  failed: number
  message?: string
}

export interface CardMap {
  version?: number
  generatedAt?: string
  files: Record<string, string>
}

let state: CacheProgress = { phase: 'idle', total: 0, done: 0, failed: 0 }
const listeners = new Set<(p: CacheProgress) => void>()
const cachedNames = new Set<string>()
const pending = new Set<string>()
let initialized = false
let running = false
let paused = false
let localBaseUrl: string | null = null
let cachedMap: CardMap | null = null

export function isNative(): boolean {
  return Capacitor.isNativePlatform()
}

function emit(): void {
  const snapshot = { ...state }
  listeners.forEach((cb) => {
    try { cb(snapshot) } catch { /* 单个订阅者异常不影响其余 */ }
  })
}

export function subscribeCacheProgress(cb: (p: CacheProgress) => void): () => void {
  listeners.add(cb)
  cb({ ...state })
  return () => listeners.delete(cb)
}

export function getCacheProgress(): CacheProgress {
  return { ...state }
}

/** 同步判断某张卡图是否已在沙箱；供同步的 proxiedImageUrl 使用 */
export function isLocallyCached(name: string): boolean {
  return cachedNames.has(name)
}

async function exists(path: string): Promise<boolean> {
  try {
    await Filesystem.stat({ path, directory: Directory.Data })
    return true
  } catch {
    return false
  }
}

/** 沙箱是否已有缓存（用于界面显示清理按钮） */
export async function isCacheReady(): Promise<boolean> {
  return isNative() && cachedNames.size > 0
}

/** 获取沙箱卡图的基础 URL（http://localhost/_capacitor_file_/...） */
export async function resolveLocalBaseUrl(): Promise<string | null> {
  if (!isNative()) return null
  if (localBaseUrl) return localBaseUrl
  try {
    await Filesystem.mkdir({ path: ROOT, directory: Directory.Data, recursive: true })
    const { uri } = await Filesystem.getUri({ path: ROOT, directory: Directory.Data })
    localBaseUrl = Capacitor.convertFileSrc(uri).replace(/\/$/, '')
    return localBaseUrl
  } catch {
    return null
  }
}

/** 读取沙箱映射表；未下载时返回 null */
export async function readLocalMap(): Promise<CardMap | null> {
  if (!isNative()) return null
  if (cachedMap) return cachedMap
  try {
    const r = await Filesystem.readFile({ path: MAP_FILE, directory: Directory.Data, encoding: Encoding.UTF8 })
    const data = JSON.parse(typeof r.data === 'string' ? r.data : '') as CardMap
    if (data?.files && typeof data.files === 'object') {
      cachedMap = data
      return data
    }
  } catch { /* 未下载或内容损坏 */ }
  return null
}

/** 初始化按需缓存：扫描沙箱已有文件，建立同步可查的缓存集合 */
export async function initOnDemandCache(force = false): Promise<CardMap | null> {
  if (!isNative()) return null
  if (initialized && !force) return cachedMap
  initialized = true
  state = { ...state, phase: 'scanning', message: '正在检查本地卡图…' }
  emit()
  let map = await readLocalMap()
  // 首次启动：映射表只有 1.4 MB，先拉下来存到沙箱，后续卡片才能命中并按需缓存
  if (!map) {
    try {
      const res = await fetch(`${PUBLIC_BASE}/card-library-map.json`, { cache: 'no-cache' })
      if (res.ok) {
        const data = (await res.json()) as CardMap
        if (data?.files && typeof data.files === 'object') {
          await Filesystem.writeFile({
            path: MAP_FILE,
            data: JSON.stringify(data),
            directory: Directory.Data,
            encoding: Encoding.UTF8,
          })
          cachedMap = data
          map = data
        }
      }
    } catch { /* 网络不可用时保持空映射，图片仍走原链路 */ }
  }
  const base = await resolveLocalBaseUrl()
  if (base) {
    try {
      const { files } = await Filesystem.readdir({ path: ROOT, directory: Directory.Data })
      cachedNames.clear()
      files.forEach((f) => { if (f.name.endsWith('.webp')) cachedNames.add(f.name) })
    } catch { /* 目录不存在时保持空集合 */ }
  }
  state = {
    phase: 'on-demand',
    total: map ? Object.keys(map.files).length : 0,
    done: cachedNames.size,
    failed: 0,
    message: cachedNames.size ? '已缓存卡图将优先从本机读取' : '浏览过的卡图会自动缓存到本机',
  }
  emit()
  return map
}

/**
 * 按需缓存单张卡图（fire-and-forget）。
 * 下载失败静默忽略，用户下次浏览到同一张图时会再次触发。
 */
export function cacheImage(name: string): void {
  if (!isNative() || !localBaseUrl || cachedNames.has(name) || pending.has(name)) return
  pending.add(name)
  void Filesystem.downloadFile({
    url: `${PUBLIC_BASE}/card-library/${name}`,
    path: `${ROOT}/${name}`,
    directory: Directory.Data,
  })
    .then(() => {
      cachedNames.add(name)
      state = { ...state, phase: 'on-demand', done: cachedNames.size, message: '已缓存卡图将优先从本机读取' }
      emit()
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('card-library-ready'))
    })
    .catch(() => { /* 静默失败，不影响当前展示 */ })
    .finally(() => pending.delete(name))
}

/* ============================================================
 * 可选：整包下载（不在首启强推，用户主动选择时才执行）
 * ============================================================ */

async function loadProgress(): Promise<number> {
  try {
    const r = await Filesystem.readFile({ path: PROGRESS_FILE, directory: Directory.Data, encoding: Encoding.UTF8 })
    const n = Number(typeof r.data === 'string' ? r.data.trim() : 0)
    return Number.isFinite(n) && n >= 0 ? n : 0
  } catch {
    return 0
  }
}

async function saveProgress(n: number): Promise<void> {
  await Filesystem.writeFile({ path: PROGRESS_FILE, data: String(n), directory: Directory.Data, encoding: Encoding.UTF8 })
}

/** 下载映射表（1.4 MB），返回文件名列表 */
async function ensureMap(): Promise<CardMap> {
  const local = await readLocalMap()
  if (local) return local
  state = { ...state, phase: 'downloading', message: '正在获取卡图清单…' }
  emit()
  const res = await fetch(`${PUBLIC_BASE}/card-library-map.json`, { cache: 'no-cache' })
  if (!res.ok) throw new Error('卡图清单下载失败')
  const data = (await res.json()) as CardMap
  if (!data?.files || typeof data.files !== 'object') throw new Error('卡图清单格式错误')
  await Filesystem.writeFile({
    path: MAP_FILE,
    data: JSON.stringify(data),
    directory: Directory.Data,
    encoding: Encoding.UTF8,
  })
  cachedMap = data
  return data
}

/** 开始（或续传）整包下载；幂等 */
export async function startCacheDownload(): Promise<void> {
  if (!isNative() || running) return
  running = true
  paused = false
  try {
    const map = await ensureMap()
    const names = Object.values(map.files)
    const doneFromDisk = await loadProgress()
    const failed: string[] = []
    let done = Math.min(doneFromDisk, names.length)
    state = { phase: 'downloading', total: names.length, done, failed: 0, message: '正在下载全部卡图…' }
    emit()

    let cursor = done
    const workers = Array.from({ length: CONCURRENCY }, async () => {
      while (cursor < names.length && !paused) {
        const name = names[cursor++]
        try {
          await Filesystem.downloadFile({
            url: `${PUBLIC_BASE}/card-library/${name}`,
            path: `${ROOT}/${name}`,
            directory: Directory.Data,
          })
          cachedNames.add(name)
        } catch {
          failed.push(name)
        }
        done++
        if (done % 25 === 0) {
          await saveProgress(done).catch(() => {})
          state = { phase: 'downloading', total: names.length, done, failed: failed.length, message: '正在下载全部卡图…' }
          emit()
        }
      }
    })
    await Promise.all(workers)
    await saveProgress(done).catch(() => {})

    if (paused) {
      state = { phase: 'paused', total: names.length, done, failed: failed.length, message: '已暂停，下次可继续' }
      emit()
      return
    }

    if (failed.length) {
      const retry = failed.splice(0)
      for (const name of retry) {
        try {
          await Filesystem.downloadFile({
            url: `${PUBLIC_BASE}/card-library/${name}`,
            path: `${ROOT}/${name}`,
            directory: Directory.Data,
          })
          cachedNames.add(name)
        } catch { failed.push(name) }
      }
    }

    if (failed.length === 0) {
      await Filesystem.writeFile({ path: READY_FILE, data: '1', directory: Directory.Data, encoding: Encoding.UTF8 })
      state = { phase: 'ready', total: names.length, done: names.length, failed: 0, message: '全部卡图已下载' }
      emit()
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('card-library-ready'))
    } else {
      state = { phase: 'error', total: names.length, done, failed: failed.length, message: `${failed.length} 张下载失败，可重试` }
      emit()
    }
  } catch (e) {
    state = { phase: 'error', total: state.total, done: state.done, failed: state.failed, message: e instanceof Error ? e.message : '下载失败' }
    emit()
  } finally {
    running = false
  }
}

export function pauseCacheDownload(): void {
  if (!running) return
  paused = true
  state = { ...state, phase: 'paused', message: '正在暂停…' }
  emit()
}

/** 清理全部缓存（释放存储空间） */
export async function clearCache(): Promise<void> {
  if (!isNative()) return
  try {
    await Filesystem.rmdir({ path: ROOT, directory: Directory.Data, recursive: true })
  } catch { /* 目录不存在 */ }
  localBaseUrl = null
  cachedMap = null
  cachedNames.clear()
  pending.clear()
  initialized = false
  state = { phase: 'idle', total: 0, done: 0, failed: 0, message: '缓存已清理' }
  emit()
}
