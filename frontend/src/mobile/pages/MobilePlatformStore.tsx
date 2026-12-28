import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Gift, Minus, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, MButton, Segmented, Sheet, SubHeader } from '@/components/mobile'
import { platformStoreService, type PlatformStoreItem } from '@/services/api'
import { useMobileTheme } from '@/mobile/theme'

type Tab = 'all' | 'inventory' | 'virtual' | 'physical' | 'history'
const TABS: Array<{ value: Tab; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'inventory', label: '卡册道具' },
  { value: 'virtual', label: '虚拟权益' },
  { value: 'physical', label: '实物' },
  { value: 'history', label: '兑换记录' },
]

function categoryOf(item: PlatformStoreItem): 'inventory' | 'virtual' | 'physical' {
  if (item.itemType === 'inventory_item' || item.itemType === 'coupon') return 'inventory'
  if (item.isPhysical || item.itemType === 'physical_item') return 'physical'
  return 'virtual'
}

export default function MobilePlatformStore() {
  const theme = useMobileTheme()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<Tab>('all')
  const [target, setTarget] = useState<PlatformStoreItem | null>(null)
  const [qty, setQty] = useState(1)

  const itemsQuery = useQuery({ queryKey: ['platformStoreItems'], queryFn: () => platformStoreService.getStoreItems() })
  const historyQuery = useQuery({
    queryKey: ['platformStoreRedemptions'],
    queryFn: () => platformStoreService.getMyRedemptions(),
    enabled: tab === 'history',
  })
  const items: PlatformStoreItem[] = itemsQuery.data?.data || []
  const visible = items.filter((i) => tab === 'all' || categoryOf(i) === tab)

  const redeemMutation = useMutation({
    mutationFn: () => platformStoreService.redeemStoreItem(target!._id, qty),
    onSuccess: () => {
      setTarget(null); setQty(1)
      queryClient.invalidateQueries({ queryKey: ['platformStoreItems'] })
      queryClient.invalidateQueries({ queryKey: ['platformStoreRedemptions'] })
      queryClient.invalidateQueries({ queryKey: ['userProfile'] })
      toast.success('兑换成功')
    },
    onError: (e: unknown) => toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || '兑换失败'),
  })

  const maxQty = target ? Math.max(1, Math.min(target.limitPerUser || 99, target.stock === -1 ? 99 : target.stock || 99)) : 1

  return (
    <div className="px-4 pb-8 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="积分商城" onBack={() => history.back()} />
      <Segmented<Tab> ariaLabel="商城分类" value={tab} onChange={setTab} options={TABS} />

      {tab === 'history' ? (
        historyQuery.isLoading ? <ListSkeleton count={3} withAvatar={false} /> :
        historyQuery.isError ? <ErrorState message="兑换记录没能加载出来" onRetry={historyQuery.refetch} /> :
        (historyQuery.data?.data || []).length === 0 ? (
          <EmptyState icon={Gift} title="暂无兑换记录" description="在商城兑换商品后，记录会出现在这里。" />
        ) : (
          <div className="mt-3 space-y-2">
            {(historyQuery.data?.data || []).map((r: Record<string, unknown>) => (
              <div key={String(r._id)} className="rounded-m-md border border-m-line bg-m-surface p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-m-sm font-bold">{String(r.itemName || (r.itemSnapshot as { itemName?: string } | undefined)?.itemName || '商城商品')}</p>
                  <span className="flex-none text-m-xs font-bold text-m-gold tabular-nums">×{Number(r.quantity || 1)}</span>
                </div>
                <p className="mt-1 text-m-2xs text-m-text3 tabular-nums">{r.createdAt ? new Date(String(r.createdAt)).toLocaleString('zh-CN') : ''}</p>
              </div>
            ))}
          </div>
        )
      ) : itemsQuery.isLoading ? <ListSkeleton count={4} withAvatar={false} /> :
      itemsQuery.isError && visible.length === 0 ? <ErrorState message="商品列表没能加载出来" onRetry={itemsQuery.refetch} /> :
      visible.length === 0 ? (
        <EmptyState icon={Gift} title="这里还没有商品" description="管理员上架后即可用积分或星币兑换。" />
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          {visible.map((item) => (
            <div key={item._id} className="flex flex-col rounded-m-md border border-m-line bg-m-surface p-3">
              {item.image ? <img src={item.image} alt="" className="mb-2 aspect-[4/3] w-full rounded-[9px] object-cover" /> : (
                <div className="mb-2 grid aspect-[4/3] place-items-center rounded-[9px] bg-m-surface2 text-m-brand"><Gift className="h-7 w-7" /></div>
              )}
              <p className="line-clamp-2 text-m-xs font-bold leading-snug">{item.itemName}</p>
              {item.description ? <p className="mt-1 line-clamp-2 text-m-2xs text-m-text3">{item.description}</p> : null}
              <p className="mt-2 text-m-sm font-extrabold text-m-gold tabular-nums">
                {item.currencyType === 'points' ? '积分' : '星币'} {item.price}
              </p>
              <p className="mt-0.5 text-m-2xs text-m-text3 tabular-nums">库存 {item.stock === -1 ? '不限' : item.stock}</p>
              <MButton size="sm" className="mt-2.5" disabled={item.stock === 0} onClick={() => { setTarget(item); setQty(1) }}>兑换</MButton>
            </div>
          ))}
        </div>
      )}

      <Sheet
        open={Boolean(target)}
        onClose={() => setTarget(null)}
        theme={theme}
        title="确认兑换"
        description={target?.itemName}
        footer={
          <MButton block disabled={redeemMutation.isPending} onClick={() => redeemMutation.mutate()}>
            {redeemMutation.isPending ? '兑换中…' : `确认兑换 · ${(target?.price || 0) * qty} ${target?.currencyType === 'points' ? '积分' : '星币'}`}
          </MButton>
        }
      >
        <div className="space-y-3">
          <p className="text-m-sm text-m-text2">消耗 {target?.currencyType === 'points' ? '积分' : '星币'} {target?.price}</p>
          <div className="flex items-center justify-between rounded-[12px] border border-m-line bg-m-surface2 px-3 py-2.5">
            <span className="text-m-xs font-semibold">兑换数量</span>
            <div className="flex items-center gap-3">
              <button type="button" aria-label="减少数量" disabled={qty <= 1} onClick={() => setQty((q) => Math.max(1, q - 1))} className="grid h-8 w-8 place-items-center rounded-full border border-m-line text-m-text2 disabled:opacity-40"><Minus className="h-4 w-4" /></button>
              <span className="text-m-sm font-extrabold tabular-nums">{qty}</span>
              <button type="button" aria-label="增加数量" disabled={qty >= maxQty} onClick={() => setQty((q) => Math.min(maxQty, q + 1))} className="grid h-8 w-8 place-items-center rounded-full border border-m-line text-m-text2 disabled:opacity-40"><Plus className="h-4 w-4" /></button>
            </div>
          </div>
        </div>
      </Sheet>
    </div>
  )
}
