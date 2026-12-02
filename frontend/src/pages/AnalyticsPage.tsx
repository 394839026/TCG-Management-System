import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  AreaChart, Area, PieChart, Pie, Cell, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import { Download, Users, Activity, Award, BarChart3, UserCheck, RefreshCw, TrendingUp } from 'lucide-react'
import { analyticsService } from '@/services/api'
import { toast } from 'sonner'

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

  const analytics = data?.data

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

  if (isError) {
    const status = (error as any)?.response?.status
    const detail = status === 403
      ? '权限不足，请使用管理员或超级管理员账号登录'
      : status === 401
        ? '登录状态已失效，请重新登录'
        : status === 404
          ? '接口不存在，请重启后端服务以加载新接口'
          : ((error as any)?.message || '网络连接失败，请检查后端服务是否运行')
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
        <div className="h-14 w-14 rounded-full bg-destructive/10 flex items-center justify-center">
          <Activity className="h-6 w-6 text-destructive" />
        </div>
        <p className="text-muted-foreground">数据分析加载失败：{detail}</p>
        <Button variant="outline" onClick={() => refetch()}>
          <RefreshCw className="h-4 w-4 mr-2" />重试
        </Button>
      </div>
    )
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
            className="bg-white/20 hover:bg-white/30 text-white border-white/30 backdrop-blur"
          >
            <Download className="w-4 h-4 mr-2" />
            导出报告
          </Button>
        </div>
      </div>

      {/* 概览卡片 */}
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
            loading={isLoading}
          />
        ))}
      </div>

      {/* 注册趋势 */}
      <Card className="border-0 shadow-sm">
        <CardHeader>
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-indigo-500/10 flex items-center justify-center">
              <TrendingUp className="h-4 w-4 text-indigo-600" />
            </div>
            <div>
              <CardTitle className="text-base">用户注册趋势</CardTitle>
              <CardDescription>近 6 个月每月新增用户</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {registrationData.length > 0 ? (
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={registrationData} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="regGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6366f1" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#6366f1" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="4 4" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="month" stroke="hsl(var(--muted-foreground))" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => [`${value} 人`, '新增用户']} />
                <Area
                  type="monotone"
                  dataKey="count"
                  stroke="#6366f1"
                  strokeWidth={3}
                  fill="url(#regGradient)"
                  dot={{ r: 4, fill: '#6366f1', strokeWidth: 2, stroke: '#fff' }}
                  activeDot={{ r: 6 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[240px] flex items-center justify-center text-muted-foreground">暂无数据</div>
          )}
        </CardContent>
      </Card>

      {/* 分布图表 */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">角色分布</CardTitle>
            <CardDescription>按账号角色统计</CardDescription>
          </CardHeader>
          <CardContent>
            {roleData.length > 0 ? (
              <>
                <ResponsiveContainer width="100%" height={190}>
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
            ) : (
              <div className="h-[220px] flex items-center justify-center text-muted-foreground">暂无数据</div>
            )}
          </CardContent>
        </Card>

        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">等级分布</CardTitle>
            <CardDescription>用户成长结构</CardDescription>
          </CardHeader>
          <CardContent>
            {levelData.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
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
            ) : (
              <div className="h-[220px] flex items-center justify-center text-muted-foreground">暂无数据</div>
            )}
          </CardContent>
        </Card>

        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">用户类型分布</CardTitle>
            <CardDescription>个人 / 战队 / 店铺账号</CardDescription>
          </CardHeader>
          <CardContent>
            {typeData.length > 0 ? (
              <>
                <ResponsiveContainer width="100%" height={190}>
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
            ) : (
              <div className="h-[220px] flex items-center justify-center text-muted-foreground">暂无数据</div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
