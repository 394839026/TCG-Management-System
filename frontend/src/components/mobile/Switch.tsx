import { cn } from './cn'

export interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  /** 无障碍名称；整行可点时优先用 aria-labelledby 指向行标题 */
  ariaLabel?: string
  id?: string
  className?: string
}

/**
 * 开关：46×28，圆形滑块 22px；热区由外层行保证 ≥ 56px。
 * 语义为 role="switch" + aria-checked；键盘 Space / Enter 由原生 button 提供。
 * 对应设计稿 S-3（通知设置）与状态稿 P3（只读角色 disabled）。
 */
export function Switch({ checked, onChange, disabled = false, ariaLabel, id, className }: SwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-7 w-[46px] flex-none rounded-full border transition-colors duration-200',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-m-brand/70 focus-visible:ring-offset-2 focus-visible:ring-offset-m-bg',
        checked ? 'border-transparent bg-m-brand' : 'border-m-line2 bg-m-surface3',
        disabled && 'cursor-not-allowed opacity-45',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute top-1/2 h-[22px] w-[22px] -translate-y-1/2 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,.35)] transition-all duration-200 ease-m-out',
          checked ? 'left-[21px]' : 'left-[2px]',
        )}
      />
    </button>
  )
}
