import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Search, Plus, CheckCircle2, Package } from 'lucide-react'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'
import { inventoryService, InventoryItem } from '@/services/inventory'
import { toast } from 'sonner'
import { formatCurrency } from '@/lib/utils'
import { GAME_TYPE_MAP, ITEM_TYPE_MAP, getGameTypes, getRarityDisplay } from '@/lib/inventory-display'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAddItem: (itemId: string, quantity: number) => void
  teamId: string
}

export function AddTeamInventoryDialog({ open, onOpenChange, onAddItem }: Omit<Props, 'teamId'>) {
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedItem, setSelectedItem] = useState<string | null>(null)
  const [selectedQuantity, setSelectedQuantity] = useState(1)

  const { data: inventoryData } = useQuery({
    queryKey: ['donateInventory', searchTerm],
    // 只拉取当前用户真实持有的卡（userQuantity > 0），否则后端默认返回全卡表，
    // 用户自己的卡几乎不会出现在第一页，导致捐赠对话框看起来“识别不到库存”。
    queryFn: () => inventoryService.getAll({ search: searchTerm, showZeroQuantity: 'false' })
  })

  const items: InventoryItem[] = inventoryData?.data || []

  // 后端只返回 _id，兼容历史 id 字段，统一成字符串作为选中标识
  const getItemId = (item: InventoryItem) => String(item._id ?? item.id)

  const filteredItems = items.filter(item => {
    // 只显示数量大于0的
    const quantity = item.userQuantity ?? item.quantity ?? 0
    if (quantity <= 0) return false
    
    // Search filter
    const matchesSearch = searchTerm === '' ||
      item.itemName.toLowerCase().includes(searchTerm.toLowerCase())
      
    return matchesSearch
  })

  // 获取当前选中的物品
  const currentSelectedItem = filteredItems.find(item => getItemId(item) === selectedItem)
  const maxQuantity = currentSelectedItem 
    ? (currentSelectedItem.userQuantity ?? currentSelectedItem.quantity ?? 1)
    : 1

  const handleAdd = () => {
    if (!selectedItem) {
      toast.error('请选择要添加的物品')
      return
    }
    if (selectedQuantity < 1 || selectedQuantity > maxQuantity) {
      toast.error(`请选择1到${maxQuantity}之间的数量`)
      return
    }
    onAddItem(selectedItem, selectedQuantity)
    setSelectedItem(null)
    setSelectedQuantity(1)
    setSearchTerm('')
  }

  useEffect(() => {
    if (!open) {
      setSearchTerm('')
      setSelectedItem(null)
      setSelectedQuantity(1)
    }
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>添加物品到战队库存</DialogTitle>
          <DialogDescription>从您的电子卡册中选择要添加到战队共享库存的物品；已在库存中的卡牌可以继续捐赠，审批通过后会累加数量</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="搜索您的库存物品..."
              className="pl-10"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          
          {/* 数量选择器 */}
          {selectedItem && (
            <div className="flex items-center gap-4 p-4 bg-muted/30 rounded-lg">
              <div className="flex items-center gap-3">
                <div className="text-sm font-medium">捐赠数量:</div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedQuantity(Math.max(1, selectedQuantity - 1))}
                  disabled={selectedQuantity <= 1}
                >
                  -
                </Button>
                <Input
                  type="number"
                  value={selectedQuantity}
                  onChange={(e) => {
                    const val = parseInt(e.target.value) || 1
                    setSelectedQuantity(Math.min(Math.max(1, val), maxQuantity))
                  }}
                  className="w-20 text-center"
                  min={1}
                  max={maxQuantity}
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedQuantity(Math.min(maxQuantity, selectedQuantity + 1))}
                  disabled={selectedQuantity >= maxQuantity}
                >
                  +
                </Button>
                <div className="text-sm text-muted-foreground">
                  (最大: {maxQuantity})
                </div>
              </div>
            </div>
          )}

          <div className="max-h-96 overflow-y-auto space-y-2">
            {filteredItems.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <Package className="w-12 h-12 mx-auto mb-3 opacity-50" />
                <p>没有找到匹配的库存物品</p>
              </div>
            ) : (
              filteredItems.map((item) => {
                const gameTypes = getGameTypes(item.gameType)
                const displayGames = gameTypes.map(t => GAME_TYPE_MAP[t]).filter(Boolean)
                const rarityDisplay = getRarityDisplay(item)
                const isSelected = selectedItem === getItemId(item)

                return (
                  <Card
                    key={getItemId(item)}
                    className={`cursor-pointer transition-all border-2 ${
                      isSelected ? 'border-primary bg-primary/5' : 'border-transparent hover:border-primary/30'
                    }`}
                    onClick={() => setSelectedItem(getItemId(item))}
                  >
                    <CardContent className="p-3">
                      <div className="flex items-center gap-3">
                        {/* 卡图缩略图 */}
                        <div className="w-12 h-16 rounded border bg-muted/30 flex-shrink-0 overflow-hidden">
                          {item.images && item.images.length > 0 ? (
                            <ProxiedCardImage
                              src={item.images[0]}
                              alt={item.itemName}
                              className="h-full w-full"
                              wrapperClassName="w-full h-full"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <span className="text-3xl opacity-30">🎴</span>
                            </div>
                          )}
                        </div>

                        {/* 名称 + IP + 稀有度 + 类型 */}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <h4 className="font-medium truncate">{item.itemName || item.name}</h4>
                            {isSelected && <CheckCircle2 className="w-4 h-4 text-primary flex-shrink-0" />}
                          </div>
                          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                            {displayGames.map((game, idx) => (
                              <Badge key={idx} className={`${game.color} text-white text-xs`}>
                                {game.name}
                              </Badge>
                            ))}
                            {rarityDisplay && (
                              <Badge variant="secondary" className="text-xs">{rarityDisplay}</Badge>
                            )}
                            <Badge variant="outline" className="text-xs">
                              {ITEM_TYPE_MAP[item.itemType] || item.itemType || '卡牌'}
                            </Badge>
                          </div>
                        </div>

                        {/* 数量 / 价值 */}
                        <div className="text-right flex-shrink-0">
                          <p className="text-xs text-muted-foreground">数量</p>
                          <p className="font-semibold">{item.userQuantity ?? item.quantity}</p>
                          <p className="text-xs text-muted-foreground mt-1">价值</p>
                          <p className="font-semibold">{formatCurrency(item.userValue ?? item.value)}</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )
              })
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
            <Button onClick={handleAdd} disabled={!selectedItem}>
              <Plus className="w-4 h-4 mr-2" />
              添加到战队库存
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}