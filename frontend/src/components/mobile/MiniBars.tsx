import { cn } from './cn'

export type MiniBarTone = 'cool' | 'green' | 'gold' | 'hot' | 'brand'

export interface MiniBarDatum {
  /** 轴标签：费用 0…6、7+，或类型名 */
  label: string
  value: number
  /** 费用曲线配色：1–2 费 cool、3 费 green、4–5 费 gold、6+ 费 hot */
  tone?: MiniBarTone
}

export interface MiniBarsProps {
  data: MiniBarDatum[]
  /** 最高柱的像素高度（默认 96） */
  height?: number
  /** 数值单位，仅用于无障碍描述 */
  unit?: string
  ariaLabel?: string
  className?: string
}

const TONE: Record<MiniBarTone, string> = {
  cool: 'bg-m-cyan',
  green: 'bg-m-success',
  gold: 'bg-m-gold',
  hot: 'bg-m-danger',
  brand: 'bg-m-brand',
}

/**
 * 迷你柱状图（纯 CSS，不引入 recharts）：卡组费用曲线、分布对比。
 * 柱高按最大值归一化；0 值保留 2px 基线，避免出现「断档」。
 * 对应设计稿 D-2（0 / 5 / 13 / 9 / 7 / 3 / 2 / 1，共 40 张）。
 */
export function MiniBars({ data, height = 96, unit = '', ariaLabel, className }: MiniBarsProps) {
  const max = Math.max(1, ...data.map((d) => d.value))
  const summary = data.map((d) => `${d.label} ${d.value}${unit}`).join('，')

  return (
    <div role="img" aria-label={ariaLabel || summary} className={cn('flex items-end gap-1', className)}>
      {data.map((d) => {
        const h = d.value > 0 ? Math.max(4, Math.round((d.value / max) * height)) : 2
        return (
          <div key={d.label} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
            <span className="text-[10.5px] font-semibold leading-none text-m-text3 tabular-nums">{d.value}</span>
            <div className="flex w-full items-end justify-center" style={{ height }}>
              <span
                className={cn(
                  'block w-full max-w-[22px] rounded-t-[5px] transition-[height] duration-300 ease-m-out',
                  d.value > 0 ? TONE[d.tone || 'brand'] : 'bg-m-surface3',
                )}
                style={{ height: h }}
              />
            </div>
            <span className="text-[10.5px] leading-none text-m-text3">{d.label}</span>
          </div>
        )
      })}
    </div>
  )
}
