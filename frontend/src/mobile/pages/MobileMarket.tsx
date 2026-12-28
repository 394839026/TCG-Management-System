import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Heart, MessageCircle, Plus, Search, Send, Store, Trash2, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import {
  ConfirmSheet,
  EmptyState,
  ErrorState,
  ListSkeleton,
  MButton,
  OfflineBanner,
  Segmented,
  Sheet,
  TrustBadge,
} from '@/components/mobile'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'
import { favoriteService, messageService, tradeService, type TradeListing } from '@/services/api'
import { formatCurrency } from '@/lib/utils'
import { useAuth } from '@/contexts/AuthContext'
import { useMobileTheme } from '@/mobile/theme'

type MarketFilter = 'all' | 'sell' | 'buy' | 'trade'
const TYPE_LABEL: Record<TradeListing['type'], string> = { sell: '出售', buy: '求购', trade: '交换' }
const TYPE_TONE: Record<TradeListing['type'], string> = {
  sell: 'bg-m-success/15 text-m-success',
  buy: 'bg-m-brand/15 text-m-brand',
  trade: 'bg-m-gold/15 text-m-gold',
}

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms)
    return () => window.clearTimeout(t)
  }, [value, ms])
  return v
}

function getListingView(listing: TradeListing) {
  const first = listing.items?.[0]
  const detail = first?.detail && typeof first.detail === 'object' ? first.detail : null
  const name = first?.itemName || detail?.itemName || '未指定物品'
  const image = detail?.images?.[0]
  const seller = listing.seller && typeof listing.seller === 'object' ? listing.seller : null
  const sellerId = seller?._id || (typeof listing.seller === 'string' ? listing.seller : '')
  const rep = seller?.reputation
  return { name, image, detail, seller, sellerId, rep, quantity: first?.quantity || 1 }
}

function priceText(listing: TradeListing): string {
  if (listing.type === 'trade') {
    return listing.requestedItems?.length
      ? `换 ${listing.requestedItems.map((r) => `${r.itemName}×${r.quantity}`).join('、')}`
      : '面议交换'
  }
  return formatCurrency(Number(listing.price || 0))
}

function relativeDate(iso?: string): string {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const diff = Date.now() - t
  if (diff < 3_600_000) return `${Math.max(1, Math.floor(diff / 60_000))} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`
  return new Date(t).toLocaleDateString('zh-CN')
}

export default function MobileMarket() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const theme = useMobileTheme()

  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<MarketFilter>('all')
  const [selected, setSelected] = useState<TradeListing | null>(null)
  const [confirmAction, setConfirmAction] = useState<{ id: string; kind: 'cancel' | 'delete'; name: string } | null>(null)
  const [publishOpen, setPublishOpen] = useState(false)
  const debouncedSearch = useDebounced(search.trim(), 300)

  const listingsQuery = useQuery({
    queryKey: ['tradeListings', { search: debouncedSearch }],
    queryFn: () => tradeService.getListings({ search: debouncedSearch }),
  })
  const favoritesQuery = useQuery({ queryKey: ['favorites'], queryFn: () => favoriteService.getFavorites() })

  const favoriteIds = useMemo(() => new Set((favoritesQuery.data?.data || []).map((f: { _id?: string }) => String(f._id))), [favoritesQuery.data])
  const listings: TradeListing[] = (listingsQuery.data?.data || []).filter((l: TradeListing) => filter === 'all' || l.type === filter)

  const favoriteMutation = useMutation({
    mutationFn: (id: string) => (favoriteIds.has(id) ? favoriteService.removeFavorite(id) : favoriteService.addFavorite(id)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['favorites'] })
      toast.success(favoriteIds.has(selected?._id || '') ? '已取消收藏' : '已添加收藏')
    },
    onError: () => toast.error('操作失败，请重试'),
  })

  const contactMutation = useMutation({
    mutationFn: ({ sellerId, name }: { sellerId: string; name: string }) =>
      messageService.sendMessage(sellerId, `你好，我对你的挂牌【${name}】感兴趣，想了解一下交易细节。`),
    onSuccess: () => {
      toast.success('已发送私信')
      queryClient.invalidateQueries({ queryKey: ['conversations'] })
      setSelected(null)
      navigate('/m/messages')
    },
    onError: () => toast.error('发送失败，请重试'),
  })

  const manageMutation = useMutation({
    mutationFn: ({ id, kind }: { id: string; kind: 'cancel' | 'delete' }) =>
      (kind === 'cancel' ? tradeService.cancel(id) : tradeService.delete(id)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tradeListings'] })
      queryClient.invalidateQueries({ queryKey: ['tradeUsage'] })
      queryClient.invalidateQueries({ queryKey: ['inventory'], exact: false })
      setConfirmAction(null)
      setSelected(null)
      toast.success(confirmAction?.kind === 'cancel' ? '挂单已下架' : '挂单已删除')
    },
    onError: () => toast.error('操作失败，请重试'),
  })

  const isOwn = (l: TradeListing) => {
    const view = getListingView(l)
    return Boolean(user && view.sellerId && String(view.sellerId) === String(user._id))
  }

  return (
    <div className="px-4 pb-[104px] pt-[calc(14px+env(safe-area-inset-top))]">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h1 className="text-m-xl font-extrabold tracking-tight">星网</h1>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => navigate('/m/shops')}
            className="flex min-h-[36px] items-center gap-1 rounded-full border border-m-line bg-m-surface px-2.5 text-m-xs font-semibold text-m-text2"
          >
            <Store className="h-3.5 w-3.5" aria-hidden="true" />店铺
          </button>
          <button
            type="button"
            onClick={() => navigate('/m/market/history')}
            className="min-h-[36px] rounded-full border border-m-line bg-m-surface px-3 text-m-xs font-semibold text-m-text2"
          >
            我的挂单
          </button>
        </div>
      </div>

      <div className="mb-3 flex h-[44px] items-center gap-2 rounded-[13px] border border-m-line bg-m-surface2 px-3">
        <Search className="h-4 w-4 flex-none text-m-text3" aria-hidden="true" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索挂单或卡牌…"
          aria-label="搜索挂单"
          className="min-w-0 flex-1 bg-transparent text-m-sm text-m-text outline-none placeholder:text-m-text3"
        />
      </div>

      <Segmented<MarketFilter>
        ariaLabel="挂单类型"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: '全部' },
          { value: 'sell', label: '出售' },
          { value: 'buy', label: '求购' },
          { value: 'trade', label: '交换' },
        ]}
      />

      {listingsQuery.isError && listings.length > 0 ? <OfflineBanner className="mb-3" /> : null}
      {listingsQuery.isLoading ? (
        <ListSkeleton count={4} />
      ) : listingsQuery.isError && listings.length === 0 ? (
        <ErrorState message="挂单没能加载出来" onRetry={listingsQuery.refetch} />
      ) : listings.length === 0 ? (
        <EmptyState icon={Store} title="还没有挂单" description={debouncedSearch ? '换个关键词试试，或看看全部挂单。' : '星网暂时没有符合条件的挂单，稍后再来看看。'} />
      ) : (
        <div className="space-y-2.5">
          {listings.map((l) => {
            const view = getListingView(l)
            const fav = favoriteIds.has(l._id)
            return (
              <div
                key={l._id}
                role="button"
                tabIndex={0}
                onClick={() => setSelected(l)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(l) } }}
                className="flex min-h-[92px] gap-3 rounded-m-md border border-m-line bg-m-surface p-3"
              >
                <div className="h-[70px] w-[50px] flex-none overflow-hidden rounded-[8px] border border-m-line bg-m-surface2">
                  {view.image ? <ProxiedCardImage src={view.image} alt={view.name} /> : (
                    <div className="grid h-full w-full place-items-center text-lg opacity-30" aria-hidden="true">🎴</div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 flex-1 truncate text-m-sm font-bold">{view.name}{view.quantity > 1 ? ` ×${view.quantity}` : ''}</p>
                    <span className={`flex-none rounded-md px-1.5 py-0.5 text-m-2xs font-bold ${TYPE_TONE[l.type]}`}>{TYPE_LABEL[l.type]}</span>
                  </div>
                  <p className="mt-1 truncate text-m-base font-extrabold text-m-gold tabular-nums">{priceText(l)}</p>
                  <div className="mt-1 flex items-center justify-between gap-2 text-m-2xs text-m-text3">
                    <span className="min-w-0 truncate">{view.seller?.username || '未知卖家'}</span>
                    <span className="flex-none">{relativeDate(l.createdAt)}</span>
                  </div>
                  {view.rep?.count ? (
                    <TrustBadge
                      score={Number(view.rep.average || 0)}
                      goodRate={Number(view.rep.positiveRate || 0)}
                      deals={Number(view.rep.dealCount || 0)}
                      size="sm"
                      className="mt-1"
                    />
                  ) : null}
                </div>
                <button
                  type="button"
                  aria-label={fav ? '取消收藏' : '收藏'}
                  disabled={favoriteMutation.isPending}
                  onClick={(e) => {
                    e.stopPropagation()
                    favoriteMutation.mutate(l._id)
                  }}
                  className="grid h-11 w-9 flex-none place-items-center self-start text-m-text3"
                >
                  <Heart className={`h-[18px] w-[18px] ${fav ? 'fill-m-danger text-m-danger' : ''}`} />
                </button>
              </div>
            )
          })}
        </div>
      )}

      {/* 发布 FAB（位于 TabBar 之上） */}
      <button
        type="button"
        onClick={() => setPublishOpen(true)}
        aria-label="发布挂单"
        className="fixed bottom-[calc(96px+var(--m-safe-bottom))] right-4 z-20 flex h-[52px] items-center gap-1.5 rounded-full bg-m-brand px-4 text-m-sm font-extrabold text-white shadow-m-primary"
      >
        <Plus className="h-5 w-5" aria-hidden="true" />发布
      </button>

      {/* 挂单详情抽屉 */}
      <Sheet
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        theme={theme}
        title={selected ? getListingView(selected).name : ''}
        description={selected ? `${TYPE_LABEL[selected.type]} · ${priceText(selected)}` : ''}
      >
        {selected ? (() => {
          const view = getListingView(selected)
          const fav = favoriteIds.has(selected._id)
          const mine = isOwn(selected)
          return (
            <div className="space-y-4">
              <div className="flex gap-3.5">
                <div className="w-[110px] flex-none overflow-hidden rounded-[11px] border border-m-line2 aspect-card bg-m-surface2">
                  {view.image ? <ProxiedCardImage src={view.image} alt={view.name} /> : (
                    <div className="grid h-full w-full place-items-center text-3xl opacity-30" aria-hidden="true">🎴</div>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="break-words text-m-base font-extrabold leading-snug text-m-gold tabular-nums">{priceText(selected)}</p>
                  <p className="text-m-xs text-m-text2">卖家：{view.seller?.username || '未知卖家'}</p>
                  {view.rep?.count ? <TrustBadge score={Number(view.rep.average || 0)} goodRate={Number(view.rep.positiveRate || 0)} deals={Number(view.rep.dealCount || 0)} size="md" /> : <p className="text-m-xs text-m-text3">新卖家 · 暂无信誉记录</p>}
                  <p className="text-m-2xs text-m-text3">发布于 {relativeDate(selected.createdAt)}</p>
                </div>
              </div>
              {view.detail?.description ? <p className="rounded-[11px] bg-m-surface2 p-3 text-m-xs leading-relaxed text-m-text2">{view.detail.description}</p> : null}
              <div className="flex gap-2.5">
                {mine ? (
                  <>
                    <MButton variant="ghost" className="flex-1" onClick={() => setConfirmAction({ id: selected._id, kind: 'cancel', name: view.name })}>
                      <XCircle className="h-4 w-4" />下架
                    </MButton>
                    <MButton variant="danger" className="flex-1" onClick={() => setConfirmAction({ id: selected._id, kind: 'delete', name: view.name })}>
                      <Trash2 className="h-4 w-4" />删除
                    </MButton>
                  </>
                ) : (
                  <>
                    <MButton
                      className="flex-1"
                      disabled={contactMutation.isPending || !view.sellerId}
                      onClick={() => contactMutation.mutate({ sellerId: view.sellerId, name: view.name })}
                    >
                      <Send className="h-4 w-4" />{contactMutation.isPending ? '发送中…' : '联系卖家'}
                    </MButton>
                    <MButton variant="ghost" onClick={() => favoriteMutation.mutate(selected._id)} disabled={favoriteMutation.isPending}>
                      <Heart className={`h-4 w-4 ${fav ? 'fill-m-danger text-m-danger' : ''}`} />{fav ? '已收藏' : '收藏'}
                    </MButton>
                  </>
                )}
              </div>
            </div>
          )
        })() : null}
      </Sheet>

      {/* 发布引导抽屉 */}
      <Sheet
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        theme={theme}
        title="发布挂单请在电脑上完成"
        description="手机上可以浏览、搜索、收藏与联系卖家；发布新挂单、上传卡图和编辑价格请用电脑端。"
        footer={<MButton block onClick={() => { window.location.href = '/marketplace?desktop=1' }}><ExternalLink className="h-4 w-4" />打开电脑版</MButton>}
      >
        <p className="flex items-center gap-2 text-m-xs text-m-text3"><MessageCircle className="h-4 w-4" />需要联系卖家时，点开挂单就能直接发私信。</p>
      </Sheet>

      {/* 下架 / 删除确认 */}
      <ConfirmSheet
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        theme={theme}
        danger={confirmAction?.kind === 'delete'}
        title={confirmAction?.kind === 'delete' ? '删除这条挂单？' : '下架这条挂单？'}
        description={confirmAction ? `「${confirmAction.name}」${confirmAction.kind === 'delete' ? '将被永久删除' : '将从星网撤下，卡牌退回卡册'}，确认继续吗？` : ''}
        confirmText={confirmAction?.kind === 'delete' ? '确认删除' : '确认下架'}
        loading={manageMutation.isPending}
        onConfirm={() => { if (confirmAction) manageMutation.mutate({ id: confirmAction.id, kind: confirmAction.kind }) }}
      />
    </div>
  )
}
