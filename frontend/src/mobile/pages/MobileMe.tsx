import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BarChart3, CalendarDays, ChevronRight, Copy, Gift, Package, Settings, Shield, Sparkles, Store, Swords, Target, Ticket, Trophy, Truck, LogOut } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmSheet, MButton, TrustBadge } from '@/components/mobile'
import { useAuth } from '@/contexts/AuthContext'
import { useMobileTheme } from '@/mobile/theme'

function compactNum(n: number): string {
  if (n >= 1e8) return (n / 1e8).toFixed(2).replace(/\.?0+$/, '') + ' 亿'
  if (n >= 1e4) return (n / 1e4).toFixed(1).replace(/\.0$/, '') + ' 万'
  return n.toLocaleString('zh-CN')
}

export default function MobileMe() {
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const theme = useMobileTheme()
  const [logoutOpen, setLogoutOpen] = useState(false)

  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin'
  const level = user?.level || 1
  const exp = user?.exp || 0
  const expNeeded = user?.expNeeded || (level >= 100 ? Infinity : 100)
  const expPct = expNeeded === Infinity || !Number.isFinite(expNeeded) ? 100 : Math.min(100, Math.floor((exp / expNeeded) * 100))
  const reputation = user?.reputation

  const copyUid = async () => {
    try {
      await navigator.clipboard.writeText(user?.uid || '')
      toast.success('UID 已复制')
    } catch {
      toast.error('复制失败，请长按选择')
    }
  }

  const entries = [
    { label: '设置', desc: '资料 / 外观 / 通知', icon: Settings, to: '/m/settings' },
    { label: '我的背包', desc: '券码与兑换物品', icon: Package, to: '/m/album?seg=bag' },
    { label: '凭码领取', desc: '输入寄存码领取物品', icon: Ticket, to: '/m/pickup' },
    { label: '寄存转交', desc: '寄存清单与转交码', icon: Ticket, to: '/m/consignments' },
    { label: '快捷运输', desc: '牌店间发车与中转接力', icon: Truck, to: '/m/transport' },
    { label: '订单与收藏', desc: '购买记录与关注挂单', icon: Package, to: '/m/orders' },
    { label: '好友', desc: '好友列表与申请', icon: Shield, to: '/m/friends' },
    { label: '战队', desc: '我的战队与邀请', icon: Shield, to: '/m/teams' },
    { label: '战队邀请', desc: '待处理的入队邀请', icon: Ticket, to: '/m/team-invites' },
    { label: '公告中心', desc: '系统公告与活动', icon: Shield, to: '/m/announcements' },
    { label: '任务中心', desc: '每日 / 每周 / 成就奖励', icon: Target, to: '/m/tasks' },
    { label: '悬赏令', desc: '接取悬赏与提交凭证', icon: Trophy, to: '/m/bounties' },
    { label: '对战工具', desc: '符文战场 / 影之诗计分', icon: Swords, to: '/m/battle-tools' },
    { label: '抽卡模拟器', desc: '模拟抽卡与概率预览', icon: Sparkles, to: '/m/gacha' },
    { label: '积分商城', desc: '用积分兑换商品', icon: Gift, to: '/m/platform-store' },
    { label: '发售日历', desc: '关注即将发售的产品', icon: CalendarDays, to: '/m/product-releases' },
    { label: '官网与门店', desc: '业务布局 / 线下牌店 / 展会合作', icon: Store, to: '/' },
    ...(isAdmin ? [{ label: '管理速览', desc: '数据 / 权限 / 管理页引导', icon: BarChart3, to: '/m/analytics' }] : []),
  ]

  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <div className="mb-3 flex items-baseline justify-between">
        <h1 className="text-m-xl font-extrabold tracking-tight">我的</h1>
        <span className="text-m-2xs text-m-text3">账号与资产</span>
      </div>

      {/* 用户卡 */}
      <section className="mb-3.5 rounded-m-lg border border-m-line bg-gradient-to-br from-m-surface2 to-m-surface p-4">
        <div className="flex items-center gap-3.5">
          <div className="grid h-[60px] w-[60px] flex-none place-items-center overflow-hidden rounded-full border border-m-line2 bg-m-surface3 text-m-2xl font-black text-m-brand">
            {user?.avatar ? <img src={user.avatar} alt="" className="h-full w-full object-cover" /> : (user?.username || '玩').slice(0, 1)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-m-lg font-extrabold">{user?.username || '玩家'}</h2>
              <span className="flex-none rounded-md bg-m-brand/15 px-1.5 py-0.5 text-m-2xs font-bold text-m-brand">Lv.{level}</span>
            </div>
            <button
              type="button"
              onClick={copyUid}
              className="mt-1.5 flex min-h-[28px] items-center gap-1 text-m-xs text-m-text3"
              aria-label="复制 UID"
            >
              <span className="tabular-nums">UID {user?.uid || '—'}</span>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
        {reputation && reputation.count > 0 ? (
          <div className="mt-3 border-t border-m-line pt-3">
            <TrustBadge score={Number(reputation.average || 0)} goodRate={Number(reputation.positiveRate || 0)} deals={Number(reputation.dealCount || 0)} size="md" />
          </div>
        ) : (
          <p className="mt-3 border-t border-m-line pt-3 text-m-xs text-m-text3">暂无成交评价</p>
        )}
      </section>

      {/* 资产行 */}
      <section className="mb-3.5 rounded-m-md border border-m-line bg-m-surface p-3.5">
        <div className="grid grid-cols-3 divide-x divide-m-line text-center">
          <div className="px-1">
            <p className="text-m-lg font-extrabold leading-tight text-m-gold tabular-nums">{compactNum(user?.coins || 0)}</p>
            <p className="mt-1 text-m-2xs text-m-text3">星币</p>
          </div>
          <div className="px-1">
            <p className="text-m-lg font-extrabold leading-tight text-m-brand tabular-nums">{compactNum(user?.points || 0)}</p>
            <p className="mt-1 text-m-2xs text-m-text3">积分</p>
          </div>
          <div className="px-1">
            <p className="text-m-lg font-extrabold leading-tight tabular-nums">{compactNum(exp)}</p>
            <p className="mt-1 text-m-2xs text-m-text3">等级经验</p>
          </div>
        </div>
        <div className="mt-3">
          <div className="mb-1 flex justify-between text-m-2xs text-m-text3 tabular-nums">
            <span>距下一级</span>
            <span>{exp} / {expNeeded === Infinity ? 'MAX' : expNeeded}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-m-surface3">
            <div className="h-full rounded-full bg-gradient-to-r from-m-brand to-[#B18CFF]" style={{ width: `${expPct}%` }} />
          </div>
        </div>
      </section>

      {/* 入口列表 */}
      <div className="overflow-hidden rounded-m-md border border-m-line bg-m-surface">
        {entries.map(({ label, desc, icon: Icon, to }) => (
          <button
            key={label}
            type="button"
            onClick={() => navigate(to)}
            className="flex min-h-[60px] w-full items-center gap-3 border-b border-m-line px-3.5 py-3 text-left last:border-b-0"
          >
            <span className="grid h-10 w-10 flex-none place-items-center rounded-[12px] bg-m-brand/15 text-m-brand">
              <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-m-sm font-bold">{label}</span>
              <span className="mt-0.5 block truncate text-m-2xs text-m-text3">{desc}</span>
            </span>
            <ChevronRight className="h-4 w-4 flex-none text-m-text3" aria-hidden="true" />
          </button>
        ))}
      </div>

      <p className="mt-3 text-center text-m-xs text-m-text3">更多功能请在电脑上使用</p>

      <MButton variant="ghost" block className="mt-5" onClick={() => setLogoutOpen(true)}>
        <LogOut className="h-4 w-4" />退出登录
      </MButton>
      <p className="mt-4 text-center text-m-2xs text-m-text3">星沉 · 星轨 · Starlane <Sparkles className="inline h-3 w-3" aria-hidden="true" /></p>

      <ConfirmSheet
        open={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        theme={theme}
        danger
        title="退出登录？"
        description="退出后需要重新登录才能查看卡册与消息。"
        confirmText="退出"
        onConfirm={() => {
          logout()
          setLogoutOpen(false)
          navigate('/m/login', { replace: true })
          window.setTimeout(() => {
            if (!window.location.pathname.startsWith('/m/login')) {
              window.location.replace('/m/login')
            }
          }, 300)
        }}
      />
    </div>
  )
}
