import type { ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import { TabBar, type MobileTab } from './TabBar'
import { cn } from './cn'

export interface MobileLayoutProps {
  /** 当前激活的主 Tab */
  activeTab: MobileTab
  onTabChange: (tab: MobileTab) => void
  /** 消息未读数，透传给 TabBar */
  unreadMessages?: number
  /** 二级页传 true：隐藏 Tab 栏（带滑出动画），内容区不再预留底部空间 */
  hideTabBar?: boolean
  /** 二级页吸底操作栏（用 <StickyBar> 组装）。渲染在滚动区之外，永远贴底 */
  footer?: ReactNode
  /** 深空 / 晨光；默认深空 */
  theme?: 'dark' | 'light'
  className?: string
  children: ReactNode
}

/**
 * 移动端外壳：内容滚动区 + 可选吸底栏 + 底部 Tab 栏。
 * 桌面端 MainLayout 保持不变；本组件只在 < 768px 或 /m/* 路由下挂载。
 *
 * 主 Tab 页：  <MobileLayout activeTab="album" onTabChange={...}>…</MobileLayout>
 * 二级页：    <MobileLayout activeTab="market" onTabChange={...} hideTabBar
 *                            footer={<StickyBar>…</StickyBar>}>…</MobileLayout>
 */
export function MobileLayout({
  activeTab,
  onTabChange,
  unreadMessages,
  hideTabBar = false,
  footer,
  theme = 'dark',
  className,
  children,
}: MobileLayoutProps) {
  return (
    <div
      data-theme={theme}
      className={cn('m-app relative flex h-[100dvh] flex-col overflow-hidden bg-m-bg text-m-text', className)}
    >
      <main
        className={cn(
          'min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          hideTabBar ? 'pb-0' : 'pb-[calc(106px+var(--m-safe-bottom))]',
        )}
      >
        {children}
      </main>
      {footer}
      <TabBar
        active={activeTab}
        onChange={onTabChange}
        unreadMessages={unreadMessages}
        className={cn(
          'transition-all duration-300 ease-m-out',
          hideTabBar && 'pointer-events-none translate-y-[130%] opacity-0',
        )}
      />
    </div>
  )
}

export interface SubHeaderProps {
  title?: ReactNode
  onBack: () => void
  /** 右侧操作区（1–2 个图标按钮或一个小按钮） */
  right?: ReactNode
  /** 可选：传入后替代标题，用于会话顶栏等「头像 + 昵称」结构 */
  children?: ReactNode
  className?: string
}

/** 二级页顶栏：38px 圆形返回键 + 左对齐标题 + 右侧操作 */
export function SubHeader({ title, onBack, right, children, className }: SubHeaderProps) {
  return (
    <header className={cn('flex min-h-[52px] flex-none items-center gap-2 px-3.5 pb-2 pt-0.5', className)}>
      <button
        type="button"
        onClick={onBack}
        aria-label="返回"
        className="m-press grid h-[38px] w-[38px] flex-none place-items-center rounded-full border border-m-line bg-m-surface2 text-m-text"
      >
        <ChevronLeft className="h-[19px] w-[19px]" aria-hidden="true" />
      </button>
      {children ? (
        <div className="flex min-w-0 flex-1 items-center gap-2.5">{children}</div>
      ) : (
        <h1 className="min-w-0 flex-1 truncate text-m-lg font-extrabold tracking-tight">{title}</h1>
      )}
      {right ? <div className="flex flex-none items-center gap-2">{right}</div> : null}
    </header>
  )
}

export interface StickyBarProps {
  children: ReactNode
  className?: string
}

/**
 * 二级页吸底操作栏：弱操作在左、主操作（flex-1）在右，底部 26px 安全区。
 * 用法：作为 <MobileLayout footer={<StickyBar>…</StickyBar>}> 传入，渲染在滚动区之外。
 */
export function StickyBar({ children, className }: StickyBarProps) {
  return (
    <div
      className={cn(
        'z-10 flex flex-none gap-2.5 border-t border-m-line bg-m-bg px-[18px] pb-[calc(26px+var(--m-safe-bottom))] pt-3',
        className,
      )}
    >
      {children}
    </div>
  )
}
