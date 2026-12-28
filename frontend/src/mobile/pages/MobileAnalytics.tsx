import { useQuery } from '@tanstack/react-query'
import { analyticsService } from '@/services/api'
import { PermissionDenied, ErrorState, ListSkeleton, MiniBars } from '@/components/mobile'
import { useAuth } from '@/contexts/AuthContext'
import MobileDesktopGuide from './MobileDesktopGuide'

interface Overview {
  inventory?: { total?: number }
  decks?: { total?: number }
  trades?: { overall?: { total?: number } }
  teams?: { total?: number }
  shops?: { total?: number }
}

export default function MobileAnalytics() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin'
  const overviewQuery = useQuery({ queryKey: ['analyticsOverview'], queryFn: () => analyticsService.getPlatformOverview(), enabled: isAdmin })
  const trendQuery = useQuery({ queryKey: ['analyticsTrend', '7d'], queryFn: () => analyticsService.getValueTrend('7d'), enabled: isAdmin })

  if (!isAdmin) {
    return (
      <div className="px-4 pt-[calc(14px+env(safe-area-inset-top))]">
        <PermissionDenied description="数据分析仅对管理员开放，完整报表请在电脑端查看。" />
      </div>
    )
  }

  const o: Overview = overviewQuery.data?.data || {}
  const trend: Array<{ label?: string; date?: string; value?: number }> = trendQuery.data?.data || []
  const stats = [
    { label: '卡图条目', value: o.inventory?.total || 0 },
    { label: '卡组总数', value: o.decks?.total || 0 },
    { label: '挂单总数', value: o.trades?.overall?.total || 0 },
  ]

  return (
    <MobileDesktopGuide
      title="数据分析"
      description="完整报表含多维度图表、筛选与导出，请在电脑端管理控制台查看。"
      desktopPath="/analytics"
      note="手机端仅展示 3 个核心指标与 1 张趋势图。完整报表与导出请复制链接到电脑打开。"
      extra={
        overviewQuery.isLoading ? <ListSkeleton count={3} withAvatar={false} /> : overviewQuery.isError ? (
          <ErrorState message="数据速览没能加载出来" onRetry={overviewQuery.refetch} />
        ) : (
          <>
            <section className="grid grid-cols-3 gap-2">
              {stats.map((s) => (
                <div key={s.label} className="rounded-m-md border border-m-line bg-m-surface p-3 text-center">
                  <p className="text-m-lg font-extrabold text-m-brand tabular-nums">{s.value}</p>
                  <p className="mt-1 text-m-2xs text-m-text3">{s.label}</p>
                </div>
              ))}
            </section>
            <section className="mt-2.5 rounded-m-md border border-m-line bg-m-surface p-3.5">
              <p className="mb-3 text-m-xs font-bold">近 7 日价值趋势</p>
              {trend.length ? (
                <MiniBars height={88} ariaLabel="近 7 日价值趋势" data={trend.map((t, i) => ({ label: t.label || t.date || `${i + 1}`, value: Number(t.value || 0), tone: (['cool', 'green', 'gold', 'brand'] as const)[i % 4] }))} />
              ) : (
                <p className="py-6 text-center text-m-2xs text-m-text3">暂无趋势数据</p>
              )}
            </section>
          </>
        )
      }
    />
  )
}
