import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageCircle, Send, Trash2 } from 'lucide-react'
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
import { favoriteService, messageService, orderService, shopMessageService, type Order, type TradeListing } from '@/services/api'
import { formatCurrency } from '@/lib/utils'
import { useMobileTheme } from '@/mobile/theme'

type Segment = 'orders' | 'favorites'
type OrderStatus = 'all' | 'pending' | 'confirmed' | 'completed' | 'cancelled'
const STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: '待确认', tone: 'bg-m-gold/15 text-m-gold' },
  confirmed: { label: '已确认', tone: 'bg-m-brand/15 text-m-brand' },
  completed: { label: '已完成', tone: 'bg-m-success/15 text-m-success' },
  cancelled: { label: '已取消', tone: 'bg-m-surface3 text-m-text3' },
}

export default function MobileOrders() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const queryClient = useQueryClient()
  const theme = useMobileTheme()
  const segment: Segment = pathname.includes('favorites') ? 'favorites' : 'orders'

  const [status, setStatus] = useState<OrderStatus>('all')
  const [orderDetail, setOrderDetail] = useState<Order | null>(null)
  const [favDetail, setFavDetail] = useState<TradeListing | null>(null)
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null)
  const [reason, setReason] = useState('')

  const ordersQuery = useQuery({
    queryKey: ['myOrders', status],
    queryFn: () => orderService.getMyOrders({ status: status === 'all' ? undefined : status, limit: 50 }),
    enabled: segment === 'orders',
  })
  const favQuery = useQuery({
    queryKey: ['favorites'],
    queryFn: () => favoriteService.getFavorites(),
    enabled: segment === 'favorites',
  })

  const cancelMutation = useMutation({
    mutationFn: ({ id, why }: { id: string; why?: string }) => orderService.cancelOrder(id, why),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['myOrders'] })
      setCancelTarget(null); setOrderDetail(null); setReason('')
      toast.success('订单已取消')
    },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string } } }
      toast.error(e?.response?.data?.message || '取消失败，请稍后重试')
    },
  })

  const removeFavMutation = useMutation({
    mutationFn: (id: string) => favoriteService.removeFavorite(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['favorites'] })
      setFavDetail(null)
      toast.success('已取消收藏')
    },
    onError: () => toast.error('操作失败，请重试'),
  })

  const contactMutation = useMutation({
    mutationFn: ({ sellerId, name }: { sellerId: string; name: string }) =>
      messageService.sendMessage(sellerId, `你好，我对你的收藏挂单【${name}】感兴趣。`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['conversations'] })
      setFavDetail(null)
      navigate('/m/messages')
      toast.success('已发送私信')
    },
    onError: () => toast.error('发送失败，请重试'),
  })

  const shopContactMutation = useMutation({
    mutationFn: (shopId: string) => shopMessageService.contactShop(shopId),
    onSuccess: () => toast.success('已打开店铺会话'),
    onError: () => toast.error('联系店铺失败，请重试'),
  })

  const orders: Order[] = ordersQuery.data?.data || []
  const favorites: TradeListing[] = favQuery.data?.data || []
  const shopName = (shop: Order['shop']) => (typeof shop === 'string' ? '店铺' : (shop?.name || '店铺'))

  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="订单与收藏" onBack={() => history.back()} />
      <Segmented<Segment>
        ariaLabel="订单与收藏"
        value={segment}
        onChange={(v) => navigate(v === 'orders' ? '/m/orders' : '/m/favorites')}
        options={[{ value: 'orders', label: '我的订单' }, { value: 'favorites', label: '我的收藏' }]}
      />

      {segment === 'orders' ? (
        <>
          <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4">
            {(['all', 'pending', 'confirmed', 'completed', 'cancelled'] as OrderStatus[]).map((s) => (
              <button key={s} type="button" onClick={() => setStatus(s)} className={`h-8 flex-none rounded-full border px-3 text-m-xs font-semibold ${status === s ? 'border-m-brand/60 bg-m-brand/15 text-m-brand' : 'border-m-line bg-m-surface text-m-text2'}`}>
                {s === 'all' ? '全部' : STATUS[s]?.label}
              </button>
            ))}
          </div>
          {ordersQuery.isLoading ? <ListSkeleton count={4} /> : ordersQuery.isError && orders.length === 0 ? (
            <ErrorState message="订单没能加载出来" onRetry={ordersQuery.refetch} />
          ) : orders.length === 0 ? (
            <EmptyState title="暂无订单" description="在店铺下单后，订单进度会显示在这里。" />
          ) : (
            <div className="space-y-2.5">
              {orders.map((o) => (
                <button key={o._id} type="button" onClick={() => setOrderDetail(o)} className="w-full rounded-m-md border border-m-line bg-m-surface p-3.5 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-m-sm font-bold">{shopName(o.shop)}</p>
                    <span className={`flex-none rounded-md px-1.5 py-0.5 text-m-2xs font-bold ${STATUS[o.status]?.tone || ''}`}>{STATUS[o.status]?.label || o.status}</span>
                  </div>
                  <p className="mt-1.5 truncate text-m-xs text-m-text3">{o.items?.map((i) => `${i.itemName}×${i.quantity}`).join('、') || '未指定物品'}</p>
                  <div className="mt-2 flex items-center justify-between text-m-xs tabular-nums">
                    <span className="text-m-gold font-bold">{formatCurrency(Number(o.totalAmount || 0))}</span>
                    <span className="text-m-text3">{new Date(o.createdAt).toLocaleDateString('zh-CN')}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          {favQuery.isLoading ? <ListSkeleton count={4} /> : favQuery.isError && favorites.length === 0 ? (
            <ErrorState message="收藏没能加载出来" onRetry={favQuery.refetch} />
          ) : favorites.length === 0 ? (
            <EmptyState title="暂无收藏" description="在星网点收藏挂单，就能在这里快速找到。" />
          ) : (
            <div className="space-y-2.5">
              {favorites.map((l) => {
                const first = l.items?.[0]
                const seller = l.seller && typeof l.seller === 'object' ? l.seller : null
                return (
                  <button key={l._id} type="button" onClick={() => setFavDetail(l)} className="w-full rounded-m-md border border-m-line bg-m-surface p-3.5 text-left">
                    <p className="truncate text-m-sm font-bold">{first?.itemName || first?.detail?.itemName || '未指定物品'}</p>
                    <p className="mt-1 text-m-xs text-m-text3">{seller?.username || '未知卖家'}</p>
                    <p className="mt-1 text-m-base font-extrabold text-m-gold tabular-nums">{formatCurrency(Number(l.price || 0))}</p>
                  </button>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* 订单详情 */}
      <Sheet open={Boolean(orderDetail)} onClose={() => setOrderDetail(null)} theme={theme} title="订单详情" description={orderDetail?.orderNumber}>
        {orderDetail ? (
          <div className="space-y-3 text-m-sm">
            <p>{shopName(orderDetail.shop)} · {STATUS[orderDetail.status]?.label || orderDetail.status}</p>
            <div className="space-y-1.5 rounded-[12px] border border-m-line bg-m-surface2 p-3">
              {orderDetail.items?.map((i, idx) => (
                <div key={idx} className="flex justify-between gap-2 text-m-xs">
                  <span className="min-w-0 truncate text-m-text2">{i.itemName}</span>
                  <span className="flex-none tabular-nums">×{i.quantity} · {formatCurrency(Number(i.price || 0))}</span>
                </div>
              ))}
            </div>
            <p className="font-bold text-m-gold tabular-nums">合计 {formatCurrency(Number(orderDetail.totalAmount || 0))}</p>
            {orderDetail.notes ? <p className="text-m-xs text-m-text3">备注：{orderDetail.notes}</p> : null}
            <div className="flex gap-2">
              <MButton size="sm" className="flex-1" onClick={() => { const id = typeof orderDetail.shop === 'string' ? orderDetail.shop : orderDetail.shop?._id; if (id) shopContactMutation.mutate(id) }}>
                <MessageCircle className="h-4 w-4" />联系店铺
              </MButton>
              {orderDetail.status === 'pending' ? (
                <MButton size="sm" variant="danger" className="flex-1" onClick={() => setCancelTarget(orderDetail)}><Trash2 className="h-4 w-4" />取消订单</MButton>
              ) : null}
            </div>
          </div>
        ) : null}
      </Sheet>

      {/* 收藏详情 */}
      <Sheet open={Boolean(favDetail)} onClose={() => setFavDetail(null)} theme={theme} title="收藏的挂单" description={favDetail ? formatCurrency(Number(favDetail.price || 0)) : ''}>
        {favDetail ? (
          <div className="space-y-3">
            <p className="text-m-sm font-bold">{favDetail.items?.[0]?.itemName || favDetail.items?.[0]?.detail?.itemName || '未指定物品'}</p>
            <div className="flex gap-2">
              <MButton size="sm" className="flex-1" onClick={() => {
                const seller = favDetail.seller && typeof favDetail.seller === 'object' ? favDetail.seller : null
                const id = seller?._id || (typeof favDetail.seller === 'string' ? favDetail.seller : '')
                const name = seller?.username || '挂单'
                if (id) contactMutation.mutate({ sellerId: id, name })
              }}><Send className="h-4 w-4" />联系卖家</MButton>
              <MButton size="sm" variant="danger" className="flex-1" onClick={() => removeFavMutation.mutate(favDetail._id)}><Trash2 className="h-4 w-4" />取消收藏</MButton>
            </div>
          </div>
        ) : null}
      </Sheet>

      <ConfirmSheet
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        theme={theme}
        danger
        title="取消这笔订单？"
        description="取消后订单无法恢复，如需商品请重新下单。"
        confirmText="取消订单"
        loading={cancelMutation.isPending}
        onConfirm={() => { if (cancelTarget) cancelMutation.mutate({ id: cancelTarget._id, why: reason.trim() || undefined }) }}
      >
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="取消原因（可选）" className="h-[44px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3 text-m-sm outline-none" />
      </ConfirmSheet>
    </div>
  )
}
