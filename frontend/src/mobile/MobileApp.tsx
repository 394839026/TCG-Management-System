import { useState, type ReactNode } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { MobileLayout, type MobileTab } from '@/components/mobile'
import { useRealtimeSync } from '@/hooks/useRealtimeSync'
import { messageService } from '@/services/api'
import { TAB_PATH, isSecondaryPath, tabFromPath } from './routes'
import { MobileFooterProvider } from './footer'
import { useMobileTheme } from './theme'

/**
 * 移动端壳层：MobileLayout（内容滚动区 + TabBar）+ <Outlet />。
 * 与桌面 MainLayout 并列、互不引用；只在 /m/* 且已登录时挂载。
 * - 未读数复用桌面同一份 query（['unreadMessagesCount']），缓存共享、不会重复请求
 * - SSE 订阅在这里初始化一次；未读角标与实时刷新在 /m 下照常工作
 * - 主题（深空 / 晨光）由 useMobileTheme 提供，设置页切换后全壳即时生效
 */
export default function MobileApp() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const theme = useMobileTheme()
  const [footer, setFooter] = useState<ReactNode>(null)
  useRealtimeSync()

  const { data } = useQuery({
    queryKey: ['unreadMessagesCount'],
    queryFn: () => messageService.getUnreadCount(),
    refetchInterval: 15000,
  })
  const unread = (data as { count?: number } | undefined)?.count ?? 0

  const handleTabChange = (tab: MobileTab) => {
    if (pathname === TAB_PATH[tab]) return
    navigate(TAB_PATH[tab])
  }

  return (
    // T1-2：宽屏下把移动壳收进 520px 居中栏，两侧用同主题底色，避免桌面宽屏拉伸成平板布局。
    // 外层用 data-m-theme（令牌作用域）而不是 data-theme，主题变量由 MobileLayout 自己持有。
    <div data-m-theme={theme} className="min-h-[100dvh] bg-m-bg">
      <MobileLayout
        activeTab={tabFromPath(pathname)}
        onTabChange={handleTabChange}
        unreadMessages={unread}
        hideTabBar={isSecondaryPath(pathname)}
        footer={footer}
        theme={theme}
        className="mx-auto max-w-[520px] shadow-m-sheet"
      >
        <MobileFooterProvider value={setFooter}>
          <Outlet />
        </MobileFooterProvider>
      </MobileLayout>
    </div>
  )
}
