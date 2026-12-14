import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { BookOpen, Heart, Eye, Trash2, Copy, Wand2 } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { deckService, Deck } from '@/services/api'
import { inventoryService } from '@/services/inventory'
import { toast } from 'sonner'
import { DeckFormDialog } from '@/components/decks/DeckFormDialog'
import { DeckBuilderWizard } from '@/components/decks/DeckBuilderWizard'
import { ShadowverseBuilderWizard } from '@/components/decks/ShadowverseBuilderWizard'
import { DeckFormatToggle } from '@/components/decks/DeckFormatToggle'
import { useAuth } from '@/contexts/AuthContext'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'
import { AsyncState, PaginationInfo } from '@/components/common/AsyncState'

const GAME_TYPES: Record<string, string> = {
  'rune': '符文战场',
  'shadowverse-evolve': '影之诗进化对决',
  'digimon': '数码宝贝',
  'pokemon': '宝可梦',
}

// 当前支持构筑的 IP（其余 IP 显示但不可选）
const BUILDABLE_GAMES = ['rune', 'shadowverse-evolve']

const IP_OPTIONS = [
  { id: 'rune', name: '符文战场', desc: '传奇 / 主卡组 / 符文 / 战场 / 备牌', available: true },
  { id: 'shadowverse-evolve', name: '影之诗进化对决', desc: '主战者 / 主卡组 40~50 / 进化卡组 ≤10', available: true },
  { id: 'digimon', name: '数码宝贝', desc: '即将支持构筑', available: false },
  { id: 'pokemon', name: '宝可梦', desc: '即将支持构筑', available: false },
]

const FORMAT_TYPES: Record<string, string> = {
  'casual': '休闲',
  'competitive': '竞技',
  'creative': '脑洞',
  'top-deck': '上位构筑',
}

type DeckTab = 'my' | 'public' | 'favorites'
type FormMode = 'building' | 'collection'

const SLOT_KEYS = ['legend', 'mainDeck', 'sideDeck', 'battlefield', 'runes', 'tokens'] as const

// 标记规则：使用电子卡册库存构筑的=「卡组」，不使用库存的=「构筑」。
// 兼容旧数据：没有 builtFromInventory 字段时回退按 type 判断（building=构筑，其余=卡组）。
function isInventoryDeck(deck: Deck): boolean {
  const flag = (deck as any).builtFromInventory
  if (typeof flag === 'boolean') return flag
  return deck.type !== 'building'
}

// 兼容旧格式（cards）与分区格式，统计卡组张数
function countCards(deck: Deck): number {
  const fromSlots = SLOT_KEYS.reduce((sum, key) => {
    const entries = (deck as any)[key] || []
    return sum + entries.reduce((n: number, e: any) => n + (e.quantity || 0), 0)
  }, 0)
  if (fromSlots > 0) return fromSlots
  return (deck.cards || []).reduce((sum, card) => sum + (card.quantity || 0), 0)
}

export function DeckCollectionPage() {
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
  const [wizardDeck, setWizardDeck] = useState<Deck | null>(null)
  const [wizardGame, setWizardGame] = useState<string>('rune')
  const [ipSelectOpen, setIpSelectOpen] = useState(false)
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

  const decks: Deck[] = useMemo(() => {
    const all = decksData?.data || []
    // 收藏页签只展示自己标记为收藏的卡组（收藏状态存于 deck.isFavorite）
    if (activeTab === 'favorites') {
      return all.filter((d: Deck) => (d as any).isFavorite === true)
    }
    return all
  }, [decksData, activeTab])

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
  const findLegendImage = (deck: Deck): string => {
    const legend = (deck as any).legend?.[0]
    if (!legend) return ''
    // 按卡组游戏类型选择对应卡池，避免跨 IP 用错卡图
    const pool = deck.game === 'shadowverse-evolve' ? svePool : runePool
    const cardRef = legend.card
    let card: any
    if (cardRef && typeof cardRef === 'object') {
      card = pool.find(c => c.itemName === (cardRef.itemName || cardRef.name))
    } else {
      const id = String(cardRef ?? '')
      card = pool.find(c => String(c.id) === id)
        || pool.find(c => c.itemName === (deck as any).legend?.[0]?.itemName)
    }
    return card?.images?.[0] || ''
  }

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
    mutationFn: (id: string) => deckService.getById(id),
    onSuccess: (data) => {
      if (data?.data) {
        const originalDeck = data.data
        const copiedDeck = {
          ...originalDeck,
          _id: undefined,
          name: `${originalDeck.name} (副本)`,
          isPublic: false,
          likes: [],
          // 复制是独立卡组，不继承原卡组的库存占用；保存副本时不得扣减卡册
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

  const currentUserId = user?._id || user?.id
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
        <div className="flex gap-2">
          {activeTab === 'my' && (
            <>
              <Button variant="premium" onClick={startNewBuild}>
                <Wand2 className="w-4 h-4 mr-2" />
                新建构筑（向导）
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
        loading={isLoading}
        error={isError ? error : undefined}
        retry={() => refetch()}
        empty={decks.length === 0}
        emptyLabel={activeTab === 'my' ? '暂无卡组，点击"新建构筑（向导）"开始' : '暂无卡组'}
        loadingLabel="正在加载卡组..."
        skeletonRows={4}
      >
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {decks.map((deck: Deck) => (
            <Card key={deck._id} className="card-hover">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <CardTitle className="text-base">{deck.name}</CardTitle>
                      <Badge variant="default" className={isInventoryDeck(deck) ? 'bg-blue-600' : 'bg-purple-600'}>
                        {isInventoryDeck(deck) ? '卡组' : '构筑'}
                      </Badge>
                    </div>
                    <CardDescription>
                      {GAME_TYPES[deck.game] || deck.game} ·{' '}
                      <DeckFormatToggle deckId={deck._id} format={deck.format} editable={isDeckOwner(deck)} />
                    </CardDescription>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[11px] text-muted-foreground">
                      <span>创建者：{(deck.owner as any)?.username || '未知'}</span>
                      <span>更新：{deck.updatedAt ? new Date(deck.updatedAt).toLocaleDateString('zh-CN') : '-'}</span>
                    </div>
                  </div>
                  {deck.isPublic ? (
                    <Badge variant="success">公开</Badge>
                  ) : (
                    <Badge variant="secondary">私有</Badge>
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
                  </div>

                  <div className="flex gap-2 pt-2 flex-wrap">
                    {isOwn ? (
                      <>
                        {deck.type === 'building' ? (
                          <>
                            <Button variant="outline" size="sm" className="flex-1" onClick={() => openWizard(deck)}>
                              <Wand2 className="w-3 h-3 mr-1" />编辑
                            </Button>
                          </>
                        ) : (
                          <Button variant="outline" size="sm" className="flex-1" onClick={() => openForm('collection', deck)}>
                            编辑
                          </Button>
                        )}
                        <Button size="sm" className="flex-1" onClick={() => navigate(`/decks/${deck._id}`)}>查看</Button>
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
          ))}
        </div>
      </AsyncState>

      <div className="flex justify-center mt-6">
        <PaginationInfo page={1} pages={1} total={decks.length} unit="个卡组" />
      </div>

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
