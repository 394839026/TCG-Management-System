import type { ReactNode } from 'react'
import { cn } from './cn'

export interface DonutSegment {
  label: string
  value: number
  /** 任意 CSS 颜色，例如 '#3BA9D9' */
  color: string
}

export interface DonutProps {
  segments: DonutSegment[]
  /** 环直径（默认 104） */
  size?: number
  /** 环中心主文案，例如「40 张」 */
  centerLabel?: ReactNode
  /** 环中心副文案，例如「主卡组」 */
  centerSub?: ReactNode
  /** 图例显示数值还是百分比；默认两者都显示 */
  showPercent?: boolean
  ariaLabel?: string
  className?: string
}

/**
 * 环形占比图（纯 CSS conic-gradient，不引入 recharts）：卡组费用占比、类型占比。
 * 右侧图例：色点 + 名称 + 数量 / 占比；对应设计稿 D-2。
 */
export function Donut({ segments, size = 104, centerLabel, centerSub, showPercent = true, ariaLabel, className }: DonutProps) {
  const total = segments.reduce((s, x) => s + x.value, 0)
  let acc = 0
  const stops: string[] = []
  for (const s of segments) {
    if (s.value <= 0 || total <= 0) continue
    const from = (acc / total) * 100
    acc += s.value
    const to = (acc / total) * 100
    stops.push(`${s.color} ${from.toFixed(2)}% ${to.toFixed(2)}%`)
  }
  const bg = stops.length ? `conic-gradient(${stops.join(',')})` : 'rgb(var(--m-surface3))'
  const summary = segments.map((s) => `${s.label} ${s.value}`).join('，')

  return (
    <div role="img" aria-label={ariaLabel || summary} className={cn('flex items-center gap-5', className)}>
      <div
        className="relative flex-none rounded-full"
        style={{ width: size, height: size, background: bg }}
      >
        <div className="absolute inset-[14px] flex flex-col items-center justify-center rounded-full bg-m-surface text-center">
          {centerLabel ? <span className="text-[17px] font-extrabold leading-tight text-m-text tabular-nums">{centerLabel}</span> : null}
          {centerSub ? <span className="mt-0.5 text-[10.5px] leading-none text-m-text3">{centerSub}</span> : null}
        </div>
      </div>
      <ul className="min-w-0 flex-1 space-y-2">
        {segments.map((s) => {
          const pct = total > 0 ? Math.round((s.value / total) * 100) : 0
          return (
            <li key={s.label} className="flex items-center gap-2 text-[12px]">
              <span aria-hidden="true" className="h-2 w-2 flex-none rounded-full" style={{ background: s.color }} />
              <span className="min-w-0 flex-1 truncate text-m-text2">{s.label}</span>
              <span className="flex-none font-semibold text-m-text tabular-nums">{s.value}</span>
              {showPercent ? <span className="w-9 flex-none text-right text-m-text3 tabular-nums">{pct}%</span> : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
