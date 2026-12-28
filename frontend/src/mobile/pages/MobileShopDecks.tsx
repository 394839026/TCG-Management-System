import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Layers } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, MButton, Sheet, SubHeader } from '@/components/mobile'
import { shopDeckService, type ShopSharedDeck, type ShopDeckStats } from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'
import { useMobileTheme } from '@/mobile/theme'

const GAME_LABEL: Record<string, string> = { rune: '符文战场', 'shadowverse-evolve': '影之诗', digimon: '数码宝贝', pokemon: '宝可梦', sve: '影之诗' }

export default function MobileShopDecks() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const theme = useMobileTheme()
  const queryClient = useQueryClient()
  const [target, setTarget] = useState<ShopSharedDeck | null>(null)
  const [note, setNote] = useState('')
  const [returnDate, setReturnDate] = useState('')

  const query = useQuery({
    queryKey: ['shopDecks', id],
    queryFn: () => shopDeckService.getShopDecks(id),
    enabled: Boolean(id),
  })
  const decks: ShopSharedDeck[] = query.data?.data || []
  const stats: ShopDeckStats | undefined = query.data?.stats
  const isShopAdmin = user?.role === 'admin' || user?.role === 'superadmin'

  const borrowMutation = useMutation({
    mutationFn: () => shopDeckService.createBorrowRequest(id, {
      deckId: target!._id,
      note: note.trim() || undefined,
      returnDate: returnDate || undefined,
    }),
    onSuccess: () => {
      setTarget(null); setNote(''); setReturnDate('')
      queryClient.invalidateQueries({ queryKey: ['shopDecks', id] })
      toast.success('借用申请已提交')
    },
    onError: (e: unknown) => toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || '申请失败'),
  })

  return (
    <div className="px-4 pb-8 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="店铺卡组" onBack={() => history.back()} />
      {stats ? (
        <section className="mb-3 grid grid-cols-3 gap-2">
          {[
            { label: '共享卡组', v: stats.totalDecks },
            { label: '可借用', v: stats.availableDecks },
            { label: '已借出', v: stats.borrowedDecks },
          ].map((m) => (
            <div key={m.label} className="rounded-m-md border border-m-line bg-m-surface p-2.5 text-center">
              <p className="text-m-lg font-extrabold text-m-brand tabular-nums">{m.v}</p>
              <p className="mt-0.5 text-m-2xs text-m-text3">{m.label}</p>
            </div>
          ))}
        </section>
      ) : null}

      {query.isLoading ? <ListSkeleton count={4} withAvatar={false} /> : query.isError && decks.length === 0 ? (
        <ErrorState message="店铺卡组没能加载出来" onRetry={query.refetch} />
      ) : decks.length === 0 ? (
        <EmptyState icon={Layers} title="暂无共享卡组" description="店主共享卡组后，可以在这里申请借用。" />
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {decks.map((dk) => {
            const count = (dk.mainDeck?.length || 0) + (dk.legend?.length || 0)
            const available = dk.isAvailable !== false && !dk.borrowedBy
            return (
              <div key={dk._id} className="flex flex-col rounded-m-md border border-m-line bg-m-surface p-3">
                <p className="truncate text-m-xs font-bold">{dk.name}</p>
                <p className="mt-1 text-m-2xs text-m-text3">{GAME_LABEL[dk.game] || dk.game} · {count} 种卡</p>
                <span className={`mt-1.5 self-start rounded-md px-1.5 py-0.5 text-m-2xs ${available ? 'bg-m-success/15 text-m-success' : 'bg-m-surface3 text-m-text3'}`}>
                  {available ? '可借用' : '已借出'}
                </span>
                <div className="mt-2.5 flex gap-1.5">
                  <MButton size="sm" className="flex-1" disabled={!available} onClick={() => { setTarget(dk); setNote(''); setReturnDate('') }}>申请借用</MButton>
                </div>
              </div>
            )
          })}
        </div>
      )}
      {isShopAdmin ? <p className="mt-4 text-center text-m-2xs text-m-text3">共享卡组管理与借用审批请在电脑上操作。</p> : null}

      <Sheet
        open={Boolean(target)}
        onClose={() => setTarget(null)}
        theme={theme}
        title="申请借用卡组"
        description={target?.name}
        footer={
          <MButton block disabled={borrowMutation.isPending} onClick={() => borrowMutation.mutate()}>
            {borrowMutation.isPending ? '提交中…' : '提交申请'}
          </MButton>
        }
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="shop-borrow-note" className="mb-1.5 block text-m-xs font-semibold">借用说明（可选）</label>
            <textarea id="shop-borrow-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="写明用途与归还时间" className="w-full rounded-[12px] border border-m-line bg-m-surface2 p-3 text-m-sm outline-none" />
          </div>
          <div>
            <label htmlFor="shop-borrow-date" className="mb-1.5 block text-m-xs font-semibold">预计归还日期（可选）</label>
            <input id="shop-borrow-date" type="date" value={returnDate} onChange={(e) => setReturnDate(e.target.value)} className="h-[46px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3 text-m-sm outline-none" />
          </div>
        </div>
      </Sheet>
    </div>
  )
}
