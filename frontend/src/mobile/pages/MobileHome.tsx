import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bell,
  BookOpen,
  CalendarCheck,
  ChevronRight,
  Coins,
  Layers,
  MessageSquare,
  Package,
  Sparkles,
  Store,
  Swords,
  Users,
  ShoppingBag,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  EmptyState,
  ErrorState,
  OfflineBanner,
  Skeleton,
} from '@/components/mobile'
import { activityService, type Activity } from '@/services/activity'
import { inventoryService } from '@/services/inventory'
import { levelSystemService } from '@/services/levelSystem'
import { authService } from '@/services/auth'
import { messageService, notificationService } from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'
import { checkInResetTime, formatCountdown } from '@/lib/checkInReset'

function compactNum(n: number): string {
  if (n >= 1e8) return (n / 1e8).toFixed(2).replace(/\.?0+$/, '') + ' 亿'
  if (n >= 1e4) return (n / 1e4).toFixed(1).replace(/\.0$/, '') + ' 万'
  return n.toLocaleString('zh-CN')
}

function greeting(): string {
  const h = new Date().getHours()
  if (h < 12) return '早上好'
  if (h < 18) return '下午好'
  return '晚上好'
}

function relativeTime(iso?: string): string {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return iso
  const diff = Date.now() - t
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`
  return new Date(t).toLocaleDateString('zh-CN')
}

const ACTIVITY_ICON: Record<Activity['type'], LucideIcon> = {
  inventory: Layers,
  trade: Store,
  deck: Swords,
  team: Users,
  shop: ShoppingBag,
  friend: Users,
}

export default function MobileHome() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user, setUser } = useAuth()

  const statsQuery = useQuery({
    queryKey: ['inventoryStats'],
    queryFn: () => inventoryService.getStats(),
    retry: 1,
    refetchInterval: 30000,
  })
  const activitiesQuery = useQuery({
    queryKey: ['recentActivities'],
    queryFn: () => activityService.getRecent(),
    retry: 1,
  })
  const notifyQuery = useQuery({
    queryKey: ['unreadNotificationsCount'],
    queryFn: () => notificationService.getUnreadCount(),
  })
  const unreadMessagesQuery = useQuery({
    queryKey: ['unreadMessagesCount'],
    queryFn: () => messageService.getUnreadCount(),
  })

  const checkInMutation = useMutation({
    mutationFn: levelSystemService.checkIn,
    onSuccess: (result) => {
      toast.success(result?.message || '签到成功')
      if (user) {
        const updatedUser = {
          ...user,
          exp: result?.data?.newExp ?? user.exp,
          level: result?.data?.newLevel ?? user.level,
          canCheckIn: false,
          totalCheckIns: result?.data?.totalCheckIns ?? user.totalCheckIns,
          coins: (user.coins || 0) + 1000,
        }
        setUser(updatedUser)
        authService.setAuth(localStorage.getItem('token') || '', updatedUser)
      }
      queryClient.invalidateQueries({ queryKey: ['inventoryStats'] })
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      queryClient.invalidateQueries({ queryKey: ['unreadNotificationsCount'] })
    },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string } } }
      toast.error(e?.response?.data?.message || '签到失败，请稍后重试')
    },
  })

  const stats = statsQuery.data?.data
  const activities = activitiesQuery.data?.data || []
  const unreadNotify = Number(notifyQuery.data?.count ?? notifyQuery.data?.data?.count ?? 0)
  const unreadMessages = Number(unreadMessagesQuery.data?.count ?? unreadMessagesQuery.data?.data?.count ?? 0)
  const canCheckIn = user?.canCheckIn !== undefined ? user.canCheckIn : true
  const [checkInCountdown, setCheckInCountdown] = useState(() =>
    formatCountdown(checkInResetTime(user?.checkInResetAt) - Date.now())
  )
  useEffect(() => {
    const tick = () => setCheckInCountdown(formatCountdown(checkInResetTime(user?.checkInResetAt) - Date.now()))
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [user?.checkInResetAt])
  const level = user?.level || 1
  const exp = user?.exp || 0
  const expNeeded = level >= 100 ? Infinity : 100
  const expPct = level >= 100 ? 100 : Math.min(100, Math.floor((exp / expNeeded) * 100))
  const isLoading = statsQuery.isLoading && activitiesQuery.isLoading
  const hasError = statsQuery.isError || activitiesQuery.isError

  const quickEntries: Array<{ label: string; sub: string; to: string; icon: LucideIcon; tone: string }> = [
    { label: '卡册', sub: '我的卡牌', to: '/m/album', icon: BookOpen, tone: 'bg-m-brand/15 text-m-brand' },
    { label: '卡组', sub: '卡组收藏', to: '/m/album?seg=decks', icon: Swords, tone: 'bg-[#B18CFF]/15 text-[#B18CFF]' },
    { label: '星网', sub: '逛逛挂单', to: '/m/market', icon: Store, tone: 'bg-m-gold/15 text-m-gold' },
    { label: '背包', sub: '券码与物品', to: '/m/album?seg=bag', icon: Package, tone: 'bg-m-cyan/15 text-m-cyan' },
  ]

  return (
    <div className="px-4 pb-4 pt-[calc(14px+env(safe-area-inset-top))]">
      {/* 顶部问候 + 通知铃铛 */}
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-m-xs text-m-text3">{greeting()}</p>
          <h1 className="truncate text-m-xl font-extrabold tracking-tight">{user?.username || '玩家'}</h1>
        </div>
        <button
          type="button"
          aria-label={unreadNotify > 0 ? `消息通知，${unreadNotify} 条未读` : '消息通知'}
          onClick={() => navigate('/m/messages')}
          className="relative grid h-11 w-11 flex-none place-items-center rounded-full border border-m-line bg-m-surface2 text-m-text"
        >
          <Bell className="h-[20px] w-[20px]" aria-hidden="true" />
          {unreadNotify > 0 ? (
            <span className="absolute right-1 top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-m-danger px-1 text-[10px] font-extrabold leading-none text-white tabular-nums">
              {unreadNotify > 99 ? '99+' : unreadNotify}
            </span>
          ) : null}
        </button>
      </div>

      {statsQuery.isError && stats ? (
        <OfflineBanner className="mb-3" text="部分数据暂未同步，当前显示上次同步的内容" />
      ) : null}
      {activitiesQuery.isError && activities.length > 0 ? (
        <OfflineBanner className="mb-3" text="动态暂未同步，当前显示上次同步的内容" />
      ) : null}

      {isLoading ? (
        <div className="space-y-4" role="status" aria-busy="true" aria-label="正在加载首页">
          <Skeleton className="h-[38px] w-full rounded-2xl" />
          <Skeleton className="h-[164px] w-full rounded-m-lg" />
          <div className="grid grid-cols-4 gap-2.5">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[92px] rounded-m-md" />)}
          </div>
          <Skeleton className="h-[110px] w-full rounded-m-lg" />
        </div>
      ) : hasError && !stats && activities.length === 0 ? (
        <ErrorState
          title="首页没能加载出来"
          message="网络可能不太稳定，点一下重新加载试试"
          onRetry={() => { statsQuery.refetch(); activitiesQuery.refetch() }}
        />
      ) : (
        <>
          {/* 待办条：只放当前确实可操作的项 */}
          <div className="-mx-4 mb-3.5 flex gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {unreadMessages > 0 ? (
              <button
                type="button"
                onClick={() => navigate('/m/messages')}
                className="flex min-h-[46px] flex-none items-center gap-2.5 rounded-[14px] border border-m-line bg-m-surface px-3.5 py-2 text-left"
              >
                <span className="grid h-8 w-8 flex-none place-items-center rounded-[10px] bg-m-brand/15 text-m-brand">
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-m-sm font-bold tabular-nums">{unreadMessages} 条未读消息</span>
                  <span className="block text-m-2xs text-m-text3">去消息里看看</span>
                </span>
              </button>
            ) : null}
            <button
              type="button"
              disabled={!canCheckIn || checkInMutation.isPending}
              onClick={() => checkInMutation.mutate()}
              className="flex min-h-[46px] flex-none items-center gap-2.5 rounded-[14px] border border-m-line bg-m-surface px-3.5 py-2 text-left disabled:opacity-70"
            >
              <span className="grid h-8 w-8 flex-none place-items-center rounded-[10px] bg-m-gold/15 text-m-gold">
                <CalendarCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-m-sm font-bold">
                  {checkInMutation.isPending ? '签到中…' : !canCheckIn ? '今日已签到' : '每日签到'}
                </span>
                <span className="block text-m-2xs text-m-text3">
                  {!canCheckIn ? `0 点整重置 · 还剩 ${checkInCountdown}` : '领取今日经验与星币'}
                </span>
              </span>
            </button>
          </div>

          {/* 资产卡 */}
          <section className="mb-3.5 overflow-hidden rounded-m-lg border border-m-line bg-gradient-to-br from-m-surface2 via-m-surface to-m-surface p-4 shadow-m-card">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="grid h-7 w-7 place-items-center rounded-[9px] bg-m-brand/20 text-m-brand">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="text-m-sm font-extrabold">Lv.{level} 星轨收藏家</span>
              </div>
              <span className="text-m-2xs text-m-text3 tabular-nums">经验 {compactNum(exp)} / {expNeeded === Infinity ? 'MAX' : expNeeded}</span>
            </div>
            <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-m-surface3">
              <div className="h-full rounded-full bg-gradient-to-r from-m-brand to-[#B18CFF]" style={{ width: `${expPct}%` }} />
            </div>
            <div className="grid grid-cols-3 divide-x divide-m-line text-center">
              <div className="px-1">
                <p className="text-m-xl font-extrabold leading-tight tabular-nums">{compactNum(stats?.totalQuantity ?? stats?.totalItems ?? 0)}</p>
                <p className="mt-1 text-m-2xs text-m-text3">卡牌总数（张）</p>
              </div>
              <div className="px-1">
                <p className="flex items-center justify-center gap-1 text-m-xl font-extrabold leading-tight tabular-nums text-m-gold">
                  <Coins className="h-4 w-4 flex-none" aria-hidden="true" />
                  {compactNum(user?.coins || 0)}
                </p>
                <p className="mt-1 text-m-2xs text-m-text3">星币</p>
              </div>
              <div className="px-1">
                <p className="text-m-xl font-extrabold leading-tight tabular-nums text-m-brand">{compactNum(user?.points || 0)}</p>
                <p className="mt-1 text-m-2xs text-m-text3">积分</p>
              </div>
            </div>
          </section>

          {/* 快捷入口 4 宫格 */}
          <div className="mb-5 grid grid-cols-4 gap-2.5">
            {quickEntries.map(({ label, sub, to, icon: Icon, tone }) => (
              <button
                key={label}
                type="button"
                onClick={() => navigate(to)}
                className="flex min-h-[82px] flex-col items-center justify-center gap-1.5 rounded-m-md border border-m-line bg-m-surface px-1 py-2.5"
              >
                <span className={`grid h-9 w-9 place-items-center rounded-[12px] ${tone}`}>
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                </span>
                <span className="text-m-sm font-bold leading-none">{label}</span>
                <span className="truncate text-m-2xs leading-none text-m-text3">{sub}</span>
              </button>
            ))}
          </div>

          {/* 公告入口 */}
          <button
            type="button"
            onClick={() => navigate('/m/announcements')}
            className="mb-4 flex min-h-[46px] w-full items-center gap-2.5 rounded-[13px] border border-m-line bg-m-surface px-3.5 text-left"
          >
            <span className="grid h-8 w-8 flex-none place-items-center rounded-[10px] bg-m-gold/15 text-m-gold">
              <Bell className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1 truncate text-m-sm font-semibold">公告中心 · 查看最新活动与系统通知</span>
            <ChevronRight className="h-4 w-4 flex-none text-m-text3" aria-hidden="true" />
          </button>

          {/* 最近动态 */}
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-m-base font-extrabold">最近动态</h2>
            <span className="text-m-2xs text-m-text3">最近 {Math.min(activities.length, 8)} 条</span>
          </div>
          {activities.length === 0 ? (
            <EmptyState
              icon={Sparkles}
              title="还没有动态"
              description="收藏卡牌、整理卡组或完成交易后，这里会记录你的动作。"
              className="py-8"
            />
          ) : (
            <div className="overflow-hidden rounded-m-md border border-m-line bg-m-surface">
              {activities.slice(0, 8).map((a, idx) => {
                const Icon = ACTIVITY_ICON[a.type] || Layers
                return (
                  <div key={a._id || idx} className="flex items-center gap-3 border-b border-m-line px-3.5 py-3 last:border-b-0">
                    <span className="grid h-9 w-9 flex-none place-items-center rounded-[11px] bg-m-surface3 text-m-brand">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-m-sm font-semibold">{a.action}{a.item ? ` · ${a.item}` : ''}</p>
                      <p className="text-m-2xs text-m-text3">{relativeTime(a.createdAt || a.time)}</p>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}
    </div>
  )
}
