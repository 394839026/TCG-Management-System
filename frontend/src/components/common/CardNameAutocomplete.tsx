import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { inventoryService } from '@/services/inventory'
import { Input } from '@/components/ui/input'
import { proxiedImageUrl } from '@/lib/image'

export interface CardMatch {
  itemName: string
  itemNo: string
  gameType: string
  image?: string
}

interface Props {
  value: string
  onChange: (value: string) => void
  onSelect?: (card: CardMatch) => void
  placeholder?: string
  gameType?: string
  limit?: number
  className?: string
}

/** 输入卡牌名称/编号时，从全量卡池匹配并下拉选择。 */
export function CardNameAutocomplete({
  value,
  onChange,
  onSelect,
  placeholder = '输入卡牌名称，自动匹配…',
  gameType,
  limit = 8,
  className,
}: Props) {
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(0)
  const boxRef = useRef<HTMLDivElement>(null)

  const { data } = useQuery({
    queryKey: ['cardNameAutocomplete', gameType || 'all'],
    queryFn: () => inventoryService.getCardPool({ gameType: gameType || 'all' }),
    staleTime: 5 * 60 * 1000,
  })

  const matches = useMemo(() => {
    const term = value.trim().toLowerCase()
    if (!term) return []
    const all = (data?.data || []) as any[]
    const pool = gameType ? all.filter(c => (c.gameType || []).includes(gameType)) : all
    return pool
      .filter(c => (c.itemName || '').toLowerCase().includes(term) || (c.itemNo || '').toLowerCase().includes(term))
      .slice(0, limit)
  }, [data, value, gameType, limit])

  useEffect(() => { setHighlight(0) }, [value])

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [])

  const choose = (card: CardMatch) => {
    onChange(card.itemName)
    onSelect?.(card)
    setOpen(false)
  }

  return (
    <div ref={boxRef} className="relative">
      <Input
        value={value}
        placeholder={placeholder}
        className={className}
        onChange={e => { onChange(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onKeyDown={e => {
          if (!open || matches.length === 0) return
          if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight(h => Math.min(h + 1, matches.length - 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight(h => Math.max(h - 1, 0)) }
          else if (e.key === 'Enter') { e.preventDefault(); choose(matches[highlight]) }
          else if (e.key === 'Escape') { setOpen(false) }
        }}
      />
      {open && matches.length > 0 && (
        <div className="absolute z-50 mt-1 w-full max-h-64 overflow-y-auto rounded-md border bg-white shadow-lg">
          {matches.map((card: any, i: number) => (
            <button
              type="button"
              key={`${card.id}-${i}`}
              className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm ${i === highlight ? 'bg-accent' : 'hover:bg-muted'}`}
              onMouseEnter={() => setHighlight(i)}
              onClick={() => choose({
                itemName: card.itemName,
                itemNo: card.itemNo || '',
                gameType: (card.gameType || [])[0] || '',
                image: card.images?.[0] || '',
              })}
            >
              {card.images?.[0] && (
                <img src={proxiedImageUrl(card.images[0], 'micro')} alt="" className="h-10 w-7 rounded object-contain" loading="lazy" />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{card.itemName}</div>
                <div className="truncate text-xs text-muted-foreground">{card.itemNo || '无编号'}</div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
