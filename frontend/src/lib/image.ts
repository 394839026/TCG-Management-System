// 需要经后端代理的卡图域名：源站会拦截部分客户端 UA，直接 <img> 可能拿到 404
const PROXY_HOSTS = new Set([
  'shadowverse-evolve.com',
  'en.shadowverse-evolve.com',
  'cdn.playloltcg.com',
])

export function proxiedImageUrl(url?: string): string {
  if (!url) return ''
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:' && PROXY_HOSTS.has(parsed.hostname.toLowerCase())) {
      return `/api/image-proxy?url=${encodeURIComponent(parsed.toString())}`
    }
  } catch {
    // 非完整 URL（相对路径等）保持原样
  }
  return url
}
