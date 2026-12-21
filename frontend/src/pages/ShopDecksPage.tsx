import { useConfirm } from '@/components/common/ConfirmProvider'
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useParams, useNavigate } from 'react-router-dom'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import {
  shopDeckService, shopService, deckService,
  ShopSharedDeck, ShopDeckBorrowRequest, ShopDeckBorrowRecord, Deck, Shop
} from '@/services/api'
import { authService } from '@/services/auth'
import { inventoryService } from '@/services/inventory'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'
import { DeckCardTable } from '@/components/decks/DeckCardTable'
import {
  DECK_GAME_TYPES as GAME_TYPES,
  DECK_FORMAT_TYPES as FORMAT_TYPES,
  isInventoryDeck,
  countDeckCards,
  findDeckLegendImage,
} from '@/lib/deck-display'
import {
  Search, Plus, Trash2, ArrowLeft, BookOpen, CheckCircle2, XCircle, Clock,
  Key, Check, X, Store, Layers
} from 'lucide-react'

export function ShopDecksPage() {
  const confirm = useConfirm()
  const { id: shopId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()
  const queryClient = useQueryClient()

  const [searchTerm, setSearchTerm] = useState('')
  const [addDialogOpen, setAddDialogOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<'decks' | 'borrowRequests' | 'borrowRecords'>('decks')
  const [showBorrowDialog, setShowBorrowDialog] = useState(false)
  const [selectedBorrowDeck, setSelectedBorrowDeck] = useState<ShopSharedDeck | null>(null)
  const [selectedViewDeck, setSelectedViewDeck] = useState<ShopSharedDeck | null>(null)
  const [borrowNote, setBorrowNote] = useState('')
  const [borrowReturnDate, setBorrowReturnDate] = useState('')
  const [selectedDeckId, setSelectedDeckId] = useState('')

  const { data: shopData } = useQuery({
    queryKey: ['shop', shopId],
    queryFn: () => shopService.getById(shopId!),
    enabled: !!shopId
  })

  const { data: myDecksData } = useQuery({
    queryKey: ['myDecks'],
    queryFn: () => deckService.getAll(),
    enabled: !!user
  })

  const { data: decksData, isLoading, error } = useQuery({
    queryKey: ['shopDecks', shopId],
    queryFn: () => shopDeckService.getShopDecks(shopId!),
    enabled: !!shopId
  })

  const { data: borrowRequestsData } = useQuery({
    queryKey: ['shopDeckBorrowRequests', shopId],
    queryFn: () => shopDeckService.getBorrowRequests(shopId!),
    enabled: !!shopId
  })

  const { data: borrowRecordsData } = useQuery({
    queryKey: ['shopDeckBorrowRecords', shopId],
    queryFn: () => shopDeckService.getBorrowRecords(shopId!),
    enabled: !!shopId
  })

  const { data: myBorrowsData } = useQuery({
    queryKey: ['shopDeckMyBorrows', shopId],
    queryFn: () => shopDeckService.getMyBorrows(shopId!),
    enabled: !!shopId
  })

  // 封面卡图：与战队构筑页一致，符文战场取传奇卡、影之诗取主战者卡图
  const { data: coverRunePool } = useQuery({
    queryKey: ['deckCoverRunePool'],
    queryFn: () => inventoryService.getCardPool({ gameType: 'rune' }),
  })
  const { data: coverSvePool } = useQuery({
    queryKey: ['deckCoverSvePool'],
    queryFn: () => inventoryService.getCardPool({ gameType: 'shadowverse-evolve' }),
  })
  const findCoverImage = (deck: Deck): string =>
    findDeckLegendImage(deck, {
      rune: coverRunePool?.data || [],
      sve: coverSvePool?.data || [],
    })

  // 申请/记录列表里的构筑封面缩略图（与卡组页一致取传奇/主战者卡图）
  const renderDeckThumb = (deck: any, deckName: string) => {
    const cover = deck ? findCoverImage(deck as Deck) : ''
    return (
      <div className="w-16 h-20 rounded-md overflow-hidden flex-shrink-0 bg-gradient-to-br from-purple-500/20 to-blue-500/20 border border-white/10 relative flex items-center justify-center">
        {cover ? (
          <ProxiedCardImage src={cover} alt={deckName} wrapperClassName="w-full h-full" className="object-contain" />
        ) : (
          <BookOpen className="w-7 h-7 text-purple-500/40" />
        )}
      </div>
    )
  }

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['shopDecks', shopId] })
    queryClient.invalidateQueries({ queryKey: ['shopDeckBorrowRequests', shopId] })
    queryClient.invalidateQueries({ queryKey: ['shopDeckBorrowRecords', shopId] })
    queryClient.invalidateQueries({ queryKey: ['shopDeckMyBorrows', shopId] })
  }

  const addDeckMutation = useMutation({
    mutationFn: (deckId: string) => shopDeckService.addDeckToShop(shopId!, deckId),
    onSuccess: () => {
      invalidateAll()
      setAddDialogOpen(false)
      setSelectedDeckId('')
      toast.success('卡组已添加到店铺共享')
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || '添加失败')
  })

  const removeDeckMutation = useMutation({
    mutationFn: (deckId: string) => shopDeckService.removeDeckFromShop(shopId!, deckId),
    onSuccess: () => { invalidateAll(); toast.success('卡组已从店铺共享移除') },
    onError: (err: any) => toast.error(err?.response?.data?.message || '移除失败')
  })

  const createBorrowMutation = useMutation({
    mutationFn: ({ deckId, note, returnDate }: { deckId: string; note?: string; returnDate?: string }) =>
      shopDeckService.createBorrowRequest(shopId!, { deckId, note, returnDate }),
    onSuccess: () => {
      invalidateAll()
      setShowBorrowDialog(false)
      setSelectedBorrowDeck(null)
      setBorrowNote('')
      setBorrowReturnDate('')
      toast.success('借用申请已提交，等待店主处理')
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || '申请失败')
  })

  const handleBorrowMutation = useMutation({
    mutationFn: ({ requestId, action }: { requestId: string; action: 'approve' | 'reject' }) =>
      shopDeckService.handleBorrowRequest(shopId!, requestId, action),
    onSuccess: (_, { action }) => {
      invalidateAll()
      toast.success(action === 'approve' ? '借用已批准，卡组已借出' : '借用已拒绝')
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || '操作失败')
  })

  const returnDeckMutation = useMutation({
    mutationFn: (recordId: string) => shopDeckService.returnDeck(shopId!, recordId),
    onSuccess: () => { invalidateAll(); toast.success('卡组已归还') },
    onError: (err: any) => toast.error(err?.response?.data?.message || '归还失败')
  })

  const shop: Shop | undefined = shopData?.data
  const decks: ShopSharedDeck[] = decksData?.data || []
  const stats = decksData?.stats
  const borrowRequests: ShopDeckBorrowRequest[] = borrowRequestsData?.data || []
  const borrowRecords: ShopDeckBorrowRecord[] = borrowRecordsData?.data || []
  const myBorrows: ShopSharedDeck[] = myBorrowsData?.data || []
  const myDecks: Deck[] = myDecksData?.data || []

  const currentUser = authService.getCurrentUser()
  const userId = currentUser?._id?.toString() || user?._id?.toString()

  // 管理权限：店主 / 有 canManageInventory 权限的员工 / 管理员
  const canManage = (() => {
    if (!currentUser || !shop) return false
    if (user?.role === 'admin' || user?.role === 'superadmin') return true
    const ownerId = (shop.owner as any)?._id?.toString() || shop.owner?.toString()
    if (ownerId === userId) return true
    const emp = shop.employees?.find(e => {
      const empId = (e.user as any)?._id?.toString() || e.user?.toString()
      return empId === userId
    })
    return !!emp?.permissions?.canManageInventory
  })()

  const filteredDecks = decks.filter(d => d.name.toLowerCase().includes(searchTerm.toLowerCase()))
  const availableMyDecks = myDecks.filter(d =>
    !decks.some(sd => sd._id === d._id) &&
    ((d.owner as any)?._id?.toString() === userId || d.owner?.toString() === userId)
  )

  const getUserName = (u: any) => (u && typeof u === 'object' ? u.username : '用户')

  const renderDeckCard = (deck: ShopSharedDeck) => (
    <Card key={deck._id} className="overflow-hidden">
      <CardHeader className="pb-2 relative">
        <div className="absolute top-2 right-2">
          {deck.isAvailable ? (
            <Badge className="bg-green-500/20 text-green-600 text-xs">
              <CheckCircle2 className="w-3 h-3 mr-1" />可借用
            </Badge>
          ) : (
            <Badge className="bg-yellow-500/20 text-yellow-600 text-xs">
              <Clock className="w-3 h-3 mr-1" />已借出
            </Badge>
          )}
        </div>
        <div className="flex items-start gap-3 pr-16">
          <div className="flex-1 min-w-0">
            <CardTitle
              className="text-lg truncate cursor-pointer hover:underline"
              onClick={() => navigate(`/decks/${deck._id}`)}
            >
              {deck.name}
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {GAME_TYPES[deck.game] || deck.game}
              {deck.format && ` · ${FORMAT_TYPES[deck.format] || deck.format}`}
            </p>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* 真实封面卡图：符文战场取传奇卡、影之诗取主战者卡图，与战队构筑页一致 */}
        <div className="flex justify-center">
          <div className={`inline-flex rounded-lg p-1.5 items-center justify-center ${
            isInventoryDeck(deck)
              ? 'bg-gradient-to-br from-blue-500/10 to-green-500/10'
              : 'bg-gradient-to-br from-purple-500/10 to-blue-500/10'
          }`}>
            {(deck.game === 'rune' || deck.game === 'shadowverse-evolve') && findCoverImage(deck) ? (
              <ProxiedCardImage
                src={findCoverImage(deck)}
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

        <div className="flex justify-center">
          <Badge variant="default" className={isInventoryDeck(deck) ? 'bg-blue-600' : 'bg-purple-600'}>
            {isInventoryDeck(deck) ? '卡组' : '构筑'}
          </Badge>
        </div>

        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">卡牌数量</span>
          <span className="font-medium">{countDeckCards(deck)} 张</span>
        </div>
        {deck.description && (
          <p className="text-sm text-muted-foreground truncate" title={deck.description}>{deck.description}</p>
        )}
        <div className="text-xs text-muted-foreground space-y-1">
          {deck.addedBy && <div>共享者：{getUserName(deck.addedBy)}</div>}
          {!deck.isAvailable && deck.borrowedBy && (
            <div>借用人：{getUserName(deck.borrowedBy)}</div>
          )}
          {deck.borrowedAt && (
            <div>借用时间：{new Date(deck.borrowedAt).toLocaleString()}</div>
          )}
          {deck.returnDate && (
            <div>预计归还：{new Date(deck.returnDate).toLocaleDateString()}</div>
          )}
          {deck.sharedAt && <div>共享于：{new Date(deck.sharedAt).toLocaleDateString()}</div>}
        </div>
        <div className="flex gap-2 pt-2">
          <Button
            size="sm"
            variant="outline"
            className="flex-1"
            onClick={() => setSelectedViewDeck(deck)}
          >
            <BookOpen className="w-4 h-4 mr-1" />查看卡表
          </Button>
          {deck.isAvailable ? (
            <Button
              size="sm"
              className="flex-1"
              onClick={() => {
                setSelectedBorrowDeck(deck)
                setBorrowNote('')
                setBorrowReturnDate('')
                setShowBorrowDialog(true)
              }}
              disabled={createBorrowMutation.isPending}
            >
              <Key className="w-4 h-4 mr-1" />申请借用
            </Button>
          ) : (() => {
            const myBorrow = myBorrows.find(b => b._id === deck._id)
            const record = borrowRecords.find(r => r.deck === deck._id && r.status === 'borrowed')
            // 借用者用 my-borrows 返回的 borrowRecordId；管理员用 borrowRecords 的记录 ID
            const returnRecordId = myBorrow?.borrowRecordId || record?._id
            if (!myBorrow && !canManage) return null
            return (
              <Button
                size="sm"
                variant="outline"
                className="flex-1"
                onClick={async () => {
                  if (returnRecordId && await confirm('确定要归还这个卡组吗？')) {
                    returnDeckMutation.mutate(returnRecordId)
                  }
                }}
                disabled={returnDeckMutation.isPending || !returnRecordId}
              >
                <Check className="w-4 h-4 mr-1" />归还
              </Button>
            )
          })()}
          {canManage && (
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={async () => {
                if (await confirm('确定要从店铺共享移除此卡组吗？')) {
                  removeDeckMutation.mutate(deck._id)
                }
              }}
              disabled={removeDeckMutation.isPending}
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )

  const renderDecksTab = () => (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="搜索店内共享卡组..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className="pl-10"
          />
        </div>
        {stats && (
          <div className="flex gap-2 text-xs">
            <Badge variant="secondary">共 {stats.totalDecks} 套</Badge>
            <Badge className="bg-green-500/20 text-green-600">可借 {stats.availableDecks}</Badge>
          </div>
        )}
        {canManage && (
          <Button onClick={() => setAddDialogOpen(true)} disabled={addDeckMutation.isPending}>
            <Plus className="w-4 h-4 mr-2" />添加共享卡组
          </Button>
        )}
      </div>

      {error ? (
        <Card><CardContent className="py-16 text-center text-destructive">加载失败，请刷新重试</CardContent></Card>
      ) : isLoading ? (
        <div className="flex justify-center py-16">
          <div className="animate-spin rounded-full h-10 w-10 border-2 border-primary border-t-transparent" />
        </div>
      ) : filteredDecks.length === 0 ? (
        <Card>
          <CardContent className="py-16 text-center">
            <BookOpen className="w-16 h-16 mx-auto mb-4 text-muted-foreground" />
            <p className="text-lg font-medium mb-2">暂无共享卡组</p>
            <p className="text-sm text-muted-foreground">
              本店铺还没有共享卡组{canManage ? '，点击上方按钮添加' : ''}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredDecks.map(renderDeckCard)}
        </div>
      )}
    </div>
  )

  const renderBorrowRequestsTab = () => (
    <div className="space-y-4">
      {borrowRequests.length === 0 ? (
        <Card><CardContent className="py-16 text-center">
          <Clock className="w-16 h-16 mx-auto mb-4 text-muted-foreground" />
          <p className="text-lg font-medium">暂无借用申请</p>
        </CardContent></Card>
      ) : (
        borrowRequests.map(request => (
          <Card key={request._id}>
            <CardContent className="p-4 flex items-center justify-between gap-4">
              <div className="flex items-start gap-3 flex-1 min-w-0">
                {renderDeckThumb(request.deck as Deck, request.deckName)}
                <div className="space-y-1 min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-medium truncate">{request.deckName}</p>
                  {request.deck && (
                    <Badge variant="default" className={`text-xs ${isInventoryDeck(request.deck as Deck) ? 'bg-blue-600' : 'bg-purple-600'}`}>
                      {isInventoryDeck(request.deck as Deck) ? '卡组' : '构筑'}
                    </Badge>
                  )}
                  <Badge variant={
                    request.status === 'pending' ? 'secondary' :
                    request.status === 'approved' ? 'default' : 'outline'
                  } className="text-xs">
                    {request.status === 'pending' ? '待处理' :
                     request.status === 'approved' ? '已批准' : '已拒绝'}
                  </Badge>
                </div>
                {request.deck && (
                  <p className="text-xs text-muted-foreground">
                    {GAME_TYPES[(request.deck as Deck).game] || (request.deck as Deck).game}
                    {(request.deck as Deck).format && ` · ${FORMAT_TYPES[(request.deck as Deck).format] || (request.deck as Deck).format}`}
                  </p>
                )}
                <p className="text-sm text-muted-foreground">
                  申请人：{getUserName(request.requestedBy)} · {new Date(request.requestDate).toLocaleString()}
                </p>
                {request.note && <p className="text-sm text-muted-foreground">备注：{request.note}</p>}
                {request.returnDate && (
                  <p className="text-sm text-muted-foreground">
                    预计归还：{new Date(request.returnDate).toLocaleDateString()}
                  </p>
                )}
                </div>
              </div>
              {request.status === 'pending' && canManage && (
                <div className="flex gap-2 shrink-0">
                  <Button
                    size="sm"
                    onClick={async () => {
                      if (await confirm('确定批准这个借用申请吗？')) {
                        handleBorrowMutation.mutate({ requestId: request._id, action: 'approve' })
                      }
                    }}
                    disabled={handleBorrowMutation.isPending}
                  >
                    <Check className="w-4 h-4 mr-1" />批准
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      if (await confirm('确定拒绝这个借用申请吗？')) {
                        handleBorrowMutation.mutate({ requestId: request._id, action: 'reject' })
                      }
                    }}
                    disabled={handleBorrowMutation.isPending}
                  >
                    <X className="w-4 h-4 mr-1" />拒绝
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  )

  const renderBorrowRecordsTab = () => (
    <div className="space-y-4">
      {borrowRecords.length === 0 ? (
        <Card><CardContent className="py-16 text-center">
          <BookOpen className="w-16 h-16 mx-auto mb-4 text-muted-foreground" />
          <p className="text-lg font-medium">暂无借用记录</p>
        </CardContent></Card>
      ) : (
        borrowRecords.map(record => (
          <Card key={record._id}>
            <CardContent className="p-4 flex items-center justify-between gap-4">
              <div className="flex items-start gap-3 flex-1 min-w-0">
                {renderDeckThumb(record.deck as Deck, record.deckName)}
                <div className="space-y-1 min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-medium truncate">{record.deckName}</p>
                  {record.deck && (
                    <Badge variant="default" className={`text-xs ${isInventoryDeck(record.deck as Deck) ? 'bg-blue-600' : 'bg-purple-600'}`}>
                      {isInventoryDeck(record.deck as Deck) ? '卡组' : '构筑'}
                    </Badge>
                  )}
                  <Badge variant={record.status === 'borrowed' ? 'default' : 'outline'} className="text-xs">
                    {record.status === 'borrowed' ? '借用中' : '已归还'}
                  </Badge>
                </div>
                {record.deck && (
                  <p className="text-xs text-muted-foreground">
                    {GAME_TYPES[(record.deck as Deck).game] || (record.deck as Deck).game}
                    {(record.deck as Deck).format && ` · ${FORMAT_TYPES[(record.deck as Deck).format] || (record.deck as Deck).format}`}
                  </p>
                )}
                <p className="text-sm text-muted-foreground">
                  借用人：{getUserName(record.borrowedBy)} · {new Date(record.borrowedAt).toLocaleString()}
                </p>
                {record.returnDate && (
                  <p className="text-sm text-muted-foreground">
                    预计归还：{new Date(record.returnDate).toLocaleDateString()}
                  </p>
                )}
                {record.returnedAt && (
                  <p className="text-sm text-muted-foreground">
                    实际归还：{new Date(record.returnedAt).toLocaleString()}
                  </p>
                )}
                </div>
              </div>
              {record.status === 'borrowed' && (canManage || (
                (record.borrowedBy as any)?._id === userId ||
                record.borrowedBy?.toString() === userId
              )) && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    if (await confirm('确定要归还这个卡组吗？')) {
                      returnDeckMutation.mutate(record._id)
                    }
                  }}
                  disabled={returnDeckMutation.isPending}
                >
                  <Check className="w-4 h-4 mr-1" />归还
                </Button>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  )

  return (
    <div className="container mx-auto p-6 max-w-7xl">
      <div className="flex items-center gap-4 mb-6">
        <Button variant="ghost" size="icon" onClick={() => navigate('/shops')}>
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Store className="w-6 h-6" />
            {shop?.name || '店铺'} · 共享卡组
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            查看并借用店内共享的卡组构筑
          </p>
        </div>
        {shop && canManage && (
          <Button variant="outline" onClick={() => navigate(`/shops/${shopId}/management`)}>
            店铺管理
          </Button>
        )}
      </div>

      <div className="flex gap-2 mb-6">
        <Button
          variant={activeTab === 'decks' ? 'default' : 'ghost'}
          onClick={() => setActiveTab('decks')}
        >
          <BookOpen className="w-4 h-4 mr-2" />共享卡组
        </Button>
        {canManage && (
          <Button
            variant={activeTab === 'borrowRequests' ? 'default' : 'ghost'}
            onClick={() => setActiveTab('borrowRequests')}
          >
            <Clock className="w-4 h-4 mr-2" />借用申请
            {borrowRequests.filter(r => r.status === 'pending').length > 0 && (
              <Badge className="ml-2">{borrowRequests.filter(r => r.status === 'pending').length}</Badge>
            )}
          </Button>
        )}
        {canManage && (
          <Button
            variant={activeTab === 'borrowRecords' ? 'default' : 'ghost'}
            onClick={() => setActiveTab('borrowRecords')}
          >
            <Layers className="w-4 h-4 mr-2" />借用记录
          </Button>
        )}
      </div>

      {activeTab === 'decks' && renderDecksTab()}
      {activeTab === 'borrowRequests' && renderBorrowRequestsTab()}
      {activeTab === 'borrowRecords' && renderBorrowRecordsTab()}

      {/* 添加共享卡组弹窗 */}
      <Dialog open={addDialogOpen} onOpenChange={setAddDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>添加卡组到店铺共享</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2 max-h-80 overflow-y-auto">
            {availableMyDecks.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">
                您还没有可共享的卡组，或卡组已在共享列表中
              </p>
            ) : (
              availableMyDecks.map(deck => (
                <button
                  key={deck._id}
                  onClick={() => setSelectedDeckId(deck._id)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors ${
                    selectedDeckId === deck._id
                      ? 'border-primary bg-primary/10'
                      : 'hover:bg-muted'
                  }`}
                >
                  <p className="font-medium">{deck.name}</p>
                  <p className="text-xs text-muted-foreground">{GAME_TYPES[deck.game] || deck.game}</p>
                </button>
              ))
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddDialogOpen(false)}>取消</Button>
            <Button
              onClick={() => selectedDeckId && addDeckMutation.mutate(selectedDeckId)}
              disabled={!selectedDeckId || addDeckMutation.isPending}
            >
              {addDeckMutation.isPending ? '添加中...' : '确认添加'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 借用申请弹窗 */}
      <Dialog open={showBorrowDialog} onOpenChange={setShowBorrowDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>申请借用：{selectedBorrowDeck?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <label className="text-sm font-medium">预计归还日期（可选）</label>
              <Input
                type="date"
                value={borrowReturnDate}
                onChange={e => setBorrowReturnDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">备注（可选）</label>
              <Textarea
                placeholder="向店主说明借用用途..."
                value={borrowNote}
                onChange={e => setBorrowNote(e.target.value)}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowBorrowDialog(false)}>取消</Button>
            <Button
              onClick={() => selectedBorrowDeck && createBorrowMutation.mutate({
                deckId: selectedBorrowDeck._id,
                note: borrowNote,
                returnDate: borrowReturnDate || undefined
              })}
              disabled={createBorrowMutation.isPending}
            >
              {createBorrowMutation.isPending ? '提交中...' : '提交申请'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 查看共享卡组卡表（只读） */}
      <Dialog open={!!selectedViewDeck} onOpenChange={(open) => { if (!open) setSelectedViewDeck(null) }}>
        <DialogContent className="sm:max-w-[680px] max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{selectedViewDeck?.name || '卡组卡表'}</DialogTitle>
          </DialogHeader>
          {selectedViewDeck && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline">{GAME_TYPES[selectedViewDeck.game] || selectedViewDeck.game}</Badge>
                {selectedViewDeck.format && <Badge variant="outline">{FORMAT_TYPES[selectedViewDeck.format] || selectedViewDeck.format}</Badge>}
                <span>共 {countDeckCards(selectedViewDeck)} 张</span>
                {selectedViewDeck.addedBy && <span>共享者：{getUserName(selectedViewDeck.addedBy)}</span>}
              </div>
              <DeckCardTable deck={selectedViewDeck} />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedViewDeck(null)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
