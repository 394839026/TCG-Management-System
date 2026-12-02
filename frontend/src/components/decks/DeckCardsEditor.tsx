import { useState, useMemo, useEffect } from 'react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Search, Plus, Minus, X } from 'lucide-react'
import { toast } from 'sonner'
import { InventoryItem } from '@/services/inventory'

export type DeckSlot = 'legend' | 'mainDeck' | 'sideDeck' | 'battlefield' | 'runes' | 'tokens'

export interface DeckCard {
  card: string
  quantity: number
  slot?: DeckSlot
}

interface DeckCardsEditorProps {
  legend: DeckCard[]
  mainDeck: DeckCard[]
  sideDeck: DeckCard[]
  battlefield: DeckCard[]
  runes: DeckCard[]
  tokens: DeckCard[]
  onLegendChange: (cards: DeckCard[]) => void
  onMainDeckChange: (cards: DeckCard[]) => void
  onSideDeckChange: (cards: DeckCard[]) => void
  onBattlefieldChange: (cards: DeckCard[]) => void
  onRunesChange: (cards: DeckCard[]) => void
  onTokensChange: (cards: DeckCard[]) => void
  selectedGameType?: string
  mode?: 'building' | 'collection'
  inventoryItems?: InventoryItem[]
}

const SLOT_LABELS: Record<DeckSlot, string> = {
  legend: '传奇',
  mainDeck: '主卡组',
  sideDeck: '备用',
  battlefield: '战场',
  runes: '符文',
  tokens: '衍生物',
}

const SLOT_LIMITS: Record<DeckSlot, number | null> = {
  legend: 1,
  mainDeck: 40,
  sideDeck: 10,
  battlefield: 3,
  runes: 12,
  tokens: null,
}

const MAX_CARD_COPIES = 3

const SLOT_COLORS: Record<DeckSlot, string> = {
  legend: 'border-yellow-500 bg-yellow-500/10',
  mainDeck: 'border-blue-500 bg-blue-500/10',
  sideDeck: 'border-green-500 bg-green-500/10',
  battlefield: 'border-purple-500 bg-purple-500/10',
  runes: 'border-red-500 bg-red-500/10',
  tokens: 'border-gray-500 bg-gray-500/10',
}

// 卡槽与卡牌属性的映射关系
const SLOT_TO_CARD_PROPERTIES: Record<DeckSlot, string[]> = {
  legend: ['传奇'],
  mainDeck: ['英雄', '专属', '单位', '装备', '法术'],
  sideDeck: ['英雄', '专属', '单位', '装备', '法术'],
  battlefield: ['战场'],
  runes: ['符文'],
  tokens: ['指示物'],
}

// 稀有度中文映射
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
  'common': 'common',
  'uncommon': 'uncommon',
  'rare': 'rare',
  'super_rare': 'super_rare',
  'ultra_rare': 'ultra_rare',
  'secret_rare': 'secret_rare',
  '超稀有': '超稀有',
  '极稀有': '极稀有',
  '秘密稀有': '秘密稀有',
  'other': '其他'
}

interface CardInSlotProps {
  card: DeckCard
  slot: DeckSlot
  onQuantityChange: (quantity: number) => void
  onRemove: () => void
  inventoryItems?: InventoryItem[]
}

function CardInSlot({ card, slot, onQuantityChange, onRemove, inventoryItems }: CardInSlotProps) {
  const limit = SLOT_LIMITS[slot]
  // 兼容 card.card 为对象（旧格式 {name}/{itemName}/{_id}）或字符串 ID
  const rawCard: any = card.card
  const cardRefId = rawCard && typeof rawCard === 'object' ? String(rawCard._id || rawCard.id || '') : String(rawCard || '')
  const directName = rawCard && typeof rawCard === 'object' ? (rawCard.itemName || rawCard.name || '') : ''
  const cardItem = inventoryItems?.find(item =>
    (cardRefId && (String(item._id) === cardRefId || String(item.id) === cardRefId)) ||
    (directName && (item.itemName === directName || item.name === directName))
  )
  const cardName = cardItem?.itemName || cardItem?.name || directName || (cardRefId.length < 20 ? cardRefId : '未知卡牌')
  const cardRarity = cardItem?.rarity ? RARITY_MAP[cardItem.rarity] || cardItem.rarity : ''

  return (
    <Card className={`${SLOT_COLORS[slot]} overflow-hidden`}>
      <CardContent className="p-3">
        <div className="flex flex-col gap-2">
          <div className="flex items-start justify-between">
            <div className="flex-1 min-w-0">
              <p className="font-medium truncate">{cardName}</p>
              {cardRarity && (
                <p className="text-xs text-muted-foreground mt-1">★ {cardRarity}</p>
              )}
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-destructive -mr-1 -mt-1"
              onClick={onRemove}
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon"
                className="h-7 w-7"
                onClick={() => onQuantityChange(Math.max(1, card.quantity - 1))}
                disabled={card.quantity <= 1}
              >
                <Minus className="w-3 h-3" />
              </Button>
              <span className="w-10 text-center font-medium">
                {card.quantity}
                <span className="text-xs text-muted-foreground">/{MAX_CARD_COPIES}</span>
              </span>
              <Button
                variant="outline"
                size="icon"
                className="h-7 w-7"
                onClick={() => onQuantityChange(card.quantity + 1)}
                disabled={card.quantity >= MAX_CARD_COPIES}
              >
                <Plus className="w-3 h-3" />
              </Button>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

interface CardSelectorProps {
  inventoryItems: InventoryItem[]
  selectedSlot: DeckSlot
  currentSlotCards: DeckCard[]
  onSelect: (cardId: string) => void
  onCancel: () => void
  mode: 'building' | 'collection'
}

function CardSelector({ inventoryItems, selectedSlot, currentSlotCards, onSelect, onCancel, mode }: CardSelectorProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [rarityFilter, setRarityFilter] = useState<string>('')
  const [currentPage, setCurrentPage] = useState(1)
  const pageSize = 12

  // 获取当前卡槽中每张卡的数量
  const getCurrentCardCount = useMemo(() => {
    const countMap = new Map<string, number>()
    currentSlotCards.forEach(card => {
      countMap.set(card.card, card.quantity)
    })
    return countMap
  }, [currentSlotCards])

  const filteredInventory = useMemo(() => {
    let items = [...inventoryItems]
    
    // 1. 只有在构筑模式下才过滤库存为0的卡牌
    if (mode === 'building') {
      items = items.filter(item => {
        const quantity = item.userQuantity ?? item.quantity ?? 0
        return quantity > 0
      })
    }
    
    // 2. 根据选中的卡槽筛选对应属性的卡牌（仅在符文战场时）
    const allowedProperties = SLOT_TO_CARD_PROPERTIES[selectedSlot]
    if (allowedProperties.length > 0) {
      const hasCardProperty = items.some(item => item.cardProperty)
      if (hasCardProperty) {
        items = items.filter(item => 
          item.cardProperty && allowedProperties.includes(item.cardProperty)
        )
      }
    }
    
    // 3. 根据搜索词过滤
    if (searchTerm) {
      const term = searchTerm.toLowerCase()
      items = items.filter(item =>
        item.itemName?.toLowerCase().includes(term) ||
        item.name?.toLowerCase().includes(term) ||
        item.runeCardInfo?.cardNumber?.toLowerCase().includes(term)
      )
    }
    
    // 4. 根据稀有度过滤
    if (rarityFilter) {
      items = items.filter(item => item.rarity === rarityFilter)
    }
    
    return items
  }, [inventoryItems, selectedSlot, searchTerm, mode, rarityFilter])

  // 计算分页
  const totalPages = Math.ceil(filteredInventory.length / pageSize)
  const startIndex = (currentPage - 1) * pageSize
  const currentItems = filteredInventory.slice(startIndex, startIndex + pageSize)

  // 获取所有可用的稀有度选项
  const availableRarities = useMemo(() => {
    const rarities = new Set<string>()
    filteredInventory.forEach(item => {
      if (item.rarity) {
        rarities.add(item.rarity)
      }
    })
    return Array.from(rarities)
  }, [filteredInventory])

  // 重置页码当筛选条件变化
  useEffect(() => {
    setCurrentPage(1)
  }, [searchTerm, rarityFilter, selectedSlot])

  return (
    <div className="space-y-4 p-4 border rounded-lg bg-muted/20 mb-4">
      <div className="flex items-center justify-between">
        <h3 className="font-medium">
          选择卡牌添加到 {SLOT_LABELS[selectedSlot]}
        </h3>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          <X className="w-4 h-4" />
        </Button>
      </div>

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Search className="w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="搜索卡牌..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="flex-1"
          />
        </div>

        {availableRarities.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm text-muted-foreground">稀有度:</span>
            <Button
              variant={rarityFilter === '' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setRarityFilter('')}
            >
              全部
            </Button>
            {availableRarities.map(rarity => (
              <Button
                key={rarity}
                variant={rarityFilter === rarity ? 'default' : 'outline'}
                size="sm"
                onClick={() => setRarityFilter(rarity)}
              >
                {RARITY_MAP[rarity] || rarity}
              </Button>
            ))}
          </div>
        )}
      </div>

      <div>
        {filteredInventory.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">
            没有找到可用卡牌
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
              {currentItems.map(item => {
                const cardId = String(item._id || item.id)
                const currentCount = getCurrentCardCount.get(cardId) || 0
                const isMaxed = currentCount >= MAX_CARD_COPIES

                return (
                  <div
                    key={cardId}
                    className={`flex items-center justify-between p-3 rounded-lg border transition-colors ${
                      isMaxed 
                        ? 'bg-muted opacity-50 cursor-not-allowed' 
                        : 'bg-card hover:bg-accent cursor-pointer'
                    }`}
                    onClick={() => !isMaxed && onSelect(cardId)}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{item.itemName || item.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {item.rarity ? `★ ${RARITY_MAP[item.rarity] || item.rarity}` : ''}
                        {mode === 'building' && (item.userQuantity !== undefined ? ` × ${item.userQuantity}` : ` × ${item.quantity}`)}
                        {currentCount > 0 && ` (已选: ${currentCount})`}
                      </p>
                    </div>
                    {!isMaxed && <Plus className="w-4 h-4 flex-shrink-0" />}
                    {isMaxed && <span className="text-xs text-muted-foreground">已满</span>}
                  </div>
                )
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 mt-4">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                  disabled={currentPage === 1}
                >
                  上一页
                </Button>
                <span className="text-sm text-muted-foreground">
                  第 {currentPage} / {totalPages} 页 ({filteredInventory.length} 张卡牌)
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                  disabled={currentPage === totalPages}
                >
                  下一页
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

interface SlotContentProps {
  slot: DeckSlot
  cards: DeckCard[]
  onChange: (cards: DeckCard[]) => void
  onAddClick: () => void
  inventoryItems?: InventoryItem[]
  isAdding: boolean
  mode: 'building' | 'collection'
}

function SlotContent({ slot, cards, onChange, onAddClick, inventoryItems, isAdding, mode }: SlotContentProps) {
  const handleRemoveCard = (cardId: string) => {
    onChange(cards.filter(c => c.card !== cardId))
  }

  const handleQuantityChange = (cardId: string, quantity: number) => {
    onChange(cards.map(c =>
      c.card === cardId ? { ...c, quantity } : c
    ))
  }

  const totalCards = cards.reduce((sum, c) => sum + c.quantity, 0)
  const limit = SLOT_LIMITS[slot]
  const isComplete = limit ? totalCards >= limit : false

  // 计算该卡槽可用的卡牌数量
  const availableCardsForSlot = useMemo(() => {
    if (!inventoryItems) return 0
    const allowedProperties = SLOT_TO_CARD_PROPERTIES[slot]
    return inventoryItems.filter(item => {
      // 只有在构筑模式下才检查库存数量
      if (mode === 'building') {
        const quantity = item.userQuantity ?? item.quantity ?? 0
        if (quantity <= 0) return false
      }
      
      // 检查是否有卡牌属性
      const hasCardProperty = inventoryItems.some(i => i.cardProperty)
      if (hasCardProperty) {
        return item.cardProperty && allowedProperties.includes(item.cardProperty)
      }
      return true
    }).length
  }, [inventoryItems, slot, mode])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h4 className="font-medium text-lg">{SLOT_LABELS[slot]}</h4>
          <Badge variant={isComplete ? 'default' : 'secondary'}>
            {totalCards}{limit ? `/${limit}` : ''}
          </Badge>
          {mode === 'building' && availableCardsForSlot > 0 && (
            <Badge variant="outline" className="text-xs">
              库存: {availableCardsForSlot}
            </Badge>
          )}
        </div>
        {inventoryItems && !isComplete && !isAdding && (
          <Button
            variant="default"
            size="sm"
            onClick={onAddClick}
          >
            <Plus className="w-4 h-4 mr-1" />
            添加卡牌
          </Button>
        )}
      </div>

      {cards.length === 0 ? (
        <div className="text-center py-8 text-muted-foreground">
          <p>暂无卡牌</p>
          {inventoryItems && !isComplete && (
            <Button
              variant="outline"
              size="sm"
              onClick={onAddClick}
              className="mt-2"
            >
              <Plus className="w-4 h-4 mr-1" />
              添加卡牌
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {cards.map(card => (
            <CardInSlot
              key={card.card}
              card={card}
              slot={slot}
              onQuantityChange={(qty) => handleQuantityChange(card.card, qty)}
              onRemove={() => handleRemoveCard(card.card)}
              inventoryItems={inventoryItems}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function DeckCardsEditor({
  legend,
  mainDeck,
  sideDeck,
  battlefield,
  runes,
  tokens,
  onLegendChange,
  onMainDeckChange,
  onSideDeckChange,
  onBattlefieldChange,
  onRunesChange,
  onTokensChange,
  selectedGameType,
  mode = 'collection',
  inventoryItems = [],
}: DeckCardsEditorProps) {
  const [activeSlot, setActiveSlot] = useState<DeckSlot>('mainDeck')
  const [isAdding, setIsAdding] = useState(false)

  const getSlotCards = (slot: DeckSlot): DeckCard[] => {
    switch (slot) {
      case 'legend': return legend
      case 'mainDeck': return mainDeck
      case 'sideDeck': return sideDeck
      case 'battlefield': return battlefield
      case 'runes': return runes
      case 'tokens': return tokens
    }
  }

  const getCardName = (cardId: string) => {
    const item = inventoryItems.find(item =>
      String(item._id) === String(cardId) || String(item.id) === String(cardId))
    return item?.itemName || item?.name || cardId
  }

  // 主卡组与备牌的同名卡合计不能超过 3 张（异画/不同编号按卡名计算）
  const validateMainSide = (slot: 'mainDeck' | 'sideDeck', next: DeckCard[]) => {
    const combined = slot === 'mainDeck' ? [...next, ...sideDeck] : [...mainDeck, ...next]
    const nameCounts = new Map<string, number>()
    for (const entry of combined) {
      const name = getCardName(entry.card)
      nameCounts.set(name, (nameCounts.get(name) || 0) + entry.quantity)
    }
    const exceeded = [...nameCounts.entries()].find(([, count]) => count > MAX_CARD_COPIES)
    if (exceeded) {
      toast.warning(`「${exceeded[0]}」同名卡（主卡组+备牌）最多 ${MAX_CARD_COPIES} 张`)
      return false
    }
    if (slot === 'sideDeck' && next.reduce((sum, card) => sum + card.quantity, 0) > 10) {
      toast.warning('备牌最多 10 张')
      return false
    }
    return true
  }

  const getSlotHandler = (slot: DeckSlot): ((cards: DeckCard[]) => boolean) => {
    const setter = (() => {
      switch (slot) {
        case 'legend': return onLegendChange
        case 'mainDeck': return onMainDeckChange
        case 'sideDeck': return onSideDeckChange
        case 'battlefield': return onBattlefieldChange
        case 'runes': return onRunesChange
        case 'tokens': return onTokensChange
      }
    })()
    return (next: DeckCard[]) => {
      if ((slot === 'mainDeck' || slot === 'sideDeck') && !validateMainSide(slot, next)) {
        return false
      }
      setter(next)
      return true
    }
  }

  const handleAddCard = (cardId: string) => {
    const cards = getSlotCards(activeSlot)
    const handler = getSlotHandler(activeSlot)
    const existing = cards.find(c => c.card === cardId)

    const accepted = existing
      ? (existing.quantity >= MAX_CARD_COPIES
        ? false
        : handler(cards.map(c =>
          c.card === cardId ? { ...c, quantity: c.quantity + 1 } : c
        )))
      : handler([...cards, { card: cardId, quantity: 1, slot: activeSlot }])
    if (accepted) setIsAdding(false)
  }

  const slots: DeckSlot[] = ['legend', 'mainDeck', 'sideDeck', 'battlefield', 'runes', 'tokens']

  if (!selectedGameType) {
    return (
      <div className="text-center py-4 text-muted-foreground">
        <p>请先选择游戏类型以启用卡组编辑功能</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Tabs value={activeSlot} onValueChange={(value) => {
        setActiveSlot(value as DeckSlot)
        setIsAdding(false)
      }}>
        <TabsList className="grid grid-cols-6 w-full">
          {slots.map((slot) => {
            const totalCards = getSlotCards(slot).reduce((sum, c) => sum + c.quantity, 0)
            const allowedProperties = SLOT_TO_CARD_PROPERTIES[slot]
            const hasCardProperty = inventoryItems.some(i => i.cardProperty)
            const availableCards = inventoryItems.filter(item => {
              // 只有在构筑模式下才检查库存数量
              if (mode === 'building') {
                const quantity = item.userQuantity ?? item.quantity ?? 0
                if (quantity <= 0) return false
              }
              if (hasCardProperty) {
                return item.cardProperty && allowedProperties.includes(item.cardProperty)
              }
              return true
            }).length
            
            return (
              <TabsTrigger key={slot} value={slot} className="flex flex-col gap-1 py-2">
                <span>{SLOT_LABELS[slot]}</span>
                <span className="text-xs text-muted-foreground">
                  {totalCards}{mode === 'building' && availableCards > 0 ? ` (+${availableCards})` : ''}
                </span>
              </TabsTrigger>
            )
          })}
        </TabsList>

        {slots.map((slot) => (
          <TabsContent key={slot} value={slot} className="mt-4">
            <Card>
              <CardContent className="pt-6">
                {isAdding && activeSlot === slot && inventoryItems.length > 0 && (
                  <CardSelector
                    inventoryItems={inventoryItems}
                    selectedSlot={slot}
                    currentSlotCards={getSlotCards(slot)}
                    onSelect={handleAddCard}
                    onCancel={() => setIsAdding(false)}
                    mode={mode}
                  />
                )}
                <SlotContent
                  slot={slot}
                  cards={getSlotCards(slot)}
                  onChange={getSlotHandler(slot)}
                  onAddClick={() => setIsAdding(true)}
                  inventoryItems={inventoryItems}
                  isAdding={isAdding}
                  mode={mode}
                />
              </CardContent>
            </Card>
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}
