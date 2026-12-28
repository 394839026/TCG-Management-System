import { Bell, Sparkles, LayoutGrid, User, LogOut, Coins, Award, Menu } from 'lucide-react'
import { AvatarDisplay } from '@/components/common/AvatarDisplay'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/contexts/AuthContext'
import { useNavigate } from 'react-router-dom'
import { friendService, messageService, notificationService } from '@/services/api'
import { useResponsive } from '@/hooks/useResponsive'
import { useTheme, setTheme } from '@/lib/theme'

interface HeaderProps {
  title?: string
  onMenuToggle?: () => void
}

export function Header({ title, onMenuToggle }: HeaderProps) {
  const theme = useTheme()
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const { isMobile } = useResponsive()

  const { data: friendRequestsData } = useQuery({
    queryKey: ['friendRequests'],
    queryFn: () => friendService.getRequests(),
    refetchInterval: 15000, // 每15秒刷新一次
  })

  const { data: unreadMessagesData } = useQuery({
    queryKey: ['unreadMessagesCount'],
    queryFn: () => messageService.getUnreadCount(),
    refetchInterval: 15000, // 每15秒刷新一次
  })

  const { data: unreadNotificationsData } = useQuery({
    queryKey: ['unreadNotificationsCount'],
    queryFn: () => notificationService.getUnreadCount(),
    refetchInterval: 15000, // 每15秒刷新一次
  })

  const friendRequestsCount = friendRequestsData?.data?.length || 0
  const unreadMessagesCount = unreadMessagesData?.count || 0
  const unreadNotificationsCount = unreadNotificationsData?.count || 0
  
  const totalNotifications = friendRequestsCount + unreadMessagesCount + unreadNotificationsCount

  const handleMessageClick = () => {
    // 角标汇总了系统通知/好友请求/消息，点击时直达有未读的标签页
    if (unreadNotificationsCount > 0) {
      navigate('/messages?tab=system-notifications')
    } else if (friendRequestsCount > 0) {
      navigate('/messages?tab=friend-requests')
    } else {
      navigate('/messages')
    }
  }

  const handleLogout = () => {
    logout()
    navigate('/login', { replace: true })
    // 兜底：若 401 重定向或异步状态刷新弹回了原页面，强制回到登录页
    window.setTimeout(() => {
      if (!window.location.pathname.startsWith('/login')) {
        window.location.replace('/login')
      }
    }, 300)
  }

  return (
    <header className="sticky top-0 z-30 glass border-b border-border">
      <div className="flex items-center justify-between px-3 sm:px-4 md:px-6 py-3 sm:py-4 gap-2">
        {/* 左侧：菜单按钮和标题 */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* 汉堡菜单按钮 - 仅在移动端显示 */}
          {isMobile && onMenuToggle && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onMenuToggle}
              className="rounded-full"
            >
              <Menu className="w-5 h-5" />
            </Button>
          )}
          <div>
            {title && <h2 className="text-xl font-semibold">{title}</h2>}
          </div>
        </div>

        <div className="flex items-center gap-1 sm:gap-3">
          {/* 主题切换：标准风格 ↔ Q版糖果风格 */}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setTheme(theme === 'guild' ? 'classic' : 'guild')}
            title={theme === 'guild' ? '切换到标准风格' : '切换到Q版糖果风格'}
            className={`h-9 w-9 sm:h-10 sm:w-10 rounded-full transition-all ${
              theme === 'guild'
                ? 'bg-gradient-to-br from-pink-400 to-violet-500 text-white shadow-md hover:from-pink-500 hover:to-violet-600'
                : ''
            }`}
          >
            {theme === 'guild' ? <Sparkles className="w-5 h-5" /> : <LayoutGrid className="w-5 h-5" />}
          </Button>

          {/* 角标放在按钮外层的 relative 容器内：.lucian-btn 带 overflow:hidden 实现扫光，
              角标若渲染在 Button 内部会被裁掉右上角 */}
          <div className="relative inline-flex">
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 sm:h-10 sm:w-10 rounded-full"
              onClick={handleMessageClick}
              title="消息中心"
              aria-label={totalNotifications > 0 ? `消息中心，${totalNotifications} 条未读` : '消息中心'}
            >
              <Bell className="w-5 h-5" />
            </Button>
            {totalNotifications > 0 && (
              <Badge
                variant="destructive"
                aria-hidden="true"
                className="pointer-events-none absolute -top-1 -right-1 z-10 h-5 min-w-[20px] px-1 py-0 rounded-full border-2 border-background bg-red-500 text-[11px] font-bold leading-none text-white tabular-nums flex items-center justify-center whitespace-nowrap shadow-sm"
              >
                {totalNotifications > 99 ? '99+' : totalNotifications}
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-1 sm:gap-2 sm:pl-2 border-l">
            <div className="text-right hidden sm:block mr-4">
              <p className="text-sm font-medium">{user?.username || '用户'}</p>
              <p className="text-xs text-muted-foreground">{user?.role || 'player'}</p>
            </div>
            
            {/* 积分与星币：手机端也完整显示，用紧凑尺寸避免顶栏拥挤 */}
            <div className="flex items-center gap-2 sm:gap-2 md:gap-4 mr-1 sm:mr-2 md:mr-4">
              <div className="flex items-center gap-1 sm:gap-2" title="积分">
                <Award className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-yellow-600" />
                <span className="font-medium text-xs sm:text-sm tabular-nums">{user?.points || 0}</span>
              </div>
              <div className="flex items-center gap-1 sm:gap-2" title="星币">
                <Coins className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-600" />
                <span className="font-medium text-xs sm:text-sm tabular-nums">{user?.coins || 0}</span>
              </div>
            </div>
            
            <Button 
              variant="ghost" 
              size="icon" 
              className="h-9 w-9 sm:h-10 sm:w-10 rounded-full p-0 overflow-hidden"
              onClick={() => navigate('/settings')}
              title="个人设置"
            >
              <AvatarDisplay
                src={user?.avatar}
                alt={user?.username || '用户头像'}
                shape="circle"
                className="h-full w-full"
              >
                <User className="w-5 h-5" />
              </AvatarDisplay>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={handleLogout}
              className="h-9 w-9 sm:h-10 sm:w-10 rounded-full text-red-500 hover:text-red-600 hover:bg-red-50"
              title="退出登录"
            >
              <LogOut className="w-5 h-5" />
            </Button>
          </div>
        </div>
      </div>
    </header>
  )
}
