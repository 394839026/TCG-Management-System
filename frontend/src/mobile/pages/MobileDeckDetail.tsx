import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, ExternalLink, Heart, Share2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  CardTile,
  ConfirmSheet,
  Donut,
  EmptyState,
  ErrorState,
  MButton,
  MiniBars,
  Segmented,
  Sheet,
  Skeleton,
  StickyBar,
  SubHeader,
  type CardRarity,
} from '@/components/mobile'
import { deckService, type Deck } from '@/services/api'
import { inventoryService } from '@/services/inventory'
import { useAuth } from '@/contexts/AuthContext'
import { useMobileFooter } from '@/mobile/footer'
import { useMobileTheme } from '@/mobile/theme'
import { buildDeckView, mergeCardPool, type SlotEntry } from '@/mobile/lib/deckView'

const GAME_LABEL: Record<string, string> = {
  rune: '符文战场',
  'shadowverse-evolve': '影之诗进化对决',
  digimon: '数码宝贝',
  pokemon: '宝可梦',
}
const FORMAT_LABEL: Record<string, string> = {
  casual: '休闲', competitive: '竞技', creative: '脑洞', 'top-deck': '上位构筑',
  '标准': '标准', '狂野': '狂野',
}

function toRarity(text: string): CardRarity {
  if (/UR|秘稀有|终极/.test(text)) return 'UR'
  if (/SSR|超稀有|异画|签字/.test(text)) return 'SSR'
  if (/SR|史诗|超级稀有/.test(text)) return 'SR'
  if (/R|稀有/.test(text)) return 'R'
  return 'N'
}

function relativeDate(iso?: string): string {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const days = Math.floor((Date.now() - t) / 86_400_000)
  if (days < 1) return '今天'
  if (days < 30) return `${days} 天前`
  return new Date(t).toLocaleDateString('zh-CN')
}

const COST_COLOR: Record<string, string> = {
  '0': 'bg-m-brand', '1': 'bg-[#3BA9D9]', '2': 'bg-[#5B6CFF]',
  '3': 'bg-m-success', '4': 'bg-m-gold', '5': 'bg-m-gold', '6': 'bg-m-danger', '7+': 'bg-m-danger',
}

export default function MobileDeckDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const theme = useMobileTheme()

  const [view, setView] = useState<'list' | 'analysis'>('list')
  const [zoneKey, setZoneKey] = useState<string>('')
  const [expanded, setExpanded] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [codeOpen, setCodeOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)

  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate('/m/album?seg=decks', { replace: true }))

  const deckQuery = useQuery({
    queryKey: ['deck', id],
    queryFn: () => deckService.getById(id!),
    enabled: Boolean(id),
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
  const deck: Deck | undefined = deckQuery.data?.data

  const game = deck?.game || 'all'
  const poolQuery = useQuery({
    queryKey: ['deckDetailCardPool', game],
    queryFn: () => inventoryService.getCardPool({ gameType: game }),
    enabled: Boolean(deck?.game),
  })
  const allPoolQuery = useQuery({
    queryKey: ['deckDetailCardPool', 'all'],
    queryFn: () => inventoryService.getCardPool({ gameType: 'all' }),
    enabled: Boolean(deck?.game && deck.game !== 'all'),
  })
  const templatesQuery = useQuery({
    queryKey: ['inventoryTemplates'],
    queryFn: () => inventoryService.getAllTemplates({ limit: 2000 }),
  })

  const inventory = useMemo(
    () => mergeCardPool(poolQuery.data?.data as unknown[] | undefined, allPoolQuery.data?.data as unknown[] | undefined, templatesQuery.data?.data),
    [poolQuery.data, allPoolQuery.data, templatesQuery.data],
  )
  const deckView = useMemo(() => (deck ? buildDeckView(deck, inventory) : null), [deck, inventory])

  const codeQuery = useQuery({
    queryKey: ['deckCode', id],
    queryFn: () => deckService.getCode(id!),
    enabled: codeOpen && Boolean(id),
    retry: false,
  })

  const deleteMutation = useMutation({
    mutationFn: () => deckService.delete(id!),
    onSuccess: () => {
      toast.success('卡组已删除')
      queryClient.invalidateQueries({ queryKey: ['decks'] })
      navigate('/m/album?seg=decks', { replace: true })
    },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string } } }
      toast.error(e?.response?.data?.message || '删除失败，请稍后重试')
    },
  })

  const likeMutation = useMutation({
    mutationFn: (liked: boolean) => (liked ? deckService.unlike(id!) : deckService.like(id!)),
    onSuccess: (_, liked) => {
      queryClient.invalidateQueries({ queryKey: ['deck', id] })
      queryClient.invalidateQueries({ queryKey: ['decks'] })
      toast.success(liked ? '已取消点赞' : '点赞成功')
    },
    onError: () => toast.error('操作失败，请重试'),
  })

  const currentUserId = user?._id || (user as unknown as { id?: string })?.id
  const ownerObj = deck?.owner as unknown as { _id?: string; id?: string; username?: string } | string | undefined
  const ownerId = typeof ownerObj === 'string' ? ownerObj : (ownerObj?._id || ownerObj?.id || '')
  const ownerName = typeof ownerObj === 'string' ? '' : (ownerObj?.username || '')
  const isOwner = Boolean(ownerId && currentUserId && String(ownerId) === String(currentUserId))
  const liked = Boolean((deck?.likes || []).some((l: unknown) => {
    const likeId = typeof l === 'string' ? l : (l as { _id?: string; id?: string })?._id || (l as { id?: string })?.id
    return likeId && String(likeId) === String(currentUserId)
  }))

  const shareDeck = async () => {
    const url = `${location.origin}/decks/${id}`
    try {
      if (navigator.share) {
        await navigator.share({ title: deck?.name || '卡组详情', url })
        return
      }
      await navigator.clipboard.writeText(url)
      toast.success('链接已复制')
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') toast.error('分享失败，请稍后重试')
    }
  }

  const copyDeckText = async () => {
    if (!deck || !deckView) return
    // 首选真实卡组码（与桌面 DeckCodeDialog 走同一个接口）；接口失败时回退为可读文本备份
    let text: string
    try {
      const result = await deckService.getCode(id!)
      text = result?.data?.code || ''
      if (!text) throw new Error('empty code')
    } catch {
      const entries = (['legend', 'mainDeck', 'sideDeck', 'battlefield', 'runes', 'tokens'] as const)
        .flatMap((slot) => ((deck as unknown as Record<string, SlotEntry[]>)[slot] || []))
        .map((e) => `×${e.quantity || 0} ${typeof e.card === 'string' ? e.card : '未知卡牌'}`)
      text = `${deck.name} (${GAME_LABEL[deck.game] || deck.game} - ${FORMAT_LABEL[deck.format || ''] || deck.format || '无定位'})\n\n卡牌列表:\n${entries.join('\n') || '暂无卡牌'}`
    }
    try {
      await navigator.clipboard.writeText(text)
      toast.success(text.startsWith('TCG1:') ? '卡组码已复制' : '卡组文本已复制')
    } catch {
      toast.error('复制失败，请检查剪贴板权限')
    }
  }

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code)
      toast.success('卡组码已复制')
    } catch {
      toast.error('复制失败，请长按选择')
    }
  }

  useMobileFooter(() => (deck && deckView ? (
    <StickyBar>
      <MButton variant="ghost" className="flex-1" onClick={() => setCodeOpen(true)}>导出码</MButton>
      <MButton className="flex-[1.4]" onClick={() => setEditOpen(true)}>编辑卡组</MButton>
    </StickyBar>
  ) : null), [deck, deckView])

  if (deckQuery.isLoading) {
    return (
      <div className="px-4 pt-[calc(14px+env(safe-area-inset-top))]">
        <SubHeader title="卡组详情" onBack={goBack} />
        <div className="space-y-3">
          <div className="flex gap-3"><Skeleton className="h-[87px] w-[60px] rounded-[9px]" /><div className="flex-1 space-y-2"><Skeleton className="h-5 w-3/4" /><Skeleton className="h-3 w-1/2" /><Skeleton className="h-3 w-2/3" /></div></div>
          <Skeleton className="h-10 w-full rounded-[15px]" />
          <Skeleton className="h-10 w-3/4 rounded-full" />
          <Skeleton className="h-[260px] w-full rounded-m-md" />
        </div>
      </div>
    )
  }

  if (deckQuery.isError || !deck || !deckView) {
    return (
      <div className="px-4 pt-[calc(14px+env(safe-area-inset-top))]">
        <SubHeader title="卡组详情" onBack={goBack} />
        <ErrorState
          title="卡组不存在或已被删除"
          message="可能链接已失效，回到卡组列表再看看吧"
          onRetry={deckQuery.refetch}
        />
        <div className="mt-2 text-center">
          <MButton size="sm" variant="ghost" onClick={() => navigate('/m/album?seg=decks', { replace: true })}>回卡组列表</MButton>
        </div>
      </div>
    )
  }

  const activeZone = deckView.zones.find((z) => z.key === zoneKey) || deckView.zones[0]
  const rows = activeZone?.cards || []
  const visibleRows = expanded ? rows : rows.slice(0, 12)

  return (
    <div className="px-4 pb-[96px] pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader
        title="卡组详情"
        onBack={goBack}
        right={
          <button type="button" aria-label="分享卡组" onClick={shareDeck} className="grid h-10 w-10 place-items-center rounded-full text-m-text2">
            <Share2 className="h-[18px] w-[18px]" />
          </button>
        }
      />

      {/* 封面 */}
      <div className="mb-4 flex gap-3.5">
        <CardTile
          name={deckView.cover?.name || deck.name}
          rarity={toRarity(deckView.cover?.rarity || '')}
          imageUrl={deckView.cover?.imageUrl}
          showLabel={false}
          className="w-[60px] flex-none"
        />
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-m-2xl font-extrabold leading-tight tracking-tight">{deck.name}</h1>
          <p className="mt-1.5 text-m-xs text-m-text2">
            {GAME_LABEL[deck.game] || deck.game || '卡牌'} · {FORMAT_LABEL[deck.format || ''] || deck.format || '无定位'} · {deck.isPublic ? '公开' : '私有'}
          </p>
          <p className="mt-2 flex items-center gap-1.5 text-m-xs text-m-text3">
            <span className="truncate">{ownerName || '卡牌玩家'}</span>
            {relativeDate(deck.updatedAt) ? <span>· 更新于 {relativeDate(deck.updatedAt)}</span> : null}
          </p>
        </div>
      </div>

      <Segmented<'list' | 'analysis'>
        ariaLabel="卡组详情视图"
        value={view}
        onChange={setView}
        options={[{ value: 'list', label: '卡表' }, { value: 'analysis', label: '分析' }]}
      />

      {view === 'list' ? (
        <>
          {/* 分区 chips */}
          <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {deckView.zones.map((z) => (
              <button
                key={z.key}
                type="button"
                onClick={() => { setZoneKey(z.key); setExpanded(false) }}
                className={`h-9 flex-none rounded-full border px-3.5 text-m-xs font-semibold tabular-nums ${
                  activeZone?.key === z.key ? 'border-m-brand/60 bg-m-brand/15 text-m-brand' : 'border-m-line bg-m-surface text-m-text2'
                }`}
              >
                {z.label} <b>{z.count}</b>
              </button>
            ))}
          </div>

          {deckView.zones.length === 0 ? (
            <EmptyState title="卡组还没有卡牌" description="在电脑端编辑卡组后，卡表会同步显示在这里。" />
          ) : (
            <>
              <div className="overflow-hidden rounded-m-md border border-m-line bg-m-surface">
                {visibleRows.map((c, idx) => (
                  <div key={`${c.name}-${idx}`} className="flex min-h-[48px] items-center gap-2.5 border-b border-m-line px-3 py-2 last:border-b-0">
                    <span className={`grid h-7 w-7 flex-none place-items-center rounded-[8px] text-m-xs font-extrabold text-white tabular-nums ${COST_COLOR[String(c.cost ?? 0)] || 'bg-m-brand'}`}>
                      {c.cost ?? 0}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-m-sm font-semibold">{c.name}</span>
                    {c.rarity ? <span className="flex-none rounded-md bg-m-surface3 px-1.5 py-0.5 text-m-2xs text-m-text2">{c.rarity}</span> : null}
                    <span className="flex-none text-m-xs font-bold text-m-text3 tabular-nums">×{c.quantity}</span>
                  </div>
                ))}
              </div>
              {rows.length > 12 ? (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="mt-3 flex min-h-[44px] w-full items-center justify-center text-m-sm font-bold text-m-brand"
                >
                  {expanded ? '收起卡表' : `展开${activeZone?.label || ''}全部 ${rows.length} 张`}
                </button>
              ) : null}
            </>
          )}

          {/* 快捷操作行 */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <MButton size="sm" variant="ghost" onClick={copyDeckText}><Copy className="h-3.5 w-3.5" />复制卡组</MButton>
            <MButton size="sm" variant="ghost" onClick={shareDeck}><Share2 className="h-3.5 w-3.5" />分享链接</MButton>
            <MButton size="sm" variant="ghost" onClick={() => likeMutation.mutate(liked)} disabled={likeMutation.isPending}>
              <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-m-danger text-m-danger' : ''}`} />{liked ? '已点赞' : '点赞'}
            </MButton>
            {isOwner ? (
              <MButton size="sm" variant="danger" onClick={() => setDeleteOpen(true)}><Trash2 className="h-3.5 w-3.5" />删除卡组</MButton>
            ) : null}
          </div>
        </>
      ) : (
        <div className="space-y-3.5">
          {/* 费用曲线 */}
          <section className="rounded-m-md border border-m-line bg-m-surface p-3.5">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-m-sm font-extrabold">主卡组费用曲线</h2>
              <span className="text-m-2xs text-m-text3 tabular-nums">共 {deckView.mainDeckCount} 张</span>
            </div>
            <MiniBars data={deckView.manaCurve} unit=" 张" ariaLabel={`主卡组费用曲线，共 ${deckView.mainDeckCount} 张`} />
          </section>

          {/* 费用占比 */}
          <section className="rounded-m-md border border-m-line bg-m-surface p-3.5">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-m-sm font-extrabold">费用占比</h2>
              <span className="text-m-2xs text-m-text3">主卡组</span>
            </div>
            <Donut
              segments={deckView.costRatio}
              centerLabel={`${deckView.mainDeckCount} 张`}
              centerSub="主卡组"
              ariaLabel={`费用占比，共 ${deckView.mainDeckCount} 张`}
            />
          </section>

          {/* 类型分布 */}
          <section className="rounded-m-md border border-m-line bg-m-surface p-3.5">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-m-sm font-extrabold">卡牌类型分布</h2>
              <span className="text-m-2xs text-m-text3">主卡组</span>
            </div>
            {deckView.typeDistribution.length === 0 ? (
              <p className="py-4 text-center text-m-xs text-m-text3">暂无可统计的卡牌类型</p>
            ) : (
              <div className="space-y-2.5">
                {deckView.typeDistribution.map((t) => (
                  <div key={t.name} className="flex items-center gap-2.5 text-m-xs">
                    <span className="w-16 flex-none truncate text-m-text2">{t.name}</span>
                    <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-m-surface3">
                      <div className="h-full rounded-full" style={{ width: `${t.pct}%`, background: t.color }} />
                    </div>
                    <span className="w-16 flex-none text-right font-semibold tabular-nums">{t.value} · {t.pct}%</span>
                  </div>
                ))}
              </div>
            )}
          </section>
          <p className="text-center text-m-xs text-m-text3">其余分布（卡盒等）可在电脑版查看</p>
        </div>
      )}

      {/* 导出码抽屉 */}
      <Sheet
        open={codeOpen}
        onClose={() => setCodeOpen(false)}
        theme={theme}
        title="卡组导出码"
        description="复制后在电脑端粘贴即可导入这份卡组"
      >
        {codeQuery.isLoading ? <Skeleton className="h-24 w-full rounded-m-md" /> : codeQuery.isError ? (
          <ErrorState title="导出码获取失败" message="请稍后再试" onRetry={codeQuery.refetch} />
        ) : (
          <div className="space-y-3">
            <pre className="max-h-[180px] overflow-auto whitespace-pre-wrap break-all rounded-[12px] border border-m-line bg-m-surface2 p-3 font-mono text-m-xs text-m-text">
              {codeQuery.data?.data?.code || '暂无导出码'}
            </pre>
            <MButton block onClick={() => copyCode(codeQuery.data?.data?.code || '')}>复制</MButton>
          </div>
        )}
      </Sheet>

      {/* 编辑引导抽屉 */}
      <Sheet
        open={editOpen}
        onClose={() => setEditOpen(false)}
        theme={theme}
        title="卡组编辑暂需在电脑上完成"
        description="手机上可以先看卡表与数据分析；要增删卡牌或调整构筑，请用电脑打开这张卡组。"
        footer={
          <MButton block onClick={() => { window.location.href = `/decks/${id}?desktop=1` }}>
            <ExternalLink className="h-4 w-4" />打开电脑版
          </MButton>
        }
      >
        <p className="text-m-xs text-m-text3">当前卡组：{deck.name}</p>
      </Sheet>

      {/* D-3 删除确认 */}
      <ConfirmSheet
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        theme={theme}
        danger
        confirmText="删除卡组"
        title="删除这个卡组？"
        description={`「${deck.name}」及其 ${deckView.totalCards} 张卡牌配置将被永久删除，此操作无法撤销。已借出的记录不受影响。`}
        loading={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  )
}
