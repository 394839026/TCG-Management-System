import type { DonutSegment, MiniBarDatum, MiniBarTone } from '@/components/mobile'
import type { Deck } from '@/services/api'
import type { InventoryItem } from '@/services/inventory'

/** 从桌面 DeckDetailPage 抽取的纯解析与聚合逻辑，供移动端 D-1 / D-2 共用 */

export type SlotEntry = { card?: unknown; quantity?: number; slot?: string; sideboard?: boolean }

export interface ResolvedCard {
  name: string
  quantity: number
  cost: number | null
  type: string
  rarity: string
  imageUrl?: string
}

export interface DeckZone {
  key: string
  label: string
  cards: ResolvedCard[]
  count: number
}

export interface TypeBar {
  name: string
  value: number
  pct: number
  color: string
}

export interface DeckView {
  zones: DeckZone[]
  totalCards: number
  mainDeckCount: number
  manaCurve: MiniBarDatum[]
  costRatio: DonutSegment[]
  typeDistribution: TypeBar[]
  cover: ResolvedCard | null
}

const SVE_ZONES = [
  { key: 'legend', label: '主战者' },
  { key: 'mainDeck', label: '主卡组' },
  { key: 'sideDeck', label: '进化卡组' },
  { key: 'tokens', label: 'TOKEN' },
] as const

const DEFAULT_ZONES = [
  { key: 'legend', label: '传奇' },
  { key: 'mainDeck', label: '主卡组' },
  { key: 'sideDeck', label: '备用卡组' },
  { key: 'tokens', label: '指示物' },
] as const

const SVE_CARD_TYPE_COLORS: Record<string, string> = {
  '主战者': '#F59E0B',
  '随从': '#3B82F6',
  '法术': '#EC4899',
  '护符': '#10B981',
  '随从·进化': '#8B5CF6',
  '护符·进化': '#06B6D4',
  '随从·上级': '#F97316',
  '法术·上级': '#EAB308',
  '随从·代币': '#94A3B8',
  '法术·代币': '#64748B',
  '护符·代币': '#A8A29E',
  '代币': '#94A3B8',
  '进化点': '#14B8A6',
  '其他': '#6B7280',
}

const CARD_PROPERTY_COLORS: Record<string, string> = {
  '专属': '#8B5CF6',
  '法术': '#EC4899',
  '单位': '#3B82F6',
  '英雄': '#F59E0B',
  '装备': '#10B981',
  '其他': '#6B7280',
}

const RARITY_MAP: Record<string, string> = {
  'N': '普通', 'N_FOIL': '普通（闪）', 'U': '不凡', 'U_FOIL': '不凡（闪）',
  'R': '稀有', 'E': '史诗', 'AA': '异画', 'AA_SIGN': '异画（签字）',
  'AA_ULTIMATE': '异画（终极超编）', 'common': '普通', 'uncommon': '不凡',
  'rare': '稀有', 'super_rare': '超级稀有', 'ultra_rare': '超稀有', 'secret_rare': '秘稀有',
}

/** 合并按游戏卡池 + 全量卡池 + 模板，与桌面 DeckDetailPage 的合并口径一致 */
export function mergeCardPool(
  gamePool: unknown[] | undefined,
  allPool: unknown[] | undefined,
  templates: InventoryItem[] | undefined,
): InventoryItem[] {
  const byId = new Map<string, InventoryItem>()
  const add = (raw: unknown, preferExisting = false) => {
    const card = raw as Record<string, unknown> | null
    if (!card) return
    const id = card.id != null ? String(card.id) : card._id != null ? String(card._id) : ''
    if (!id || (preferExisting && byId.has(id))) return
    byId.set(id, {
      ...card,
      _id: id,
      id,
      itemName: String(card.itemName ?? ''),
      rarity: card.rarity as string | undefined,
      originalRarity: card.originalRarity as string | undefined,
      itemType: String(card.itemType ?? ''),
      cardProperty: card.cardProperty as string | undefined,
      images: (card.images as string[] | undefined) || [],
      manaCost: card.manaCost as number | string | undefined,
      setName: card.setName as string | undefined,
      value: Number(card.value ?? 0),
    } as InventoryItem)
  }
  for (const c of gamePool || []) add(c)
  for (const c of allPool || []) add(c, true)
  for (const c of templates || []) {
    if (!c?._id) continue
    const id = String(c._id)
    byId.set(id, { ...(byId.get(id) || {}), ...c, value: c.value ?? byId.get(id)?.value ?? 0 })
  }
  return [...byId.values()]
}

export function createCardResolver(inventory: InventoryItem[]) {
  const byName = new Map<string, InventoryItem>()
  for (const c of inventory) {
    if (c.itemName && !byName.has(c.itemName)) byName.set(c.itemName, c)
  }
  return (cardRef: unknown): { name: string; info?: InventoryItem } => {
    if (cardRef && typeof cardRef === 'object') {
      const o = cardRef as Record<string, unknown>
      const directName = String(o.itemName || o.name || '')
      const directNo = String(o.itemNo || o.cardNumber || '')
      const refId = o._id != null ? String(o._id) : o.id != null ? String(o.id) : ''
      const info = (refId ? inventory.find((i) => String(i._id) === refId) : undefined)
        || (directName ? byName.get(directName) : undefined)
        || (directNo ? inventory.find((i) => i.itemNo === directNo) : undefined)
      return { name: info?.itemName || directName || directNo || '未知卡牌', info }
    }
    const id = String(cardRef ?? '')
    const info = inventory.find((i) => String(i._id) === id)
    return { name: info?.itemName || '未知卡牌', info }
  }
}

export function getRarityText(card?: InventoryItem): string {
  if (!card) return ''
  const types = Array.isArray(card.gameType) ? card.gameType : String(card.gameType || '').split(',').map((t) => t.trim())
  if (types.includes('shadowverse-evolve') && card.originalRarity) return card.originalRarity
  return RARITY_MAP[card.rarity || ''] || card.rarity || ''
}

function costTone(cost: number): MiniBarTone {
  if (cost === 0) return 'brand'
  if (cost <= 2) return 'cool'
  if (cost === 3) return 'green'
  if (cost <= 5) return 'gold'
  return 'hot'
}

/** 聚合一张卡组的分区卡表、费用曲线、费用占比与类型分布 */
export function buildDeckView(deck: Deck, inventory: InventoryItem[]): DeckView {
  const resolve = createCardResolver(inventory)
  const isSve = deck.game === 'shadowverse-evolve'
  const zoneDefs = isSve ? SVE_ZONES : DEFAULT_ZONES
  const record = deck as unknown as Record<string, SlotEntry[] | undefined>

  const zones: DeckZone[] = zoneDefs
    .map(({ key, label }) => {
      const entries = record[key] || []
      const cards: ResolvedCard[] = entries.map((e) => {
        const { name, info } = resolve(e.card)
        const rawCost = Number(info?.manaCost ?? 0)
        return {
          name,
          quantity: Number(e.quantity) || 0,
          cost: Number.isFinite(rawCost) ? rawCost : 0,
          type: isSve ? (info?.itemType || '其他') : (info?.cardProperty || '其他'),
          rarity: getRarityText(info),
          imageUrl: info?.images?.[0],
        }
      })
      return { key, label, cards, count: cards.reduce((s, c) => s + c.quantity, 0) }
    })
    .filter((z) => z.count > 0)

  // 兼容仅含 cards 的旧格式
  if (zones.length === 0 && record.cards?.length) {
    const cards: ResolvedCard[] = record.cards.map((e) => {
      const { name, info } = resolve(e.card)
      return {
        name,
        quantity: Number(e.quantity) || 0,
        cost: Number(info?.manaCost ?? 0),
        type: info?.cardProperty || '其他',
        rarity: getRarityText(info),
        imageUrl: info?.images?.[0],
      }
    })
    zones.push({ key: 'cards', label: '主卡组', cards, count: cards.reduce((s, c) => s + c.quantity, 0) })
  }

  const mainCards = zones.find((z) => z.key === 'mainDeck')?.cards || zones[0]?.cards || []
  const mainDeckCount = mainCards.reduce((s, c) => s + c.quantity, 0)

  // 三张图全部基于同一份 mainCards，确保合计一致
  const buckets = Array(8).fill(0)
  const costBuckets = [0, 0, 0]
  const typeCounts: Record<string, number> = {}
  for (const card of mainCards) {
    const c = Math.max(0, Math.floor(card.cost ?? 0))
    buckets[Math.min(c, 7)] += card.quantity
    costBuckets[c <= 2 ? 0 : c <= 4 ? 1 : 2] += card.quantity
    typeCounts[card.type] = (typeCounts[card.type] || 0) + card.quantity
  }

  const manaCurve: MiniBarDatum[] = buckets.map((value, i) => ({
    label: i === 7 ? '7+' : String(i),
    value,
    tone: costTone(i),
  }))
  const costRatio: DonutSegment[] = [
    { label: '1–2 费', value: costBuckets[0], color: '#3BA9D9' },
    { label: '3–4 费', value: costBuckets[1], color: '#5B6CFF' },
    { label: '5+ 费', value: costBuckets[2], color: '#E0A23A' },
  ]
  const palette = isSve ? SVE_CARD_TYPE_COLORS : CARD_PROPERTY_COLORS
  const typeDistribution: TypeBar[] = Object.entries(typeCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([name, value]) => ({
      name,
      value,
      pct: mainDeckCount > 0 ? Math.round((value / mainDeckCount) * 100) : 0,
      color: palette[name] || '#94A3B8',
    }))

  const coverCard = zones[0]?.cards[0] || mainCards[0] || null
  return {
    zones,
    totalCards: zones.reduce((s, z) => s + z.count, 0),
    mainDeckCount,
    manaCurve,
    costRatio,
    typeDistribution,
    cover: coverCard,
  }
}
