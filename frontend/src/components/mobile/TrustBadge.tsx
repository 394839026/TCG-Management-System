import { Star } from 'lucide-react'
import { cn } from './cn'

export interface TrustBadgeProps {
  /** 信誉分 0–5，保留一位小数展示 */
  score: number
  /** 好评率（百分数，例如 98 表示 98%） */
  goodRate?: number
  /** 成交笔数 */
  deals?: number
  /** sm：挂单列表行内；md：卖家卡片 / 详情；lg：个人主页 */
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const STAR_SIZE: Record<NonNullable<TrustBadgeProps['size']>, string> = {
  sm: 'h-3 w-3',
  md: 'h-3.5 w-3.5',
  lg: 'h-4 w-4',
}

const TEXT_SIZE: Record<NonNullable<TrustBadgeProps['size']>, string> = {
  sm: 'text-[11.5px]',
  md: 'text-[12.5px]',
  lg: 'text-[14px]',
}

/**
 * 信誉徽章：固定格式「★ 分数 · 好评率 · 成交数」
 * - 分数 ≥ 4.0 使用星辉金；< 4.0 降级为中性灰（只陈述事实，不出现「差评」「不可信」等标签化字眼）
 * - 列表里用 sm 单行展示；详情里用 md 配合卖家卡片；个人主页用 lg
 */
export function TrustBadge({ score, goodRate, deals, size = 'sm', className }: TrustBadgeProps) {
  const reliable = score >= 4.0
  const label = [
    `信誉分 ${score.toFixed(1)}`,
    typeof goodRate === 'number' ? `好评率 ${goodRate}%` : null,
    typeof deals === 'number' ? `成交 ${deals} 笔` : null,
  ]
    .filter(Boolean)
    .join('，')

  return (
    <span
      role="img"
      aria-label={label}
      className={cn('inline-flex min-w-0 items-center gap-1.5', TEXT_SIZE[size], className)}
    >
      <span className={cn('inline-flex flex-none items-center gap-0.5 font-bold', reliable ? 'text-m-gold' : 'text-m-text2')}>
        <Star className={STAR_SIZE[size]} fill="currentColor" strokeWidth={0} aria-hidden="true" />
        {score.toFixed(1)}
      </span>
      {typeof goodRate === 'number' ? (
        <span className="flex-none text-m-text2">{goodRate}% 好评</span>
      ) : null}
      {typeof deals === 'number' ? (
        <span className="truncate text-m-text3">{deals} 成交</span>
      ) : null}
    </span>
  )
}
