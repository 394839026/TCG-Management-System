import { useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BarChart3, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { ErrorState, ListSkeleton, MiniBars, PermissionDenied, SubHeader } from '@/components/mobile'
import { shopService } from '@/services/api'

interface DashboardData {
  todaySales?: number
  monthlySales?: number
  transactionCount?: number
  employeeCount?: number
  lowStockCount?: number
  salesData?: Array<{ name: string; value: number }>
}

export default function MobileShopDashboard() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const query = useQuery({ queryKey: ['shopDashboard', id], queryFn: () => shopService.getDashboard(id), enabled: Boolean(id) })
  const d: DashboardData = query.data?.data || {}
  const denied = Boolean((query.error as { response?: { status?: number } })?.response?.status === 403)

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/shops/${id}/dashboard`)
      toast.success('桌面链接已复制')
    } catch {
      toast.error('复制失败，请手动复制地址')
    }
  }

  return (
    <div className="px-4 pb-8 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="店铺看板" onBack={() => history.back()} />
      {query.isLoading ? <ListSkeleton count={3} withAvatar={false} /> : denied ? (
        <PermissionDenied title="暂无店铺看板权限" description="仅店主与授权员工可查看经营数据；如需完整报表请在电脑上打开。" />
      ) : query.isError ? (
        <ErrorState message="店铺看板没能加载出来" onRetry={query.refetch} />
      ) : (
        <>
          <section className="grid grid-cols-3 gap-2">
            {[
              { label: '今日销售', value: d.todaySales || 0 },
              { label: '本月销售', value: d.monthlySales || 0 },
              { label: '成交笔数', value: d.transactionCount || 0 },
            ].map((m) => (
              <div key={m.label} className="rounded-m-md border border-m-line bg-m-surface p-3 text-center">
                <p className="text-m-lg font-extrabold leading-tight text-m-brand tabular-nums">{m.value}</p>
                <p className="mt-1 text-m-2xs text-m-text3">{m.label}</p>
              </div>
            ))}
          </section>

          <section className="mt-3 rounded-m-md border border-m-line bg-m-surface p-3.5">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-m-xs font-bold">近 7 日销售趋势</p>
              <span className="text-m-2xs text-m-text3">低库存 {d.lowStockCount || 0} 项</span>
            </div>
            <MiniBars
              height={88}
              ariaLabel="近 7 日销售趋势"
              data={(d.salesData || []).map((s, i) => ({ label: s.name, value: Number(s.value || 0), tone: (['cool', 'green', 'gold', 'brand'] as const)[i % 4] }))}
            />
          </section>

          <section className="mt-3 flex items-center gap-3 rounded-m-md border border-m-line bg-m-surface p-3.5">
            <BarChart3 className="h-5 w-5 flex-none text-m-brand" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-m-xs font-bold">完整报表与导出</p>
              <p className="mt-0.5 text-m-2xs text-m-text3">多图表对比、销售明细与导出请在电脑端查看。</p>
            </div>
            <button type="button" onClick={copyLink} aria-label="复制桌面链接" className="grid h-9 w-9 flex-none place-items-center rounded-full border border-m-line bg-m-surface2 text-m-text2"><Copy className="h-4 w-4" /></button>
          </section>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => navigate(`/m/shops/${id}/decks`)} className="text-m-xs font-semibold text-m-brand">查看共享卡组 →</button>
          </div>
        </>
      )}
    </div>
  )
}
