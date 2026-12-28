import { useRef, type PointerEvent } from 'react'
import { cn } from './cn'

export type CardRarity = 'N' | 'R' | 'SR' | 'SSR' | 'UR'

export interface CardTileProps {
  /** 卡牌名称（用于 alt / 无障碍标签 / 无图时的单字占位） */
  name: string
  rarity: CardRarity
  /** 副标题，如「影之诗 · 异画」 */
  subtitle?: string
  /** 真实卡图地址（走 /api/image-proxy）；不传时用渐变 + 单字占位 */
  imageUrl?: string
  /** 自定义占位字；默认取卡名首字 */
  glyph?: string
  /** 持有数量，右下角角标；不传则不显示 */
  count?: number
  /** 点按：卡册里用于拉起「快速上架」抽屉 */
  onClick?: () => void
  /** 长按（500ms）：进入批量选择模式 */
  onLongPress?: () => void
  /** 是否在卡面下方显示名称与副标题；缩略图场景（抽屉 / 会话卡片）传 false */
  showLabel?: boolean
  className?: string
}

const RARITY_STYLE: Record<CardRarity, { ring: string; text: string; foil: string | null }> = {
  N: { ring: 'border-m-line2', text: 'text-[#9AA3B5]', foil: null },
  R: { ring: 'border-[#5AA9FF]/60', text: 'text-[#5AA9FF]', foil: null },
  SR: { ring: 'border-[#B18CFF]/60', text: 'text-[#B18CFF]', foil: null },
  SSR: { ring: 'border-[#FFC857]/60', text: 'text-[#FFC857]', foil: 'opacity-30' },
  UR: { ring: 'border-[#FF8AD8]/70', text: 'text-[#FF8AD8]', foil: 'opacity-55' },
}

/** 用卡名做一个稳定散列，给无图占位挑一个固定渐变，避免同一张卡每次渲染变色 */
const FALLBACK_GRADIENTS = [
  'from-[#3B0D1E] via-[#8E1B3A] to-[#E0503C]',
  'from-[#071B3B] via-[#12408F] to-[#2E8BE6]',
  'from-[#3A2606] via-[#9A6412] to-[#E8B23A]',
  'from-[#1E0B3B] via-[#4C2192] to-[#8E5BE8]',
  'from-[#04231C] via-[#0E5A46] to-[#1FAE84]',
  'from-[#0B1220] via-[#2B3A55] to-[#5E7899]',
  'from-[#3B0B2A] via-[#93256B] to-[#E45BA4]',
  'from-[#2B0D05] via-[#8A2C0B] to-[#E86A1C]',
]

function pickGradient(name: string): string {
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  return FALLBACK_GRADIENTS[hash % FALLBACK_GRADIENTS.length]
}

const LONG_PRESS_MS = 500

/**
 * 卡牌瓦片：固定 59:86 比例，适合 3 列网格（列间距 10 / 行间距 15）
 * - 稀有度：角标文字 + 描边颜色 + 流光三重编码；UR 完整流光、SSR 柔和流光
 * - 点按触发 onClick；长按 500ms 触发 onLongPress（之后不会再触发 click）
 * - 真实卡图请传 imageUrl（/api/image-proxy?url=…），组件内已做懒加载
 */
export function CardTile({ name, rarity, subtitle, imageUrl, glyph, count, onClick, onLongPress, showLabel = true, className }: CardTileProps) {
  const style = RARITY_STYLE[rarity]
  const timer = useRef<number | null>(null)
  const longPressed = useRef(false)

  const clearTimer = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
  }

  const handlePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (!onLongPress || e.button !== 0) return
    longPressed.current = false
    clearTimer()
    timer.current = window.setTimeout(() => {
      longPressed.current = true
      onLongPress()
    }, LONG_PRESS_MS)
  }

  const handleClick = () => {
    if (longPressed.current) {
      longPressed.current = false
      return
    }
    onClick?.()
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerUp={clearTimer}
      onPointerLeave={clearTimer}
      onPointerCancel={clearTimer}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={`${name} ${rarity}${typeof count === 'number' ? ` ×${count}` : ''}`}
      className={cn('group flex min-w-0 flex-col gap-1.5', className)}
    >
      <span
        className={cn(
          'relative flex aspect-card w-full items-center justify-center overflow-hidden rounded-[9px] border shadow-m-card transition-transform duration-150 group-active:scale-[0.95]',
          style.ring,
        )}
      >
        {imageUrl ? (
          <img
            src={imageUrl}
            alt=""
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <span className={cn('absolute inset-0 bg-gradient-to-br', pickGradient(name))} aria-hidden="true" />
        )}
        {/* 高光与暗角，让占位图也有卡面质感 */}
        <span
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(130%_80%_at_18%_0%,rgb(255_255_255/0.34),transparent_48%),radial-gradient(90%_70%_at_100%_100%,rgb(0_0_0/0.42),transparent_62%)]"
          aria-hidden="true"
        />
        {/* 镭射流光：UR 完整、SSR 柔和 */}
        {style.foil ? (
          <span
            className={cn(
              'pointer-events-none absolute inset-0 animate-m-foil bg-m-foil-sheen bg-[length:260%_260%] mix-blend-screen',
              style.foil,
            )}
            aria-hidden="true"
          />
        ) : null}
        {!imageUrl ? (
          <span
            className="relative z-[2] font-serif text-[34px] font-black leading-none text-white/95 [text-shadow:0_2px_14px_rgba(0,0,0,0.5)]"
            aria-hidden="true"
          >
            {glyph ?? name.slice(0, 1)}
          </span>
        ) : null}
        {/* 稀有度角标 */}
        <span
          className={cn(
            'absolute left-1.5 top-1.5 z-[3] rounded-md bg-[#060810]/65 px-1.5 py-px text-[9.5px] font-extrabold leading-normal backdrop-blur-sm',
            style.text,
          )}
        >
          {rarity}
        </span>
        {/* 数量角标 */}
        {typeof count === 'number' ? (
          <span className="absolute bottom-1.5 right-1.5 z-[3] rounded-md bg-[#060810]/75 px-1.5 py-px text-[10.5px] font-bold leading-normal text-white backdrop-blur-sm">
            ×{count}
          </span>
        ) : null}
      </span>
      {showLabel ? (
        <span className="block min-w-0">
          <span className="block truncate text-m-sm font-bold leading-tight">{name}</span>
          {subtitle ? <span className="mt-0.5 block truncate text-[10.5px] text-m-text3">{subtitle}</span> : null}
        </span>
      ) : null}
    </button>
  )
}
