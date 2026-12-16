import { useEffect, useMemo, useRef, useState } from 'react'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'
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

// 影之诗进化对决：主战者 → 主卡组(40~50) → 进化卡组(≤10) → TOKEN(无数量限制)
// 复用 Deck 既有字段：legend=主战者(1)、mainDeck=主卡组、sideDeck=进化卡组、tokens=TOKEN
type StepKey = 'leader' | 'mainDeck' | 'evolveDeck' | 'token'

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

const STEPS: { key: StepKey; label: string }[] = [
  { key: 'leader', label: '主战者' },
  { key: 'mainDeck', label: '主卡组' },
  { key: 'evolveDeck', label: '进化卡组' },
  { key: 'token', label: 'TOKEN' },
]

const COST_OPTIONS = ['全部', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9+']
const MAX_COPIES = 3
const MAIN_MIN = 40
const MAIN_MAX = 50
const EVOLVE_MAX = 10

const totalOf = (entries: DeckEntry[]) => entries.reduce((sum, e) => sum + (e.quantity || 0), 0)

// 进化卡组允许的标签：含「进化」或「上级」（随从·进化/护符·进化/随从·上级/法术·上级）
const isEvolveCardType = (type = '') => type.includes('进化') || type.includes('上级')

// 联动主战判定：setName 以 CP/CSD/DSD/ETD 开头
const SVE_LINKAGE_PREFIXES = ['CP', 'CSD', 'DSD', 'ETD']
const isSveLinkageSet = (setName = '') => SVE_LINKAGE_PREFIXES.some(p => setName.startsWith(p))
// 同一联动 IP 可互通的卡盒（与后端 utils/constants.js 保持一致）
// ECP 为对应 CP 盒的补强盒（不含主战者），归入同一 IP
const SVE_LINKAGE_IP_SETS: Record<string, string[]> = {
  '赛马娘': ['CP01', 'CSD01', 'ECP01'],
  '偶像大师': ['CP02', 'CSD02a', 'CSD02b', 'CSD02c', 'ECP02'],
  '卡片战斗先导者': ['CP03', 'CSD03a', 'CSD03b'],
  '公主连结': ['CP04'],
  '碧蓝幻想': ['CP05'],
}
// 联动 IP 也可作为卡组职业选项（与卡册筛选、对战工具保持同一套命名）
const SVE_LINKAGE_PROFESSIONS = Object.keys(SVE_LINKAGE_IP_SETS)
const isSveLinkageProfession = (profession = '') => SVE_LINKAGE_PROFESSIONS.includes(profession)
const getSveLinkageSets = (setName = '') => {
  for (const sets of Object.values(SVE_LINKAGE_IP_SETS)) {
    if (sets.includes(setName)) return sets
  }
  return setName ? [setName] : []
}

export function ShadowverseBuilderWizard({ deck, onDone, onCancel }: Props) {
  const [step, setStep] = useState(1)
  const [name, setName] = useState(deck?.name || '')
  const [format, setFormat] = useState(deck?.format || 'casual')
  const [leaderId, setLeaderId] = useState('')
  const [deckProfession, setDeckProfession] = useState('')
  const [mainDeck, setMainDeck] = useState<DeckEntry[]>([])
  const [evolveDeck, setEvolveDeck] = useState<DeckEntry[]>([])
  const [tokens, setTokens] = useState<DeckEntry[]>([])
  const [initialized, setInitialized] = useState(false)
  const [detailCard, setDetailCard] = useState<PoolCard | null>(null)
  const [search, setSearch] = useState('')
  const [costFilter, setCostFilter] = useState('全部')
  const [typeFilter, setTypeFilter] = useState('')
  const [useInventory, setUseInventory] = useState(false)
  const [saving, setSaving] = useState(false)

  const queryClient = useQueryClient()
  const { data: poolData, isLoading } = useQuery({
    queryKey: ['cardPool', 'shadowverse-evolve'],
    queryFn: () => inventoryService.getCardPool({ gameType: 'shadowverse-evolve' }),
  })

  const cards: PoolCard[] = poolData?.data || []
  const cardById = useMemo(() => new Map(cards.map(c => [c.id, c])), [cards])
  const leader = cardById.get(leaderId)
  const leaderProfession = leader?.profession || ''
  // 联动主战：按卡盒判定；可用卡盒为同一 IP 的多盒；职业用用户所选卡组职业
  const isLinkage = isSveLinkageSet(leader?.setName || '')
  const allowedSets = isLinkage ? getSveLinkageSets(leader?.setName || '') : []
  const effectiveProfession = isLinkage ? deckProfession : leaderProfession
  // 联动职业（IP）由卡盒集合约束，不再按卡牌的基础职业过滤
  const professionMatches = (cardProfession = '') => {
    if (!effectiveProfession || isSveLinkageProfession(effectiveProfession)) return true
    const p = cardProfession || ''
    return !p || p === '中立' || p === effectiveProfession
  }

  // 职业选项：卡池中的主战者职业 + 联动 IP 专属职业
  const professions = useMemo(() => {
    const set = new Set<string>()
    cards.filter(c => c.itemType === '主战者' && c.profession).forEach(c => set.add(c.profession!))
    const base = [...set].sort((a, b) => a.localeCompare(b, 'zh-CN'))
    return [...base, ...SVE_LINKAGE_PROFESSIONS.filter(p => !base.includes(p))]
  }, [cards])

  // 从已有卡组回填（等卡池加载后）
  useEffect(() => {
    if (!initialized && cards.length > 0) {
      if (deck) {
        setLeaderId(String(deck.legend?.[0]?.card || ''))
        setDeckProfession(deck.deckProfession || '')
        setMainDeck((deck.mainDeck || []).map(e => ({ card: String(e.card), quantity: e.quantity, slot: 'mainDeck' })))
        setEvolveDeck((deck.sideDeck || []).map(e => ({ card: String(e.card), quantity: e.quantity, slot: 'evolveDeck' })))
        setTokens((deck.tokens || []).map(e => ({ card: String(e.card), quantity: e.quantity, slot: 'token' })))
        setUseInventory(deck.builtFromInventory === true)
      }
      setInitialized(true)
    }
  }, [cards.length, deck, initialized])

  // 切换主战者时：联动主战重置职业选择，职业主战则沿用主战者职业（无需手选）
  const prevLeaderRef = useRef('')
  useEffect(() => {
    if (!initialized) return
    if (prevLeaderRef.current && prevLeaderRef.current !== leaderId) {
      setDeckProfession('')
    }
    prevLeaderRef.current = leaderId
  }, [initialized, leaderId])

  // 主战者/卡组职业/联动盒变化后，清除主卡组与进化卡组中不符合筛选的卡
  useEffect(() => {
    if (!initialized) return
    if (!isLinkage && !leaderProfession) return
    if (isLinkage && !deckProfession) return
    const keep = (cardId: string) => {
      const c = cardById.get(cardId)
      if (!c) return false
      const profOk = professionMatches(c.profession)
      const setOk = !isLinkage || !c.setName || allowedSets.includes(c.setName)
      return profOk && setOk
    }
    setMainDeck(prev => {
      const next = prev.filter(e => keep(e.card))
      return next.length === prev.length ? prev : next
    })
    setEvolveDeck(prev => {
      const next = prev.filter(e => keep(e.card))
      return next.length === prev.length ? prev : next
    })
  }, [initialized, isLinkage, leaderProfession, deckProfession, effectiveProfession, cards])

  const counts = useMemo(() => {
    const mainCounts = new Map<string, number>()
    const evolveCounts = new Map<string, number>()
    for (const entry of mainDeck) {
      const key = cardById.get(entry.card)?.itemName || entry.card
      mainCounts.set(key, (mainCounts.get(key) || 0) + entry.quantity)
    }
    for (const entry of evolveDeck) {
      const key = cardById.get(entry.card)?.itemName || entry.card
      evolveCounts.set(key, (evolveCounts.get(key) || 0) + entry.quantity)
    }
    return {
      mainCounts,
      evolveCounts,
      mainMax: Math.max(0, ...mainCounts.values()),
      evolveMax: Math.max(0, ...evolveCounts.values()),
    }
  }, [mainDeck, evolveDeck, cardById])

  const errors = useMemo(() => {
    const list: string[] = []
    if (!leaderId) list.push('请选择 1 张主战者')
    if (isLinkage && !deckProfession) list.push('联动主战需要选择卡组职业')
    const mainTotal = totalOf(mainDeck)
    if (mainTotal < MAIN_MIN || mainTotal > MAIN_MAX) list.push(`主卡组需要 ${MAIN_MIN}~${MAIN_MAX} 张（当前 ${mainTotal}）`)
    if (totalOf(evolveDeck) > EVOLVE_MAX) list.push(`进化卡组最多 ${EVOLVE_MAX} 张（当前 ${totalOf(evolveDeck)}）`)
    if (counts.mainMax > MAX_COPIES) list.push(`主卡组同名卡最多 ${MAX_COPIES} 张（当前最多 ${counts.mainMax} 张）`)
    if (counts.evolveMax > MAX_COPIES) list.push(`进化卡组同名卡最多 ${MAX_COPIES} 张（当前最多 ${counts.evolveMax} 张）`)
    if (useInventory) {
      const all = [
        ...(leaderId ? [{ card: leaderId, quantity: 1 }] : []),
        ...mainDeck,
        ...evolveDeck,
      ]
      const invalid = all.find(e => {
        const owned = cardById.get(e.card)?.ownedQuantity || 0
        return owned <= 0 || e.quantity > owned
      })
      if (invalid) {
        const owned = cardById.get(invalid.card)?.ownedQuantity || 0
        const cardName = cardById.get(invalid.card)?.itemName || '卡牌'
        list.push(owned <= 0 ? `「${cardName}」不在你的电子卡册中` : `「${cardName}」电子卡册仅有 ${owned} 张，卡组中使用了 ${invalid.quantity} 张`)
      }
    }
    if (!name.trim()) list.push('请填写卡组名称')
    return list
  }, [leaderId, isLinkage, deckProfession, mainDeck, evolveDeck, counts, name, useInventory, cardById])

  const currentStep = STEPS[step - 1]

  const stepCards = useMemo(() => {
    return cards.filter(card => {
      // 按步骤限定卡牌类型
      if (currentStep.key === 'leader' && card.itemType !== '主战者') return false
      if (currentStep.key === 'mainDeck') {
        // 进化/上级卡归入进化卡组，代币与其他卡分别归入 TOKEN，均不放主卡组
        if (card.itemType === '主战者' || isEvolveCardType(card.itemType) || card.itemType.includes('代币')) return false
        if (card.itemType === '其他') return false
        if (!['随从', '法术', '护符'].some(t => card.itemType.startsWith(t))) return false
      }
      if (currentStep.key === 'evolveDeck') {
        // 进化卡组允许「随从·进化/护符·进化/随从·上级/法术·上级」
        if (!isEvolveCardType(card.itemType)) return false
      }
      if (currentStep.key === 'token') {
        // TOKEN 收纳「其他」标签卡
        if (card.itemType !== '其他') return false
      }
      // 职业 + 联动盒限制：主卡组/进化卡组
      if (currentStep.key === 'mainDeck' || currentStep.key === 'evolveDeck') {
        // 联动盒限制：联动主战只能用同一 IP 盒内的卡
        if (isLinkage && card.setName && !allowedSets.includes(card.setName)) return false
        // 职业限制：职业主战用主战者职业，联动主战用所选卡组职业；均为所选职业 + 中立
        if (!professionMatches(card.profession)) return false
      }
      if (useInventory && (card.ownedQuantity || 0) <= 0) return false
      if (typeFilter && card.itemType !== typeFilter) return false
      if (costFilter !== '全部') {
        const cost = card.manaCost || 0
        const n = parseInt(costFilter, 10)
        if (costFilter === '9+' ? cost < 9 : cost !== n) return false
      }
      if (search.trim()) {
        const term = search.trim().toLowerCase()
        if (!card.itemName.toLowerCase().includes(term) && !card.itemNo.toLowerCase().includes(term)) return false
      }
      return true
    })
  }, [cards, currentStep.key, isLinkage, allowedSets.join('|'), effectiveProfession, useInventory, typeFilter, costFilter, search])

  const resetFilters = () => { setSearch(''); setCostFilter('全部'); setTypeFilter('') }

  const qtyOf = (cardId: string) => {
    if (currentStep.key === 'leader') return leaderId === cardId ? 1 : 0
    if (currentStep.key === 'mainDeck') return mainDeck.find(e => e.card === cardId)?.quantity || 0
    if (currentStep.key === 'token') return tokens.find(e => e.card === cardId)?.quantity || 0
    return evolveDeck.find(e => e.card === cardId)?.quantity || 0
  }

  const changeQty = (cardId: string, delta: number) => {
    if (currentStep.key === 'leader') {
      if (delta > 0) setLeaderId(cardId)
      return
    }
    // TOKEN 无数量限制：不校验库存与同名上限
    if (currentStep.key === 'token') {
      setTokens(prev => {
        const found = prev.find(e => e.card === cardId)
        const nextQty = Math.max(0, (found?.quantity || 0) + delta)
        if (!found) return nextQty > 0 ? [...prev, { card: cardId, quantity: nextQty, slot: 'token' }] : prev
        if (nextQty === 0) return prev.filter(e => e.card !== cardId)
        return prev.map(e => e.card === cardId ? { ...e, quantity: nextQty } : e)
      })
      return
    }
    const list = currentStep.key === 'mainDeck' ? mainDeck : evolveDeck
    const setter = currentStep.key === 'mainDeck' ? setMainDeck : setEvolveDeck
    const existing = list.find(e => e.card === cardId)
    const currentQty = existing?.quantity || 0
    const nextQty = Math.max(0, currentQty + delta)

    if (delta > 0) {
      const owned = cardById.get(cardId)?.ownedQuantity || 0
      if (useInventory && nextQty > owned) {
        toast.warning(`你的电子卡册中只有 ${owned} 张「${cardById.get(cardId)?.itemName || '该卡'}」`)
        return
      }
      const name = cardById.get(cardId)?.itemName || cardId
      const sameNameTotal = list.reduce((sum, e) => sum + ((cardById.get(e.card)?.itemName === name) ? e.quantity : 0), 0)
      if (nextQty + sameNameTotal - currentQty > MAX_COPIES) {
        toast.warning(`同名卡最多 ${MAX_COPIES} 张`)
        return
      }
    }
    setter(prev => {
      const found = prev.find(e => e.card === cardId)
      if (!found) return nextQty > 0 ? [...prev, { card: cardId, quantity: nextQty, slot: currentStep.key }] : prev
      if (nextQty === 0) return prev.filter(e => e.card !== cardId)
      return prev.map(e => e.card === cardId ? { ...e, quantity: nextQty } : e)
    })
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload: Partial<Deck> = {
        name: name.trim(),
        game: 'shadowverse-evolve',
        type: 'building',
        format,
        legend: leaderId ? [{ card: leaderId, quantity: 1, slot: 'leader' }] : [],
        deckProfession: isLinkage ? deckProfession : '',
        mainDeck,
        sideDeck: evolveDeck,
        battlefield: [],
        runes: [],
        tokens,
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
      if (deck?._id) {
        queryClient.setQueryData(['deck', deck._id], result)
        queryClient.invalidateQueries({ queryKey: ['deck', deck._id] })
      }
      queryClient.invalidateQueries({ queryKey: ['inventory'], exact: false })
      queryClient.invalidateQueries({ queryKey: ['inventoryStats'] })
      queryClient.invalidateQueries({ queryKey: ['deckUsage'] })
      toast.success(useInventory ? '影之诗卡组已保存，已从电子卡册扣除卡牌' : '影之诗构筑已保存')
      onDone()
    },
    onError: (error: any) => {
      const msg = error.response?.data?.errors?.map((e: any) => e.msg || e).join('；') || error.response?.data?.message || '保存失败'
      toast.error(msg)
    },
  })

  const handleSave = () => {
    if (errors.length > 0) { toast.error(errors[0]); return }
    saveMutation.mutate()
  }

  const saving_ = saveMutation.isPending || saving

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={onCancel}><ChevronLeft className="w-4 h-4 mr-1" />返回</Button>
          <div>
            <h2 className="text-xl font-bold">{deck ? '编辑影之诗卡组' : '新建影之诗构筑'}</h2>
            <p className="text-sm text-muted-foreground">
              主战者：{leader?.itemName || '未选择'} {leaderProfession && <Badge variant="outline" className="ml-1">{leaderProfession}</Badge>}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Input className="w-44" placeholder="卡组名称" value={name} onChange={e => setName(e.target.value)} />
          <Button size="sm" onClick={handleSave} disabled={saving_ || errors.length > 0}>
            <Save className="w-4 h-4 mr-1" />{saving_ ? '保存中...' : '保存卡组'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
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
              {currentStep.key === 'mainDeck' && (
                <Badge variant={totalOf(mainDeck) >= MAIN_MIN && totalOf(mainDeck) <= MAIN_MAX ? 'default' : 'secondary'}>
                  主卡组 {totalOf(mainDeck)}/{MAIN_MIN}~{MAIN_MAX}
                </Badge>
              )}
              {currentStep.key === 'evolveDeck' && (
                <Badge variant={totalOf(evolveDeck) <= EVOLVE_MAX ? 'default' : 'destructive'}>
                  进化卡组 {totalOf(evolveDeck)}/{EVOLVE_MAX}
                </Badge>
              )}
              {currentStep.key === 'token' && (
                <Badge variant="secondary">TOKEN {totalOf(tokens)} 张 · 无数量限制</Badge>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {currentStep.key === 'leader' && (
            <p className="text-xs text-primary flex items-center gap-1">
              <Info className="w-3 h-3" />选择主战者后，职业主战使用该职业 + 中立卡；联动主战需再选择卡组职业（含联动 IP 职业），且仅能用同一联动 IP 的卡盒
            </p>
          )}
          {currentStep.key === 'leader' && isLinkage && (
            <div className="flex items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2">
              <span className="text-sm font-medium">联动主战 · 选择卡组职业：</span>
              <select
                value={deckProfession}
                onChange={e => setDeckProfession(e.target.value)}
                className="h-9 rounded-md border border-border bg-background px-2 text-sm"
              >
                <option value="">请选择职业</option>
                {professions.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
              <span className="text-xs text-muted-foreground">可用卡盒：{allowedSets.join(' / ')}</span>
            </div>
          )}
          {currentStep.key === 'mainDeck' && (
            <p className="text-xs text-primary flex items-center gap-1">
              <Info className="w-3 h-3" />
              {isLinkage
                ? <>已按联动卡盒（{allowedSets.join('/')}）＋「{deckProfession || '未选职业'}」过滤{isSveLinkageProfession(deckProfession) ? '（联动 IP 职业不再按基础职业过滤）' : '职业 + 中立卡'}，40~50 张，同名最多 {MAX_COPIES} 张</>
                : <>已按「{leaderProfession}」职业 + 中立卡过滤，40~50 张，同名最多 {MAX_COPIES} 张</>}
            </p>
          )}
          {currentStep.key === 'evolveDeck' && (
            <p className="text-xs text-primary flex items-center gap-1">
              <Info className="w-3 h-3" />进化卡组可放入「随从·进化/护符·进化/随从·上级/法术·上级」，最多 {EVOLVE_MAX} 张，同名最多 {MAX_COPIES} 张{isLinkage ? `，且限联动卡盒（${allowedSets.join('/')}）＋「${deckProfession || '未选职业'}」${isSveLinkageProfession(deckProfession) ? '（按联动 IP 过滤）' : '职业 + 中立'}` : ''}
            </p>
          )}
          {currentStep.key === 'token' && (
            <p className="text-xs text-primary flex items-center gap-1">
              <Info className="w-3 h-3" />TOKEN 收纳「其他」标签的卡牌（衍生物/指示物等），不计入主卡组与进化卡组，数量与同名张数均无限制，也不占用电子卡册
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-2 top-2.5 text-muted-foreground" />
              <Input className="pl-8 w-52" placeholder="搜索卡牌 / 编号 / 描述" title="支持描述关键词，例如：描述:进化时" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            {currentStep.key === 'mainDeck' && (
              <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className="h-9 rounded-md border border-border bg-background px-2 text-sm">
                <option value="">全部类型</option>
                <option value="随从">随从</option>
                <option value="法术">法术</option>
                <option value="护符">护符</option>
              </select>
            )}
            {currentStep.key !== 'leader' && (
              <select value={costFilter} onChange={e => setCostFilter(e.target.value)} className="h-9 rounded-md border border-border bg-background px-2 text-sm">
                {COST_OPTIONS.map(o => <option key={o} value={o}>费用 {o}</option>)}
              </select>
            )}
            <Button
              variant={useInventory ? 'default' : 'outline'}
              size="sm"
              onClick={() => setUseInventory(v => !v)}
            >
              使用我的库存：{useInventory ? '是' : '否'}
            </Button>
            <Badge className={useInventory ? 'bg-blue-600' : 'bg-purple-600'}>
              {useInventory ? '将标记为「卡组」' : '将标记为「构筑」'}
            </Badge>
            <Button variant="ghost" size="sm" onClick={resetFilters}>重置</Button>
          </div>

          {isLoading ? (
            <div className="py-10 text-center text-muted-foreground">加载卡牌库…</div>
          ) : stepCards.length === 0 ? (
            <div className="py-10 text-center text-muted-foreground">
              {currentStep.key !== 'leader' && !leaderId ? '请先选择主战者' : '没有符合条件的卡牌'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
              {stepCards.map(card => {
                const qty = qtyOf(card.id)
                const isSelected = qty > 0
                return (
                  <div
                    key={card.id}
                    onContextMenu={e => { e.preventDefault(); setDetailCard(card) }}
                    className={cn('flex items-center gap-3 rounded-lg border p-2', isSelected ? 'border-primary bg-primary/5' : 'border-border')}
                  >
                    <button type="button" onClick={() => setDetailCard(card)} className="w-12 h-16 shrink-0 overflow-hidden rounded bg-muted flex items-center justify-center">
                      {card.images?.[0]
                        ? <ProxiedCardImage src={card.images[0]} alt={card.itemName} className="object-cover w-full h-full" />
                        : <span className="text-[10px] text-muted-foreground">无图</span>}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 flex-wrap">
                        <Badge variant="outline" className="text-xs">{card.manaCost ?? 0}</Badge>
                        <span className="font-medium truncate">{card.itemName}</span>
                        {card.itemType && <Badge variant="secondary" className="text-[10px]">{card.itemType}</Badge>}
                      </div>
                      <div className="text-xs text-muted-foreground truncate">
                        {card.itemNo} · {card.originalRarity || card.rarity} · {card.profession || '中立'} · 拥有 {card.ownedQuantity}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button variant="outline" size="icon" className="h-7 w-7" onClick={() => changeQty(card.id, -1)} disabled={qty === 0}><Minus className="w-3 h-3" /></Button>
                      <span className="w-6 text-center text-sm font-medium">{qty}</span>
                      <Button variant="outline" size="icon" className="h-7 w-7" onClick={() => changeQty(card.id, 1)}><Plus className="w-3 h-3" /></Button>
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
          : <Button onClick={handleSave} disabled={saving_ || errors.length > 0}>保存卡组</Button>}
      </div>

      <Dialog open={!!detailCard} onOpenChange={open => !open && setDetailCard(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{detailCard?.itemName}</DialogTitle>
            <DialogDescription>{detailCard?.itemNo} · {detailCard?.originalRarity || detailCard?.rarity}</DialogDescription>
          </DialogHeader>
          {detailCard && (
            <div className="space-y-3">
              {detailCard.images?.[0] && <div className="mx-auto max-h-72"><ProxiedCardImage src={detailCard.images[0]} alt={detailCard.itemName} className="rounded-lg" /></div>}
              <div className="flex flex-wrap gap-2 text-sm">
                <Badge variant="outline">费用 {detailCard.manaCost ?? 0}</Badge>
                {detailCard.itemType && <Badge>{detailCard.itemType}</Badge>}
                {detailCard.profession && <Badge variant="outline">{detailCard.profession}</Badge>}
                <Badge variant="secondary">拥有 {detailCard.ownedQuantity}</Badge>
              </div>
              {detailCard.description && <p className="text-sm text-muted-foreground whitespace-pre-wrap">{detailCard.description}</p>}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
