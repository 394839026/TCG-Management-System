import { Home, Layers, MessageCircle, Orbit, User } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { cn } from './cn'

/** 五个主导航 Tab，与设计稿一一对应：首页 / 卡册 / 星网 / 消息 / 我的 */
export type MobileTab = 'home' | 'album' | 'market' | 'messages' | 'me'

export interface TabBarProps {
  active: MobileTab
  onChange: (tab: MobileTab) => void
  /** 消息未读数；> 99 显示 99+，为 0 时不显示角标 */
  unreadMessages?: number
  className?: string
}

interface TabItem {
  key: MobileTab
  label: string
  icon: LucideIcon
  center?: boolean
}

const TABS: TabItem[] = [
  { key: 'home', label: '首页', icon: Home },
  { key: 'album', label: '卡册', icon: Layers },
  { key: 'market', label: '星网', icon: Orbit, center: true },
  { key: 'messages', label: '消息', icon: MessageCircle },
  { key: 'me', label: '我的', icon: User },
]

/**
 * 底部 Tab 栏
 * - 高度 84px（含 20px 底部安全区），毛玻璃背景
 * - 中央「星网」抬升 30px 的镭射渐变按钮，是五个 Tab 中唯一的强调项
 * - 二级页由 MobileLayout 的 hideTabBar 隐藏，而不是卸载，保证返回时状态不丢
 */
export function TabBar({ active, onChange, unreadMessages = 0, className }: TabBarProps) {
  return (
    <nav
      aria-label="主导航"
      className={cn(
        'absolute inset-x-0 bottom-0 z-20 flex items-end justify-around border-t border-m-line bg-m-bg/85 px-2 pt-1.5 backdrop-blur-xl',
        'h-[calc(84px+var(--m-safe-bottom))] pb-[calc(20px+var(--m-safe-bottom))]',
        className,
      )}
    >
      {TABS.map(({ key, label, icon: Icon, center }) => {
        const on = active === key
        return (
          <button
            key={key}
            type="button"
            aria-current={on ? 'page' : undefined}
            aria-label={label}
            onClick={() => onChange(key)}
            className={cn(
              'relative flex flex-1 flex-col items-center gap-1 pb-0.5 pt-1.5 text-[10.5px] font-semibold transition-colors',
              on ? 'text-m-text' : 'text-m-text3',
            )}
          >
            {center ? (
              <span
                className={cn(
                  '-mt-[30px] grid h-12 w-12 place-items-center rounded-full border-[3px] border-m-bg bg-m-fab text-[#070A14] shadow-m-glow transition-transform duration-200 ease-m-out',
                  on && '-translate-y-0.5 scale-105',
                )}
              >
                <Icon className="h-[23px] w-[23px]" strokeWidth={2} aria-hidden="true" />
              </span>
            ) : (
              <span className="relative block">
                <Icon className={cn('h-6 w-6', on && 'text-m-brand')} aria-hidden="true" />
                {key === 'messages' && unreadMessages > 0 && (
                  <span
                    className="absolute -right-2.5 -top-1 grid h-4 min-w-4 place-items-center rounded-full border-2 border-m-bg bg-m-danger px-1 text-[10px] font-bold leading-none text-white"
                    aria-label={`${unreadMessages} 条未读消息`}
                  >
                    {unreadMessages > 99 ? '99+' : unreadMessages}
                  </span>
                )}
              </span>
            )}
            <span>{label}</span>
          </button>
        )
      })}
    </nav>
  )
}
