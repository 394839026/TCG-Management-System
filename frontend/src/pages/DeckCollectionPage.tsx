import { useConfirm } from '@/components/common/ConfirmProvider'
import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { BookOpen, Heart, Eye, Trash2, Copy, Wand2, Lock, RotateCcw, ScanLine, ClipboardCopy, FileOutput } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { deckService, teamDeckService, shopDeckService, Deck, BorrowedDeck } from '@/services/api'
import { inventoryService } from '@/services/inventory'
import { toast } from 'sonner'
import { DeckFormDialog } from '@/components/decks/DeckFormDialog'
import { DeckBuilderWizard } from '@/components/decks/DeckBuilderWizard'
import { ShadowverseBuilderWizard } from '@/components/decks/ShadowverseBuilderWizard'
import { DeckFormatToggle } from '@/components/decks/DeckFormatToggle'
import { DeckCardTable } from '@/components/decks/DeckCardTable'
import { DeckScreenshotImportDialog } from '@/components/decks/DeckScreenshotImportDialog'
import { DeckCodeDialog } from '@/components/decks/DeckCodeDialog'
import { useAuth } from '@/contexts/AuthContext'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'
import { AsyncState, PaginationInfo } from '@/components/common/AsyncState'
import {
  DECK_GAME_TYPES as GAME_TYPES,
  DECK_FORMAT_TYPES as FORMAT_TYPES,
  isInventoryDeck,
  countDeckCards as countCards,
  findDeckLegendImage,
} from '@/lib/deck-display'


// 当前支持构筑的 IP（其余 IP 显示但不可选）
const BUILDABLE_GAMES = ['rune', 'shadowverse-evolve']

const IP_OPTIONS = [
  { id: 'rune', name: '符文战场', desc: '传奇 / 主卡组 / 符文 / 战场 / 备牌', available: true },
  { id: 'shadowverse-evolve', name: '影之诗进化对决', desc: '主战者 / 主卡组 40~50 / 进化卡组 ≤10', available: true },
  { id: 'digimon', name: '数码宝贝', desc: '即将支持构筑', available: false },
  { id: 'pokemon', name: '宝可梦', desc: '即将支持构筑', available: false },
]

const asBorrowedDeck = (deck: Deck): BorrowedDeck | null =>
  (deck as BorrowedDeck).isBorrowed ? (deck as BorrowedDeck) : null

type DeckTab = 'my' | 'public' | 'favorites'
type FormMode = 'building' | 'collection'

export function DeckCollectionPage() {
  const confirm = useConfirm()
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab')
  const activeTab: DeckTab = tabParam === 'public' || tabParam === 'favorites'
    ? tabParam
    : 'my'

  const [formOpen, setFormOpen] = useState(false)
  const [formMode, setFormMode] = useState<FormMode>('collection')
  const [editingDeck, setEditingDeck] = useState<Deck | null>(null)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deletingDeckId, setDeletingDeckId] = useState<string | null>(null)
  const [wizardOpen, setWizardOpen] = useState(false)
  const [screenshotImportOpen, setScreenshotImportOpen] = useState(false)
  const [codeMode, setCodeMode] = useState<'export' | 'import' | null>(null)
  const [codeTarget, setCodeTarget] = useState<Deck | null>(null)
  const [wizardDeck, setWizardDeck] = useState<Deck | null>(null)
  const [wizardGame, setWizardGame] = useState<string>('rune')
  const [ipSelectOpen, setIpSelectOpen] = useState(false)
  const [selectedBorrowedDeck, setSelectedBorrowedDeck] = useState<BorrowedDeck | null>(null)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { user } = useAuth()

  const setActiveTab = (tab: DeckTab) => {
    setSearchParams(tab === 'my' ? {} : { tab })
  }

  const { data: decksData, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['decks', 'collection', activeTab],
    queryFn: () => activeTab === 'public' ? deckService.getPublic() : deckService.getAll(),
  })

  // 借用卡组不复制数据，由后端聚合为只读条目，仅并入「我的卡组」
  // 卡表依赖后端返回的 cardInfo 快照，不能被全局 5 分钟缓存挡住旧数据，
  // 否则会出现「卡名/卡图不显示」。这里强制每次进入/聚焦都拉最新接口。
  const { data: borrowedData, isLoading: borrowedLoading, refetch: refetchBorrowed } = useQuery({
    queryKey: ['decks', 'borrowed'],
    queryFn: () => deckService.getBorrowed(),
    enabled: activeTab === 'my',
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  })

  const decks: Deck[] = useMemo(() => {
    const all = decksData?.data || []
    // 收藏页签只展示自己标记为收藏的卡组（收藏状态存于 deck.isFavorite）
    if (activeTab === 'favorites') {
      return all.filter((d: Deck) => (d as any).isFavorite === true)
    }
    if (activeTab === 'my') {
      return [...(borrowedData?.data || []), ...all]
    }
    return all
  }, [decksData, borrowedData, activeTab])

  // 待删除卡组（用于删除确认弹窗按类型显示文案）
  const deckToDelete = decks.find(d => d._id === deletingDeckId)

  // 卡组封面：符文战场取传奇卡卡图，影之诗取主战者卡图（两者都存于 legend 分区）
  const { data: runePoolData } = useQuery({
    queryKey: ['deckCoverRunePool'],
    queryFn: () => inventoryService.getCardPool({ gameType: 'rune' }),
  })
  const { data: svePoolData } = useQuery({
    queryKey: ['deckCoverSvePool'],
    queryFn: () => inventoryService.getCardPool({ gameType: 'shadowverse-evolve' }),
  })
  const runePool = runePoolData?.data || []
  const svePool = svePoolData?.data || []
  const findLegendImage = (deck: Deck): string =>
    findDeckLegendImage(deck, { rune: runePool, sve: svePool })

  const likeMutation = useMutation({
    mutationFn: ({ id, liked }: { id: string; liked: boolean }) =>
      liked ? deckService.unlike(id) : deckService.like(id),
    onSuccess: (_, { liked }) => {
      queryClient.invalidateQueries({ queryKey: ['decks'] })
      toast.success(liked ? '已取消点赞' : '点赞成功')
    },
    onError: () => {
      toast.error('操作失败，请重试')
    },
  })

  const copyMutation = useMutation({
    // 自有卡组按 ID 重新拉取；借用卡组是虚拟条目，直接使用列表中已聚合的完整数据
    mutationFn: (source: string | Deck) =>
      typeof source === 'string'
        ? deckService.getById(source)
        : Promise.resolve({ data: source }),
    onSuccess: (data, source) => {
      const originalDeck = data?.data || (typeof source !== 'string' ? source : null)
      if (originalDeck) {
        const {
          _id: _ignoredId,
          owner: _ignoredOwner,
          likes: _ignoredLikes,
          isPublic: _ignoredPublic,
          isBorrowed: _ignoredBorrowed,
          isReadonly: _ignoredReadonly,
          borrowSource: _ignoredBorrowSource,
          borrowSourceId: _ignoredBorrowSourceId,
          borrowSourceName: _ignoredBorrowSourceName,
          borrowRecordId: _ignoredBorrowRecordId,
          borrowedAt: _ignoredBorrowedAt,
          returnDate: _ignoredReturnDate,
          borrowNote: _ignoredBorrowNote,
          borrowedFromUser: _ignoredBorrowedFromUser,
          sourceDeckId: _ignoredSourceDeckId,
          ...rest
        } = originalDeck as any
        const copiedDeck = {
          ...rest,
          _id: undefined,
          name: `${originalDeck.name} (副本)`,
          isPublic: false,
          likes: [],
          // 复制是独立卡组，不继承原卡组（含借用卡组）的库存占用
          isCopy: true,
          builtFromInventory: false,
        }
        setEditingDeck(copiedDeck as Deck)
        setFormMode(originalDeck.type === 'building' ? 'building' : 'collection')
        setFormOpen(true)
        toast.success('卡组已复制，现在可以编辑')
      }
    },
    onError: () => {
      toast.error('复制失败，请重试')
    },
  })

  const returnBorrowMutation = useMutation({
    mutationFn: (deck: BorrowedDeck) =>
      deck.borrowSource === 'team'
        ? teamDeckService.returnDeck(deck.borrowSourceId, deck.borrowRecordId)
        : shopDeckService.returnDeck(deck.borrowSourceId, deck.borrowRecordId),
    onSuccess: (_, deck) => {
      queryClient.invalidateQueries({ queryKey: ['decks', 'borrowed'] })
      queryClient.invalidateQueries({ queryKey: ['decks'] })
      queryClient.invalidateQueries({
        queryKey: deck.borrowSource === 'team'
          ? ['deckBorrowRecords', deck.borrowSourceId]
          : ['shopDeckBorrowRecords', deck.borrowSourceId]
      })
      queryClient.invalidateQueries({
        queryKey: deck.borrowSource === 'shop'
          ? ['shopDeckMyBorrows', deck.borrowSourceId]
          : ['deckBorrowMyBorrows', deck.borrowSourceId]
      })
      toast.success('借用卡组已归还')
      setSelectedBorrowedDeck(null)
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '归还失败，请重试')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deckService.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['decks'] })
      toast.success('卡组已删除')
      setDeleteDialogOpen(false)
      setDeletingDeckId(null)
    },
    onError: (error: any) => {
      const errorMsg = error.response?.data?.message || '删除失败，请重试'
      toast.error(errorMsg)
    },
  })

  const openForm = (mode: FormMode, deck: Deck | null = null) => {
    setFormMode(mode)
    setEditingDeck(deck)
    setFormOpen(true)
  }

  const openWizard = (deck: Deck | null = null, game: string = 'rune') => {
    setWizardDeck(deck)
    setWizardGame(deck?.game || game)
    setWizardOpen(true)
  }

  // 新建构筑：先选择 IP；当前支持符文战场与影之诗进化对决
  const startNewBuild = () => {
    setWizardDeck(null)
    setIpSelectOpen(true)
  }

  const chooseIp = (game: string) => {
    setIpSelectOpen(false)
    if (!BUILDABLE_GAMES.includes(game)) {
      toast.info('该 IP 的构筑功能即将开放')
      return
    }
    openWizard(null, game)
  }

  const currentUserId = user?._id || (user as any)?.id
  const isLiked = (deck: Deck) => (deck.likes || []).some((like: any) => {
    const likeId = typeof like === 'string' ? like : (like?._id || like?.id)
    return likeId && String(likeId) === String(currentUserId)
  })

  const isOwn = activeTab === 'my'
  // 定位切换按真实创建者判断，避免「收藏/公开」页签下自己的卡组无法切换
  const isDeckOwner = (deck: Deck) => {
    const ownerId = (deck.owner as any)?._id || (deck.owner as any)?.id || (typeof deck.owner === 'string' ? deck.owner : '')
    return !!ownerId && !!currentUserId && String(ownerId) === String(currentUserId)
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold">卡组</h1>
          <p className="text-muted-foreground mt-1">构筑、管理与分享你的卡组</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {activeTab === 'my' && (
            <>
              <Button variant="premium" onClick={startNewBuild}>
                <Wand2 className="w-4 h-4 mr-2" />
                新建构筑（向导）
              </Button>
              <Button variant="outline" onClick={() => setScreenshotImportOpen(true)}>
                <ScanLine className="w-4 h-4 mr-2" />
                截图导入
              </Button>
              <Button variant="outline" onClick={() => { setCodeTarget(null); setCodeMode('import') }}>
                <ClipboardCopy className="w-4 h-4 mr-2" />
                导入卡组码
              </Button>
            </>
          )}
        </div>
      </div>

      {/* 卡组分类页签 */}
      <div className="flex gap-2 border-b overflow-x-auto">
        <Button
          variant={activeTab === 'my' ? 'default' : 'ghost'}
          onClick={() => setActiveTab('my')}
          className="rounded-b-none whitespace-nowrap"
        >
          我的卡组
        </Button>
        <Button
          variant={activeTab === 'public' ? 'default' : 'ghost'}
          onClick={() => setActiveTab('public')}
          className="rounded-b-none whitespace-nowrap"
        >
          公共卡组
        </Button>
        <Button
          variant={activeTab === 'favorites' ? 'default' : 'ghost'}
          onClick={() => setActiveTab('favorites')}
          className="rounded-b-none whitespace-nowrap"
        >
          收藏的卡组
        </Button>
      </div>

      <AsyncState
        loading={isLoading || (activeTab === 'my' && borrowedLoading)}
        error={isError ? error : undefined}
        retry={() => refetch()}
        empty={decks.length === 0}
        emptyLabel={activeTab === 'my' ? '暂无卡组，点击"新建构筑（向导）"开始' : '暂无卡组'}
        loadingLabel="正在加载卡组..."
        skeletonRows={4}
      >
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {decks.map((deck: Deck) => {
            const borrowed = asBorrowedDeck(deck)
            return (
            <Card key={deck._id} className="card-hover">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1 min-w-0">
                      <CardTitle className="text-base truncate">{deck.name}</CardTitle>
                      <Badge variant="default" className={`shrink-0 ${isInventoryDeck(deck) ? 'bg-blue-600' : 'bg-purple-600'}`}>
                        {isInventoryDeck(deck) ? '卡组' : '构筑'}
                      </Badge>
                      {borrowed && (
                        <Badge variant="outline" className="shrink-0 border-amber-500 text-amber-600">
                          <Lock className="w-3 h-3 mr-1" />借用中
                        </Badge>
                      )}
                    </div>
                    <CardDescription>
                      {GAME_TYPES[deck.game] || deck.game} ·{' '}
                      <DeckFormatToggle deckId={deck._id} format={deck.format} editable={!borrowed && isDeckOwner(deck)} />
                    </CardDescription>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[11px] text-muted-foreground">
                      <span className="shrink-0">创建者：{(deck.owner as any)?.username || '未知'}</span>
                      {borrowed && (
                        <span
                          className="min-w-0 max-w-[16rem] truncate"
                          title={`来源：${borrowed.borrowSourceName}`}
                        >
                          来源：{borrowed.borrowSourceName}
                        </span>
                      )}
                      <span className="shrink-0">更新：{deck.updatedAt ? new Date(deck.updatedAt).toLocaleDateString('zh-CN') : '-'}</span>
                    </div>
                  </div>
                  {deck.isPublic ? (
                    <Badge variant="success" className="shrink-0 whitespace-nowrap">公开</Badge>
                  ) : (
                    <Badge variant="secondary" className="shrink-0 whitespace-nowrap">私有</Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  <div className="flex justify-center">
                    <div className={`inline-flex rounded-lg p-1.5 items-center justify-center ${
                      isInventoryDeck(deck)
                        ? 'bg-gradient-to-br from-blue-500/10 to-green-500/10'
                        : 'bg-gradient-to-br from-purple-500/10 to-blue-500/10'
                    }`}>
                      {(deck.game === 'rune' || deck.game === 'shadowverse-evolve') && findLegendImage(deck) ? (
                        <ProxiedCardImage
                          src={findLegendImage(deck)}
                          alt={`${deck.name} ${deck.game === 'shadowverse-evolve' ? '主战者' : '传奇卡'}`}
                          wrapperClassName="h-40 w-auto max-w-full"
                          className="h-40 w-auto max-w-full rounded-md"
                        />
                      ) : (
                        <div className={`aspect-video w-full flex items-center justify-center ${
                          isInventoryDeck(deck)
                            ? 'bg-gradient-to-br from-blue-500/10 to-green-500/10'
                            : 'bg-gradient-to-br from-purple-500/10 to-blue-500/10'
                        }`}>
                          <BookOpen className={`w-10 h-10 ${isInventoryDeck(deck) ? 'text-blue-500/40' : 'text-purple-500/40'}`} />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">卡牌数量</span>
                    <span className="font-medium">{countCards(deck)} 张</span>
                  </div>

                  <div className="flex items-center gap-4 text-xs text-muted-foreground">
                    {borrowed ? (
                      <span className="flex items-center gap-1"><Lock className="w-3 h-3" />借用期间只读</span>
                    ) : (
                      <>
                        <button
                          className={`flex items-center gap-1 transition-colors disabled:opacity-60 ${isLiked(deck) ? 'text-red-500' : 'hover:text-primary'}`}
                          onClick={() => likeMutation.mutate({ id: deck._id, liked: isLiked(deck) })}
                          disabled={likeMutation.isPending && likeMutation.variables?.id === deck._id}
                          title={likeMutation.isPending && likeMutation.variables?.id === deck._id ? '处理中…' : isLiked(deck) ? '取消点赞' : '点赞'}
                        >
                          <Heart className={`w-4 h-4 ${isLiked(deck) ? 'fill-current' : ''}`} />
                          {likeMutation.isPending && likeMutation.variables?.id === deck._id
                            ? '处理中…'
                            : (deck.likes?.length || 0)}
                        </button>
                        <span className="flex items-center gap-1">
                          <Eye className="w-4 h-4" />0
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex gap-2 pt-2 flex-wrap">
                    {isOwn ? (
                      borrowed ? (
                        <>
                          <Button
                            size="sm"
                            className="flex-1"
                            onClick={async () => {
                              // 打开前强制刷新一次，保证弹窗卡表拿到带 cardInfo 快照的最新数据
                              const result = await refetchBorrowed()
                              const fresh = (result.data?.data || []).find(
                                (d: Deck) => d._id === deck._id
                              ) as BorrowedDeck | undefined
                              setSelectedBorrowedDeck((fresh || borrowed) as BorrowedDeck)
                            }}
                          >查看</Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="flex-1"
                            onClick={() => copyMutation.mutate(borrowed)}
                            disabled={copyMutation.isPending && copyMutation.variables === borrowed}
                          >
                            <Copy className="w-4 h-4 mr-1" />
                            {copyMutation.isPending && copyMutation.variables === borrowed ? '处理中…' : '复制'}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="flex-1"
                            onClick={async () => {
                              if (await confirm(`确定要归还「${borrowed.name}」吗？归还后将不再显示在“我的卡组”。`)) {
                                returnBorrowMutation.mutate(borrowed)
                              }
                            }}
                            disabled={returnBorrowMutation.isPending && returnBorrowMutation.variables?._id === borrowed._id}
                          >
                            <RotateCcw className="w-4 h-4 mr-1" />归还
                          </Button>
                        </>
                      ) : (
                        <>
                          {deck.type === 'building' ? (
                            <Button variant="outline" size="sm" className="flex-1" onClick={() => openWizard(deck)}>
                              <Wand2 className="w-3 h-3 mr-1" />编辑
                            </Button>
                          ) : (
                            <Button variant="outline" size="sm" className="flex-1" onClick={() => openForm('collection', deck)}>
                              编辑
                            </Button>
                          )}
                          <Button size="sm" className="flex-1" onClick={() => navigate(`/decks/${deck._id}`)}>查看</Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="flex-1"
                            onClick={() => { setCodeTarget(deck); setCodeMode('export') }}
                          >
                            <FileOutput className="w-4 h-4 mr-1" />导出码
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            className="flex-1"
                            onClick={(e) => {
                              e.stopPropagation()
                              setDeletingDeckId(deck._id)
                              setDeleteDialogOpen(true)
                            }}
                          >
                            <Trash2 className="w-4 h-4 mr-1" />删除
                          </Button>
                        </>
                      )
                    ) : (
                      <>
                        <Button size="sm" className="flex-1" onClick={() => navigate(`/decks/${deck._id}`)}>查看</Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1"
                          onClick={() => copyMutation.mutate(deck._id)}
                          disabled={copyMutation.isPending && copyMutation.variables === deck._id}
                        >
                          <Copy className="w-4 h-4 mr-1" />
                          {copyMutation.isPending && copyMutation.variables === deck._id ? '处理中…' : '复制'}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
            )
          })}
        </div>
      </AsyncState>

      <div className="flex justify-center mt-6">
        <PaginationInfo page={1} pages={1} total={decks.length} unit="个卡组" />
      </div>

      {/* 借用卡组详情：借用期间只读，不进入普通卡组详情编辑链路 */}
      <Dialog open={!!selectedBorrowedDeck} onOpenChange={(open) => { if (!open) setSelectedBorrowedDeck(null) }}>
        <DialogContent className="sm:max-w-[680px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>借用卡组详情</DialogTitle>
            <DialogDescription>该卡组归出借方所有，借用期间不可修改；可查看卡表，或复制为自有卡组后再编辑。</DialogDescription>
          </DialogHeader>
          {selectedBorrowedDeck && (
            <div className="space-y-4 py-2">
              <div className="flex gap-4">
                <div className="w-24 shrink-0 flex justify-center">
                  {findLegendImage(selectedBorrowedDeck) ? (
                    <ProxiedCardImage
                      src={findLegendImage(selectedBorrowedDeck)}
                      alt={selectedBorrowedDeck.name}
                      wrapperClassName="w-20"
                      className="w-20 rounded-md"
                    />
                  ) : (
                    <div className="w-20 aspect-[3/4] rounded-md bg-muted/50 flex items-center justify-center">
                      <BookOpen className="w-8 h-8 opacity-30" />
                    </div>
                  )}
                </div>
                <div className="flex-1 space-y-2 text-sm">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-lg font-semibold">{selectedBorrowedDeck.name}</span>
                    <Badge variant="outline" className="border-amber-500 text-amber-600">
                      <Lock className="w-3 h-3 mr-1" />借用中
                    </Badge>
                  </div>
                  <div>{GAME_TYPES[selectedBorrowedDeck.game] || selectedBorrowedDeck.game} · {countCards(selectedBorrowedDeck)} 张</div>
                  <div>来源：{selectedBorrowedDeck.borrowSource === 'team' ? '战队' : '店铺'} · {selectedBorrowedDeck.borrowSourceName}</div>
                  <div>出借人：{selectedBorrowedDeck.borrowedFromUser?.username || (selectedBorrowedDeck.owner as any)?.username || '未知'}</div>
                  <div>借用时间：{selectedBorrowedDeck.borrowedAt ? new Date(selectedBorrowedDeck.borrowedAt).toLocaleString('zh-CN') : '-'}</div>
                  <div>预计归还：{selectedBorrowedDeck.returnDate ? new Date(selectedBorrowedDeck.returnDate).toLocaleDateString('zh-CN') : '未设置'}</div>
                  {selectedBorrowedDeck.borrowNote && <div>备注：{selectedBorrowedDeck.borrowNote}</div>}
                </div>
              </div>
              <div className="border-t pt-3">
                <div className="mb-2 text-sm font-semibold">卡表</div>
                <div className="max-h-[46vh] overflow-y-auto pr-1">
                  <DeckCardTable deck={selectedBorrowedDeck} />
                </div>
              </div>
              <DialogFooter className="flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={() => copyMutation.mutate(selectedBorrowedDeck)}
                  disabled={copyMutation.isPending && copyMutation.variables === selectedBorrowedDeck}
                >
                  <Copy className="w-4 h-4 mr-1" />复制为自有卡组
                </Button>
                <Button
                  variant="outline"
                  onClick={async () => {
                    if (await confirm(`确定要归还「${selectedBorrowedDeck.name}」吗？`)) {
                      returnBorrowMutation.mutate(selectedBorrowedDeck)
                    }
                  }}
                  disabled={returnBorrowMutation.isPending && returnBorrowMutation.variables?._id === selectedBorrowedDeck._id}
                >
                  <RotateCcw className="w-4 h-4 mr-1" />归还
                </Button>
                <Button onClick={() => setSelectedBorrowedDeck(null)}>关闭</Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {formOpen && (
        <DeckFormDialog
          open={formOpen}
          onOpenChange={(open) => {
            setFormOpen(open)
            if (!open) setEditingDeck(null)
          }}
          deck={editingDeck}
          mode={formMode}
        />
      )}

      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认删除{deckToDelete && isInventoryDeck(deckToDelete) ? '卡组' : '构筑'}</DialogTitle>
            <DialogDescription>
              您确定要删除这个{deckToDelete && isInventoryDeck(deckToDelete) ? '卡组' : '构筑'}吗？此操作无法撤销。
              {deckToDelete && isInventoryDeck(deckToDelete)
                ? '该卡组使用了电子卡册的卡牌，删除后占用的卡牌会退回卡册。'
                : '该构筑的卡牌来自全局卡牌库，删除不会影响您的电子卡册。'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDeleteDialogOpen(false)
                setDeletingDeckId(null)
              }}
              disabled={deleteMutation.isPending}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deletingDeckId) deleteMutation.mutate(deletingDeckId)
              }}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? '处理中…' : '删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 新建构筑前选择 IP */}
      <Dialog open={ipSelectOpen} onOpenChange={setIpSelectOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>选择构筑 IP</DialogTitle>
            <DialogDescription>请选择要构筑的游戏，当前支持符文战场与影之诗进化对决</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            {IP_OPTIONS.map((ip) => (
              <button
                key={ip.id}
                type="button"
                disabled={!ip.available}
                onClick={() => chooseIp(ip.id)}
                className={`flex items-center justify-between rounded-lg border p-4 text-left transition-colors ${
                  ip.available
                    ? 'border-primary/50 bg-primary/5 hover:bg-primary/10 cursor-pointer'
                    : 'border-border bg-muted/30 opacity-60 cursor-not-allowed'
                }`}
              >
                <div>
                  <div className="font-medium">{ip.name}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">{ip.desc}</div>
                </div>
                {ip.available ? (
                  <Badge>可构筑</Badge>
                ) : (
                  <Badge variant="outline">即将支持</Badge>
                )}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <DeckScreenshotImportDialog
        open={screenshotImportOpen}
        onOpenChange={setScreenshotImportOpen}
      />

      {codeMode && (
        <DeckCodeDialog
          open
          onOpenChange={(v) => { if (!v) setCodeMode(null) }}
          mode={codeMode}
          deckId={codeTarget?._id}
          deckName={codeTarget?.name}
        />
      )}

      {wizardOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-background p-4 md:p-8">
          <div className="mx-auto max-w-6xl">
            {wizardGame === 'shadowverse-evolve' ? (
              <ShadowverseBuilderWizard
                deck={wizardDeck}
                onCancel={() => { setWizardOpen(false); setWizardDeck(null) }}
                onDone={() => {
                  setWizardOpen(false)
                  setWizardDeck(null)
                  queryClient.invalidateQueries({ queryKey: ['decks'] })
                }}
              />
            ) : (
              <DeckBuilderWizard
                deck={wizardDeck}
                onCancel={() => { setWizardOpen(false); setWizardDeck(null) }}
                onDone={() => {
                  setWizardOpen(false)
                  setWizardDeck(null)
                  queryClient.invalidateQueries({ queryKey: ['decks'] })
                }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}
