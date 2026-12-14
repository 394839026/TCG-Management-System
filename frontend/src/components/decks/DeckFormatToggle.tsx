import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { deckService } from '@/services/api'
import { toast } from 'sonner'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

// 卡组定位（format）选项：休闲 / 竞技 / 脑洞 / 上位构筑，另可清除为无定位
export const DECK_FORMAT_OPTIONS = [
  { value: 'casual', label: '休闲' },
  { value: 'competitive', label: '竞技' },
  { value: 'creative', label: '脑洞' },
  { value: 'top-deck', label: '上位构筑' },
] as const

const NONE = '__none__'

export const getFormatLabel = (format?: string): string => {
  if (!format) return '无定位'
  return DECK_FORMAT_OPTIONS.find(o => o.value === format)?.label || format
}

interface DeckFormatToggleProps {
  deckId: string
  format?: string
  editable: boolean
  className?: string
}

/**
 * 卡组定位标记：卡组创建者可点击直接切换（选中即保存），其他人只读展示。
 * 用于卡组列表卡片与卡组详情页，保证两处交互一致。
 */
export function DeckFormatToggle({ deckId, format, editable, className = '' }: DeckFormatToggleProps) {
  const queryClient = useQueryClient()

  const mutation = useMutation({
    mutationFn: (next: string) => deckService.update(deckId, { format: next }),
    onMutate: async (next) => {
      // 乐观更新：同时覆盖列表缓存与详情缓存
      const normalized = next === NONE ? '' : next
      queryClient.setQueriesData({ queryKey: ['decks'] }, (old: any) => {
        if (!old?.data) return old
        return {
          ...old,
          data: (old.data as any[]).map((d: any) =>
            String(d._id) === String(deckId) ? { ...d, format: normalized } : d
          ),
        }
      })
      queryClient.setQueryData(['deck', deckId], (old: any) => {
        if (!old?.data) return old
        return { ...old, data: { ...old.data, format: normalized } }
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['decks'] })
      queryClient.invalidateQueries({ queryKey: ['deck', deckId] })
      toast.success('定位已更新')
    },
    onError: () => {
      queryClient.invalidateQueries({ queryKey: ['decks'] })
      queryClient.invalidateQueries({ queryKey: ['deck', deckId] })
      toast.error('定位更新失败')
    },
  })

  if (!editable) {
    return <span className={className}>{getFormatLabel(format)}</span>
  }

  return (
    <Select
      value={format || NONE}
      onValueChange={(value) => mutation.mutate(value)}
      disabled={mutation.isPending}
    >
      <SelectTrigger
        className={`inline-flex h-auto w-auto gap-1 rounded-full border px-2 py-0.5 text-xs ${className}`}
        title="点击切换卡组定位"
        onClick={(e) => e.stopPropagation()}
      >
        <SelectValue>{getFormatLabel(format)}</SelectValue>
        <ChevronDown className="h-3 w-3 opacity-60" />
      </SelectTrigger>
      <SelectContent onClick={(e) => e.stopPropagation()}>
        <SelectItem value={NONE}>无定位</SelectItem>
        {DECK_FORMAT_OPTIONS.map((option) => (
          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
