import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Minus, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, MButton, Segmented, StickyBar, SubHeader } from '@/components/mobile'
import { deckService, type Deck } from '@/services/api'
import { inventoryService, type PoolCard } from '@/services/inventory'
import { useMobileFooter } from '@/mobile/footer'

type SlotKey = 'legend' | 'mainDeck' | 'runes' | 'battlefield' | 'sideDeck'
type Entry = { id: string; name: string; rarity?: string; quantity: number }
type SlotRule = { key: SlotKey; label: string; min: number; max: number }
type SlotMap = Record<SlotKey, Entry[]>

const GAMES = [
  { value: 'digimon', label: '数码宝贝' },
  { value: 'pokemon', label: '宝可梦' },
  { value: 'rune', label: '符文战场' },
  { value: 'shadowverse-evolve', label: '影之诗' },
] as const

const EMPTY_SLOTS: SlotMap = { legend: [], mainDeck: [], runes: [], battlefield: [], sideDeck: [] }

const SLOT_RULES: Record<string, SlotRule[]> = {
  digimon: [{ key: 'mainDeck', label: '主卡组', min: 0, max: 999 }],
  pokemon: [{ key: 'mainDeck', label: '主卡组', min: 0, max: 999 }],
  rune: [
    { key: 'legend', label: '传奇', min: 1, max: 1 },
    { key: 'mainDeck', label: '主卡组', min: 40, max: 40 },
    { key: 'runes', label: '符文', min: 12, max: 12 },
    { key: 'battlefield', label: '战场', min: 3, max: 3 },
    { key: 'sideDeck', label: '备牌', min: 0, max: 10 },
  ],
  'shadowverse-evolve': [
    { key: 'legend', label: '主战者', min: 1, max: 1 },
    { key: 'mainDeck', label: '主卡组', min: 40, max: 50 },
    { key: 'sideDeck', label: '进化卡组', min: 0, max: 10 },
  ],
}

function useDebounced<T>(v: T, ms = 300): T {
  const [s, setS] = useState(v)
  useEffect(() => {
    const t = window.setTimeout(() => setS(v), ms)
    return () => window.clearTimeout(t)
  }, [v, ms])
  return s
}

function slotAllowed(card: PoolCard, game: string, slot: SlotKey, hasMeta: boolean): boolean {
  if (!hasMeta) return true
  const type = card.itemType || ''
  const prop = card.cardProperty || ''
  if (game === 'rune') {
    if (slot === 'legend') return type === '传奇' || prop.includes('传奇')
    if (slot === 'runes') return type === '符文' || prop.includes('符文')
    if (slot === 'battlefield') return type === '战场' || prop.includes('战场')
    return !['传奇', '符文', '战场'].includes(type)
  }
  if (game === 'shadowverse-evolve') {
    if (slot === 'legend') return type === '主战者' || prop.includes('主战者')
    if (slot === 'sideDeck') return /进化|上级/.test(type + prop)
    return !/主战者|进化|上级|其他|other|token/i.test(type + prop)
  }
  return true
}

export default function MobileDeckBuilding() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()
  const editId = searchParams.get('id')

  const [name, setName] = useState('')
  const [game, setGame] = useState<string>('digimon')
  const [format, setFormat] = useState('casual')
  const [search, setSearch] = useState('')
  const [slots, setSlots] = useState<SlotMap>(EMPTY_SLOTS)
  const [activeSlot, setActiveSlot] = useState<SlotKey>('mainDeck')
  const debounced = useDebounced(search.trim(), 300)

  const rules = SLOT_RULES[game] || SLOT_RULES.digimon
  const currentRule = rules.find((r) => r.key === activeSlot) || rules[0]
  const activeEntries = slots[activeSlot] || []

  const editQuery = useQuery({
    queryKey: ['deck', editId],
    queryFn: () => deckService.getById(editId!),
    enabled: Boolean(editId),
  })

  useEffect(() => {
    const d: Deck | undefined = editQuery.data?.data
    if (!d) return
    setName(d.name || '')
    setGame(d.game || 'digimon')
    setFormat(d.format || 'casual')
    const map = (arr?: Array<{ card: string | { name?: string }; quantity?: number }>): Entry[] =>
      (arr || []).map((e) => ({
        id: typeof e.card === 'string' ? e.card : String(e.card?.name || ''),
        name: typeof e.card === 'string' ? e.card : (e.card?.name || '未知卡牌'),
        quantity: Number(e.quantity) || 1,
      })).filter((e) => e.id)
    setSlots({
      legend: map(d.legend as never),
      mainDeck: map(d.mainDeck as never),
      runes: map(d.runes as never),
      battlefield: map(d.battlefield as never),
      sideDeck: map(d.sideDeck as never),
    })
    setActiveSlot((SLOT_RULES[d.game || 'digimon'] || SLOT_RULES.digimon)[0].key)
  }, [editQuery.data])

  const poolQuery = useQuery({
    queryKey: ['deckBuildPool', game, debounced],
    queryFn: () => inventoryService.getCardPool({ gameType: game, search: debounced || undefined }),
  })

  const pool: PoolCard[] = poolQuery.data?.data || []
  const hasMeta = pool.some((c) => Boolean(c.itemType || c.cardProperty))
  const visiblePool = pool.filter((c) => slotAllowed(c, game, activeSlot, hasMeta))

  const countOf = (slot: SlotKey) => (slots[slot] || []).reduce((s, e) => s + e.quantity, 0)
  const total = (Object.keys(EMPTY_SLOTS) as SlotKey[]).reduce((sum, k) => sum + countOf(k), 0)
  const totalKinds = (Object.keys(EMPTY_SLOTS) as SlotKey[]).reduce((sum, k) => sum + (slots[k] || []).length, 0)

  const errors = useMemo(() => {
    const list: string[] = []
    for (const r of rules) {
      const n = countOf(r.key)
      if (r.min === r.max && n !== r.min) list.push(`${r.label}需要 ${r.min} 张（当前 ${n}）`)
      else if (n < r.min) list.push(`${r.label}至少 ${r.min} 张（当前 ${n}）`)
      else if (n > r.max) list.push(`${r.label}最多 ${r.max} 张（当前 ${n}）`)
    }
    const checkCopies = (entries: Entry[], label: string) => {
      const m = new Map<string, number>()
      entries.forEach((e) => m.set(e.name, (m.get(e.name) || 0) + e.quantity))
      const over = [...m.entries()].find(([, q]) => q > 3)
      if (over) list.push(`${label}「${over[0]}」同名最多 3 张（当前 ${over[1]}）`)
    }
    if (game === 'rune') checkCopies([...slots.mainDeck, ...slots.sideDeck], '主卡组+备牌')
    else {
      checkCopies(slots.mainDeck, '主卡组')
      checkCopies(slots.sideDeck, '副卡组')
    }
    if (!name.trim()) list.push('请填写卡组名称')
    return list
  }, [rules, slots, game, name])

  const setSlotEntries = (slot: SlotKey, updater: (prev: Entry[]) => Entry[]) => {
    setSlots((prev) => ({ ...prev, [slot]: updater(prev[slot] || []) }))
  }

  const add = (c: PoolCard) => {
    const room = currentRule.max - countOf(activeSlot)
    if (room <= 0) { toast.error(`${currentRule.label}已达上限 ${currentRule.max} 张`); return }
    setSlotEntries(activeSlot, (prev) => prev.some((e) => e.id === c.id)
      ? prev.map((e) => e.id === c.id ? { ...e, quantity: e.quantity + 1 } : e)
      : [...prev, { id: c.id, name: c.itemName, rarity: c.rarity || c.originalRarity, quantity: 1 }])
  }

  const changeQty = (id: string, delta: number) => {
    const room = currentRule.max - countOf(activeSlot)
    if (delta > 0 && room <= 0) { toast.error(`${currentRule.label}已达上限`); return }
    setSlotEntries(activeSlot, (prev) => prev
      .map((e) => e.id === id ? { ...e, quantity: e.quantity + delta } : e)
      .filter((e) => e.quantity > 0))
  }

  const move = (index: number, direction: -1 | 1) => {
    setSlotEntries(activeSlot, (prev) => {
      const target = index + direction
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      const [item] = next.splice(index, 1)
      next.splice(target, 0, item)
      return next
    })
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const toPayload = (arr: Entry[]) => arr.map((e) => ({ card: e.id, quantity: e.quantity }))
      const payload: Partial<Deck> = {
        name: name.trim(),
        game,
        type: 'building',
        format,
        isPublic: false,
        builtFromInventory: false,
        legend: toPayload(slots.legend),
        mainDeck: toPayload(slots.mainDeck),
        runes: game === 'rune' ? toPayload(slots.runes) : undefined,
        battlefield: game === 'rune' ? toPayload(slots.battlefield) : undefined,
        sideDeck: toPayload(slots.sideDeck),
      }
      return editId ? deckService.update(editId, payload) : deckService.create(payload)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['decks'] })
      queryClient.invalidateQueries({ queryKey: ['deck', editId] })
      toast.success(editId ? '卡组已保存' : '卡组已创建')
      navigate('/m/album?seg=decks', { replace: true })
    },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string; errors?: Array<{ msg: string }> } } }
      toast.error(e?.response?.data?.errors?.[0]?.msg || e?.response?.data?.message || '保存失败，请检查卡组规则')
    },
  })

  useMobileFooter(() => (
    <StickyBar>
      <MButton block disabled={errors.length > 0 || saveMutation.isPending} onClick={() => saveMutation.mutate()}>
        {saveMutation.isPending ? '保存中…' : editId ? '保存修改' : '创建卡组'}
      </MButton>
    </StickyBar>
  ), [errors.length, saveMutation.isPending, editId])

  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title={editId ? '编辑卡组' : '新建卡组'} onBack={() => history.back()} />

      <div className="space-y-3">
        <div>
          <label htmlFor="build-name" className="mb-1.5 block text-m-xs font-semibold">卡组名称</label>
          <input id="build-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="给卡组起个名字" className="h-[46px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3 text-m-sm outline-none" />
        </div>
        <div>
          <label className="mb-1.5 block text-m-xs font-semibold">游戏</label>
          <select
            value={game}
            onChange={(e) => {
              const g = e.target.value
              setGame(g); setSlots(EMPTY_SLOTS)
              setActiveSlot((SLOT_RULES[g] || SLOT_RULES.digimon)[0].key)
            }}
            className="h-[46px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3 text-m-sm outline-none"
          >
            {GAMES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
          </select>
        </div>

        {/* 分区切换 */}
        <Segmented<SlotKey>
          ariaLabel="卡组分区"
          value={activeSlot}
          onChange={setActiveSlot}
          options={rules.map((r) => ({ value: r.key, label: `${r.label} ${countOf(r.key)}/${r.max > 99 ? '∞' : r.max}` }))}
        />
        <div className="flex items-center justify-between text-m-2xs text-m-text3 tabular-nums">
          <span>当前分区：{currentRule.label}（{currentRule.min === currentRule.max ? `需 ${currentRule.min} 张` : `${currentRule.min}–${currentRule.max} 张`}）</span>
          <span>共 {totalKinds} 种 · {total} 张</span>
        </div>

        <div className="flex h-[44px] items-center gap-2 rounded-[13px] border border-m-line bg-m-surface2 px-3">
          <Search className="h-4 w-4 flex-none text-m-text3" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索卡牌名称" className="min-w-0 flex-1 bg-transparent text-m-sm outline-none" />
        </div>

        {poolQuery.isLoading ? <ListSkeleton count={5} /> : poolQuery.isError ? (
          <ErrorState message="卡池没能加载出来" onRetry={poolQuery.refetch} />
        ) : visiblePool.length === 0 ? (
          <EmptyState title="当前分区没有匹配卡牌" description={hasMeta ? '换个关键词或切到其他分区试试。' : '当前游戏暂无卡池数据。'} />
        ) : (
          <div className="max-h-[280px] space-y-1.5 overflow-y-auto rounded-m-md border border-m-line bg-m-surface p-2">
            {visiblePool.slice(0, 60).map((c) => {
              const chosen = activeEntries.find((e) => e.id === c.id)
              return (
                <div key={c.id} className="flex min-h-[48px] items-center gap-2 rounded-[10px] border border-m-line px-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-m-xs font-semibold">{c.itemName}</p>
                    <p className="text-m-2xs text-m-text3">{c.rarity || c.originalRarity || '—'} {c.itemNo ? `· ${c.itemNo}` : ''}</p>
                  </div>
                  {chosen ? (
                    <div className="flex flex-none items-center">
                      <button type="button" aria-label={`${currentRule.label}减少 ${c.itemName}`} onClick={() => changeQty(c.id, -1)} className="grid h-9 w-8 place-items-center"><Minus className="h-3.5 w-3.5" /></button>
                      <span className="w-6 text-center text-m-xs font-bold tabular-nums">{chosen.quantity}</span>
                      <button type="button" aria-label={`${currentRule.label}增加 ${c.itemName}`} onClick={() => changeQty(c.id, 1)} className="grid h-9 w-8 place-items-center"><Plus className="h-3.5 w-3.5" /></button>
                    </div>
                  ) : (
                    <button type="button" aria-label={`加入 ${currentRule.label}：${c.itemName}`} onClick={() => add(c)} className="grid h-9 w-9 flex-none place-items-center rounded-[9px] bg-m-brand/15 text-m-brand"><Plus className="h-4 w-4" /></button>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* 已选列表：支持排序 */}
        {activeEntries.length > 0 ? (
          <div>
            <div className="mb-1.5 flex items-center justify-between text-m-xs font-semibold">
              <span>{currentRule.label}已选（{countOf(activeSlot)}/{currentRule.max > 99 ? '∞' : currentRule.max}）</span>
              <button type="button" onClick={() => setSlotEntries(activeSlot, () => [])} className="text-m-danger">清空本区</button>
            </div>
            <div className="rounded-m-md border border-m-line bg-m-surface p-2">
              {activeEntries.map((e, i) => (
                <div key={e.id} className="flex min-h-[44px] items-center gap-1.5 border-b border-m-line px-1.5 last:border-b-0">
                  <span className="min-w-0 flex-1 truncate text-m-xs">{e.name}</span>
                  <button type="button" aria-label={`上移 ${e.name}`} disabled={i === 0} onClick={() => move(i, -1)} className="grid h-8 w-7 place-items-center text-m-text3 disabled:opacity-25"><ArrowUp className="h-3.5 w-3.5" /></button>
                  <button type="button" aria-label={`下移 ${e.name}`} disabled={i === activeEntries.length - 1} onClick={() => move(i, 1)} className="grid h-8 w-7 place-items-center text-m-text3 disabled:opacity-25"><ArrowDown className="h-3.5 w-3.5" /></button>
                  <button type="button" aria-label={`减少 ${e.name}`} onClick={() => changeQty(e.id, -1)} className="grid h-8 w-7 place-items-center text-m-text2"><Minus className="h-3.5 w-3.5" /></button>
                  <span className="w-6 text-center text-m-xs font-bold tabular-nums">{e.quantity}</span>
                  <button type="button" aria-label={`增加 ${e.name}`} onClick={() => changeQty(e.id, 1)} className="grid h-8 w-7 place-items-center text-m-text2"><Plus className="h-3.5 w-3.5" /></button>
                  <button type="button" aria-label={`移除 ${e.name}`} onClick={() => setSlotEntries(activeSlot, (p) => p.filter((x) => x.id !== e.id))} className="grid h-8 w-7 place-items-center text-m-danger"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {errors.length > 0 ? (
          <div className="rounded-[12px] border border-m-warn/25 bg-m-warn/10 p-3">
            <p className="mb-1 text-m-2xs font-bold text-m-warn">保存前需满足：</p>
            <ul className="list-disc space-y-0.5 pl-4 text-m-2xs text-m-text2">
              {errors.map((err, i) => <li key={i}>{err}</li>)}
            </ul>
          </div>
        ) : (
          <p className="text-center text-m-2xs text-m-success">卡组结构已满足要求，可以保存</p>
        )}
      </div>
    </div>
  )
}
