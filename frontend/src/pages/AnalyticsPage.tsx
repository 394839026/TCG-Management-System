import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { LineChart, Line, PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts'
import { Download, TrendingUp, Users, Activity, Award } from 'lucide-react'
import { analyticsService } from '@/services/api'
import { toast } from 'sonner'

const ROLE_LABELS: Record<string, string> = {
  user: '普通用户',
  admin: '管理员',
  superadmin: '超级管理员',
}
const TYPE_LABELS: Record<string, string> = {
  personal: '个人',
  team: '战队',
  shop: '店铺',
}
const ROLE_COLORS: Record<string, string> = {
  user: '#3b82f6',
  admin: '#f59e0b',
  superadmin: '#8b5cf6',
}
const LEVEL_COLORS = ['#22c55e', '#3b82f6', '#f59e0b', '#8b5cf6']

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

  const typeData = (analytics?.byUserType || []).map((r: any) => ({
    name: TYPE_LABELS[r._id] || r._id || '未知',
    value: r.count,
  }))

  const levelData = (analytics?.byLevelRange || []).map((r: any) => ({
    range: r._id,
    count: r.count,
  }))

  const registrationData = (analytics?.registrationTrend || []).map((r: any) => ({
    month: r._id,
    count: r.count,
  }))

  const adminCount = (analytics?.byRole || []).filter((r: any) => r._id === 'admin' || r._id === 'superadmin').reduce((sum: number, r: any) => sum + r.count, 0)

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
        <p className="text-muted-foreground">数据分析加载失败：{detail}</p>
        <Button variant="outline" onClick={() => refetch()}>重试</Button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">数据分析</h1>
          <p className="text-muted-foreground mt-1">全平台用户数据分析</p>
        </div>
        <Button variant="outline" onClick={handleExport}>
          <Download className="w-4 h-4 mr-2" />
          导出报告
        </Button>
      </div>

      {/* 概览卡片 */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">平台用户总数</CardTitle>
            <Users className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{isLoading ? '...' : analytics?.overall?.totalUsers || 0}</div>
            <p className="text-xs text-muted-foreground">全部注册用户</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">管理人员</CardTitle>
            <Award className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{isLoading ? '...' : adminCount}</div>
            <p className="text-xs text-muted-foreground">管理员与超级管理员</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">近30天活跃</CardTitle>
            <Activity className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{isLoading ? '...' : analytics?.activity?.month || 0}</div>
            <p className="text-xs text-muted-foreground">
              今日 {analytics?.activity?.day || 0} · 近7天 {analytics?.activity?.week || 0}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">平均等级</CardTitle>
            <TrendingUp className="w-4 h-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {isLoading ? '...' : (analytics?.overall?.avgLevel || 0).toFixed(1)}
            </div>
            <p className="text-xs text-muted-foreground">累计签到 {analytics?.overall?.totalCheckIns || 0} 次</p>
          </CardContent>
        </Card>
      </div>

      {/* 图表 */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>用户注册趋势</CardTitle>
            <CardDescription>近6个月每月新增用户</CardDescription>
          </CardHeader>
          <CardContent>
            {registrationData.length > 0 ? (
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={registrationData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="month" stroke="hsl(var(--muted-foreground))" />
                  <YAxis stroke="hsl(var(--muted-foreground))" allowDecimals={false} />
                  <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))' }} />
                  <Line type="monotone" dataKey="count" name="新增用户" stroke="hsl(var(--primary))" strokeWidth={2} dot={{ fill: 'hsl(var(--primary))' }} />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[280px] flex items-center justify-center text-muted-foreground">暂无数据</div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>角色分布</CardTitle>
            <CardDescription>按账号角色统计用户数量</CardDescription>
          </CardHeader>
          <CardContent>
            {roleData.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <PieChart>
                  <Pie data={roleData} cx="50%" cy="50%" innerRadius={55} outerRadius={80} paddingAngle={5} dataKey="value">
                    {roleData.map((entry: any, index: number) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[250px] flex items-center justify-center text-muted-foreground">暂无数据</div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>等级分布</CardTitle>
            <CardDescription>按等级区间统计用户数量</CardDescription>
          </CardHeader>
          <CardContent>
            {levelData.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={levelData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="range" stroke="hsl(var(--muted-foreground))" />
                  <YAxis stroke="hsl(var(--muted-foreground))" allowDecimals={false} />
                  <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))' }} />
                  <Bar dataKey="count" name="用户数" radius={[4, 4, 0, 0]}>
                    {levelData.map((_: any, index: number) => (
                      <Cell key={`cell-${index}`} fill={LEVEL_COLORS[index % LEVEL_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[250px] flex items-center justify-center text-muted-foreground">暂无数据</div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>用户类型分布</CardTitle>
            <CardDescription>个人 / 战队 / 店铺账号</CardDescription>
          </CardHeader>
          <CardContent>
            {typeData.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <PieChart>
                  <Pie data={typeData} cx="50%" cy="50%" outerRadius={80} paddingAngle={5} dataKey="value" label>
                    {typeData.map((_: any, index: number) => (
                      <Cell key={`cell-${index}`} fill={LEVEL_COLORS[index % LEVEL_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[250px] flex items-center justify-center text-muted-foreground">暂无数据</div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
