import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Layers } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, MButton, Sheet, SubHeader } from '@/components/mobile'
import { teamDeckService } from '@/services/api'
import { useMobileTheme } from '@/mobile/theme'

const GAME_LABEL: Record<string, string> = { rune: '符文战场', 'shadowverse-evolve': '影之诗', digimon: '数码宝贝', pokemon: '宝可梦', sve: '影之诗' }

export default function MobileTeamDecks() {
  const { id = '' } = useParams()
  const theme = useMobileTheme()
  const queryClient = useQueryClient()
  const [target, setTarget] = useState<Record<string, any> | null>(null)
  const [note, setNote] = useState('')
  const [returnDate, setReturnDate] = useState('')

  const query = useQuery({ queryKey: ['teamDecks', id], queryFn: () => teamDeckService.getTeamDecks(id), enabled: Boolean(id) })
  const decks: any[] = query.data?.data || []

  const borrowMutation = useMutation({
    mutationFn: () => teamDeckService.createDeckBorrowRequest(id, {
      deckId: String(target?._id),
      note: note.trim() || undefined,
      returnDate: returnDate || undefined,
    }),
    onSuccess: () => {
      setTarget(null); setNote(''); setReturnDate('')
      queryClient.invalidateQueries({ queryKey: ['teamDecks', id] })
      toast.success('借用申请已提交')
    },
    onError: (e: unknown) => toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || '申请失败'),
  })

  return (
    <div className="px-4 pb-8 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="战队构筑" onBack={() => history.back()} />
      {query.isLoading ? <ListSkeleton count={4} withAvatar={false} /> : query.isError ? (
        <ErrorState message="战队构筑没能加载出来" onRetry={query.refetch} />
      ) : decks.length === 0 ? (
        <EmptyState icon={Layers} title="暂无共享构筑" description="成员共享卡组后，可以在这里申请借用。" />
      ) : (
        <div className="mt-2 grid grid-cols-2 gap-2.5">
          {decks.map((dk: any, i: number) => {
            const count = (dk?.mainDeck?.length || 0) + (dk?.legend?.length || 0)
            const borrowed = Boolean(dk?.borrowedBy || dk?.isAvailable === false)
            return (
              <div key={dk?._id || i} className="flex flex-col rounded-m-md border border-m-line bg-m-surface p-3">
                <p className="truncate text-m-xs font-bold">{dk?.name || '未命名构筑'}</p>
                <p className="mt-1 text-m-2xs text-m-text3">{GAME_LABEL[dk?.game] || dk?.game || '其他'} · {count} 种卡</p>
                <span className={`mt-1.5 self-start rounded-md px-1.5 py-0.5 text-m-2xs ${borrowed ? 'bg-m-surface3 text-m-text3' : 'bg-m-success/15 text-m-success'}`}>
                  {borrowed ? '已借出' : '可借用'}
                </span>
                <MButton size="sm" className="mt-2.5" disabled={borrowed} onClick={() => { setTarget(dk); setNote(''); setReturnDate('') }}>申请借用</MButton>
              </div>
            )
          })}
        </div>
      )}

      <Sheet
        open={Boolean(target)}
        onClose={() => setTarget(null)}
        theme={theme}
        title="申请借用构筑"
        description={target?.name}
        footer={<MButton block disabled={borrowMutation.isPending} onClick={() => borrowMutation.mutate()}>{borrowMutation.isPending ? '提交中…' : '提交申请'}</MButton>}
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="team-deck-note" className="mb-1.5 block text-m-xs font-semibold">借用说明（可选）</label>
            <textarea id="team-deck-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="写明用途" className="w-full rounded-[12px] border border-m-line bg-m-surface2 p-3 text-m-sm outline-none" />
          </div>
          <div>
            <label htmlFor="team-deck-date" className="mb-1.5 block text-m-xs font-semibold">预计归还日期（可选）</label>
            <input id="team-deck-date" type="date" value={returnDate} onChange={(e) => setReturnDate(e.target.value)} className="h-[46px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3 text-m-sm outline-none" />
          </div>
        </div>
      </Sheet>
    </div>
  )
}
