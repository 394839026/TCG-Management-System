import { useEffect, useMemo, useRef, useState } from 'react'
import * as imageModule from '@/lib/image'

interface ProxiedCardImageProps {
  src?: string
  alt?: string
  /** 透传给 <img> 的类，控制实际显示尺寸（如 h-14 w-10） */
  className?: string
  /** 外层容器类，默认铺满父级 */
  wrapperClassName?: string
  /** 图片未就绪时的骨架背景类（由调用方传入，贴合所在卡片的配色） */
  placeholderClassName?: string
}

// 兼容卡图库尚未提供订阅 API 的旧版本；新版本会按契约补齐这些方法。
type CardLibraryBridge = {
  onCardLibraryReady?: (cb: () => void) => () => void
  isCardLibraryReady?: () => boolean
  initCardLibrary?: () => Promise<void>
  proxiedImageUrl: (url?: string, variant?: 'full' | 'thumb' | 'micro') => string
}

// 120px 迷你图 / 220px 缩略图 / 原图三档，按 CSS 宽度 × DPR(上限 2) 选择
const VARIANTS: Array<'micro' | 'thumb' | 'full'> = ['micro', 'thumb', 'full']
const MAX_DEVICE_PX = [130, 240]

const image = imageModule as CardLibraryBridge

/**
 * 卡图统一加载组件。
 * - 冷图回源较慢时显示轻量呼吸骨架，避免空白/突兀占位
 * - 加载完成后淡入，减少图片陆续出现时的闪烁
 * - 本地卡图库加载完成后强制重算 URL，随后懒加载新图
 * - 按容器实际渲染尺寸自动选择 120px 迷你图 / 220px 缩略图 / 高清原图，显著降低列表页流量
 * - 小档缺失时逐级回退到更大档；加载失败回退到 card-placeholder.svg；兜底图也失败则显示占位
 * 仅作用于展示层，不改变 proxiedImageUrl 的代理链路。
 */
export function ProxiedCardImage({
  src,
  alt = '',
  className = '',
  wrapperClassName = 'w-full h-full',
  placeholderClassName = '',
}: ProxiedCardImageProps) {
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [fallbackFailed, setFallbackFailed] = useState(false)
  const [libraryVersion, setLibraryVersion] = useState(0)
  // 默认先走 120px 迷你图（绝大多数场景是小卡），观察器再按实际尺寸升档
  const [tier, setTier] = useState<0 | 1 | 2>(0)
  const [degrade, setDegrade] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)

  // 卡图映射表是运行时填充的：订阅就绪事件后递增计数器触发 URL 重算。
  useEffect(() => {
    let active = true
    const refresh = () => {
      if (active) setLibraryVersion((version) => version + 1)
    }
    const unsubscribe = image.onCardLibraryReady?.(refresh)
    // 若挂载时映射表已就绪（事件已发生过），主动补一次重算
    if (image.isCardLibraryReady?.()) refresh()
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [])

  // 观察容器实际渲染宽度，自动选择 120px / 220px / 原图（覆盖全部调用点，无需逐个传参）
  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const update = (width: number) => {
      if (width <= 0) return
      const devicePx = width * dpr
      const next: 0 | 1 | 2 = devicePx <= MAX_DEVICE_PX[0] ? 0 : devicePx <= MAX_DEVICE_PX[1] ? 1 : 2
      setTier(next)
      setDegrade(0)
    }
    const observer = new ResizeObserver(entries => {
      for (const entry of entries) update(entry.contentRect.width)
    })
    observer.observe(el)
    update(el.getBoundingClientRect().width)
    return () => observer.disconnect()
  }, [])

  const resolved = useMemo(
    () => image.proxiedImageUrl(src, VARIANTS[Math.min(2, tier + degrade)]),
    // libraryVersion 变化代表本地图库刚刚就绪，需要重新查表
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [src, libraryVersion, tier, degrade],
  )

  // 仅在原图标识变化时重置状态；档位切换保留已显示状态，避免骨架闪烁
  useEffect(() => {
    setLoaded(false)
    setFailed(false)
    setFallbackFailed(false)
    setDegrade(0)
  }, [src, libraryVersion])

  if (!resolved || fallbackFailed) {
    return (
      <div
        className={`flex items-center justify-center ${wrapperClassName}`}
        role="img"
        aria-label={alt || '卡图占位'}
      >
        <span className="text-5xl opacity-20">🎴</span>
      </div>
    )
  }

  return (
    <div ref={containerRef} className={`relative ${wrapperClassName} ${placeholderClassName}`}>
      {/* 骨架：加载期间呼吸，就绪后淡出 */}
      {!loaded && !failed && (
        <div className="card-image-skeleton absolute inset-0" aria-hidden="true" />
      )}
      <img
        src={failed ? '/card-placeholder.svg' : resolved}
        alt={alt}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => {
          if (tier + degrade < 2) {
            // 小档缩略图未就绪时逐级升档，避免旧部署出现空白
            setDegrade(d => d + 1)
            return
          }
          if (!failed) {
            // 首次失败：切到兜底图，不重复触发同一次失败
            setFailed(true)
            return
          }
          // 兜底图也失败：隐藏 img，改显示占位，避免碎图图标
          setFallbackFailed(true)
          setLoaded(true)
        }}
        className={`object-contain relative transition-opacity duration-300 ${
          loaded ? 'opacity-100' : 'opacity-0'
        } ${className}`}
      />
    </div>
  )
}
