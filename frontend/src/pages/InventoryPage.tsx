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
import { Search, Grid3X3, List, Edit, SlidersHorizontal, Eye, EyeOff, Trash2, AlertTriangle, Store } from 'lucide-react'
import { inventoryService, InventoryItem } from '@/services/inventory'
import { deckService, tradeService } from '@/services/api'
import { formatCurrency } from '@/lib/utils'
import { isGameVisible } from '@/config/features'
import { toast } from 'sonner'
import { InventoryFilterDialog } from '@/components/inventory/InventoryFilterDialog'
import { UserInventoryEditDialog } from '@/components/inventory/UserInventoryEditDialog'
import { InventoryViewRequestDialog } from '@/components/inventory/InventoryViewRequestDialog'
import { QuickListDialog } from '@/components/inventory/QuickListDialog'
import { hasMightToken, isRiftbound, renderCardDescription } from '@/components/inventory/CardDescription'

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
}

const GAME_TYPES = [
  { id: 'rune', name: '符文战场', color: 'bg-red' },
  { id: 'shadowverse-evolve', name: '影之诗进化对决', color: 'bg-purple' },
]

const ITEM_TYPE_MAP: Record<string, string> = {
  'card': '卡牌',
  '卡牌': '卡牌',
  'booster': '补充包',
  '补充包': '补充包',
  'accessory': '周边',
  '周边': '周边',
  'FollowerEvo': '随从·进化',
  'FollowerToken': '随从·代币',
  'SpellToken': '法术·代币',
  'Leader': '主战者',
  'Other': '其他',
  'AmuletToken': '护符·代币',
  'FollowerAdv': '随从·上级',
  'SpellEvo': '进化点',
  'SpellAdv': '法术·上级',
  'AmuletEvo': '护符·进化',
}

const RARITY_MAP: Record<string, string> = {
  'N': '普通',
  'N_FOIL': '普通（闪）',
  'U': '不凡',
  'U_FOIL': '不凡（闪）',
  'R': '稀有',
  'E': '史诗',
  'AA': '异画',
  'AA_SIGN': '异画（签字）',
  'AA_ULTIMATE': '异画（终极超编）',
  'common': '普通',
  'uncommon': '不凡',
  'rare': '稀有',
  'super_rare': '超级稀有',
  'ultra_rare': '超稀有',
  'secret_rare': '秘稀有',
}

const GAME_TYPE_MAP: Record<string, { name: string; color: string }> = {
  'rune': { name: '符文战场', color: 'bg-red-600' },
  'shadowverse-evolve': { name: '影之诗进化对决', color: 'bg-purple-600' },
}

const COLOR_IDENTITY_MAP: Record<string, { name: string; color: string }> = {
  'red': { name: '红', color: 'bg-red-500' },
  'blue': { name: '蓝', color: 'bg-blue-500' },
  'yellow': { name: '黄', color: 'bg-yellow-500' },
  'green': { name: '绿', color: 'bg-green-500' },
  'purple': { name: '紫', color: 'bg-purple-500' },
  'orange': { name: '橙', color: 'bg-orange-500' },
  'colorless': { name: '无色', color: 'bg-gray-500' },
}

const getRarityDisplay = (rarity: string) => RARITY_MAP[rarity] || rarity
const getRarityDisplayForItem = (item: InventoryItem) => {
  const types = getGameTypes(item.gameType)
  if (types.includes('shadowverse-evolve') && item.originalRarity) return item.originalRarity
  return getRarityDisplay(item.rarity || '')
}
const getItemTypeDisplay = (type: string) => ITEM_TYPE_MAP[type] || type

// 辅助函数：获取游戏类型数组（支持新旧数据格式）
const getGameTypes = (gameType: string | string[] | undefined): string[] => {
  if (!gameType) return []
  if (Array.isArray(gameType)) return gameType
  return [gameType]
}

// 辅助函数：获取背景渐变类名
const getBackgroundGradient = (gameType: string | string[] | undefined) => {
  const types = getGameTypes(gameType)
  if (types.length === 0) return 'from-primary/10 to-accent/10'
  
  const firstType = types[0]
  if (firstType === 'rune') return 'from-red-500/10 to-red-300/10'
  if (firstType === 'shadowverse-evolve') return 'from-purple-500/10 to-purple-300/10'
  
  return 'from-primary/10 to-accent/10'
}

export function InventoryPage() {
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

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm)
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchTerm])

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

  // 防御性过滤暂时隐藏的游戏 IP（后端列表接口已默认过滤）
  const items: InventoryItem[] = (inventoryData?.data || []).filter((item: InventoryItem) =>
    Array.isArray(item.gameType)
      ? item.gameType.some(g => isGameVisible(g))
      : isGameVisible(item.gameType)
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
        <Button
          variant="destructive"
          onClick={() => setClearConfirmOpen(true)}
        >
          <Trash2 className="w-4 h-4 mr-2" />
          清空我的库存
        </Button>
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
        {GAME_TYPES.map((game) => (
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
          {(filters.rarity.length > 0 || filters.rarityCode.length > 0 || filters.setName || filters.itemType.length > 0 || filters.profession.length > 0 || filters.priceMin || filters.priceMax) && (
            <div className="flex flex-wrap gap-2 mt-4 pt-4 border-t">
              <Badge variant="outline" className="flex items-center gap-1">
                <SlidersHorizontal className="w-3 h-3" />
                筛选条件
              </Badge>
              {filters.rarity.map(r => (
                <Badge key={r} variant="secondary">稀有度: {getRarityDisplay(r)}</Badge>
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
                  <th className="text-center p-4 font-medium">单价</th>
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

      {/* 清空库存确认对话框 */}
      <Dialog open={clearConfirmOpen} onOpenChange={setClearConfirmOpen}>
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
