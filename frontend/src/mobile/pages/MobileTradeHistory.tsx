import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Clock, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import {
  ConfirmSheet,
  EmptyState,
  ErrorState,
  ListSkeleton,
  MButton,
  Segmented,
  Sheet,
  SubHeader,
} from '@/components/mobile'
import { tradeService } from '@/services/api'
import { formatCurrency } from '@/lib/utils'
import { useMobileTheme } from '@/mobile/theme'

type TabKey = 'all' | 'active' | 'pending' | 'completed' | 'cancelled'
type MyListing = {
  _id: string
  type: 'sell' | 'buy' | 'trade'
  status: 'active' | 'pending' | 'completed' | 'cancelled'
  items: Array<{ itemName?: string; quantity?: number; detail?: { images?: string[] } | null }>
  price: number
  createdAt: string
  interestedUsers?: Array<{ _id?: string; username?: string } | string>
  buyer?: { _id?: string; username?: string } | string | null
}
const STATUS: Record<string, { label: string; tone: string }> = {
  active: { label: '进行中', tone: 'bg-m-gold/15 text-m-gold' },
  pending: { label: '待成交', tone: 'bg-m-brand/15 text-m-brand' },
  completed: { label: '已完成', tone: 'bg-m-success/15 text-m-success' },
  cancelled: { label: '已取消', tone: 'bg-m-surface3 text-m-text3' },
}
const TYPE: Record<string, string> = { sell: '出售', buy: '求购', trade: '交换' }

function userName(u: { _id?: string; username?: string } | string): string {
  return typeof u === 'string' ? u : (u?.username || '买家')
}
function userId(u: { _id?: string; username?: string } | string): string {
  return typeof u === 'string' ? u : String(u?._id || '')
}

export default function MobileTradeHistory() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const theme = useMobileTheme()
  const [tab, setTab] = useState<TabKey>('all')
  const [confirmTarget, setConfirmTarget] = useState<MyListing | null>(null)
  const [selectedBuyer, setSelectedBuyer] = useState('')
  const [cancelTarget, setCancelTarget] = useState<MyListing | null>(null)

  const listQuery = useQuery({
    queryKey: ['myTradeListings'],
    queryFn: () => tradeService.getMyListings(),
  })

  const confirmMutation = useMutation({
    mutationFn: ({ id, buyerId }: { id: string; buyerId: string }) => tradeService.confirmDeal(id, { buyerId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['myTradeListings'] })
      queryClient.invalidateQueries({ queryKey: ['tradeListings'] })
      setConfirmTarget(null); setSelectedBuyer('')
      toast.success('已确认成交，双方现在可以互评')
    },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string } } }
      toast.error(e?.response?.data?.message || '确认成交失败')
    },
  })

  const cancelMutation = useMutation({
    mutationFn: (id: string) => tradeService.cancel(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['myTradeListings'] })
      queryClient.invalidateQueries({ queryKey: ['tradeListings'] })
      setCancelTarget(null)
      toast.success('挂单已取消')
    },
    onError: () => toast.error('取消失败，请稍后重试'),
  })

  const all: MyListing[] = listQuery.data?.data || []
  const items = tab === 'all' ? all : all.filter((l) => l.status === tab)

  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="我的挂单" onBack={() => history.back()} />
      <Segmented<TabKey>
        ariaLabel="挂单状态"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'all', label: '全部' },
          { value: 'active', label: '进行中' },
          { value: 'pending', label: '待成交' },
          { value: 'completed', label: '已完成' },
          { value: 'cancelled', label: '已取消' },
        ]}
      />

      {listQuery.isLoading ? <ListSkeleton count={4} /> : listQuery.isError && items.length === 0 ? (
        <ErrorState message="我的挂单没能加载出来" onRetry={listQuery.refetch} />
      ) : items.length === 0 ? (
        <EmptyState icon={Clock} title="这里还没有挂单" description="去星网发布挂单后，进度会出现在这里。" />
      ) : (
        <div className="space-y-2.5">
          {items.map((l) => {
            const few = l.items?.slice(0, 2).map((i) => i.itemName || '未指定物品').join('、') || '未指定物品'
            return (
              <div key={l._id} className="rounded-m-md border border-m-line bg-m-surface p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 truncate text-m-sm font-bold">{few}{l.items?.length > 2 ? ` 等 ${l.items.length} 种` : ''}</p>
                  <span className={`flex-none rounded-md px-1.5 py-0.5 text-m-2xs font-bold ${STATUS[l.status]?.tone || 'bg-m-surface3 text-m-text2'}`}>
                    {STATUS[l.status]?.label || l.status}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2 text-m-xs text-m-text3 tabular-nums">
                  <span>{TYPE[l.type] || l.type} · {formatCurrency(Number(l.price || 0))}</span>
                  <span>{(l.interestedUsers || []).length} 人有意向</span>
                </div>
                <div className="mt-2.5 flex gap-2">
                  {l.status === 'pending' ? (
                    <MButton size="sm" className="flex-1" onClick={() => { setConfirmTarget(l); setSelectedBuyer(userId((l.interestedUsers || [])[0] || '')) }}>
                      <Check className="h-3.5 w-3.5" />确认成交
                    </MButton>
                  ) : null}
                  {l.status === 'active' || l.status === 'pending' ? (
                    <MButton size="sm" variant="ghost" className="flex-1" onClick={() => setCancelTarget(l)}>
                      <XCircle className="h-3.5 w-3.5" />取消挂单
                    </MButton>
                  ) : null}
                  <MButton size="sm" variant="ghost" className="flex-1" onClick={() => navigate('/m/market')}>去星网</MButton>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* 确认成交：从意向用户中选买家 */}
      <Sheet
        open={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        theme={theme}
        title="确认成交"
        description="选择买家后，双方即可互评"
        footer={
          <MButton block disabled={!selectedBuyer || confirmMutation.isPending} onClick={() => {
            if (confirmTarget) confirmMutation.mutate({ id: confirmTarget._id, buyerId: selectedBuyer })
          }}>
            {confirmMutation.isPending ? '处理中…' : '确认'}
          </MButton>
        }
      >
        <div className="space-y-2">
          {(confirmTarget?.interestedUsers || []).length === 0 ? (
            <p className="text-m-sm text-m-text3">暂时没有意向用户</p>
          ) : confirmTarget?.interestedUsers?.map((u, idx) => {
            const id = userId(u)
            return (
              <button
                key={id || idx}
                type="button"
                onClick={() => setSelectedBuyer(id)}
                className={`flex min-h-[46px] w-full items-center gap-2 rounded-[11px] border px-3 text-left ${selectedBuyer === id ? 'border-m-brand bg-m-brand/10' : 'border-m-line bg-m-surface2'}`}
              >
                <span className="grid h-8 w-8 place-items-center rounded-full bg-m-brand/15 text-m-xs font-bold text-m-brand">{userName(u).slice(0, 1)}</span>
                <span className="min-w-0 flex-1 truncate text-m-sm">{userName(u)}</span>
                {selectedBuyer === id ? <Check className="h-4 w-4 text-m-brand" /> : null}
              </button>
            )
          })}
        </div>
      </Sheet>

      <ConfirmSheet
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        theme={theme}
        danger
        title="取消这张挂单？"
        description="取消后挂单将从星网撤下，卡牌退回卡册。"
        confirmText="取消挂单"
        loading={cancelMutation.isPending}
        onConfirm={() => { if (cancelTarget) cancelMutation.mutate(cancelTarget._id) }}
      />
    </div>
  )
}
