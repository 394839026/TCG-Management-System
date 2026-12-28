import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from './cn'

export interface MButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary 主操作（星蓝渐变）/ ghost 弱操作 / danger 破坏性 / gold 信誉与奖励 */
  variant?: 'primary' | 'ghost' | 'danger' | 'gold'
  size?: 'md' | 'sm'
  /** 占满整行（抽屉、空状态、表单提交） */
  block?: boolean
  children: ReactNode
}

const BASE =
  'm-press inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[15px] font-bold disabled:pointer-events-none disabled:opacity-45'

const VARIANT: Record<NonNullable<MButtonProps['variant']>, string> = {
  primary: 'bg-m-brand text-white shadow-m-primary',
  ghost: 'border border-m-line bg-m-surface2 text-m-text',
  danger: 'border border-m-danger/25 bg-m-danger/10 text-m-danger',
  gold: 'bg-m-gold text-[#221604]',
}

const SIZE: Record<NonNullable<MButtonProps['size']>, string> = {
  md: 'h-[46px] px-[18px] text-[15px]',
  sm: 'h-9 rounded-xl px-3.5 text-[13px]',
}

/** 移动端按钮：主操作 46px 高，弱操作 36px 高 */
export function MButton({ variant = 'primary', size = 'md', block, className, type = 'button', children, ...rest }: MButtonProps) {
  return (
    <button
      type={type}
      className={cn(BASE, VARIANT[variant], SIZE[size], block && 'w-full', className)}
      {...rest}
    >
      {children}
    </button>
  )
}
