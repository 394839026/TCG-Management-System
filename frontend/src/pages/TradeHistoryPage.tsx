import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Check, Clock, ShoppingCart, MessageCircle, X, Star } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { api, tradeService, PendingReview, Reputation } from '@/services/api'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'
import { AsyncState } from '@/components/common/AsyncState'
import { ReviewDialog } from '@/components/marketplace/ReviewDialog'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { toast } from 'sonner'

type ListingStatus = 'active' | 'pending' | 'completed' | 'cancelled'

interface ItemDetail {
  itemName?: string
  images?: string[]
  rarity?: string
  originalRarity?: string
  gameType?: string[]
  itemNo?: string
  condition?: string
}

const RARITY_LABELS: Record<string, string> = {
  N: '普通', N_FOIL: '普通（闪）', U: '不凡', U_FOIL: '不凡（闪）',
  R: '稀有', E: '史诗', AA: '异画', AA_SIGN: '异画（签字）', AA_ULTIMATE: '异画（终极）',
  common: '普通', uncommon: '不凡', rare: '稀有', super_rare: '超级稀有',
  ultra_rare: '超稀有', secret_rare: '秘稀有',
}
const CONDITION_LABELS: Record<string, string> = {
  mint: '全新', near_mint: '近全新', excellent: '极佳', good: '良好', fair: '一般', poor: '较差',
}

interface InterestedUser {
  _id: string
  username: string
  avatar?: string
}

interface MyListing {
  _id: string
  orderNumber?: string
  type: 'sell' | 'buy' | 'trade'
  status: ListingStatus
  items: Array<{ itemName?: string; quantity?: number; detail?: ItemDetail | null }>
  price: number
  createdAt: string
  interestedUsers?: InterestedUser[] | string[]
  buyer?: InterestedUser | string | null
}

const statusConfig: Record<ListingStatus, { label: string; color: string; icon: typeof Check }> = {
  completed: { label: '已完成', color: 'bg-green-500/20 text-green-500', icon: Check },
  active: { label: '进行中', color: 'bg-amber-500/20 text-amber-500', icon: Clock },
  pending: { label: '待处理', color: 'bg-blue-500/20 text-blue-500', icon: Clock },
  cancelled: { label: '已取消', color: 'bg-gray-500/20 text-gray-500', icon: X },
}

type TabKey = 'all' | ListingStatus | 'review'
const tabs: Array<{ key: TabKey; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'active', label: '进行中' },
  { key: 'pending', label: '待成交' },
  { key: 'completed', label: '已完成' },
  { key: 'review', label: '待评价' },
  { key: 'cancelled', label: '已取消' },
]

export function TradeHistoryPage() {
  const [activeTab, setActiveTab] = useState<TabKey>('all')
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // 评价弹窗
  const [reviewTarget, setReviewTarget] = useState<{
    listingId: string; itemName: string; role: 'seller' | 'buyer'; counterpartName?: string
  } | null>(null)
  // 确认成交弹窗（卖家从响应者中选买家）
  const [confirmTarget, setConfirmTarget] = useState<MyListing | null>(null)
  const [selectedBuyer, setSelectedBuyer] = useState('')

  const { data, isLoading, isError, error, refetch } = useQuery<MyListing[]>({
    queryKey: ['myTradeListings'],
    queryFn: async () => {
      const res = await api.get('/trade/my-listings')
      return res.data?.data ?? []
    },
  })

  const { data: pendingReviews, isLoading: pendingLoading, refetch: refetchPending } = useQuery<PendingReview[]>({
    queryKey: ['pendingReviews'],
    queryFn: async () => (await tradeService.getPendingReviews()).data ?? [],
  })

  const confirmMutation = useMutation({
    mutationFn: ({ id, buyerId }: { id: string; buyerId: string }) =>
      tradeService.confirmDeal(id, { buyerId }),
    onSuccess: () => {
      toast.success('已确认成交，双方现在可以互评')
      queryClient.invalidateQueries({ queryKey: ['myTradeListings'] })
      queryClient.invalidateQueries({ queryKey: ['pendingReviews'] })
      queryClient.invalidateQueries({ queryKey: ['listings'] })
      setConfirmTarget(null)
      setSelectedBuyer('')
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || '确认成交失败'),
  })

  const listings = data ?? []
  const filtered = activeTab === 'all'
    ? listings
    : activeTab === 'review'
      ? []
      : listings.filter(l => l.status === activeTab)

  const isUserName = (u: InterestedUser | string | null | undefined): u is InterestedUser =>
    !!u && typeof u === 'object' && 'username' in u

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">星网挂单</h1>
        <p className="text-muted-foreground mt-1">查看你发布的交易挂单及状态</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map(tab => (
          <Button
            key={tab.key}
            variant={activeTab === tab.key ? 'default' : 'outline'}
            onClick={() => setActiveTab(tab.key)}
          >
            {tab.label}
            <Badge variant="secondary" className="ml-2">
              {tab.key === 'all' ? listings.length
                : tab.key === 'review' ? (pendingReviews?.length ?? 0)
                : listings.filter(l => l.status === tab.key).length}
            </Badge>
          </Button>
        ))}
      </div>

      <AsyncState
        loading={activeTab === 'review' ? pendingLoading : isLoading}
        error={activeTab === 'review' ? undefined : (isError ? error : undefined)}
        retry={() => activeTab === 'review' ? refetchPending() : refetch()}
        empty={activeTab === 'review' ? (pendingReviews?.length ?? 0) === 0 : filtered.length === 0}
        emptyLabel={activeTab === 'review' ? '暂无待评价的交易' : '暂无交易挂单'}
      >
        {activeTab === 'review' ? (
          <div className="grid gap-4 md:grid-cols-2">
            {(pendingReviews ?? []).map(review => (
              <Card key={review._id} className="card-hover">
                <CardHeader>
                  <div className="flex items-start justify-between">
                    <div>
                      <CardTitle className="text-base">{review.orderNumber || review._id.slice(-8)}</CardTitle>
                      <CardDescription>
                        已成交 · 你是{review.role === 'seller' ? '卖家' : '买家'}，对方待你评价
                      </CardDescription>
                    </div>
                    <Badge className="bg-amber-500/20 text-amber-500">
                      <Star className="w-3 h-3 mr-1" />
                      待评价
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="font-medium truncate">{review.itemName}</p>
                  <p className="text-xs text-muted-foreground">
                    成交于 {new Date(review.completedAt).toLocaleString()}
                  </p>
                  <Button
                    size="sm"
                    className="w-full"
                    onClick={() => setReviewTarget({
                      listingId: review._id,
                      itemName: review.itemName,
                      role: review.role,
                    })}
                  >
                    <Star className="w-4 h-4 mr-2" />
                    去评价
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map(listing => {
            const status = statusConfig[listing.status] || statusConfig.active
            const StatusIcon = status.icon

            return (
              <Card key={listing._id} className="card-hover">
                <CardHeader>
                  <div className="flex items-start justify-between">
                    <div>
                      <CardTitle className="text-base">{listing.orderNumber || listing._id.slice(-8)}</CardTitle>
                      <CardDescription>
                        {listing.type === 'sell' ? '出售' : listing.type === 'buy' ? '求购' : '交换'}挂单
                      </CardDescription>
                    </div>
                    <Badge className={status.color}>
                      <StatusIcon className="w-3 h-3 mr-1" />
                      {status.label}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    {listing.items?.map((item, idx) => {
                      const detail = item.detail
                      const name = item.itemName || detail?.itemName || '未命名卡牌'
                      const rarity = detail?.gameType?.includes('shadowverse-evolve') && detail.originalRarity
                        ? detail.originalRarity
                        : (detail?.rarity ? (RARITY_LABELS[detail.rarity] || detail.rarity) : '')
                      return (
                        <div key={idx} className="flex items-center gap-3">
                          <div className="h-14 w-10 shrink-0 overflow-hidden rounded border bg-muted/40">
                            {detail?.images?.[0] ? (
                              <ProxiedCardImage src={detail.images[0]} alt={name} wrapperClassName="h-full w-full" className="h-full w-full object-cover" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-2xl opacity-20" role="img" aria-label="卡图占位">🎴</div>
                            )}
                          </div>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate font-medium" title={name}>{name}</span>
                              {(item.quantity || 1) > 1 && <span className="text-xs text-muted-foreground">x{item.quantity}</span>}
                            </div>
                            {detail && (
                              <div className="flex flex-wrap items-center gap-1">
                                {rarity && <Badge variant="secondary" className="text-[10px] px-1.5 py-0">{rarity}</Badge>}
                                {detail.condition && <span className="text-[11px] text-muted-foreground">{CONDITION_LABELS[detail.condition] || detail.condition}</span>}
                                {detail.itemNo && <span className="text-[11px] font-mono text-muted-foreground">{detail.itemNo}</span>}
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-muted-foreground">
                      发布时间：{new Date(listing.createdAt).toLocaleString()}
                    </p>
                    <p className="text-xl font-bold text-primary">
                      {listing.price > 0 ? formatCurrency(listing.price) : '交换'}
                    </p>
                  </div>
                  {/* 待成交：显示响应者，卖家可确认成交 */}
                  {listing.status === 'pending' && (
                    <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                      <p className="text-xs text-muted-foreground">
                        响应者：{(listing.interestedUsers || []).map(u => isUserName(u) ? u.username : '用户').join('、') || '暂无'}
                      </p>
                      <Button
                        size="sm"
                        className="w-full"
                        disabled={!listing.interestedUsers?.length}
                        onClick={() => {
                          setConfirmTarget(listing)
                          const first = listing.interestedUsers?.[0]
                          setSelectedBuyer(first && isUserName(first) ? first._id : (typeof first === 'string' ? first : ''))
                        }}
                      >
                        <Check className="w-4 h-4 mr-2" />
                        确认成交
                      </Button>
                    </div>
                  )}
                  <div className="flex gap-2 pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => navigate('/messages')}
                    >
                      <MessageCircle className="w-4 h-4 mr-2" />
                      消息
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => navigate('/marketplace')}
                    >
                      <ShoppingCart className="w-4 h-4 mr-2" />
                      去市场
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
        )}
      </AsyncState>

      {/* 确认成交弹窗：卖家从响应者中选择买家 */}
      <Dialog open={!!confirmTarget} onOpenChange={open => !open && setConfirmTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>确认成交</DialogTitle>
            <DialogDescription>
              「{confirmTarget?.items?.[0]?.itemName || '卡牌'}」· 请选择本次成交的买家
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            {(confirmTarget?.interestedUsers ?? []).map(u => {
              const uid = isUserName(u) ? u._id : (typeof u === 'string' ? u : '')
              const name = isUserName(u) ? u.username : '用户'
              return (
                <Button
                  key={uid}
                  variant={selectedBuyer === uid ? 'default' : 'outline'}
                  className="w-full justify-start"
                  onClick={() => setSelectedBuyer(uid)}
                >
                  {name}
                </Button>
              )
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmTarget(null)} disabled={confirmMutation.isPending}>
              取消
            </Button>
            <Button
              onClick={() => confirmTarget && confirmMutation.mutate({ id: confirmTarget._id, buyerId: selectedBuyer })}
              disabled={!selectedBuyer || confirmMutation.isPending}
            >
              {confirmMutation.isPending ? '确认中…' : '确认成交'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {reviewTarget && (
        <ReviewDialog
          open={!!reviewTarget}
          onOpenChange={open => !open && setReviewTarget(null)}
          listingId={reviewTarget.listingId}
          itemName={reviewTarget.itemName}
          role={reviewTarget.role}
          counterpartName={reviewTarget.counterpartName}
        />
      )}
    </div>
  )
}
