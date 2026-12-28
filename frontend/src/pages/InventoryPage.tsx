import { useState, useMemo, useEffect } from 'react'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'
import { AsyncState, PaginationInfo } from '@/components/common/AsyncState'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Search, Grid3X3, List, Edit, SlidersHorizontal, Eye, EyeOff, Trash2, AlertTriangle, Store, ScanLine, Camera } from 'lucide-react'
import { inventoryService, InventoryItem } from '@/services/inventory'
import { deckService, tradeService } from '@/services/api'
import { formatCurrency } from '@/lib/utils'
import { canUseInventoryRecognition, canViewGameType, isAdminRole } from '@/config/features'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'
import { InventoryFilterDialog } from '@/components/inventory/InventoryFilterDialog'
import { UserInventoryEditDialog } from '@/components/inventory/UserInventoryEditDialog'
import { InventoryViewRequestDialog } from '@/components/inventory/InventoryViewRequestDialog'
import { QuickListDialog } from '@/components/inventory/QuickListDialog'
import { CardRecognitionDialog } from '@/components/recognition/CardRecognitionDialog'
import { CameraRecognitionDialog } from '@/components/recognition/CameraRecognitionDialog'
import { type RecognizedCandidate } from '@/services/recognition'
import { hasMightToken, isRiftbound, renderCardDescription } from '@/components/inventory/CardDescription'
import {
  GAME_TYPES,
  ITEM_TYPE_MAP,
  RARITY_MAP,
  GAME_TYPE_MAP,
  COLOR_IDENTITY_MAP,
  getGameTypes,
  getRarityDisplay,
  getRarityLabel,
  getItemTypeDisplay,
  getBackgroundGradient,
} from '@/lib/inventory-display'

interface FilterState {
  gameType: string;
  rarity: string[];
  itemType: string[];
  priceMin: string;
  priceMax: string;
  version: string;
  cardProperty: string[];
  colorIdentity: string[];
  profession: string[];
  setName: string;
  rarityCode: string[];
  manaCost: string[];
}

// 展示映射与格式化统一来自 @/lib/inventory-display，与战队库存/捐赠对话框共用一套。
// 卡册页沿用 getRarityDisplayForItem 名称，行为与共享 getRarityDisplay 一致。
const getRarityDisplayForItem = (item: InventoryItem) => getRarityDisplay(item)

export function InventoryPage() {
  const { user } = useAuth()
  const canUseRecognition = canUseInventoryRecognition(user?.role)
  const isAdmin = isAdminRole(user?.role)
  // 「物料」为管理员专属品类，仅管理员看到入口
  const visibleGameTypes = GAME_TYPES.filter(game => canViewGameType(game.id, user?.role))
  const [searchParams] = useSearchParams()
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')
  const [searchTerm, setSearchTerm] = useState('')
  const [showZeroQuantity, setShowZeroQuantity] = useState(true)
  const [userEditOpen, setUserEditOpen] = useState(false)
  const [viewRequestOpen, setViewRequestOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null)
  const [selectedGame, setSelectedGame] = useState<string>('')
  const [filters, setFilters] = useState<FilterState>({
    gameType: '',
    rarity: [],
    rarityCode: [],
    itemType: [],
    priceMin: '',
    priceMax: '',
    version: '',
    cardProperty: [],
    colorIdentity: [],
    profession: [],
    setName: '',
    manaCost: [],
  })
  const [page, setPage] = useState(1)
  const [sortBy, setSortBy] = useState<'userQuantity' | 'userValue' | 'runeCardInfo.cardNumber' | 'createdAt'>('createdAt')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)
  const [quickListItem, setQuickListItem] = useState<InventoryItem | null>(null)
  const [quickListOpen, setQuickListOpen] = useState(false)
  const queryClient = useQueryClient()
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [pendingUpdates, setPendingUpdates] = useState<Record<string, number>>({})
  const [pendingItemIds, setPendingItemIds] = useState<Set<string>>(new Set())
  const [detailItem, setDetailItem] = useState<InventoryItem | null>(null)
  // 图片识别：以图搜卡 / 拍照入库 / 摄像头快速识别入库
  const [cameraRecognitionOpen, setCameraRecognitionOpen] = useState(false)
  const [recognitionMode, setRecognitionMode] = useState<'search' | 'add' | null>(null)
  const [addCandidate, setAddCandidate] = useState<RecognizedCandidate | null>(null)
  const [addQuantity, setAddQuantity] = useState('1')
  const [addCurrentQuantity, setAddCurrentQuantity] = useState(0)
  const [adding, setAdding] = useState(false)

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm)
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchTerm])

  // 普通玩家即使从 URL 参数带入物料品类，也回退到「全部游戏」
  useEffect(() => {
    if (!isAdmin && selectedGame === 'material') setSelectedGame('')
    if (!isAdmin) setClearConfirmOpen(false)
    if (!canUseRecognition) setCameraRecognitionOpen(false)
  }, [isAdmin, canUseRecognition, selectedGame])

  // 筛选条件变化时回到第一页，避免末页收紧筛选后显示空列表
  useEffect(() => {
    setPage(1)
  }, [selectedGame, showZeroQuantity, filters])

  // 当选择全部游戏时，重置所有筛选条件
  useEffect(() => {
    if (!selectedGame) {
      setFilters({
        gameType: '',
        rarity: [],
        rarityCode: [],
        itemType: [],
        priceMin: '',
        priceMax: '',
        version: '',
        cardProperty: [],
        colorIdentity: [],
        profession: [],
        setName: '',
        manaCost: [],
      })
    }
  }, [selectedGame])

  // 监听 URL 参数，自动打开库存查看申请对话框
  useEffect(() => {
    const showViewRequests = searchParams.get('showViewRequests')
    if (showViewRequests === 'true') {
      setViewRequestOpen(true)
    }
  }, [searchParams])

  // Stable query key using JSON.stringify for arrays
  const queryKey = useMemo(() => [
    'inventory',
    debouncedSearch,
    page,
    selectedGame,
    JSON.stringify(filters.rarity),
    JSON.stringify(filters.rarityCode),
    filters.gameType,
    filters.setName,
    JSON.stringify(filters.itemType),
    filters.priceMin,
    filters.priceMax,
    filters.version,
    JSON.stringify(filters.cardProperty),
    JSON.stringify(filters.colorIdentity),
    JSON.stringify(filters.profession),
    JSON.stringify(filters.manaCost),
    showZeroQuantity,
    sortBy,
    sortOrder,
  ], [debouncedSearch, page, selectedGame, filters, showZeroQuantity, sortBy, sortOrder])

  // Fetch inventory items with pagination and filters
  const { data: inventoryData, isLoading, isError, error, refetch } = useQuery({
    queryKey,
    queryFn: () => inventoryService.getAll({ 
      search: debouncedSearch,
      page,
      limit: 50,
      gameType: filters.gameType || selectedGame || undefined,
      rarity: filters.rarity.length > 0 ? filters.rarity.join(',') : undefined,
      rarityCode: filters.rarityCode.length > 0 ? filters.rarityCode.join(',') : undefined,
      setName: filters.setName || undefined,
      itemType: filters.itemType.length > 0 ? filters.itemType.join(',') : undefined,
      priceMin: filters.priceMin || undefined,
      priceMax: filters.priceMax || undefined,
      version: filters.version || undefined,
      cardProperty: filters.cardProperty.length > 0 ? filters.cardProperty.join(',') : undefined,
      colorIdentity: filters.colorIdentity.length > 0 ? filters.colorIdentity.join(',') : undefined,
      profession: filters.profession.length > 0 ? filters.profession.join(',') : undefined,
      manaCost: filters.manaCost.length > 0 ? filters.manaCost.join(',') : undefined,
      showZeroQuantity: showZeroQuantity ? 'true' : 'false',
      sort: sortBy,
      order: sortOrder,
    }),
  })

  // Fetch stats
  const { data: statsData } = useQuery({
    queryKey: ['inventoryStats'],
    queryFn: () => inventoryService.getStats(),
  })

  // 当前被库存构筑卡组占用的卡牌数量
  const { data: deckUsageData } = useQuery({
    queryKey: ['deckUsage'],
    queryFn: () => deckService.getUsage(),
  })

  // 当前被星网订单（出售/交换挂单）占用的卡牌数量
  const { data: tradeUsageData } = useQuery({
    queryKey: ['tradeUsage'],
    queryFn: () => tradeService.getUsage(),
  })

  // 清空用户库存 mutation
  const clearUserInventoryMutation = useMutation({
    mutationFn: () => inventoryService.clearAll(),
    onSuccess: (data) => {
      toast.success(data?.message || '电子卡册已清空')
      queryClient.invalidateQueries({ queryKey: ['inventory'], exact: false })
      queryClient.invalidateQueries({ queryKey: ['inventoryStats'] })
      queryClient.invalidateQueries({ queryKey: ['deckUsage'] })
      queryClient.invalidateQueries({ queryKey: ['tradeUsage'] })
      setClearConfirmOpen(false)
    },
    onError: (error) => {
      const message = (error as any)?.response?.data?.message || '清空失败，请重试'
      toast.error(message)
    },
  })

  const updateQuantityMutation = useMutation({
    mutationFn: ({ itemId, quantity }: { itemId: string; quantity: number }) => {
      return inventoryService.updateUserInventory(itemId, { quantity })
    },
    onMutate: async ({ itemId, quantity }) => {
      await queryClient.cancelQueries({ queryKey: ['inventory'] })
      const previousData = queryClient.getQueryData(queryKey)
      queryClient.setQueryData(queryKey, (old: any) => {
        if (!old) return old
        return {
          ...old,
          data: old.data.map((item: InventoryItem) => 
            (item._id?.toString() || String(item.id)) === itemId 
              ? { ...item, userQuantity: quantity }
              : item
          )
        }
      })
      return { previousData }
    },
    onSuccess: () => {
      // 相同 id 的 toast 会替换上一条，避免连续加减数量时刷屏
      toast.success('数量已更新', { id: 'inventory-quantity' })
    },
    onError: (error: any, _variables, context) => {
      if (context?.previousData) {
        queryClient.setQueryData(queryKey, context.previousData)
      }
      const message = error?.response?.data?.message || '更新失败，请重试'
      toast.error(message, { id: 'inventory-quantity' })
    },
    onSettled: (_data, _error, variables) => {
      setPendingItemIds(prev => {
        const next = new Set(prev)
        next.delete(variables.itemId)
        return next
      })
      // 清除乐观值，让后续读取回落到后端 refetch 的最新数量，避免陈旧快照永久遮蔽
      setPendingUpdates(prev => {
        const next = { ...prev }
        delete next[variables.itemId]
        return next
      })
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['inventory'] })
        queryClient.invalidateQueries({ queryKey: ['inventoryStats'] })
        queryClient.invalidateQueries({ queryKey: ['deckUsage'] })
        queryClient.invalidateQueries({ queryKey: ['tradeUsage'] })
      }, 1000)
    },
  })

  const isQuantityPending = (item: InventoryItem) =>
    pendingItemIds.has(item._id?.toString() || String(item.id))

  const handleQuantityChange = (item: InventoryItem, delta: number) => {
    const itemId = item._id?.toString() || String(item.id)
    // 同一物品更新中时忽略后续点击，避免重复提交
    if (pendingItemIds.has(itemId)) return
    const currentQuantity = (pendingUpdates[itemId] ?? item.userQuantity ?? item.quantity ?? 0)
    const newQuantity = Math.max(0, currentQuantity + delta)
    setPendingItemIds(prev => new Set(prev).add(itemId))
    setPendingUpdates(prev => ({ ...prev, [itemId]: newQuantity }))
    updateQuantityMutation.mutate({ itemId, quantity: newQuantity })
  }

  // ===== 图片识别：以图搜卡 / 拍照入库（暂仅管理员可用） =====
  const openRecognition = (mode: 'search' | 'add') => {
    if (!canUseRecognition) {
      toast.error('以图搜卡/拍照入库暂未开放')
      return
    }
    setRecognitionMode(mode)
  }

  const handleRecognitionConfirm = (picked: RecognizedCandidate[]) => {
    if (!canUseRecognition) {
      toast.error('以图搜卡/拍照入库暂未开放')
      setRecognitionMode(null)
      return
    }
    const first = picked[0]
    if (!first) return
    if (recognitionMode === 'search') {
      // 以图搜卡：把识别到的卡名填入搜索框并切到对应 IP，定位到该卡
      setSearchTerm(first.itemName)
      setSelectedGame(first.gameType?.[0] || '')
      setPage(1)
      toast.success(`已定位到：${first.itemName}`)
    } else if (recognitionMode === 'add') {
      // 拍照入库：读取当前库存仅用于展示，输入框填写的是本次新增数量
      if (!first.inventoryId) {
        toast.error('该卡无法直接入库，请手动搜索添加')
        return
      }
      const existing = (inventoryData?.data || []).find(
        (it: InventoryItem) => (it._id?.toString() || String(it.id)) === first.inventoryId
      )
      const current = existing
        ? (pendingUpdates[first.inventoryId] ?? existing.userQuantity ?? existing.quantity ?? 0)
        : 0
      setAddCandidate(first)
      setAddCurrentQuantity(current)
      setAddQuantity('1')
    }
  }

  const handleAddFromRecognition = async () => {
    if (!addCandidate?.inventoryId) return
    const qty = Number(addQuantity)
    if (!Number.isInteger(qty) || qty <= 0) { toast.error('新增数量必须为正整数'); return }
    setAdding(true)
    try {
      const result = await inventoryService.incrementUserInventory(addCandidate.inventoryId, qty)
      const total = result?.data?.quantity ?? addCurrentQuantity + qty
      toast.success(`「${addCandidate.itemName}」新增 ${qty} 张，当前库存 ${total} 张`)
      queryClient.invalidateQueries({ queryKey: ['inventory'] })
      queryClient.invalidateQueries({ queryKey: ['inventoryStats'] })
      setAddCandidate(null)
    } catch (err: any) {
      toast.error(err?.response?.data?.message || '入库失败')
    } finally {
      setAdding(false)
    }
  }

  // 卡册中实际剩余数量：卡组构筑与星网挂单在创建时已从此数量中扣减
  const getRemainingQuantity = (item: InventoryItem) => {
    const itemId = item._id?.toString() || String(item.id)
    return pendingUpdates[itemId] ?? item.userQuantity ?? item.quantity ?? 0
  }

  const deckUsage = deckUsageData?.data?.usage || {}
  const tradeUsage = tradeUsageData?.data?.usage || {}
  const deckUsedTotal = deckUsageData?.data?.totalUsed || 0
  const tradeUsedTotal = tradeUsageData?.data?.totalUsed || 0
  const totalUsed = deckUsedTotal + tradeUsedTotal
  const getItemId = (item: InventoryItem) => item._id?.toString() || String(item.id)
  const getUsedQuantity = (item: InventoryItem) => (deckUsage[getItemId(item)] || 0) + (tradeUsage[getItemId(item)] || 0)
  const getDisplayQuantity = (item: InventoryItem) => getRemainingQuantity(item) + getUsedQuantity(item)
  const getAvailableQuantity = (item: InventoryItem) => Math.max(0, getRemainingQuantity(item))

  // 打开快速上架弹窗
  const openQuickList = (item: InventoryItem) => {
    setQuickListItem(item)
    setQuickListOpen(true)
  }

  // 防御性过滤隐藏 IP 与管理员专属品类（后端列表接口已默认过滤）
  const items: InventoryItem[] = (inventoryData?.data || []).filter((item: InventoryItem) =>
    Array.isArray(item.gameType)
      ? item.gameType.some(g => canViewGameType(g, user?.role))
      : canViewGameType(item.gameType, user?.role)
  )
  const stats = statsData?.data

  // Memoized sort - 只保留排序逻辑，筛选全部在后端完成
  const filteredItems = useMemo(() => {
    return items
  }, [items])

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold">电子卡册</h1>
          <p className="text-muted-foreground mt-1">管理你的个人卡牌收藏</p>
        </div>
        {isAdmin && (
          <Button
            variant="destructive"
            onClick={() => setClearConfirmOpen(true)}
          >
            <Trash2 className="w-4 h-4 mr-2" />
            清空我的库存
          </Button>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-7">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">种类总数</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{isLoading ? '...' : stats?.itemTypes || 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">总库存</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{isLoading ? '...' : (stats?.totalQuantity || 0) + totalUsed}</div>
          </CardContent>
        </Card>
        <Card className="border-amber-500/30 hover:border-amber-400">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-amber-600">使用中（卡组 / 挂单）</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totalUsed}</div>
            <div className="text-xs text-muted-foreground mt-1">卡组 {deckUsedTotal} · 挂单 {tradeUsedTotal}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">总价值</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{isLoading ? '...' : formatCurrency(stats?.totalValue || 0)}</div>
          </CardContent>
        </Card>
        <Card className="border-red-500/30 hover:border-red-400">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-red-600">符文战场</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{isLoading ? '...' : stats?.runeCount || 0}</div>
          </CardContent>
        </Card>
        <Card className="border-purple-500/30 hover:border-purple-400">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-purple-600">影之诗进化对决</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{isLoading ? '...' : stats?.shadowverseEvolveCount || 0}</div>
          </CardContent>
        </Card>
        <Card className="border-blue-500/30 hover:border-blue-400">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-blue-600">库存查看申请</CardTitle>
          </CardHeader>
          <CardContent>
            <Button
              variant="default"
              size="sm"
              onClick={() => setViewRequestOpen(true)}
              className="bg-blue-600 hover:bg-blue-700"
            >
              <Eye className="w-4 h-4 mr-1" />
              管理申请
            </Button>
          </CardContent>
        </Card>
        
      </div>

      {/* Game Type Filter */}
      <div className="flex gap-2 flex-wrap">
        <Button
          variant={selectedGame === '' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setSelectedGame('')}
        >
          全部游戏
        </Button>
        {visibleGameTypes.map((game) => (
          <Button
            key={game.id}
            variant={selectedGame === game.id ? 'default' : 'outline'}
            size="sm"
            className={`${selectedGame === game.id ? 'bg-purple-600 hover:bg-purple-700' : ''}`}
            onClick={() => setSelectedGame(selectedGame === game.id ? '' : game.id)}
          >
            {game.name}
          </Button>
        ))}
        <div className="flex-1" />
        {canUseRecognition && (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => openRecognition('search')}
              className="border-emerald-500/50 text-emerald-600 hover:bg-emerald-50"
            >
              <ScanLine className="w-4 h-4 mr-1" />
              以图搜卡
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => openRecognition('add')}
              className="border-purple-500/50 text-purple-600 hover:bg-purple-50"
            >
              <ScanLine className="w-4 h-4 mr-1" />
              拍照入库
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCameraRecognitionOpen(true)}
              className="border-sky-500/50 text-sky-600 hover:bg-sky-50"
            >
              <Camera className="w-4 h-4 mr-1" />
              摄像头入库
            </Button>
          </>
        )}
        <Button
          variant={showZeroQuantity ? 'default' : 'outline'}
          size="sm"
          onClick={() => setShowZeroQuantity(!showZeroQuantity)}
          className={showZeroQuantity ? 'bg-green-600 hover:bg-green-700' : ''}
        >
          {showZeroQuantity ? <Eye className="w-4 h-4 mr-1" /> : <EyeOff className="w-4 h-4 mr-1" />}
          {showZeroQuantity ? '显示全部' : '仅显示有库存'}
        </Button>
      </div>

      {/* Filters and search */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center gap-4 flex-wrap">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input 
                placeholder="搜索名称 / 编号 / 描述..." 
                title="支持描述关键词，例如：描述:疾驰、费用>=3"
                className="pl-10" 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <InventoryFilterDialog 
              onFilter={setFilters} 
              currentFilters={filters}
              selectedGame={selectedGame}
              isAdmin={isAdmin}
            />
            <div className="flex items-center gap-2">
              <Select
                value={sortBy}
                onValueChange={(value) => {
                  setSortBy(value as typeof sortBy);
                  setPage(1);
                }}
              >
                <SelectTrigger className="w-32">
                  <SelectValue placeholder="排序" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="createdAt">创建时间</SelectItem>
                  <SelectItem value="userQuantity">拥有数量</SelectItem>
                  <SelectItem value="userValue">价格</SelectItem>
                  <SelectItem value="runeCardInfo.cardNumber">编号</SelectItem>
                </SelectContent>
              </Select>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
                  setPage(1);
                }}
              >
                {sortOrder === 'asc' ? '↑' : '↓'}
              </Button>
            </div>
            <div className="flex items-center border rounded-md">
              <Button
                variant={viewMode === 'grid' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setViewMode('grid')}
                className="rounded-r-none"
              >
                <Grid3X3 className="w-4 h-4" />
              </Button>
              <Button
                variant={viewMode === 'list' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setViewMode('list')}
                className="rounded-l-none"
              >
                <List className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* Active filters */}
          {(filters.rarity.length > 0 || filters.rarityCode.length > 0 || filters.setName || filters.itemType.length > 0 || filters.profession.length > 0 || filters.manaCost.length > 0 || filters.priceMin || filters.priceMax) && (
            <div className="flex flex-wrap gap-2 mt-4 pt-4 border-t">
              <Badge variant="outline" className="flex items-center gap-1">
                <SlidersHorizontal className="w-3 h-3" />
                筛选条件
              </Badge>
              {filters.rarity.map(r => (
                <Badge key={r} variant="secondary">稀有度: {getRarityLabel(r)}</Badge>
              ))}
              {filters.rarityCode.map(r => (
                <Badge key={r} variant="secondary">稀有度: {r}</Badge>
              ))}
              {filters.setName && (
                <Badge key="setName" variant="secondary">卡盒: {filters.setName}</Badge>
              )}
              {!selectedGame && filters.gameType && (
                <Badge key="gameType" variant="secondary">IP: {GAME_TYPES.find(g => g.id === filters.gameType)?.name || filters.gameType}</Badge>
              )}
              {filters.itemType.map(t => (
                <Badge key={t} variant="secondary">类型: {getItemTypeDisplay(t)}</Badge>
              ))}
              {filters.profession.map(p => (
                <Badge key={p} variant="secondary">职业/联动: {p}</Badge>
              ))}
              {filters.manaCost.map(c => (
                <Badge key={c} variant="secondary">费用: {c === 'unspecified' ? '未标注' : `${c} 费`}</Badge>
              ))}
              {filters.priceMin && (
                <Badge key="priceMin" variant="secondary">最低: ¥{filters.priceMin}</Badge>
              )}
              {filters.priceMax && (
                <Badge key="priceMax" variant="secondary">最高: ¥{filters.priceMax}</Badge>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Items grid/list */}
      <AsyncState
        loading={isLoading}
        error={isError ? error : undefined}
        retry={() => refetch()}
        empty={filteredItems.length === 0}
        emptyLabel='暂无物品，点击"添加卡牌"开始'
        loadingLabel="正在加载卡册..."
        skeletonRows={6}
      >
        {viewMode === 'grid' ? (
        <div
          className="grid gap-4"
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}
        >
          {filteredItems.map((item: InventoryItem) => {
            const gameTypes = getGameTypes(item.gameType)
            const displayGameTypes = gameTypes.map(type => GAME_TYPE_MAP[type]).filter(Boolean)
            
            return (
            <Card key={item.id} className="overflow-hidden card-hover group">
              <div className={`aspect-[3/4] bg-gradient-to-br ${getBackgroundGradient(item.gameType)} relative overflow-hidden`}>
                {item.images && item.images.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setDetailItem(item)}
                    className="block w-full h-full cursor-pointer"
                    title="查看卡牌详情"
                  >
                    <ProxiedCardImage
                      src={item.images[0]}
                      alt={item.itemName}
                      className="object-contain"
                    />
                  </button>
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-6xl opacity-20">🎴</span>
                  </div>
                )}
                {item.rarity && (
                  <div className="absolute top-2 right-2">
                    <Badge variant={item.rarity === 'UR' ? 'default' : item.rarity === 'SR' ? 'secondary' : 'outline'}>
                      {getRarityDisplayForItem(item)}
                    </Badge>
                  </div>
                )}
                {displayGameTypes.length > 0 && (
                  <div className="absolute bottom-2 left-2 flex gap-1 flex-wrap">
                    {displayGameTypes.map((game, idx) => (
                      <Badge key={idx} className={`${game.color} text-white text-xs`}>
                        {game.name}
                      </Badge>
                    ))}
                  </div>
                )}
                {/* 从战队借入的数量标注 */}
                {(item.userBorrowedQuantity ?? 0) > 0 && (
                  <div className="absolute bottom-2 right-2">
                    <Badge className="bg-blue-600 text-white text-xs shadow">
                      借用 ×{item.userBorrowedQuantity}
                    </Badge>
                  </div>
                )}
              </div>
              <CardContent className="p-4">
                <h3 className="font-semibold truncate">{item.itemName || item.name}</h3>
                {gameTypes.includes('rune') && item.runeCardInfo?.cardNumber && (
                  <div className="text-xs text-muted-foreground mt-1">编号: {item.runeCardInfo.cardNumber}</div>
                )}
                {gameTypes.includes('rune') && item.cardProperty && item.cardProperty !== '无' && (
                  <div className="text-xs text-muted-foreground mt-1">属性: {item.cardProperty}</div>
                )}
                {item.colorIdentity && item.colorIdentity.length > 0 && (
                  <div className="flex gap-1 flex-wrap mt-1">
                    {item.colorIdentity.map((colorId, idx) => {
                      const colorInfo = COLOR_IDENTITY_MAP[colorId]
                      return colorInfo ? (
                        <Badge key={idx} className={`${colorInfo.color} text-white text-xs`}>
                          {colorInfo.name}
                        </Badge>
                      ) : null
                    })}
                  </div>
                )}
                {item.profession && (
                  <div className="mt-1">
                    <Badge variant="secondary" className="text-xs">{item.profession}</Badge>
                  </div>
                )}
                <div className="flex items-center justify-between mt-2 text-sm text-muted-foreground">
                  <span>{getItemTypeDisplay(item.itemType)}</span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="w-6 h-6 -ml-2"
                      onClick={() => handleQuantityChange(item, -1)}
                      disabled={isQuantityPending(item)}
                      title={isQuantityPending(item) ? '处理中…' : '减少数量'}
                    >
                      <span className="text-lg leading-none">-</span>
                    </Button>
                    <span className="min-w-16 text-center text-xs">
                      {isQuantityPending(item) ? '处理中…' : `x${getDisplayQuantity(item)}`}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="w-6 h-6 -mr-2"
                      onClick={() => handleQuantityChange(item, 1)}
                      disabled={isQuantityPending(item)}
                      title={isQuantityPending(item) ? '处理中…' : '增加数量'}
                    >
                      <span className="text-lg leading-none">+</span>
                    </Button>
                  </div>
                </div>
                <div className="mt-1 text-right text-[10px] text-amber-600">
                  使用中 {getUsedQuantity(item)} · 可用 {getAvailableQuantity(item)}
                  {(item.userBorrowedQuantity ?? 0) > 0 && (
                    <span className="ml-1 text-blue-600">（其中借用 {item.userBorrowedQuantity}）</span>
                  )}
                </div>
                <div className="flex items-center justify-end mt-3">
                  <span className="font-bold text-primary">{formatCurrency(item.userValue ?? item.value)}</span>
                </div>
                <div className="flex gap-2 mt-3">
                  <Button
                    variant="default"
                    size="sm"
                    className="flex-1"
                    onClick={() => openQuickList(item)}
                    disabled={getAvailableQuantity(item) < 1}
                    title={getAvailableQuantity(item) < 1 ? '无可用数量' : '快速上架到星网交易市场'}
                  >
                    <Store className="w-3 h-3 mr-1" />
                    上架
                  </Button>
                  <Button variant="outline" size="sm" className="flex-1" onClick={() => { setEditingItem(item); setUserEditOpen(true) }}>
                    <Edit className="w-3 h-3 mr-1" />
                    编辑
                  </Button>
                </div>
              </CardContent>
            </Card>
          )})}
        </div>
      ) : (
        <Card>
          <CardContent className="p-0">
            <table className="w-full">
              <thead className="bg-muted/50">
                <tr>
                  <th className="text-left p-4 font-medium">物品名称</th>
                  <th className="text-center p-4 font-medium">编号</th>
                  <th className="text-center p-4 font-medium">稀有度</th>
                  <th className="text-center p-4 font-medium">属性</th>
                  <th className="text-center p-4 font-medium">职业 / 色组</th>
                  <th className="text-center p-4 font-medium">总库存 / 使用中</th>
                  <th className="text-center p-4 font-medium">购入价</th>
                  <th className="text-right p-4 font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item: InventoryItem) => {
                  const gameTypes = getGameTypes(item.gameType);
                  const displayGameTypes = gameTypes.map(type => GAME_TYPE_MAP[type]).filter(Boolean);
                  return (
                  <tr key={item.id} className="border-t hover:bg-muted/30 transition-colors">
                    <td className="p-4">
                      <div className="flex flex-col gap-1">
                        <span className="font-medium">{item.itemName || item.name}</span>
                        {displayGameTypes.length > 0 && (
                          <div className="flex gap-1 flex-wrap">
                            {displayGameTypes.map((game, idx) => (
                              <span key={idx} className="text-xs text-muted-foreground">{game.name}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="p-4 text-center text-muted-foreground">{gameTypes.includes('rune') ? item.runeCardInfo?.cardNumber || '-' : '-'}</td>
                    <td className="p-4 text-center">{item.rarity ? <Badge variant="outline">{getRarityDisplayForItem(item)}</Badge> : '-'}</td>
                    <td className="p-4 text-center text-muted-foreground">{gameTypes.includes('rune') ? (item.cardProperty && item.cardProperty !== '无' ? item.cardProperty : '-') : '-'}</td>
                    <td className="p-4 text-center">
                      {item.profession ? (
                        <Badge variant="secondary" className="text-xs">{item.profession}</Badge>
                      ) : item.colorIdentity && item.colorIdentity.length > 0 ? (
                        <div className="flex gap-1 justify-center flex-wrap">
                          {item.colorIdentity.map((colorId, idx) => {
                            const colorInfo = COLOR_IDENTITY_MAP[colorId]
                            return colorInfo ? (
                              <Badge key={idx} className={`${colorInfo.color} text-white text-xs`}>
                                {colorInfo.name}
                              </Badge>
                            ) : null
                          })}
                        </div>
                      ) : '-'}
                    </td>
                    <td className="p-4 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="w-6 h-6"
                          onClick={() => handleQuantityChange(item, -1)}
                          disabled={isQuantityPending(item)}
                          title={isQuantityPending(item) ? '处理中…' : '减少数量'}
                        >
                          <span className="text-sm leading-none">-</span>
                        </Button>
                        <span className="min-w-16 text-center text-xs">
                          {isQuantityPending(item) ? '处理中…' : getDisplayQuantity(item)}
                        </span>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="w-6 h-6"
                          onClick={() => handleQuantityChange(item, 1)}
                          disabled={isQuantityPending(item)}
                          title={isQuantityPending(item) ? '处理中…' : '增加数量'}
                        >
                          <span className="text-sm leading-none">+</span>
                        </Button>
                      </div>
                      <div className="mt-1 text-[10px] text-amber-600 whitespace-nowrap">
                        用 {getUsedQuantity(item)} / 余 {getAvailableQuantity(item)}
                      </div>
                    </td>
                    <td className="p-4 text-center font-medium">{formatCurrency(item.userValue ?? item.value)}</td>
                    <td className="p-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openQuickList(item)}
                          disabled={getAvailableQuantity(item) < 1}
                          title={getAvailableQuantity(item) < 1 ? '无可用数量' : '快速上架到星网交易市场'}
                        >
                          <Store className="w-4 h-4" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => { setEditingItem(item); setUserEditOpen(true) }}>
                          <Edit className="w-4 h-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                  )
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
        )}
      </AsyncState>

      {/* Pagination */}
      {inventoryData && (
        <div className="flex items-center justify-center gap-2 mt-6">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage(p => Math.max(1, p - 1))}
          >
            上一页
          </Button>
          <PaginationInfo
            page={page}
            pages={inventoryData.pages}
            total={inventoryData.total}
            unit="条"
          />
          <Button
            variant="outline"
            size="sm"
            disabled={page >= (inventoryData.pages || 1)}
            onClick={() => setPage(p => p + 1)}
          >
            下一页
          </Button>
        </div>
      )}

      {/* 卡牌详情 */}
      {detailItem && (
        <Dialog open onOpenChange={(open) => { if (!open) setDetailItem(null) }}>
          <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 flex-wrap">
                {detailItem.itemName || detailItem.name || '未命名卡牌'}
                {detailItem.runeCardInfo?.cardNumber && (
                  <Badge variant="outline">{detailItem.runeCardInfo.cardNumber}</Badge>
                )}
              </DialogTitle>
              <DialogDescription>点击卡图查看完整效果与卡牌信息</DialogDescription>
            </DialogHeader>

            <div className="grid gap-6 md:grid-cols-[260px_1fr]">
              <div className="flex items-start justify-center rounded-lg bg-muted/40 p-3">
                {detailItem.images?.[0] ? (
                  <div className="max-h-[60vh] w-full">
                    <ProxiedCardImage
                      src={detailItem.images[0]}
                      alt={detailItem.itemName}
                      className="object-contain"
                    />
                  </div>
                ) : (
                  <div className="flex h-80 w-full items-center justify-center text-6xl opacity-20">🎴</div>
                )}
              </div>

              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary">{getRarityDisplayForItem(detailItem)}</Badge>
                  <Badge variant="outline">{getItemTypeDisplay(detailItem.itemType)}</Badge>
                  {detailItem.cardProperty && <Badge>{detailItem.cardProperty}</Badge>}
                  {detailItem.profession && <Badge>{detailItem.profession}</Badge>}
                  <Badge variant="outline">费用 {detailItem.manaCost ?? 0}</Badge>
                  {(detailItem.userBorrowedQuantity ?? 0) > 0 && (
                    <Badge className="bg-blue-600 text-white">战队借用 ×{detailItem.userBorrowedQuantity}</Badge>
                  )}
                  {detailItem.colorIdentity?.map(color => (
                    <Badge key={color} className={COLOR_IDENTITY_MAP[color]?.color || ''}>
                      {COLOR_IDENTITY_MAP[color]?.name || color}
                    </Badge>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
                  <div><span className="text-muted-foreground">编号：</span>{detailItem.itemNo || '-'}</div>
                  <div><span className="text-muted-foreground">所属 IP：</span>{getGameTypes(detailItem.gameType).map(t => GAME_TYPE_MAP[t]?.name || t).join('、') || '-'}</div>
                  <div><span className="text-muted-foreground">系列：</span>{detailItem.setName || '-'}</div>
                  {(isRiftbound(detailItem.gameType) || detailItem.version) && (
                    <div><span className="text-muted-foreground">版本：</span>{detailItem.version || detailItem.runeCardInfo?.version || '-'}</div>
                  )}
                  <div><span className="text-muted-foreground">语言：</span>{detailItem.language || '-'}</div>
                  <div><span className="text-muted-foreground">持有数量：</span>{getDisplayQuantity(detailItem)}</div>
                  <div><span className="text-muted-foreground">使用中：</span>{getUsedQuantity(detailItem)}</div>
                  <div><span className="text-muted-foreground">可用：</span>{getAvailableQuantity(detailItem)}</div>
                  <div><span className="text-muted-foreground">价值：</span>{formatCurrency(detailItem.userValue ?? detailItem.value)}</div>
                  <div><span className="text-muted-foreground">存放位置：</span>{detailItem.storageLocation || '-'}</div>
                  <div><span className="text-muted-foreground">获取来源：</span>{detailItem.acquisitionSource || '-'}</div>
                </div>

                {detailItem.keywords && detailItem.keywords.length > 0 && (
                  <div className="text-sm">
                    <span className="text-muted-foreground">关键词：</span>
                    {detailItem.keywords.join('、')}
                  </div>
                )}

                {detailItem.tags && detailItem.tags.length > 0 && (
                  <div className="text-sm">
                    <span className="text-muted-foreground">标签：</span>
                    {detailItem.tags.join('、')}
                  </div>
                )}

                <div>
                  <h4 className="mb-2 text-sm font-semibold">卡牌效果 / 描述</h4>
                  <div className="whitespace-pre-wrap rounded-lg border bg-muted/30 p-4 text-sm leading-relaxed">
                    {detailItem.description
                      ? renderCardDescription(detailItem.description, detailItem.gameType)
                      : '暂无效果描述'}
                  </div>
                  {isRiftbound(detailItem.gameType) && hasMightToken(detailItem.description) && (
                    <p className="mt-2 text-xs text-muted-foreground">图标 ⚔ 表示战力（Might）</p>
                  )}
                </div>

                <div className="flex justify-end pt-2">
                  <Button
                    variant="default"
                    onClick={() => openQuickList(detailItem)}
                    disabled={getAvailableQuantity(detailItem) < 1}
                  >
                    <Store className="w-4 h-4 mr-2" />
                    快速上架到星网
                  </Button>
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      <UserInventoryEditDialog
        open={userEditOpen && editingItem !== null}
        onClose={() => setUserEditOpen(false)}
        item={editingItem || ({ itemName: '', quantity: 0, value: 0 } as InventoryItem)}
      />

      <QuickListDialog
        open={quickListOpen}
        onOpenChange={setQuickListOpen}
        item={quickListItem}
        available={quickListItem ? getAvailableQuantity(quickListItem) : 0}
      />

      <InventoryViewRequestDialog
        open={viewRequestOpen}
        onOpenChange={setViewRequestOpen}
      />

      {/* 图片识别：以图搜卡 / 拍照入库，共用识别弹窗；暂仅管理员可用 */}
      {canUseRecognition && (
        <CardRecognitionDialog
          open={recognitionMode !== null}
          onOpenChange={(v) => { if (!v) setRecognitionMode(null) }}
          title={recognitionMode === 'add' ? '拍照识别入库' : '以图搜卡'}
          description={recognitionMode === 'add'
            ? '上传卡牌图片，识别后选择卡牌并填入数量加入卡册'
            : '上传卡牌图片或截图，识别后在卡册中定位该卡'}
          confirmText={recognitionMode === 'add' ? '去入库' : '定位卡牌'}
          gameType={selectedGame || undefined}
          onConfirm={handleRecognitionConfirm}
        />
      )}

      {/* 摄像头快速识别 / 批量入库（同样仅管理员可用） */}
      {canUseRecognition && (
        <CameraRecognitionDialog
          open={cameraRecognitionOpen}
          onOpenChange={setCameraRecognitionOpen}
          gameType={selectedGame || undefined}
          onDone={() => {
            queryClient.invalidateQueries({ queryKey: ['inventory'] })
            queryClient.invalidateQueries({ queryKey: ['inventoryStats'] })
            queryClient.invalidateQueries({ queryKey: ['deckUsage'] })
            queryClient.invalidateQueries({ queryKey: ['tradeUsage'] })
          }}
        />
      )}

      {/* 拍照入库：数量确认 */}
      <Dialog open={addCandidate !== null} onOpenChange={(v) => { if (!v) setAddCandidate(null) }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>确认入库数量</DialogTitle>
            <DialogDescription>填写本次新增数量，将在现有库存上累加</DialogDescription>
          </DialogHeader>
          {addCandidate && (
            <div className="space-y-4 py-2">
              <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
                <div className="w-12 h-16 rounded bg-muted overflow-hidden shrink-0">
                  {addCandidate.imageUrl && (
                    <ProxiedCardImage src={addCandidate.imageUrl} alt={addCandidate.itemName} wrapperClassName="h-full w-full" className="h-full w-full object-cover" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="font-medium truncate">{addCandidate.itemName}</div>
                  <div className="text-xs text-muted-foreground truncate">{addCandidate.itemNo}</div>
                </div>
              </div>
              <div className="space-y-2">
                <div className="text-sm text-muted-foreground">当前库存：{addCurrentQuantity} 张</div>
                <label className="text-sm font-medium">本次新增数量</label>
                <Input
                  type="number"
                  min="1"
                  step="1"
                  value={addQuantity}
                  onChange={(e) => setAddQuantity(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">填写新拍到的张数，确认后自动累加到当前库存</p>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setAddCandidate(null)}>取消</Button>
                <Button onClick={handleAddFromRecognition} disabled={adding}>
                  {adding ? '处理中…' : '确认入库'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 清空库存确认对话框（仅管理员可用） */}
      <Dialog open={isAdmin && clearConfirmOpen} onOpenChange={setClearConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-red-500" />
              确认清空电子卡册？
            </DialogTitle>
            <DialogDescription>
              此操作将把你所有物品的数量设置为 0。此操作不可逆！
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <p className="text-sm text-muted-foreground">
              库存模板数据不会受到影响，只有你个人的物品数量会被清空。
            </p>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setClearConfirmOpen(false)}
              disabled={clearUserInventoryMutation.isPending}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() => clearUserInventoryMutation.mutate()}
              disabled={clearUserInventoryMutation.isPending}
            >
              {clearUserInventoryMutation.isPending ? '处理中…' : '确认清空'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
