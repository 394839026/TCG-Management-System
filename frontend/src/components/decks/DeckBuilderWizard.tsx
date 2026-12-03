import { useEffect, useMemo, useState } from 'react'
import { proxiedImageUrl } from '@/lib/image'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ChevronLeft, ChevronRight, Info, Minus, Plus, Save, Search, X } from 'lucide-react'
import { inventoryService, PoolCard } from '@/services/inventory'
import { deckService, Deck } from '@/services/api'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

type SlotKey = 'legend' | 'hero' | 'mainDeck' | 'runes' | 'battlefield' | 'sideDeck'

interface DeckEntry {
  card: string
  quantity: number
  slot: string
}

interface Props {
  deck?: Deck | null
  onDone: () => void
  onCancel: () => void
}

const STEPS: { key: SlotKey; label: string }[] = [
  { key: 'legend', label: '传奇卡' },
  { key: 'hero', label: '英雄卡' },
  { key: 'mainDeck', label: '主卡组' },
  { key: 'runes', label: '符文' },
  { key: 'battlefield', label: '战场' },
  { key: 'sideDeck', label: '备牌' },
]

const COLOR_OPTIONS = ['红', '橙', '黄', '绿', '蓝', '紫']
const COLOR_ALIASES: Record<string, string[]> = {
  红: ['red', 'r', '红', 'fire'],
  橙: ['orange', 'o', '橙'],
  黄: ['yellow', 'y', '黄', 'gold'],
  绿: ['green', 'g', '绿', 'nature'],
  蓝: ['blue', 'b', '蓝', 'water'],
  紫: ['purple', 'p', '紫', 'shadow'],
}
const TYPE_OPTIONS = [
  { label: '全部', value: '' },
  { label: '单位', value: '单位' },
  { label: '英雄单位', value: '英雄' },
  { label: '法术', value: '法术' },
  { label: '装备', value: '装备' },
  { label: '专属', value: '专属' },
]
const COST_OPTIONS = ['全部', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9+']
const KEYWORDS = [
  '急速', '强攻', '壁垒', '后排', '法盾', '游走', '迅捷', '反应', '回响', '待命',
  '百炼', '灵便', '预知', '伏击', '狩猎', '部署', '缴械', '流转', '强化',
  '横置', '已强化', '坚守', '瞬息', '绝念', '装配', '眩晕', '增益', '强力',
  '洞察', '鼓舞', '燃烧', '亮出', '唯我',
]
const MAX_COPIES = 3

// 从传奇卡的角色标签提取英雄匹配键（如 Rengar / Jinx）
function championKeys(card?: PoolCard | null): string[] {
  if (!card) return []
  const keys = new Set<string>()
  for (const tag of card.tags || []) {
    for (const part of String(tag).split('|')) {
      const value = part.trim().toLowerCase()
      if (value) keys.add(value)
    }
  }
  return [...keys]
}

// 英雄卡的角色可能写在 tag 或 itemCode 前缀（如 Rengar, Pouncing）
function heroMatchesKeys(hero: PoolCard, keys: string[]): boolean {
  if (keys.length === 0) return true
  const heroKeys = championKeys(hero)
  const codeFirst = String(hero.itemCode || '').split(/[,|]/)[0].trim().toLowerCase()
  return keys.some(key => heroKeys.includes(key) || codeFirst === key)
}

// 无色/无标记卡牌视为通用卡，可加入任意色组构筑
function cardColorsAllowed(card: PoolCard, allowedColors: Set<string>): boolean {
  const colors = card.colorIdentity || []
  return colors.length === 0 || colors.every(color => allowedColors.has(color))
}

const COLOR_LABELS: Record<string, string> = {
  red: '红', orange: '橙', yellow: '黄', green: '绿', blue: '蓝', purple: '紫', colorless: '无色',
}

function totalOf(entries: DeckEntry[]) {
  return entries.reduce((sum, e) => sum + (e.quantity || 0), 0)
}

function matchesColor(card: PoolCard, color: string) {
  if (!color) return true
  const aliases = COLOR_ALIASES[color] || [color]
  return (card.colorIdentity || []).some(c => aliases.includes(String(c).toLowerCase()) || aliases.includes(c))
}

export function DeckBuilderWizard({ deck, onDone, onCancel }: Props) {
  const [step, setStep] = useState(1)
  const [name, setName] = useState(deck?.name || '')
  const [format, setFormat] = useState(deck?.format || 'casual')
  const [legendId, setLegendId] = useState('')
  const [heroId, setHeroId] = useState('')
  const [mainDeck, setMainDeck] = useState<DeckEntry[]>([])
  const [runes, setRunes] = useState<DeckEntry[]>([])
  const [battlefield, setBattlefield] = useState<DeckEntry[]>([])
  const [sideDeck, setSideDeck] = useState<DeckEntry[]>([])
  const [initialized, setInitialized] = useState(false)
  const [detailCard, setDetailCard] = useState<PoolCard | null>(null)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [costFilter, setCostFilter] = useState('全部')
  const [keywordFilter, setKeywordFilter] = useState<string[]>([])
  const [colorFilter, setColorFilter] = useState('')
  const [saving, setSaving] = useState(false)
  const [useInventory, setUseInventory] = useState(false)

  const queryClient = useQueryClient()
  const deckGame = deck?.game || 'rune'
  const { data: poolData, isLoading } = useQuery({
    queryKey: ['cardPool', deckGame],
    queryFn: () => inventoryService.getCardPool({ gameType: deckGame }),
  })

  const cards: PoolCard[] = poolData?.data || []
  const cardById = useMemo(() => new Map(cards.map(c => [c.id, c])), [cards])
  const hasPropertyData = cards.some(c => c.cardProperty)

  // 部分特殊版本传奇卡缺少 tags，用同名卡补全角色键
  const legendKeys = useMemo(() => {
    const legend = cardById.get(legendId)
    const own = championKeys(legend)
    if (own.length > 0 || !legend) return own
    const related = cards.filter(card =>
      card.itemName === legend.itemName ||
      (legend.itemCode && card.itemCode === legend.itemCode)
    )
    return [...new Set(related.flatMap(championKeys))]
  }, [legendId, cardById, cards])

  // 主卡组/符文按传奇卡色组锁定（无色卡始终可用）
  const legendColorSet = useMemo(() => {
    const legend = cardById.get(legendId)
    return new Set([...(legend?.colorIdentity || []), 'colorless'])
  }, [legendId, cardById])

  // 从已有卡组回填（等卡池加载后识别英雄位）
  useEffect(() => {
    if (!initialized && cards.length > 0) {
      if (deck) {
        setLegendId(String(deck.legend?.[0]?.card || ''))
        const allMain = (deck.mainDeck || []).map(e => ({ card: String(e.card), quantity: e.quantity, slot: 'mainDeck' }))
        const hero = allMain.find(e => cardById.get(e.card)?.cardProperty === '英雄')
        if (hero) {
          setHeroId(hero.card)
          setMainDeck(allMain.filter(e => e.card !== hero.card))
        } else {
          setMainDeck(allMain)
        }
        setRunes((deck.runes || []).map(e => ({ card: String(e.card), quantity: e.quantity, slot: 'runes' })))
        setBattlefield((deck.battlefield || []).map(e => ({ card: String(e.card), quantity: e.quantity, slot: 'battlefield' })))
        setSideDeck((deck.sideDeck || []).map(e => ({ card: String(e.card), quantity: e.quantity, slot: 'sideDeck' })))
      }
      setInitialized(true)
    }
  }, [cards.length, cardById, deck, initialized])

  // 更换传奇卡后，清除不再匹配的英雄
  useEffect(() => {
    if (!initialized) return
    if (!legendId) {
      if (heroId) setHeroId('')
      return
    }
    const legend = cardById.get(legendId)
    const hero = cardById.get(heroId)
    if (legend && hero && !heroMatchesKeys(hero, legendKeys)) setHeroId('')
  }, [initialized, legendId, heroId, cardById, legendKeys])

  // 更换传奇卡时移除主卡组/符文中不属于该色组的卡牌
  useEffect(() => {
    if (!initialized || !legendId) return
    const isAllowed = (cardId: string) => {
      const card = cardById.get(cardId)
      return card ? cardColorsAllowed(card, legendColorSet) : false
    }
    setMainDeck(prev => {
      const next = prev.filter(entry => isAllowed(entry.card))
      return next.length === prev.length ? prev : next
    })
    setRunes(prev => {
      const next = prev.filter(entry => isAllowed(entry.card))
      return next.length === prev.length ? prev : next
    })
  }, [initialized, legendId, legendColorSet, cardById])

  const mainEntries: DeckEntry[] = useMemo(() => {
    const hero = heroId ? [{ card: heroId, quantity: 1, slot: 'mainDeck' }] : []
    return [...hero, ...mainDeck]
  }, [heroId, mainDeck])

  const counts = useMemo(() => {
    const nameCounts = new Map<string, number>()
    let exclusive = 0
    for (const entry of [...mainEntries, ...sideDeck]) {
      const card = cardById.get(entry.card)
      const key = card?.itemName || entry.card
      nameCounts.set(key, (nameCounts.get(key) || 0) + entry.quantity)
      if (card?.cardProperty === '专属') exclusive += entry.quantity
    }
    return { nameCounts, exclusive, maxSameName: Math.max(0, ...nameCounts.values()) }
  }, [mainEntries, sideDeck, cardById])

  const errors = useMemo(() => {
    const list: string[] = []
    if (!legendId) list.push('请选择 1 张传奇卡')
    if (!heroId) list.push('请选择 1 张英雄卡')
    if (totalOf(mainEntries) !== 40) list.push(`主卡组需要 40 张（当前 ${totalOf(mainEntries)}）`)
    if (totalOf(runes) !== 12) list.push(`符文需要 12 张（当前 ${totalOf(runes)}）`)
    if (totalOf(battlefield) !== 3) list.push(`战场需要 3 张（当前 ${totalOf(battlefield)}）`)
    if (totalOf(sideDeck) > 10) list.push('备牌最多 10 张')
    if (counts.maxSameName > MAX_COPIES) list.push(`同名卡（主牌+备牌）最多 3 张，当前最多 ${counts.maxSameName} 张`)
    if (counts.exclusive > 3) list.push(`专属卡全卡组合计最多 3 张（当前 ${counts.exclusive}）`)
    if (useInventory) {
      const allEntries = [
        ...(legendId ? [{ card: legendId, quantity: 1 }] : []),
        ...mainEntries,
        ...sideDeck,
      ]
      const invalid = allEntries.find(entry => {
        const owned = cardById.get(entry.card)?.ownedQuantity || 0
        return owned <= 0 || entry.quantity > owned
      })
      if (invalid) {
        const owned = cardById.get(invalid.card)?.ownedQuantity || 0
        const cardName = cardById.get(invalid.card)?.itemName || '卡牌'
        list.push(owned <= 0 ? `「${cardName}」不在你的电子卡册中` : `「${cardName}」电子卡册仅有 ${owned} 张，卡组中使用了 ${invalid.quantity} 张`)
      }
    }
    if (!name.trim()) list.push('请填写卡组名称')
    return list
  }, [legendId, heroId, mainEntries, runes, battlefield, sideDeck, counts, name, useInventory, cardById])

  const currentStep = STEPS[step - 1]

  const stepCards = useMemo(() => {
    const allowedBySlot: Record<SlotKey, string[]> = {
      legend: ['传奇'],
      hero: ['英雄'],
      mainDeck: ['单位', '英雄', '法术', '装备', '专属'],
      sideDeck: ['单位', '英雄', '法术', '装备', '专属'],
      runes: ['符文'],
      battlefield: ['战场'],
    }
    return cards.filter(card => {
      if (currentStep.key === 'hero' && legendId) {
        if (!heroMatchesKeys(card, legendKeys)) return false
      }
      if ((currentStep.key === 'mainDeck' || currentStep.key === 'runes') && legendId) {
        if (!cardColorsAllowed(card, legendColorSet)) return false
      }
      if (useInventory && (card.ownedQuantity || 0) <= 0) return false
      if (hasPropertyData && !allowedBySlot[currentStep.key].includes(card.cardProperty)) return false
      if (!matchesColor(card, colorFilter)) return false
      if (typeFilter && card.cardProperty !== typeFilter) return false
      if (costFilter !== '全部') {
        const cost = card.manaCost || 0
        if (costFilter === '9+' ? cost < 9 : cost !== Number(costFilter)) return false
      }
      if (keywordFilter.length > 0 && !keywordFilter.every(k => (card.keywords || []).includes(k))) return false
      if (search) {
        const term = search.toLowerCase()
        if (!card.itemName.toLowerCase().includes(term) && !card.itemNo.toLowerCase().includes(term)) return false
      }
      return true
    })
  }, [cards, hasPropertyData, currentStep.key, legendId, legendKeys, legendColorSet, colorFilter, typeFilter, costFilter, keywordFilter, search, useInventory])

  const entriesFor = (slot: SlotKey): DeckEntry[] => {
    if (slot === 'mainDeck') return mainDeck
    if (slot === 'sideDeck') return sideDeck
    if (slot === 'runes') return runes
    if (slot === 'battlefield') return battlefield
    return []
  }

  const setEntries = (slot: SlotKey, next: DeckEntry[]) => {
    if (slot === 'mainDeck') setMainDeck(next)
    else if (slot === 'sideDeck') setSideDeck(next)
    else if (slot === 'runes') setRunes(next)
    else if (slot === 'battlefield') setBattlefield(next)
  }

  const limitFor = (slot: SlotKey): number => {
    if (slot === 'legend' || slot === 'hero') return 1
    if (slot === 'mainDeck') return 39
    if (slot === 'runes') return 12
    if (slot === 'battlefield') return 3
    return 10
  }

  const changeQuantity = (cardId: string, delta: number) => {
    const slot = currentStep.key
    if (slot === 'legend' || slot === 'hero') {
      if (delta > 0 && useInventory && (cardById.get(cardId)?.ownedQuantity || 0) <= 0) {
        toast.warning('你的电子卡册中没有这张卡')
        return
      }
      const target = delta > 0 ? cardId : ''
      if (slot === 'legend') setLegendId(target)
      else {
        setHeroId(target)
        setMainDeck(prev => prev.filter(e => e.card !== cardId))
      }
      return
    }

    const current = entriesFor(slot)
    const existing = current.find(e => e.card === cardId)
    const nextQty = (existing?.quantity || 0) + delta
    const max = limitFor(slot)
    const total = totalOf(current)

    if (nextQty < 1) {
      setEntries(slot, current.filter(e => e.card !== cardId))
      return
    }
    if (total + delta > max) {
      toast.warning(`该分区最多 ${max} 张`)
      return
    }
    if (nextQty > MAX_COPIES && slot !== 'runes') {
      toast.warning(`同名卡最多 ${MAX_COPIES} 张`)
      return
    }
    // 同名卡限制按卡名统计：不同编号/异图/重印视为同一张卡
    if (delta > 0 && slot !== 'runes') {
      const targetName = cardById.get(cardId)?.itemName || cardId
      const currentNameQty = [...mainEntries, ...sideDeck].reduce((sum, entry) => {
        const name = cardById.get(entry.card)?.itemName || entry.card
        return name === targetName ? sum + entry.quantity : sum
      }, 0)
      if (currentNameQty + delta > MAX_COPIES) {
        toast.warning(`「${targetName}」同名卡最多 ${MAX_COPIES} 张（不同编号/异图同样计入）`)
        return
      }
    }
    if (delta > 0 && useInventory) {
      const owned = cardById.get(cardId)?.ownedQuantity || 0
      if (nextQty > owned) {
        toast.warning(`你的电子卡册中只有 ${owned} 张「${cardById.get(cardId)?.itemName || '该卡'}」`)
        return
      }
    }

    setEntries(slot, existing
      ? current.map(e => e.card === cardId ? { ...e, quantity: nextQty } : e)
      : [...current, { card: cardId, quantity: 1, slot }])
  }

  const quantityOf = (cardId: string) => {
    if (currentStep.key === 'legend') return legendId === cardId ? 1 : 0
    if (currentStep.key === 'hero') return heroId === cardId ? 1 : 0
    return entriesFor(currentStep.key).find(e => e.card === cardId)?.quantity || 0
  }

  const save = useMutation({
    mutationFn: async () => {
      const payload: Partial<Deck> = {
        name: name.trim(),
        // 编辑时保留原卡组 IP，新建固定为当前唯一支持的符文战场
        game: deck?.game || 'rune',
        type: 'building',
        format,
        legend: legendId ? [{ card: legendId, quantity: 1, slot: 'legend' }] : [],
        mainDeck: mainEntries,
        runes,
        battlefield,
        sideDeck,
        tokens: [],
        isPublic: deck?.isPublic || false,
        builtFromInventory: useInventory,
      }
      if (deck?._id) return deckService.update(deck._id, payload)
      return deckService.create(payload)
    },
    onSuccess: (result: any) => {
      queryClient.invalidateQueries({ queryKey: ['decks'] })
      queryClient.invalidateQueries({ queryKey: ['decks', 'collection', 'public'] })
      queryClient.invalidateQueries({ queryKey: ['decks', 'building'] })
      // 编辑已有卡组时立即用后端返回数据刷新详情，并失效缓存触发重拉，避免详情页显示旧数据
      if (deck?._id) {
        queryClient.setQueryData(['deck', deck._id], result)
        queryClient.invalidateQueries({ queryKey: ['deck', deck._id] })
      }
      queryClient.invalidateQueries({ queryKey: ['inventory'], exact: false })
      queryClient.invalidateQueries({ queryKey: ['inventoryStats'] })
      queryClient.invalidateQueries({ queryKey: ['deckUsage'] })
      queryClient.invalidateQueries({ queryKey: ['tradeUsage'] })
      toast.success(useInventory ? '卡组已保存，已从电子卡册扣除卡牌' : '卡组已保存')
      onDone()
    },
    onError: (error: any) => {
      const msg = error.response?.data?.errors?.[0]?.msg || error.response?.data?.message || '保存失败'
      toast.error(msg)
    },
  })

  const handleSave = () => {
    if (errors.length > 0) {
      toast.error(errors[0])
      return
    }
    setSaving(true)
    save.mutateAsync().finally(() => setSaving(false))
  }

  const resetFilters = () => {
    setSearch('')
    setTypeFilter('')
    setCostFilter('全部')
    setKeywordFilter([])
    setColorFilter('')
  }

  const toggleKeyword = (keyword: string) => {
    setKeywordFilter(prev => prev.includes(keyword) ? prev.filter(k => k !== keyword) : [...prev, keyword])
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={onCancel}><ChevronLeft className="w-4 h-4 mr-1" />返回</Button>
          <div>
            <h2 className="text-xl font-bold">{deck ? '编辑卡组' : '新建构筑'}</h2>
            <p className="text-sm text-muted-foreground">
              传奇: {legendId ? cardById.get(legendId)?.itemName || '已选择' : '未选择'} | 英雄: {heroId ? cardById.get(heroId)?.itemName || '已选择' : '未选择'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Input className="w-44" placeholder="卡组名称" value={name} onChange={e => setName(e.target.value)} />
          <Button size="sm" onClick={handleSave} disabled={saving || errors.length > 0}>
            <Save className="w-4 h-4 mr-1" />{saving ? '保存中...' : '保存卡组'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
        {STEPS.map((item, index) => (
          <button
            key={item.key}
            type="button"
            onClick={() => { setStep(index + 1); resetFilters() }}
            className={cn(
              'rounded-lg border px-2 py-2 text-sm transition-colors',
              step === index + 1 ? 'border-primary bg-primary/10 font-semibold' : 'border-border hover:bg-muted/50',
            )}
          >
            <span className="text-muted-foreground mr-1">{index + 1}</span>{item.label}
          </button>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>{currentStep.label}</CardTitle>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {currentStep.key === 'mainDeck' && <Badge variant={totalOf(mainEntries) === 40 ? 'default' : 'secondary'}>主卡组 {totalOf(mainEntries)}/40</Badge>}
              {currentStep.key === 'runes' && <Badge variant={totalOf(runes) === 12 ? 'default' : 'secondary'}>符文 {totalOf(runes)}/12</Badge>}
              {currentStep.key === 'battlefield' && <Badge variant={totalOf(battlefield) === 3 ? 'default' : 'secondary'}>战场 {totalOf(battlefield)}/3</Badge>}
              {currentStep.key === 'sideDeck' && <Badge variant={totalOf(sideDeck) <= 10 ? 'default' : 'destructive'}>备牌 {totalOf(sideDeck)}/10</Badge>}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {['legend', 'hero', 'battlefield'].includes(currentStep.key) && (
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <Info className="w-3 h-3" />右键 / 长按卡牌可查看详情
            </p>
          )}

          {currentStep.key === 'hero' && legendId && (
            <p className="text-xs text-primary flex items-center gap-1">
              <Info className="w-3 h-3" />仅显示与传奇卡「{cardById.get(legendId)?.itemName || ''}」匹配的英雄卡
            </p>
          )}

          {(currentStep.key === 'mainDeck' || currentStep.key === 'runes') && legendId && legendColorSet.size > 1 && (
            <p className="text-xs text-primary flex items-center gap-1">
              <Info className="w-3 h-3" />色组已由传奇卡锁定：
              {[...legendColorSet]
                .filter(color => color !== 'colorless')
                .map(color => COLOR_LABELS[color] || color)
                .join(' / ')}
              （无色卡仍可使用）
            </p>
          )}

          {currentStep.key === 'mainDeck' && heroId && (
            <div className="flex items-center justify-between rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2">
              <div className="flex items-center gap-2">
                <Badge variant="outline">英雄专用位</Badge>
                <span className="font-medium">{cardById.get(heroId)?.itemName || '英雄卡'}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">×1（已锁定）</span>
                <Button variant="ghost" size="icon" onClick={() => { setHeroId(''); setStep(2) }}><X className="w-4 h-4" /></Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-2 top-2.5 text-muted-foreground" />
              <Input className="pl-8 w-52" placeholder="搜索卡牌 / 编号" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className="h-9 rounded-md border border-border bg-background px-2 text-sm">
              {TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <select value={costFilter} onChange={e => setCostFilter(e.target.value)} className="h-9 rounded-md border border-border bg-background px-2 text-sm">
              {COST_OPTIONS.map(o => <option key={o} value={o}>费用 {o}</option>)}
            </select>
            {['legend', 'hero'].includes(currentStep.key) && (
              <select value={colorFilter} onChange={e => setColorFilter(e.target.value)} className="h-9 rounded-md border border-border bg-background px-2 text-sm">
                <option value="">全部颜色</option>
                {COLOR_OPTIONS.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
            <Button
              variant={useInventory ? 'default' : 'outline'}
              size="sm"
              onClick={() => setUseInventory(value => !value)}
            >
              使用我的库存：{useInventory ? '是' : '否'}
            </Button>
            <Badge className={useInventory ? 'bg-blue-600' : 'bg-purple-600'}>
              {useInventory ? '将标记为「卡组」' : '将标记为「构筑」'}
            </Badge>
            <Button variant="ghost" size="sm" onClick={resetFilters}>重置</Button>
          </div>

          <p className="text-xs text-muted-foreground flex items-center gap-1">
            <Info className="w-3 h-3" />
            {useInventory
              ? '使用电子卡册中的卡牌构筑，每种卡不超过持有量；保存后标记为「卡组」，卡牌从卡册扣除。'
              : '使用全局卡牌库构筑，不占用电子卡册；保存后标记为「构筑」，删除不影响卡册。'}
          </p>

          {['mainDeck', 'sideDeck'].includes(currentStep.key) && (
            <div className="flex flex-wrap gap-1.5">
              <span className="text-xs text-muted-foreground mr-1 self-center">关键词</span>
              {KEYWORDS.map(k => (
                <button
                  key={k}
                  type="button"
                  onClick={() => toggleKeyword(k)}
                  className={cn('rounded-full border px-2 py-0.5 text-xs', keywordFilter.includes(k) ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50')}
                >
                  {k}
                </button>
              ))}
            </div>
          )}

          {isLoading ? (
            <div className="py-10 text-center text-muted-foreground">加载卡牌库…</div>
          ) : stepCards.length === 0 ? (
            <div className="py-10 text-center text-muted-foreground">没有符合条件的卡牌</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
              {stepCards.map(card => {
                const qty = quantityOf(card.id)
                const isSelected = qty > 0
                return (
                  <div
                    key={card.id}
                    onContextMenu={e => { e.preventDefault(); setDetailCard(card) }}
                    className={cn('flex items-center gap-3 rounded-lg border p-2', isSelected ? 'border-primary bg-primary/5' : 'border-border')}
                  >
                    <button type="button" onClick={() => setDetailCard(card)} className="w-12 h-16 shrink-0 overflow-hidden rounded bg-muted flex items-center justify-center">
                      {card.images?.[0]
                        ? <img src={proxiedImageUrl(card.images[0])} alt={card.itemName} loading="lazy" decoding="async" onError={(e) => { const img = e.currentTarget; if (!img.src.endsWith('/card-placeholder.svg')) img.src = '/card-placeholder.svg' }} className="object-cover w-full h-full" />
                        : <span className="text-[10px] text-muted-foreground">无图</span>}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 flex-wrap">
                        <Badge variant="outline" className="text-xs">{card.manaCost ?? 0}</Badge>
                        <span className="font-medium truncate">{card.itemName}</span>
                        {card.cardProperty && <Badge variant="secondary" className="text-[10px]">{card.cardProperty}</Badge>}
                      </div>
                      <div className="text-xs text-muted-foreground truncate">
                        {card.itemNo} · {card.originalRarity || card.rarity} · 拥有 {card.ownedQuantity}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button variant="outline" size="icon" className="h-7 w-7" onClick={() => changeQuantity(card.id, -1)} disabled={qty === 0}><Minus className="w-3 h-3" /></Button>
                      <span className="w-6 text-center text-sm font-medium">{qty}</span>
                      <Button variant="outline" size="icon" className="h-7 w-7" onClick={() => changeQuantity(card.id, 1)}><Plus className="w-3 h-3" /></Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {errors.length > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
          <div className="font-medium mb-1">完成以下项目后可保存：</div>
          <ul className="list-disc pl-5 text-muted-foreground">
            {errors.slice(0, 6).map(e => <li key={e}>{e}</li>)}
          </ul>
        </div>
      )}

      <div className="flex items-center justify-between">
        <Button variant="outline" onClick={() => setStep(s => Math.max(1, s - 1))} disabled={step === 1}>
          <ChevronLeft className="w-4 h-4 mr-1" />上一步
        </Button>
        {step < STEPS.length
          ? <Button onClick={() => { setStep(s => s + 1); resetFilters() }}>下一步<ChevronRight className="w-4 h-4 ml-1" /></Button>
          : <Button onClick={handleSave} disabled={saving || errors.length > 0}>保存卡组</Button>}
      </div>

      <Dialog open={!!detailCard} onOpenChange={open => !open && setDetailCard(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{detailCard?.itemName}</DialogTitle>
            <DialogDescription>{detailCard?.itemNo} · {detailCard?.originalRarity || detailCard?.rarity}</DialogDescription>
          </DialogHeader>
          {detailCard && (
            <div className="space-y-3">
              {detailCard.images?.[0] && <img src={proxiedImageUrl(detailCard.images[0])} alt={detailCard.itemName} loading="lazy" decoding="async" onError={(e) => { const img = e.currentTarget; if (!img.src.endsWith('/card-placeholder.svg')) img.src = '/card-placeholder.svg' }} className="mx-auto max-h-72 rounded-lg object-contain" />}
              <div className="flex flex-wrap gap-2 text-sm">
                <Badge variant="outline">费用 {detailCard.manaCost ?? 0}</Badge>
                {detailCard.cardProperty && <Badge>{detailCard.cardProperty}</Badge>}
                <Badge variant="secondary">拥有 {detailCard.ownedQuantity}</Badge>
              </div>
              {detailCard.keywords?.length > 0 && (
                <div className="text-sm"><span className="text-muted-foreground">关键词：</span>{detailCard.keywords.join('、')}</div>
              )}
              {detailCard.description && <p className="text-sm text-muted-foreground">{detailCard.description}</p>}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
