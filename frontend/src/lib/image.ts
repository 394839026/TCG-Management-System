// 需要经后端代理的卡图域名：源站会拦截部分客户端 UA，直接 <img> 可能拿到 404
const PROXY_HOSTS = new Set([
  'shadowverse-evolve.com',
  'en.shadowverse-evolve.com',
  'cdn.playloltcg.com',
])

// 本地卡图库映射表：由 scripts/build-card-library.cjs 在服务器生成。
// 未生成时为空对象，自动回退到后端代理链路，不影响开发/未本地化环境。
type CardLibraryMap = { version?: number; generatedAt?: string; files: Record<string, string> }
let libraryMap: Record<string, string> = {}
let libraryReady = false

// 多次 initCardLibrary 调用共享同一次请求，避免并发/StrictMode 重复拉取
let initPromise: Promise<void> | null = null
const readyListeners = new Set<() => void>()

function notifyCardLibraryReady() {
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new Event('card-library-ready'))
    } catch {
      // 非浏览器环境或旧环境无 Event 构造器时忽略，不影响订阅者
    }
  }
  // 先复制再遍历，允许订阅者在回调里退订
  const listeners = Array.from(readyListeners)
  readyListeners.clear()
  listeners.forEach(cb => {
    try {
      cb()
    } catch {
      // 单个订阅者异常不影响其余订阅者
    }
  })
}

/** 映射表是否已成功加载；失败时为 false，调用方应直接走代理而不是等待 */
export function isCardLibraryReady(): boolean {
  return libraryReady
}

/**
 * 订阅映射表加载完成，返回退订函数。
 * 若加载已完成，会异步补发一次回调，方便晚挂载的组件对齐状态。
 */
export function onCardLibraryReady(cb: () => void): () => void {
  if (typeof cb !== 'function') return () => {}
  if (libraryReady) {
    let active = true
    queueMicrotask(() => {
      if (active) cb()
    })
    return () => {
      active = false
    }
  }
  readyListeners.add(cb)
  return () => {
    readyListeners.delete(cb)
  }
}

/** 加载本地图库映射表；失败时静默降级到代理，不阻塞调用方 */
export function initCardLibrary(): Promise<void> {
  if (initPromise) return initPromise
  initPromise = (async () => {
    try {
      // 用 no-cache：开发期 Vite 的 SPA 回退可能把 index.html 缓存到该路径，
      // force-cache 会一直拿到 HTML 而非后续的 JSON，导致映射表始终为空。
      const res = await fetch('/card-library-map.json', { cache: 'no-cache' })
      if (!res.ok) return
      // 再校验一次 content-type，双保险避免把 HTML 当 JSON 解析
      if (!(res.headers.get('content-type') || '').includes('application/json')) return
      const data = (await res.json()) as CardLibraryMap
      if (data && data.files && typeof data.files === 'object') {
        libraryMap = data.files
        libraryReady = true
        notifyCardLibraryReady()
      }
    } catch {
      // 图库未构建时保持空映射，走代理
    }
  })()
  return initPromise
}

export type CardImageVariant = 'full' | 'thumb' | 'micro'

const VARIANT_DIR: Record<CardImageVariant, string> = {
  full: '/card-library/',
  thumb: '/card-library-thumb/',
  micro: '/card-library-micro/',
}

export function proxiedImageUrl(url?: string, variant: CardImageVariant = 'full'): string {
  if (!url) return ''
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:' && PROXY_HOSTS.has(parsed.hostname.toLowerCase())) {
      const key = parsed.toString()
      // 命中本地图库：直接读静态 WebP，零回源、可被 Nginx/CDN 长缓存。
      // 构建脚本以原始 URL 字符串为 key；含特殊字符（如 ⓢ）时 URL 规范化会编码，
      // 因此同时尝试原始形式，避免这 7 张图查不到而多走一次代理。
      const local = libraryMap[key] || libraryMap[url]
      if (local) {
        // 120px 迷你图约为主图 6%，220px 缩略图约 19%，按展示尺寸分档降低公网流量
        return `${VARIANT_DIR[variant]}${local}`
      }

      // 未命中：回退到后端代理。新增卡图后重跑 build-card-library.cjs 即会本地化
      return `/api/image-proxy?url=${encodeURIComponent(key)}`
    }
  } catch {
    // 非完整 URL（相对路径等）保持原样
  }
  return url
}
