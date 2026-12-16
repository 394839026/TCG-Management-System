// 卡组卡片的统一展示逻辑：游戏名 / 定位 / 类型判定 / 张数统计 / 封面卡图。
// 卡组页（DeckCollectionPage）与战队构筑页（TeamDecksPage）共用同一套，避免显示漂移。
import type { Deck } from '@/services/api'

export const DECK_GAME_TYPES: Record<string, string> = {
  'rune': '符文战场',
  'shadowverse-evolve': '影之诗进化对决',
  'digimon': '数码宝贝',
  'pokemon': '宝可梦',
}

export const DECK_FORMAT_TYPES: Record<string, string> = {
  'casual': '休闲',
  'competitive': '竞技',
  'creative': '脑洞',
  'top-deck': '上位构筑',
}

export const SLOT_KEYS = ['legend', 'mainDeck', 'sideDeck', 'battlefield', 'runes', 'tokens'] as const

// 标记规则：使用电子卡册库存构筑的=「卡组」，不使用库存的=「构筑」。
// 兼容旧数据：没有 builtFromInventory 字段时回退按 type 判断（building=构筑，其余=卡组）。
export function isInventoryDeck(deck: Deck): boolean {
  const flag = (deck as any).builtFromInventory
  if (typeof flag === 'boolean') return flag
  return deck.type !== 'building'
}

// 兼容旧格式（cards）与分区格式，统计卡组张数
export function countDeckCards(deck: Deck): number {
  const fromSlots = SLOT_KEYS.reduce((sum, key) => {
    const entries = (deck as any)[key] || []
    return sum + entries.reduce((n: number, e: any) => n + (e.quantity || 0), 0)
  }, 0)
  if (fromSlots > 0) return fromSlots
  return (deck.cards || []).reduce((sum, card) => sum + (card.quantity || 0), 0)
}

// 封面卡图：符文战场取传奇卡卡图，影之诗取主战者卡图（两者都存于 legend 分区）。
// 卡池由调用方按游戏类型查询后传入，工具层保持纯函数。
export function findDeckLegendImage(
  deck: Deck,
  pools: { rune: any[]; sve: any[] },
): string {
  const legend = (deck as any).legend?.[0]
  if (!legend) return ''
  const pool = deck.game === 'shadowverse-evolve' ? pools.sve : pools.rune
  const cardRef = legend.card
  let card: any
  if (cardRef && typeof cardRef === 'object') {
    card = pool.find((c: any) => c.itemName === ((cardRef as any).itemName || (cardRef as any).name))
  } else {
    const id = String(cardRef ?? '')
    card = pool.find((c: any) => String(c.id) === id)
      || pool.find((c: any) => c.itemName === legend.itemName)
  }
  return card?.images?.[0] || ''
}
