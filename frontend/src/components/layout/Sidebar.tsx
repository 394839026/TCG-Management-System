import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { tournamentService } from '@/services/api'
import { cn } from '@/lib/utils'
import { useAuth } from '@/contexts/AuthContext'
import { useResponsive } from '@/hooks/useResponsive'
import { featureFlags } from '@/config/features'
import {
  LayoutDashboard,
  CreditCard,
  Users,
  Store,
  Repeat,
  MessageCircle,
  Users2,
  Heart,
  Settings,
  LogOut,
  Shield,
  UserPlus,
  Sparkles,
  Database,
  ShoppingCart,
  UsersRound,
  Crown,
  Bell,
  Trophy,
  ListTodo,
  Store as StoreIcon,
  User,
  Wrench,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Settings as SettingsIcon,
  History,
  Layers,
  Swords,
  Music,
  Backpack,
  ScrollText,
  X,
  CalendarDays,
  PackageCheck,
  Truck,
  ShieldAlert,
  Flag,
} from 'lucide-react'

const navigationGroups = [
  {
    id: 'system',
    label: '系统',
    icon: Settings,
    items: [
      { name: '公告中心', href: '/announcements', icon: Bell },
      { name: '个人中心', href: '/dashboard', icon: LayoutDashboard },
      { name: '产品发售日历', href: '/product-releases', icon: CalendarDays },
      { name: '预定接龙', href: '/preorders', icon: PackageCheck },
      { name: '赛事清单', href: '/tournament-rewards', icon: Trophy, badgeKey: 'tournament' },
      { name: '意见反馈', href: '/feedback', icon: ShieldAlert },
    ],
  },
  {
    id: 'cards',
    label: '我的卡牌',
    icon: CreditCard,
    items: [
      { name: '电子卡册', href: '/inventory', icon: CreditCard },
      { name: '我的背包', href: '/backpack', icon: Backpack },
      { name: '卡组', href: '/decks', icon: Crown },
      { name: '任务中心', href: '/tasks', icon: Trophy },
      { name: '悬赏令', href: '/bounties', icon: ScrollText },
      { name: '对战工具', href: '/battle-tools', icon: Swords },
      { name: '抽卡模拟器', href: '/gacha', icon: Sparkles },
    ],
  },
  {
    id: 'social',
    label: '社交',
    icon: UsersRound,
    items: [
      { name: '好友系统', href: '/friends', icon: Users2 },
      { name: '消息中心', href: '/messages', icon: MessageCircle },
      { name: '战队', href: '/teams', icon: Users },
    ],
  },
  {
    id: 'trade',
    label: '交易',
    icon: ShoppingCart,
    items: [
      { name: '店铺列表', href: '/shops', icon: Store },
      { name: '星网订单', href: '/marketplace', icon: Repeat },
      { name: '我的订单与收藏', href: '/favorites', icon: Heart },
      { name: '智库兑换中心', href: '/platform-store', icon: ShoppingCart },
      { name: '寄存转交', href: '/consignments', icon: PackageCheck },
      { name: '快捷运输', href: '/transport', icon: Truck },
    ],
  },
]

const userNavigation = navigationGroups.flatMap(group => group.items)

const adminNavigation = [
  { name: '数据分析', href: '/analytics', icon: History },
  { name: '群聊管理', href: '/group-chats', icon: UsersRound },
  { name: '任务管理', href: '/task-management', icon: ListTodo },
  { name: '悬赏令管理', href: '/bounty-management', icon: ScrollText },
  { name: '智库兑换窗口管理', href: '/platform-store-management', icon: StoreIcon },
  { name: '卡片类型管理', href: '/card-type-management', icon: Layers },
  { name: '抽卡概率管理', href: '/gacha-probability', icon: SettingsIcon },
  { name: '音乐管理', href: '/music-management', icon: Music },
  { name: '反馈管理', href: '/feedback-management', icon: Flag },
  { name: '操作日志', href: '/operation-logs', icon: ScrollText },
]

const superadminNavigation = [
  { name: '权限管理', href: '/permissions', icon: Shield },
  { name: '库存模板数据管理', href: '/inventory-data-management', icon: Database },
]

interface SidebarProps {
  className?: string
  collapsed?: boolean
  onToggle?: () => void
}

export function Sidebar({ className, collapsed = false, onToggle }: SidebarProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const { isMobile } = useResponsive()
  const [isOpen, setIsOpen] = useState(false) // 用于移动端侧边栏开关
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    cards: true,
    social: true,
    trade: true,
    system: false,
  })

  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin'
  const isSuperadmin = user?.role === 'superadmin'

  const { data: tournamentRewards } = useQuery({
    queryKey: ['tournament-my-rewards'],
    queryFn: () => tournamentService.getMyRewards(),
    enabled: Boolean(user),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  })
  const tournamentUnread = tournamentRewards?.stats?.unreadCount || 0

  // 监听collapsed状态变化，在移动端打开/关闭侧边栏
  useEffect(() => {
    if (isMobile) {
      setIsOpen(!collapsed)
    }
  }, [collapsed, isMobile])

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

  const handleToggle = () => {
    if (isMobile) {
      setIsOpen(!isOpen)
    }
    onToggle?.()
  }

  // 检查是否在管理页面
  const isOnAdminPage = [
    '/analytics',
    '/group-chats',
    '/task-management',
    '/bounty-management',
    '/platform-store-management',
    '/card-type-management',
    '/permissions',
    '/inventory-data-management',
    '/gacha-probability',
    '/music-management',
    '/feedback-management',
    '/operation-logs'
  ].some(path => location.pathname.startsWith(path))

  // 由当前路由派生左侧页签（0: 用户页, 1: 管理页），避免刷新/重挂载/路径切换后高亮漂移
  const activeTab = isAdmin && isOnAdminPage ? 1 : 0

  // 当前路由所在分组自动展开，保证深链接进入时菜单可见
  useEffect(() => {
    const activeGroup = navigationGroups.find(group =>
      group.items.some(item => location.pathname.startsWith(item.href))
    )
    if (activeGroup) {
      setOpenGroups(prev => prev[activeGroup.id] ? prev : { ...prev, [activeGroup.id]: true })
    }
  }, [location.pathname])

  // 移动端点击导航项后关闭侧边栏
  const handleNavClick = () => {
    if (isMobile) {
      setIsOpen(false)
    }
  }

  // 显示的导航项
  const currentNavigation = (activeTab === 0
    ? userNavigation
    : [...adminNavigation, ...(isSuperadmin ? superadminNavigation : [])])
    .filter(item => featureFlags.gacha || item.href !== '/gacha-probability')

  const toggleGroup = (id: string) => {
    setOpenGroups(prev => ({ ...prev, [id]: !prev[id] }))
  }

  const renderNavItem = (item: { name: string; href: string; icon: React.ElementType; badgeKey?: string }) => {
    const isActive = location.pathname.startsWith(item.href)
    const badge = item.badgeKey === 'tournament' ? tournamentUnread : 0
    return (
      <Link
        key={item.name}
        to={item.href}
        onClick={handleNavClick}
        className={cn(
          'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-200',
          isActive
            ? (activeTab === 1
                ? 'bg-red-500/20 text-red-500 shadow-sm'
                : 'bg-primary/20 text-primary shadow-sm')
            : 'text-sidebar-foreground/70 hover:bg-sidebar-border/30 hover:text-sidebar-foreground',
          collapsed && 'justify-center'
        )}
        title={collapsed ? item.name : undefined}
      >
        <span className="relative inline-flex shrink-0">
          <item.icon className="w-5 h-5" />
          {badge > 0 && (
            <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold leading-4 text-center shadow-sm">
              {badge > 99 ? '99+' : badge}
            </span>
          )}
        </span>
        {!collapsed && <span>{item.name}</span>}
      </Link>
    )
  }

  const renderNavigation = () => {
    if (activeTab === 1 || collapsed) {
      return currentNavigation.map(renderNavItem)
    }

    return navigationGroups.map(group => {
      const items = group.items.filter(item =>
        featureFlags.gacha || item.href !== '/gacha-probability'
      )
      if (items.length === 0) return null
      const isOpen = openGroups[group.id] ?? true
      const hasActive = items.some(item => location.pathname.startsWith(item.href))
      return (
        <div key={group.id} className="space-y-1">
          <button
            onClick={() => toggleGroup(group.id)}
            className={cn(
              'w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold uppercase tracking-wide transition-colors',
              hasActive
                ? 'text-primary'
                : 'text-sidebar-foreground/50 hover:text-sidebar-foreground/80 hover:bg-sidebar-border/20'
            )}
          >
            <group.icon className="w-4 h-4" />
            <span className="flex-1 text-left">{group.label}</span>
            <ChevronDown className={cn('w-4 h-4 transition-transform', !isOpen && '-rotate-90')} />
          </button>
          {isOpen && <div className="space-y-1 pl-2">{items.map(renderNavItem)}</div>}
        </div>
      )
    })
  }

  // 移动端遮罩层
  const MobileOverlay = () => (
    isMobile && isOpen && (
      <div 
        className="fixed inset-0 bg-black/50 z-30"
        onClick={() => setIsOpen(false)}
      />
    )
  )

  // 移动端侧边栏
  if (isMobile) {
    return (
      <>
        <MobileOverlay />
        <aside
          className={cn(
            'fixed left-0 top-0 z-50 flex h-screen w-64 flex-col bg-sidebar border-r border-sidebar-border transition-transform duration-300 ease-in-out',
            isOpen ? 'translate-x-0' : '-translate-x-full',
            className
          )}
        >
          {/* Logo 和关闭按钮 */}
          <div className="flex items-center justify-between px-6 py-5 border-b border-sidebar-border">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary to-accent flex items-center justify-center">
                <span className="text-white font-bold text-lg">TCG</span>
              </div>
              <div>
                <h1 className="text-sm text-sidebar-foreground font-semibold truncate whitespace-nowrap">星轨 · Starlane</h1>
                <p className="text-xs text-sidebar-foreground/60">{user?.username || '玩家'}</p>
              </div>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              className="p-2 rounded-lg hover:bg-sidebar-border/30 text-sidebar-foreground/70 hover:text-sidebar-foreground"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* 页签切换 */}
          {isAdmin && (
            <div className="flex items-center justify-center px-4 py-2 border-b border-sidebar-border gap-1">
              <button
                onClick={() => {
                  if (isOnAdminPage) {
                    navigate('/dashboard')
                  }
                }}
                className={cn(
                  'flex-1 flex items-center justify-center gap-1 px-3 py-1.5 rounded-md text-sm font-medium transition-colors',
                  activeTab === 0
                    ? 'bg-primary/20 text-primary'
                    : 'text-sidebar-foreground/70 hover:bg-sidebar-border/30 hover:text-sidebar-foreground'
                )}
              >
                <User className="w-4 h-4" />
                <span>用户</span>
              </button>
              <button
                onClick={() => {
                  if (!isOnAdminPage) {
                    navigate('/group-chats')
                  }
                }}
                className={cn(
                  'flex-1 flex items-center justify-center gap-1 px-3 py-1.5 rounded-md text-sm font-medium transition-colors',
                  activeTab === 1
                    ? 'bg-red-500/20 text-red-500'
                    : 'text-sidebar-foreground/70 hover:bg-sidebar-border/30 hover:text-sidebar-foreground'
                )}
              >
                <Wrench className="w-4 h-4" />
                <span>管理</span>
              </button>
            </div>
          )}

          {/* Navigation */}
          <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-4 scrollbar-thin">
            {renderNavigation()}
          </nav>

          {/* Bottom actions */}
          <div className="px-3 py-4 border-t border-sidebar-border space-y-1">
            <Link
              to="/settings"
              onClick={handleNavClick}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-sidebar-foreground/70 hover:bg-sidebar-border/30 hover:text-sidebar-foreground transition-colors"
            >
              <Settings className="w-5 h-5" />
              <span>设置</span>
            </Link>
            <button
              onClick={() => {
                handleNavClick()
                handleLogout()
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-red-400 hover:bg-red-500/10 transition-colors"
            >
              <LogOut className="w-5 h-5" />
              <span>退出登录</span>
            </button>
          </div>
        </aside>
      </>
    )
  }

  // 桌面端侧边栏
  return (
    <aside
      className={cn(
        'fixed left-0 top-0 z-40 flex h-screen flex-col bg-sidebar border-r border-sidebar-border transition-all duration-300 ease-in-out',
        collapsed ? 'w-16' : 'w-64',
        className
      )}
    >
      {/* Logo */}
      <div className="flex items-center gap-3 px-4 py-5 border-b border-sidebar-border">
        <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary to-accent flex items-center justify-center flex-shrink-0">
          <span className="text-white font-bold text-lg">TCG</span>
        </div>
        {!collapsed && (
          <div className="overflow-hidden">
            <h1 className="text-sm text-sidebar-foreground font-semibold truncate">星轨 · Starlane</h1>
            <p className="text-xs text-sidebar-foreground/60 truncate">{user?.username || '玩家'}</p>
          </div>
        )}
      </div>

      {/* 折叠按钮 */}
      <button
        onClick={handleToggle}
        className="absolute -right-3 top-20 w-6 h-6 bg-sidebar rounded-full border border-sidebar-border flex items-center justify-center text-sidebar-foreground/70 hover:text-sidebar-foreground shadow-sm hover:shadow-md transition-all"
      >
        {collapsed ? (
          <ChevronRight className="w-4 h-4" />
        ) : (
          <ChevronLeft className="w-4 h-4" />
        )}
      </button>

      {/* 页签切换 - 只对管理员显示 */}
      {isAdmin && !collapsed && (
        <div className="flex items-center justify-center px-4 py-2 border-b border-sidebar-border gap-1">
          <button
            onClick={() => {
              if (isOnAdminPage) {
                navigate('/dashboard')
              }
            }}
            className={cn(
              'flex-1 flex items-center justify-center gap-1 px-3 py-1.5 rounded-md text-sm font-medium transition-colors',
              activeTab === 0
                ? 'bg-primary/20 text-primary'
                : 'text-sidebar-foreground/70 hover:bg-sidebar-border/30 hover:text-sidebar-foreground'
            )}
          >
            <User className="w-4 h-4" />
            <span>用户</span>
          </button>
          <button
            onClick={() => {
              if (!isOnAdminPage) {
                navigate('/group-chats')
              }
            }}
            className={cn(
              'flex-1 flex items-center justify-center gap-1 px-3 py-1.5 rounded-md text-sm font-medium transition-colors',
              activeTab === 1
                ? 'bg-red-500/20 text-red-500'
                : 'text-sidebar-foreground/70 hover:bg-sidebar-border/30 hover:text-sidebar-foreground'
            )}
          >
            <Wrench className="w-4 h-4" />
            <span>管理</span>
          </button>
        </div>
      )}

      {/* Navigation */}
      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-4 scrollbar-thin">
        {renderNavigation()}
      </nav>

      {/* Bottom actions */}
      <div className={cn('px-3 py-4 border-t border-sidebar-border space-y-1', collapsed && 'px-2')}>
        <Link
          to="/settings"
          className={cn(
            'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-sidebar-foreground/70 hover:bg-sidebar-border/30 hover:text-sidebar-foreground transition-colors',
            collapsed && 'justify-center px-0'
          )}
          title={collapsed ? '设置' : undefined}
        >
          <Settings className={cn('w-5 h-5', collapsed && 'mx-auto')} />
          {!collapsed && <span>设置</span>}
        </Link>
        <button
          onClick={handleLogout}
          className={cn(
            'w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-red-400 hover:bg-red-500/10 transition-colors',
            collapsed && 'justify-center px-0'
          )}
          title={collapsed ? '退出登录' : undefined}
        >
          <LogOut className={cn('w-5 h-5', collapsed && 'mx-auto')} />
          {!collapsed && <span>退出登录</span>}
        </button>
      </div>
    </aside>
  )
}
