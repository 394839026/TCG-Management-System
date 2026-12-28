import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Gift,
  Heart,
  Lock,
  Package,
  Search,
  Sparkles,
  Ticket,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  CardGridSkeleton,
  CardTile,
  ConfirmSheet,
  EmptyState,
  ErrorState,
  ListSkeleton,
  MButton,
  OfflineBanner,
  Segmented,
  Sheet,
  type CardRarity,
} from '@/components/mobile'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'
import { api, deckService, type Deck } from '@/services/api'
import { inventoryService, type InventoryItem } from '@/services/inventory'
import { getGameTypes, getRarityDisplay } from '@/lib/inventory-display'
import { proxiedImageUrl } from '@/lib/image'
import { formatCurrency } from '@/lib/utils'
import { useMobileTheme } from '@/mobile/theme'

type AlbumSeg = 'cards' | 'decks' | 'bag'
type DeckTab = 'my' | 'public' | 'favorites'
type BagFilter = 'all' | 'unused' | 'used' | 'expired'

interface BackpackItem {
  _id: string
  itemName: string
  itemDescription?: string
  redemptionCode?: string
  itemType: 'physical' | 'digital' | 'coupon' | 'membership' | 'other'
  quantity?: number
  status: 'unused' | 'used' | 'expired'
  expirationDate?: string | null
  createdAt: string
}

const BAG_TYPE: Record<BackpackItem['itemType'], { label: string; icon: typeof Ticket }> = {
  physical: { label: '实物物品', icon: Package },
  digital: { label: '数字物品', icon: Gift },
  coupon: { label: '优惠券', icon: Ticket },
  membership: { label: '会员资格', icon: Sparkles },
  other: { label: '其他', icon: Gift },
}
const BAG_STATUS: Record<BackpackItem['status'], { label: string; icon: typeof Clock }> = {
  unused: { label: '未使用', icon: Clock },
  used: { label: '已使用', icon: CheckCircle2 },
  expired: { label: '已过期', icon: XCircle },
}
const GAME_FILTERS = [
  { value: '', label: '全部' },
  { value: 'rune', label: '符文战场' },
  { value: 'shadowverse-evolve', label: '影之诗进化对决' },
]

function toCardRarity(item: InventoryItem): CardRarity {
  const raw = (item.originalRarity && item.originalRarity !== '-' ? item.originalRarity : item.rarity || '').toUpperCase()
  if (/UR|SECRET|异画|秘稀有|终极超编/.test(raw)) return 'UR'
  if (/SSR|ULTRA|超稀有|签字/.test(raw)) return 'SSR'
  if (/SR|SUPER|E$|史诗|超级稀有/.test(raw)) return 'SR'
  if (/^R$|RARE|稀有/.test(raw)) return 'R'
  return 'N'
}

function deckCardCount(d: Deck): number {
  return ['legend', 'mainDeck', 'sideDeck', 'battlefield', 'runes', 'tokens', 'cards'].reduce(
    (sum, key) => sum + ((d as unknown as Record<string, Array<{ quantity?: number }>>)[key] || []).reduce((s, e) => s + (Number(e.quantity) || 0), 0),
    0,
  )
}

function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(value), ms)
    return () => window.clearTimeout(t)
  }, [value, ms])
  return debounced
}

export default function MobileAlbum() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const rawSeg = searchParams.get('seg')
  const seg: AlbumSeg = rawSeg === 'decks' || rawSeg === 'bag' ? rawSeg : 'cards'

  const setSeg = (value: AlbumSeg) => {
    setSearchParams(value === 'cards' ? {} : { seg: value }, { replace: true })
  }

  return (
    <div className="px-4 pb-4 pt-[calc(14px+env(safe-area-inset-top))]">
      <div className="mb-3 flex items-baseline justify-between">
        <h1 className="text-m-xl font-extrabold tracking-tight">卡册</h1>
        <span className="text-m-2xs text-m-text3">收藏与资产</span>
      </div>
      <Segmented<AlbumSeg>
        ariaLabel="卡册分段"
        value={seg}
        onChange={setSeg}
        options={[
          { value: 'cards', label: '卡牌' },
          { value: 'decks', label: '卡组' },
          { value: 'bag', label: '背包' },
        ]}
      />
      <div className="mb-3 flex justify-end">
        {seg === 'cards' ? (
          <button
            type="button"
            onClick={() => navigate('/m/user-inventory/me')}
            className="min-h-[36px] rounded-full border border-m-line bg-m-surface px-3 text-m-xs font-semibold text-m-text2"
          >
            查看他人卡册
          </button>
        ) : null}
        {seg === 'decks' ? (
          <button
            type="button"
            onClick={() => navigate('/m/deck-building')}
            className="min-h-[36px] rounded-full border border-m-line bg-m-surface px-3 text-m-xs font-semibold text-m-text2"
          >
            新建卡组
          </button>
        ) : null}
      </div>
      {seg === 'cards' ? <CardsPanel /> : null}
      {seg === 'decks' ? <DecksPanel navigate={navigate} /> : null}
      {seg === 'bag' ? <BagPanel /> : null}
    </div>
  )
}

function CardsPanel() {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [gameType, setGameType] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<InventoryItem | null>(null)
  const debouncedSearch = useDebounced(search.trim(), 300)
  const theme = useMobileTheme()

  useEffect(() => { setPage(1) }, [debouncedSearch, gameType])

  // 与桌面 InventoryPage 保持完全一致的 queryKey，命中同一份缓存
  const queryKey = useMemo(() => [
    'inventory', debouncedSearch, page, '[]', '[]', gameType, '', '[]',
    '', '', '', '[]', '[]', '[]', '[]', 'false', 'createdAt', 'desc',
  ], [debouncedSearch, page, gameType])

  const inventoryQuery = useQuery({
    queryKey,
    queryFn: () => inventoryService.getAll({
      search: debouncedSearch || undefined,
      page,
      limit: 30,
      gameType: gameType || undefined,
      showZeroQuantity: 'false',
      sort: 'createdAt',
      order: 'desc',
    }),
  })
  const statsQuery = useQuery({ queryKey: ['inventoryStats'], queryFn: () => inventoryService.getStats() })

  const items: InventoryItem[] = inventoryQuery.data?.data || []
  const total = Number(inventoryQuery.data?.total ?? items.length)
  const stats = statsQuery.data?.data

  return (
    <div>
      <div className="mb-2.5 flex h-[44px] items-center gap-2 rounded-[13px] border border-m-line bg-m-surface2 px-3">
        <Search className="h-4 w-4 flex-none text-m-text3" aria-hidden="true" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索卡牌名称、系列…"
          aria-label="搜索卡牌"
          className="min-w-0 flex-1 bg-transparent text-m-sm text-m-text outline-none placeholder:text-m-text3"
        />
      </div>

      <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {GAME_FILTERS.map((g) => (
          <button
            key={g.value}
            type="button"
            onClick={() => setGameType(g.value)}
            className={`h-8 flex-none rounded-full border px-3.5 text-m-xs font-semibold transition-colors ${
              gameType === g.value ? 'border-m-brand/60 bg-m-brand/15 text-m-brand' : 'border-m-line bg-m-surface text-m-text2'
            }`}
          >
            {g.label}
          </button>
        ))}
      </div>

      <div className="mb-3 flex items-center justify-between text-m-xs text-m-text3 tabular-nums">
        <span>共 {stats?.itemTypes ?? total} 种 / {stats?.totalQuantity ?? 0} 张</span>
        {debouncedSearch ? <span>搜索「{debouncedSearch}」</span> : null}
      </div>

      {inventoryQuery.isError && items.length > 0 ? (
        <OfflineBanner className="mb-3" text="列表暂未同步，正在显示上次加载的内容" />
      ) : null}
      {inventoryQuery.isLoading ? (
        <CardGridSkeleton count={9} />
      ) : inventoryQuery.isError && items.length === 0 ? (
        <ErrorState message="卡册暂时没能加载出来，请重试" onRetry={inventoryQuery.refetch} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="卡册还是空的"
          description="去星网逛逛，或者用电脑端导入卡牌，收藏就会出现在这里。"
          action={<MButton size="sm" onClick={() => navigate('/m/market')}>去星网</MButton>}
        />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-x-2.5 gap-y-[15px]">
            {items.map((item, idx) => (
              <CardTile
                key={item.userInventoryId || item._id || item.id || idx}
                name={item.itemName || '未命名卡牌'}
                rarity={toCardRarity(item)}
                subtitle={getRarityDisplay(item)}
                imageUrl={proxiedImageUrl(item.images?.[0])}
                count={Number(item.userQuantity ?? item.quantity ?? 0)}
                onClick={() => setSelected(item)}
              />
            ))}
          </div>
          {items.length < total ? (
            <MButton
              variant="ghost"
              block
              className="mt-4"
              disabled={inventoryQuery.isFetching}
              onClick={() => setPage((p) => p + 1)}
            >
              {inventoryQuery.isFetching ? '加载中…' : `加载更多（已显示 ${items.length} / ${total}）`}
            </MButton>
          ) : null}
        </>
      )}

      <Sheet
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        theme={theme}
        title={selected?.itemName || '卡牌详情'}
        description={selected ? `${getRarityDisplay(selected)} · 持有 ${Number(selected.userQuantity ?? selected.quantity ?? 0)} 张` : ''}
      >
        {selected ? (
          <div className="flex gap-4">
            <div className="w-[122px] flex-none overflow-hidden rounded-[11px] border border-m-line2 aspect-card bg-m-surface2">
              <ProxiedCardImage src={selected.images?.[0]} alt={selected.itemName} />
            </div>
            <div className="min-w-0 flex-1 space-y-2 text-m-sm">
              <p className="break-words font-bold leading-snug">{selected.itemName}</p>
              <p className="text-m-xs text-m-text2">
                稀有度：{getRarityDisplay(selected)} · 参考价 {formatCurrency(Number(selected.value || 0))}
              </p>
              {getGameTypes(selected.gameType).length > 0 ? (
                <p className="text-m-xs text-m-text3">系列：{getGameTypes(selected.gameType).join(' / ')}</p>
              ) : null}
              <p className="text-m-xs text-m-text3 tabular-nums">持有数量：{Number(selected.userQuantity ?? selected.quantity ?? 0)} 张</p>
              <MButton size="sm" variant="ghost" className="mt-1" onClick={() => setSelected(null)}>
                关闭
              </MButton>
            </div>
          </div>
        ) : null}
      </Sheet>
    </div>
  )
}

function DecksPanel({ navigate }: { navigate: ReturnType<typeof useNavigate> }) {
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<DeckTab>('my')

  const decksQuery = useQuery({
    queryKey: ['decks', 'collection', tab],
    queryFn: () => (tab === 'public' ? deckService.getPublic() : deckService.getAll()),
  })
  const borrowedQuery = useQuery({
    queryKey: ['decks', 'borrowed'],
    queryFn: () => deckService.getBorrowed(),
    enabled: tab === 'my',
    staleTime: 0,
  })
  const likeMutation = useMutation({
    mutationFn: ({ id, liked }: { id: string; liked: boolean }) => (liked ? deckService.unlike(id) : deckService.like(id)),
    onSuccess: (_, { liked }) => {
      queryClient.invalidateQueries({ queryKey: ['decks'] })
      toast.success(liked ? '已取消点赞' : '点赞成功')
    },
    onError: () => toast.error('操作失败，请重试'),
  })

  const decks: Deck[] = useMemo(() => {
    const all: Deck[] = decksQuery.data?.data || []
    if (tab === 'favorites') return all.filter((d) => (d as unknown as { isFavorite?: boolean }).isFavorite === true)
    if (tab === 'my') return [...(borrowedQuery.data?.data || []), ...all]
    return all
  }, [decksQuery.data, borrowedQuery.data, tab])

  const isLoading = decksQuery.isLoading || (tab === 'my' && borrowedQuery.isLoading)
  const emptyCopy = tab === 'public' ? '公共卡组暂空' : tab === 'favorites' ? '还没有收藏的卡组' : '还没有卡组'

  return (
    <div>
      <Segmented<DeckTab>
        ariaLabel="卡组分段"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'my', label: '我的' },
          { value: 'public', label: '公共' },
          { value: 'favorites', label: '收藏' },
        ]}
      />
      {decksQuery.isError && decks.length > 0 ? <OfflineBanner className="mb-3" /> : null}
      {isLoading ? (
        <ListSkeleton count={4} withAvatar={false} />
      ) : decksQuery.isError && decks.length === 0 ? (
        <ErrorState message="卡组列表没能加载出来" onRetry={decksQuery.refetch} />
      ) : decks.length === 0 ? (
        <EmptyState icon={BookOpen} title={emptyCopy} description="可以在电脑端创建卡组，或在公共卡组里看看别人的构筑。" />
      ) : (
        <div className="space-y-2.5">
          {decks.map((d) => {
            const liked = Array.isArray(d.likes) && d.likes.length > 0
            return (
              <div
                key={d._id}
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/m/decks/${d._id}`)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(`/m/decks/${d._id}`) } }}
                className="flex min-h-[76px] items-center gap-3 rounded-m-md border border-m-line bg-m-surface px-3.5 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-m-base font-bold">{d.name}</p>
                    {!d.isPublic ? <Lock className="h-3.5 w-3.5 flex-none text-m-text3" aria-label="私有" /> : null}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-m-2xs text-m-text3 tabular-nums">
                    <span className="rounded-md bg-m-surface3 px-1.5 py-0.5">{d.game === 'shadowverse-evolve' ? '影之诗' : d.game === 'rune' ? '符文战场' : d.game || '卡牌'}</span>
                    {d.format ? <span className="rounded-md bg-m-surface3 px-1.5 py-0.5">{d.format}</span> : null}
                    <span>{deckCardCount(d)} 张</span>
                    <span>♥ {Array.isArray(d.likes) ? d.likes.length : 0}</span>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={liked ? '取消点赞' : '点赞'}
                  disabled={likeMutation.isPending}
                  onClick={(e) => {
                    e.stopPropagation()
                    likeMutation.mutate({ id: d._id, liked })
                  }}
                  className="grid h-11 w-11 flex-none place-items-center rounded-full text-m-text3"
                >
                  <Heart className={`h-[18px] w-[18px] ${liked ? 'fill-m-danger text-m-danger' : ''}`} />
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function BagPanel() {
  const queryClient = useQueryClient()
  const theme = useMobileTheme()
  const [filter, setFilter] = useState<BagFilter>('all')
  const [useTarget, setUseTarget] = useState<BackpackItem | null>(null)

  const bagQuery = useQuery({
    queryKey: ['backpack', filter],
    queryFn: async () => {
      const params = filter !== 'all' ? `?status=${filter}` : ''
      const response = await api.get(`/backpack/my${params}`)
      return (response.data.data || []) as BackpackItem[]
    },
  })
  const countQuery = useQuery({
    queryKey: ['backpack-count'],
    queryFn: async () => {
      const response = await api.get('/backpack/my/count')
      return (response.data.data || { unused: 0, used: 0, expired: 0 }) as { unused: number; used: number; expired: number }
    },
  })
  const useMutationBag = useMutation({
    mutationFn: (id: string) => api.post(`/backpack/use/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['backpack'] })
      queryClient.invalidateQueries({ queryKey: ['backpack-count'] })
      setUseTarget(null)
      toast.success('已使用')
    },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string } }; message?: string }
      toast.error(e?.response?.data?.message || e?.message || '使用失败，请稍后重试')
    },
  })

  const items = bagQuery.data || []
  const counts = countQuery.data
  const filters: Array<{ value: BagFilter; label: string; count?: number }> = [
    { value: 'all', label: '全部', count: counts ? counts.unused + counts.used + counts.expired : undefined },
    { value: 'unused', label: '未使用', count: counts?.unused },
    { value: 'used', label: '已使用', count: counts?.used },
    { value: 'expired', label: '已过期', count: counts?.expired },
  ]

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code)
      toast.success('已复制')
    } catch {
      toast.error('复制失败，请长按选择')
    }
  }

  return (
    <div>
      <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {filters.map((f) => (
          <button
            key={f.value}
            type="button"
            onClick={() => setFilter(f.value)}
            className={`h-9 flex-none rounded-full border px-3.5 text-m-xs font-semibold tabular-nums ${
              filter === f.value ? 'border-m-brand/60 bg-m-brand/15 text-m-brand' : 'border-m-line bg-m-surface text-m-text2'
            }`}
          >
            {f.label}{typeof f.count === 'number' ? ` (${f.count})` : ''}
          </button>
        ))}
      </div>
      {bagQuery.isError && items.length > 0 ? <OfflineBanner className="mb-3" /> : null}
      {bagQuery.isLoading ? (
        <ListSkeleton count={3} />
      ) : bagQuery.isError && items.length === 0 ? (
        <ErrorState message="背包没能加载出来" onRetry={bagQuery.refetch} />
      ) : items.length === 0 ? (
        <EmptyState icon={Package} title="这里还没有物品" description={filter === 'all' ? '获得券码与兑换物品后会放进背包。' : '当前分类下没有物品。'} />
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const TypeIcon = BAG_TYPE[item.itemType]?.icon || Gift
            const StatusIcon = BAG_STATUS[item.status]?.icon || Clock
            const usable = item.status === 'unused' && (!item.expirationDate || new Date(item.expirationDate).getTime() > Date.now())
            return (
              <div key={item._id} className={`rounded-m-md border border-m-line bg-m-surface p-3.5 ${item.status !== 'unused' ? 'opacity-75' : ''}`}>
                <div className="flex items-start gap-3">
                  <span className="grid h-10 w-10 flex-none place-items-center rounded-[11px] bg-m-brand/15 text-m-brand">
                    <TypeIcon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 break-words text-m-base font-bold leading-snug">{item.itemName}</p>
                      <span className="inline-flex flex-none items-center gap-1 rounded-md bg-m-surface3 px-1.5 py-0.5 text-m-2xs text-m-text2">
                        <StatusIcon className="h-3 w-3" aria-hidden="true" />
                        {BAG_STATUS[item.status]?.label || item.status}
                      </span>
                    </div>
                    <p className="mt-1 text-m-2xs text-m-text3">{BAG_TYPE[item.itemType]?.label || item.itemType}</p>
                    {item.itemDescription ? <p className="mt-1.5 line-clamp-2 text-m-xs text-m-text2">{item.itemDescription}</p> : null}
                    {item.redemptionCode ? (
                      <div className="mt-2 flex items-center gap-2 rounded-[10px] border border-m-line bg-m-surface2 px-2.5 py-2">
                        <span className="min-w-0 flex-1 break-all font-mono text-m-xs text-m-text">{item.redemptionCode}</span>
                        <button
                          type="button"
                          aria-label="复制券码"
                          onClick={() => copyCode(item.redemptionCode!)}
                          className="grid h-9 w-9 flex-none place-items-center rounded-lg text-m-brand"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                      </div>
                    ) : null}
                    {item.expirationDate ? (
                      <p className="mt-2 flex items-center gap-1 text-m-2xs text-m-text3">
                        <Calendar className="h-3 w-3" aria-hidden="true" />
                        有效期至 {new Date(item.expirationDate).toLocaleDateString('zh-CN')}
                      </p>
                    ) : null}
                    {usable ? (
                      <div className="mt-2.5 flex justify-end">
                        <MButton size="sm" onClick={() => setUseTarget(item)}>使用</MButton>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <ConfirmSheet
        open={Boolean(useTarget)}
        onClose={() => setUseTarget(null)}
        theme={theme}
        title="使用这张券？"
        description={useTarget ? `「${useTarget.itemName}」使用后将被消耗，无法再次使用。` : ''}
        confirmText="确认使用"
        loading={useMutationBag.isPending}
        onConfirm={() => { if (useTarget) useMutationBag.mutate(useTarget._id) }}
      />
    </div>
  )
}
