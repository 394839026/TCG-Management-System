import type { KeyboardEvent, ReactNode } from 'react'
import { cn } from './cn'

export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
  disabled?: boolean
}

export interface SegmentedProps<T extends string> {
  options: Array<SegmentedOption<T>>
  value: T
  onChange: (value: T) => void
  /** 无障碍名称，例如「卡册视图」「消息筛选」 */
  ariaLabel: string
  className?: string
}

/**
 * 分段控件：同一层级内容原地切换（卡册/卡组/背包、挂单/求购/交换、全部/私信/群聊/通知）
 * 外框 42px 高、选中块 34px 高，切换 180ms；使用 radiogroup 语义，支持方向键。
 */
export function Segmented<T extends string>({ options, value, onChange, ariaLabel, className }: SegmentedProps<T>) {
  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const enabled = options.filter((o) => !o.disabled)
    if (enabled.length < 2) return
    const idx = enabled.findIndex((o) => o.value === value)
    const next = enabled[(idx + (e.key === 'ArrowRight' ? 1 : -1) + enabled.length) % enabled.length]
    onChange(next.value)
  }

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
      className={cn('mb-3.5 flex gap-1 rounded-[15px] border border-m-line bg-m-surface p-1', className)}
    >
      {options.map((opt) => {
        const on = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={opt.disabled}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(opt.value)}
            className={cn(
              'flex h-[34px] flex-1 items-center justify-center gap-1.5 rounded-[11px] text-m-base font-semibold transition-colors duration-150 disabled:opacity-40',
              on ? 'bg-m-surface3 text-m-text shadow-[0_2px_8px_rgb(0_0_0/0.22)]' : 'text-m-text2',
            )}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}
