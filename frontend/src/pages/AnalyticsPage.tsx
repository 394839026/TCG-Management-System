import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  AreaChart, Area, PieChart, Pie, Cell, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import { Download, Users, Activity, Award, BarChart3, UserCheck, Store, MessageSquare, ShoppingCart, ArrowLeftRight, ScrollText, BookOpen, Layers } from 'lucide-react'
import { analyticsService } from '@/services/api'
import { toast } from 'sonner'
import { AsyncState } from '@/components/common/AsyncState'

const ROLE_LABELS: Record<string, string> = {
  user: '普通用户', admin: '管理员', superadmin: '超级管理员',
}
const TYPE_LABELS: Record<string, string> = {
  personal: '个人', team: '战队', shop: '店铺',
}
const ROLE_COLORS: Record<string, string> = {
  user: '#6366f1', admin: '#f59e0b', superadmin: '#a855f7',
}
const LEVEL_COLORS = ['#22c55e', '#3b82f6', '#f59e0b', '#a855f7']
const TYPE_COLORS = ['#6366f1', '#14b8a6', '#f97316']
const STATUS_LABELS: Record<string, string> = {
  pending: '待确认', confirmed: '已确认', completed: '已完成', cancelled: '已取消',
}
const TRADE_LABELS: Record<string, string> = {
  sell: '出售', buy: '求购', trade: '交换',
}

// 统计卡片配置
const STAT_CARDS = [
  { key: 'users', label: '平台用户总数', icon: Users, gradient: 'from-blue-500 to-indigo-500', bg: 'bg-blue-500/10', text: 'text-blue-600' },
  { key: 'admins', label: '管理人员', icon: UserCheck, gradient: 'from-purple-500 to-violet-500', bg: 'bg-purple-500/10', text: 'text-purple-600' },
  { key: 'active', label: '近30天活跃', icon: Activity, gradient: 'from-emerald-500 to-teal-500', bg: 'bg-emerald-500/10', text: 'text-emerald-600' },
  { key: 'level', label: '平均等级', icon: Award, gradient: 'from-amber-500 to-orange-500', bg: 'bg-amber-500/10', text: 'text-amber-600' },
]

const tooltipStyle = {
  backgroundColor: 'hsl(var(--card))',
  border: '1px solid hsl(var(--border))',
  borderRadius: '10px',
  boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
  fontSize: '13px',
}

function StatCard({
  label, value, sub, icon: Icon, gradient, bg, text, loading,
}: {
  label: string; value: string | number; sub: string; icon: any
  gradient: string; bg: string; text: string; loading: boolean
}) {
  return (
    <Card className="group relative overflow-hidden border-0 shadow-sm hover:shadow-md transition-all duration-300 hover:-translate-y-0.5">
      <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${gradient}`} />
      <CardHeader className="flex flex-row items-center justify-between pb-2 pt-5">
        <CardDescription className="text-sm font-medium">{label}</CardDescription>
        <div className={`h-11 w-11 rounded-xl ${bg} flex items-center justify-center group-hover:scale-110 transition-transform`}>
          <Icon className={`h-5 w-5 ${text}`} />
        </div>
      </CardHeader>
      <CardContent className="pb-5">
        <div className="text-3xl font-bold tracking-tight">{loading ? '...' : value}</div>
        <p className="text-xs text-muted-foreground mt-1.5">{sub}</p>
      </CardContent>
    </Card>
  )
}

export function AnalyticsPage() {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['analyticsPlatformUsers'],
    queryFn: () => analyticsService.getPlatformUsers(),
    retry: 1,
  })

  const {
    data: overviewData,
    isLoading: overviewLoading,
    isError: overviewError,
    error: overviewErrorValue,
    refetch: refetchOverview,
  } = useQuery({
    queryKey: ['analyticsPlatformOverview'],
    queryFn: () => analyticsService.getPlatformOverview(),
    retry: 1,
  })

  const analytics = data?.data
  const overview = overviewData?.data

  const roleData = (analytics?.byRole || []).map((r: any) => ({
    name: ROLE_LABELS[r._id] || r._id || '未知',
    value: r.count,
    color: ROLE_COLORS[r._id] || '#6b7280',
  }))

  const typeData = (analytics?.byUserType || []).map((r: any, i: number) => ({
    name: TYPE_LABELS[r._id] || r._id || '未知',
    value: r.count,
    color: TYPE_COLORS[i % TYPE_COLORS.length],
  }))

  const levelData = (analytics?.byLevelRange || []).map((r: any) => ({
    range: r._id,
    count: r.count,
  }))

  const registrationData = (analytics?.registrationTrend || []).map((r: any) => ({
    month: r._id,
    count: r.count,
  }))

  const totalUsers = analytics?.overall?.totalUsers || 0
  const adminCount = (analytics?.byRole || [])
    .filter((r: any) => r._id === 'admin' || r._id === 'superadmin')
    .reduce((sum: number, r: any) => sum + r.count, 0)

  const statValues: Record<string, { value: string | number; sub: string }> = {
    users: { value: totalUsers, sub: '全部注册用户' },
    admins: { value: adminCount, sub: '管理员与超级管理员' },
    active: {
      value: analytics?.activity?.month || 0,
      sub: `今日 ${analytics?.activity?.day || 0} · 近7天 ${analytics?.activity?.week || 0}`,
    },
    level: {
      value: (analytics?.overall?.avgLevel || 0).toFixed(1),
      sub: `累计签到 ${analytics?.overall?.totalCheckIns || 0} 次`,
    },
  }

  const handleExport = () => {
    if (!analytics) {
      toast.error('暂无数据可导出')
      return
    }
    const blob = new Blob([JSON.stringify(analytics, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `platform_users_report_${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    toast.success('报告已导出')
  }

  return (
    <div className="space-y-6">
      {/* 页头 */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-indigo-600 via-purple-600 to-fuchsia-600 p-6 text-white shadow-lg">
        <div className="absolute -right-8 -top-12 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
        <div className="absolute -bottom-16 right-24 h-32 w-32 rounded-full bg-white/10 blur-xl" />
        <div className="relative flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-4">
            <div className="h-12 w-12 rounded-xl bg-white/20 backdrop-blur flex items-center justify-center">
              <BarChart3 className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold">数据分析</h1>
              <p className="text-white/80 text-sm mt-0.5">全平台用户数据分析概览</p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleExport}
            disabled={isLoading}
            className="bg-white/20 hover:bg-white/30 text-white border-white/30 backdrop-blur disabled:opacity-60"
          >
            <Download className="w-4 h-4 mr-2" />
            {isLoading ? '处理中…' : '导出报告'}
          </Button>
        </div>
      </div>

      {/* 概览卡片 */}
      <AsyncState
        loading={isLoading}
        error={isError ? error : undefined}
        retry={() => refetch()}
        loadingLabel="正在加载概览数据..."
        skeletonRows={2}
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STAT_CARDS.map((card) => (
            <StatCard
              key={card.key}
              label={card.label}
              value={statValues[card.key].value}
              sub={statValues[card.key].sub}
              icon={card.icon}
              gradient={card.gradient}
              bg={card.bg}
              text={card.text}
              loading={false}
            />
          ))}
        </div>
      </AsyncState>

      {/* 分布图表 */}
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">用户注册趋势</CardTitle>
            <CardDescription>近 6 个月每月新增用户</CardDescription>
          </CardHeader>
          <CardContent>
            <AsyncState
              loading={isLoading}
              error={isError ? error : undefined}
              retry={() => refetch()}
              empty={registrationData.length === 0}
              emptyLabel="暂无数据"
              skeletonRows={3}
            >
              <ResponsiveContainer width="100%" height={170}>
                <AreaChart data={registrationData} margin={{ top: 8, right: 8, left: -26, bottom: 0 }}>
                  <defs>
                    <linearGradient id="regGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#6366f1" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#6366f1" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="4 4" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="month" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} width={42} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => [`${value} 人`, '新增用户']} />
                  <Area
                    type="monotone"
                    dataKey="count"
                    stroke="#6366f1"
                    strokeWidth={2.5}
                    fill="url(#regGradient)"
                    dot={{ r: 3, fill: '#6366f1', strokeWidth: 2, stroke: '#fff' }}
                    activeDot={{ r: 5 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </AsyncState>
          </CardContent>
        </Card>
        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">角色分布</CardTitle>
            <CardDescription>按账号角色统计</CardDescription>
          </CardHeader>
          <CardContent>
            <AsyncState
              loading={isLoading}
              error={isError ? error : undefined}
              retry={() => refetch()}
              empty={roleData.length === 0}
              emptyLabel="暂无数据"
              skeletonRows={3}
            >
              <>
                <ResponsiveContainer width="100%" height={165}>
                  <PieChart>
                    <Pie data={roleData} cx="50%" cy="50%" innerRadius={52} outerRadius={76} paddingAngle={4} dataKey="value" stroke="none">
                      {roleData.map((entry: any, index: number) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => [`${value} 人`, '用户数']} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex justify-center flex-wrap gap-x-4 gap-y-1 -mt-2">
                  {roleData.map((entry: any) => (
                    <span key={entry.name} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="h-2 w-2 rounded-full" style={{ background: entry.color }} />
                      {entry.name} <b className="text-foreground font-medium">{entry.value}</b>
                    </span>
                  ))}
                </div>
              </>
            </AsyncState>
          </CardContent>
        </Card>

        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">等级分布</CardTitle>
            <CardDescription>用户成长结构</CardDescription>
          </CardHeader>
          <CardContent>
            <AsyncState
              loading={isLoading}
              error={isError ? error : undefined}
              retry={() => refetch()}
              empty={levelData.length === 0}
              emptyLabel="暂无数据"
              skeletonRows={3}
            >
              <ResponsiveContainer width="100%" height={180}>
                <BarChart data={levelData} margin={{ top: 8, right: 4, left: -22, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="4 4" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="range" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => [`${value} 人`, '用户数']} cursor={{ fill: 'hsl(var(--muted)/0.3)' }} />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={36}>
                    {levelData.map((_: any, index: number) => (
                      <Cell key={`cell-${index}`} fill={LEVEL_COLORS[index % LEVEL_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </AsyncState>
          </CardContent>
        </Card>

        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">用户类型分布</CardTitle>
            <CardDescription>个人 / 战队 / 店铺账号</CardDescription>
          </CardHeader>
          <CardContent>
            <AsyncState
              loading={isLoading}
              error={isError ? error : undefined}
              retry={() => refetch()}
              empty={typeData.length === 0}
              emptyLabel="暂无数据"
              skeletonRows={3}
            >
              <>
                <ResponsiveContainer width="100%" height={165}>
                  <PieChart>
                    <Pie data={typeData} cx="50%" cy="50%" innerRadius={52} outerRadius={76} paddingAngle={4} dataKey="value" stroke="none">
                      {typeData.map((_: any, index: number) => (
                        <Cell key={`cell-${index}`} fill={TYPE_COLORS[index % TYPE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => [`${value} 人`, '用户数']} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex justify-center flex-wrap gap-x-4 gap-y-1 -mt-2">
                  {typeData.map((entry: any) => (
                    <span key={entry.name} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="h-2 w-2 rounded-full" style={{ background: entry.color }} />
                      {entry.name} <b className="text-foreground font-medium">{entry.value}</b>
                    </span>
                  ))}
                </div>
              </>
            </AsyncState>
          </CardContent>
        </Card>
      </div>

      {/* 平台业务数据 */}
      <div className="pt-2">
        <div className="flex items-center gap-2 mb-4">
          <div className="h-8 w-8 rounded-lg bg-violet-500/10 flex items-center justify-center">
            <Store className="h-4 w-4 text-violet-600" />
          </div>
          <div>
            <h2 className="text-lg font-semibold">平台业务数据</h2>
            <p className="text-xs text-muted-foreground">全平台群聊、订单、交易与各业务模块统计</p>
          </div>
        </div>

        <AsyncState
          loading={overviewLoading}
          error={overviewError ? overviewErrorValue : undefined}
          retry={() => refetchOverview()}
          loadingLabel="正在加载业务数据..."
          skeletonRows={4}
        >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: '群聊总数', value: overview?.chats?.overall?.total ?? 0, sub: `${overview?.chats?.recent ?? 0} 个近30天新建 · ${overview?.chats?.overall?.totalMessages ?? 0} 条消息`, icon: MessageSquare, color: 'text-blue-600', bg: 'bg-blue-500/10', gradient: 'from-blue-500 to-indigo-500' },
            { label: '店铺订单', value: overview?.orders?.overall?.total ?? 0, sub: `累计 ¥${(overview?.orders?.overall?.totalAmount ?? 0).toLocaleString()} · 近30天 ${overview?.orders?.recent ?? 0} 单`, icon: ShoppingCart, color: 'text-emerald-600', bg: 'bg-emerald-500/10', gradient: 'from-emerald-500 to-teal-500' },
            { label: '星网挂单', value: overview?.trades?.overall?.total ?? 0, sub: `累计 ${overview?.trades?.overall?.totalViews ?? 0} 次浏览`, icon: ArrowLeftRight, color: 'text-amber-600', bg: 'bg-amber-500/10', gradient: 'from-amber-500 to-orange-500' },
            { label: '悬赏令', value: overview?.bounties?.overall?.total ?? 0, sub: `托管赏金 ¥${(overview?.bounties?.overall?.totalEscrow ?? 0).toLocaleString()}`, icon: ScrollText, color: 'text-rose-600', bg: 'bg-rose-500/10', gradient: 'from-rose-500 to-pink-500' },
            { label: '战队总数', value: overview?.teams?.total ?? 0, sub: `${overview?.teams?.totalMembers ?? 0} 名成员 · ${overview?.teams?.totalPoints ?? 0} 总积分`, icon: Users, color: 'text-indigo-600', bg: 'bg-indigo-500/10', gradient: 'from-indigo-500 to-violet-500' },
            { label: '店铺总数', value: overview?.shops?.total ?? 0, sub: `${overview?.shops?.totalEmployees ?? 0} 名员工`, icon: Store, color: 'text-cyan-600', bg: 'bg-cyan-500/10', gradient: 'from-cyan-500 to-blue-500' },
            { label: '卡组总数', value: overview?.decks?.total ?? 0, sub: `${overview?.decks?.public ?? 0} 个公开分享`, icon: BookOpen, color: 'text-violet-600', bg: 'bg-violet-500/10', gradient: 'from-violet-500 to-purple-500' },
            { label: '卡牌库存', value: overview?.inventory?.totalQuantity ?? 0, sub: `${overview?.inventory?.total ?? 0} 种 · 总值 ¥${(overview?.inventory?.totalValue ?? 0).toLocaleString()}`, icon: Layers, color: 'text-teal-600', bg: 'bg-teal-500/10', gradient: 'from-teal-500 to-emerald-500' },
          ].map((item) => (
            <Card key={item.label} className="group relative overflow-hidden border-0 shadow-sm hover:shadow-md transition-all duration-300 hover:-translate-y-0.5">
              <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${item.gradient}`} />
              <CardHeader className="flex flex-row items-center justify-between pb-2 pt-5">
                <CardDescription className="text-sm font-medium">{item.label}</CardDescription>
                <div className={`h-10 w-10 rounded-xl ${item.bg} flex items-center justify-center group-hover:scale-110 transition-transform`}>
                  <item.icon className={`h-5 w-5 ${item.color}`} />
                </div>
              </CardHeader>
              <CardContent className="pb-5">
                <div className="text-2xl font-bold tracking-tight">{overviewLoading ? '...' : item.value}</div>
                <p className="text-xs text-muted-foreground mt-1.5">{item.sub}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* 订单状态与挂单类型 */}
        <div className="grid gap-5 lg:grid-cols-2 mt-5">
          <Card className="border-0 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">订单状态分布</CardTitle>
              <CardDescription>店铺订单各状态数量</CardDescription>
            </CardHeader>
            <CardContent>
              <AsyncState
                loading={overviewLoading}
                empty={(overview?.orders?.byStatus || []).length === 0}
                emptyLabel="暂无订单数据"
                skeletonRows={3}
              >
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={(overview?.orders?.byStatus ?? []).map((s: any) => ({ name: STATUS_LABELS[s._id] || s._id, count: s.count }))} margin={{ top: 8, right: 4, left: -22, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="4 4" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => [`${value} 单`, '订单数']} />
                    <Bar dataKey="count" radius={[6, 6, 0, 0]} fill="#10b981" maxBarSize={40} />
                  </BarChart>
                </ResponsiveContainer>
              </AsyncState>
            </CardContent>
          </Card>

          <Card className="border-0 shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">星网挂单类型分布</CardTitle>
              <CardDescription>出售 / 求购 / 交换</CardDescription>
            </CardHeader>
            <CardContent>
              <AsyncState
                loading={overviewLoading}
                empty={(overview?.trades?.byType || []).length === 0}
                emptyLabel="暂无挂单数据"
                skeletonRows={3}
              >
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={(overview?.trades?.byType ?? []).map((t: any) => ({ name: TRADE_LABELS[t._id] || t._id, count: t.count }))} margin={{ top: 8, right: 4, left: -22, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="4 4" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => [`${value} 单`, '挂单数']} />
                    <Bar dataKey="count" radius={[6, 6, 0, 0]} fill="#f59e0b" maxBarSize={40} />
                  </BarChart>
                </ResponsiveContainer>
              </AsyncState>
            </CardContent>
          </Card>
        </div>

        {/* 其他平台数据 */}
        <Card className="border-0 shadow-sm mt-5">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">其他平台数据</CardTitle>
            <CardDescription>社交、收藏与兑换等互动统计</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { label: '私信消息', value: overview?.misc?.tradeMessages ?? 0 },
                { label: '好友关系', value: overview?.misc?.friendships ?? 0 },
                { label: '收藏挂单', value: overview?.misc?.favorites ?? 0 },
                { label: '兑换记录', value: overview?.misc?.redemptions ?? 0 },
              ].map((item) => (
                <div key={item.label} className="rounded-xl bg-muted/40 p-4 text-center">
                  <div className="text-2xl font-bold">{overviewLoading ? '...' : item.value}</div>
                  <div className="text-xs text-muted-foreground mt-1">{item.label}</div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
        </AsyncState>
      </div>
    </div>
  )
}
