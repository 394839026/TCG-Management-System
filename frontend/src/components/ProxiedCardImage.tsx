import { useEffect, useMemo, useState } from 'react'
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
  proxiedImageUrl: (url?: string) => string
}

const image = imageModule as CardLibraryBridge

/**
 * 卡图统一加载组件。
 * - 冷图回源较慢时显示轻量呼吸骨架，避免空白/突兀占位
 * - 加载完成后淡入，减少图片陆续出现时的闪烁
 * - 本地卡图库加载完成后强制重算 URL，随后懒加载新图
 * - 加载失败回退到 card-placeholder.svg；兜底图也失败则显示占位，不出现碎图图标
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

  const resolved = useMemo(
    () => image.proxiedImageUrl(src),
    // libraryVersion 变化代表本地图库刚刚就绪，需要重新查表
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [src, libraryVersion],
  )

  // URL 切换后重置加载状态，避免新图沿用旧图的淡入状态
  useEffect(() => {
    setLoaded(false)
    setFailed(false)
    setFallbackFailed(false)
  }, [resolved])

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
    <div className={`relative ${wrapperClassName} ${placeholderClassName}`}>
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
