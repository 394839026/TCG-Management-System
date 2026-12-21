import { Badge } from '@/components/ui/badge'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'

// 只读卡表：按分区展示卡图 / 卡名 / 稀有度 / 数量。
// 供「我的卡组」借用弹窗、战队共享构筑、店铺共享卡组共用。
export const SVE_SLOTS = [
  { key: 'legend', name: '主战者' },
  { key: 'mainDeck', name: '主卡组' },
  { key: 'sideDeck', name: '进化卡组' },
  { key: 'tokens', name: 'TOKEN' },
] as const
export const RUNE_SLOTS = [
  { key: 'legend', name: '传奇' },
  { key: 'mainDeck', name: '主卡组' },
  { key: 'sideDeck', name: '备用卡组' },
  { key: 'battlefield', name: '战场' },
  { key: 'runes', name: '符文' },
  { key: 'tokens', name: '指示物' },
] as const

const RARITY_TEXT: Record<string, string> = {
  N: '普通', N_FOIL: '普通闪', U: '不凡', U_FOIL: '不凡闪', R: '稀有', R_FOIL: '稀有闪',
  SR: '超稀有', SVE: '超凡', AA: '异画', AA_SIGN: '异画签', AA_ULTIMATE: '异画终极',
  common: '普通', uncommon: '不凡', rare: '稀有', super_rare: '超级稀有', ultra_rare: '超稀有',
  secret_rare: '秘稀有',
}
export const rarityLabel = (info: any): string => {
  const rarity = info?.originalRarity || info?.rarity || ''
  return (rarity && RARITY_TEXT[rarity]) || rarity || ''
}

type SlotEntry = { card?: string; quantity?: number; slot?: string; cardInfo?: any }

type Props = {
  deck: {
    game?: string
    legend?: SlotEntry[]
    mainDeck?: SlotEntry[]
    sideDeck?: SlotEntry[]
    battlefield?: SlotEntry[]
    runes?: SlotEntry[]
    tokens?: SlotEntry[]
    cards?: SlotEntry[]
    [key: string]: any
  }
}

export function DeckCardTable({ deck }: Props) {
  const slots = deck?.game === 'shadowverse-evolve' ? SVE_SLOTS : RUNE_SLOTS
  const hasAny = slots.some(s => ((deck as any)[s.key] || []).length > 0) || (deck?.cards?.length || 0) > 0
  if (!hasAny) return <p className="text-sm text-muted-foreground">该卡组暂无卡表数据</p>

  const renderEntry = (entry: SlotEntry, key: string) => {
    const info = entry?.cardInfo
    const name = info?.itemName || '未知卡牌'
    const image = info?.images?.[0]
    const rarity = rarityLabel(info)
    return (
      <div key={key} className="flex items-center gap-2 py-1">
        <div className="h-12 w-9 shrink-0 overflow-hidden rounded border bg-muted/40">
          {image ? (
            <ProxiedCardImage src={image} alt={name} wrapperClassName="h-full w-full" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-base opacity-20" role="img" aria-label="卡图占位">🎴</div>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="truncate text-sm font-medium">{name}</div>
          <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
            {rarity && <span>{rarity}</span>}
            {info?.profession && <span>{info.profession}</span>}
            {(info?.itemNo || info?.itemCode) && <span className="font-mono">{info.itemNo || info.itemCode}</span>}
          </div>
        </div>
        <Badge variant="secondary" className="shrink-0">×{entry?.quantity || 0}</Badge>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {slots.map(slot => {
        const entries = ((deck as any)[slot.key] || []) as any[]
        if (entries.length === 0) return null
        const total = entries.reduce((sum, e) => sum + (e?.quantity || 0), 0)
        return (
          <div key={slot.key}>
            <div className="mb-1 flex items-center justify-between text-xs font-semibold text-muted-foreground">
              <span>{slot.name}</span>
              <span>共 {total} 张</span>
            </div>
            <div className="divide-y">
              {entries.map((entry, idx) => renderEntry(entry, `${slot.key}-${idx}`))}
            </div>
          </div>
        )
      })}
      {slots.every(s => ((deck as any)[s.key] || []).length === 0) && (deck.cards?.length || 0) > 0 && (
        <div>
          <div className="mb-1 text-xs font-semibold text-muted-foreground">卡牌</div>
          <div className="divide-y">{(deck.cards || []).map((entry, idx) => renderEntry(entry, `cards-${idx}`))}</div>
        </div>
      )}
    </div>
  )
}
