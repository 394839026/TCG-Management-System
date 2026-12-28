import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Minus, Package, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, MButton, Segmented, Sheet, SubHeader } from '@/components/mobile'
import { teamInventoryService, teamService } from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'
import { useMobileTheme } from '@/mobile/theme'

type Tab = 'items' | 'requests'

export default function MobileTeamInventory() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const theme = useMobileTheme()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<Tab>('items')
  const [search, setSearch] = useState('')
  const [target, setTarget] = useState<Record<string, any> | null>(null)
  const [qty, setQty] = useState(1)
  const [note, setNote] = useState('')

  const teamQuery = useQuery({ queryKey: ['team', id], queryFn: () => teamService.getById(id), enabled: Boolean(id) })
  const team = teamQuery.data?.data as Record<string, any> | undefined
  const ownerId = typeof team?.owner === 'object' && team?.owner ? String(team.owner._id || team.owner.id) : String(team?.owner || '')
  const isOwner = Boolean(user?._id) && ownerId === String(user?._id)

  const itemsQuery = useQuery({
    queryKey: ['teamInventory', id],
    queryFn: () => teamInventoryService.getTeamInventory(id),
    enabled: Boolean(id) && tab === 'items',
  })
  const requestsQuery = useQuery({
    queryKey: ['teamBorrowRequests', id],
    queryFn: () => teamInventoryService.getBorrowRequests(id, 'pending'),
    enabled: Boolean(id) && isOwner && tab === 'requests',
  })
  const rawItems: any[] = itemsQuery.data?.data || []
  const items = rawItems.filter((it) => {
    if (!search) return true
    const name = it?.inventoryItem?.itemName || it?.itemName || it?.name || ''
    return String(name).includes(search)
  })
  const requests: any[] = requestsQuery.data?.data || []

  const borrowMutation = useMutation({
    mutationFn: () => teamInventoryService.createBorrowRequest(id, {
      inventoryItemId: String(target?.inventoryItem?._id || target?.itemId || target?._id),
      quantity: qty,
      note: note.trim() || undefined,
    }),
    onSuccess: () => { setTarget(null); setQty(1); setNote(''); toast.success('借用申请已提交'); queryClient.invalidateQueries({ queryKey: ['teamBorrowRequests', id] }) },
    onError: (e: unknown) => toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || '申请失败'),
  })
  const handleMutation = useMutation({
    mutationFn: ({ rid, action }: { rid: string; action: 'approve' | 'reject' }) => teamInventoryService.handleBorrowRequest(id, rid, action),
    onSuccess: (_, v) => {
      queryClient.invalidateQueries({ queryKey: ['teamBorrowRequests', id] })
      queryClient.invalidateQueries({ queryKey: ['teamInventory', id] })
      toast.success(v.action === 'approve' ? '已批准借用' : '已拒绝申请')
    },
    onError: () => toast.error('处理失败，请重试'),
  })

  return (
    <div className="px-4 pb-8 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="战队库存" onBack={() => history.back()} />
      <Segmented<Tab>
        ariaLabel="库存分区"
        value={tab}
        onChange={setTab}
        options={[{ value: 'items', label: '共享物品' }, ...(isOwner ? [{ value: 'requests' as Tab, label: '借用审批' }] : [])]}
      />

      {tab === 'items' ? (
        <>
          <div className="my-3 flex h-[44px] items-center gap-2 rounded-[13px] border border-m-line bg-m-surface2 px-3">
            <Search className="h-4 w-4 flex-none text-m-text3" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索物品名称" className="min-w-0 flex-1 bg-transparent text-m-sm outline-none" />
          </div>
          {itemsQuery.isLoading ? <ListSkeleton count={4} withAvatar={false} /> : itemsQuery.isError ? (
            <ErrorState message="战队库存没能加载出来" onRetry={itemsQuery.refetch} />
          ) : items.length === 0 ? (
            <EmptyState icon={Package} title="暂无共享物品" description="成员捐赠后会出现在这里。" />
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {items.map((it, i) => {
                const name = it?.inventoryItem?.itemName || it?.itemName || it?.name || '未命名物品'
                const qty = Number(it?.quantity || 1)
                return (
                  <div key={it?._id || i} className="flex flex-col rounded-m-md border border-m-line bg-m-surface p-3">
                    <p className="line-clamp-2 text-m-xs font-bold leading-snug">{name}</p>
                    <p className="mt-1 text-m-2xs text-m-text3 tabular-nums">数量 ×{qty}</p>
                    <MButton size="sm" className="mt-2.5" disabled={qty <= 0} onClick={() => { setTarget(it); setQty(1); setNote('') }}>申请借用</MButton>
                  </div>
                )
              })}
            </div>
          )}
        </>
      ) : requestsQuery.isLoading ? <ListSkeleton count={3} withAvatar={false} /> : requests.length === 0 ? (
        <EmptyState icon={Package} title="暂无待审批借用" />
      ) : (
        <div className="mt-3 space-y-2">
          {requests.map((r: any) => (
            <div key={r?._id} className="rounded-m-md border border-m-line bg-m-surface p-3.5">
              <p className="text-m-sm font-bold">{r?.requestedBy?.username || r?.user?.username || '成员'} 申请借用 ×{r?.quantity || 1}</p>
              {r?.note ? <p className="mt-1 text-m-xs text-m-text3">{r.note}</p> : null}
              <div className="mt-2.5 flex gap-2">
                <MButton size="sm" className="flex-1" disabled={handleMutation.isPending} onClick={() => handleMutation.mutate({ rid: r._id, action: 'approve' })}>批准</MButton>
                <MButton size="sm" variant="ghost" className="flex-1" disabled={handleMutation.isPending} onClick={() => handleMutation.mutate({ rid: r._id, action: 'reject' })}>拒绝</MButton>
              </div>
            </div>
          ))}
        </div>
      )}

      <Sheet
        open={Boolean(target)}
        onClose={() => setTarget(null)}
        theme={theme}
        title="申请借用物品"
        description={String(target?.inventoryItem?.itemName || target?.itemName || target?.name || '')}
        footer={<MButton block disabled={borrowMutation.isPending} onClick={() => borrowMutation.mutate()}>{borrowMutation.isPending ? '提交中…' : '提交申请'}</MButton>}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-[12px] border border-m-line bg-m-surface2 px-3 py-2.5">
            <span className="text-m-xs font-semibold">借用数量</span>
            <div className="flex items-center gap-3">
              <button type="button" aria-label="减少数量" disabled={qty <= 1} onClick={() => setQty((q) => Math.max(1, q - 1))} className="grid h-8 w-8 place-items-center rounded-full border border-m-line disabled:opacity-40"><Minus className="h-4 w-4" /></button>
              <span className="text-m-sm font-extrabold tabular-nums">{qty}</span>
              <button type="button" aria-label="增加数量" disabled={qty >= Number(target?.quantity || 1)} onClick={() => setQty((q) => Math.min(Number(target?.quantity || 1), q + 1))} className="grid h-8 w-8 place-items-center rounded-full border border-m-line disabled:opacity-40"><Plus className="h-4 w-4" /></button>
            </div>
          </div>
          <div>
            <label htmlFor="team-borrow-note" className="mb-1.5 block text-m-xs font-semibold">备注（可选）</label>
            <textarea id="team-borrow-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="说明用途" className="w-full rounded-[12px] border border-m-line bg-m-surface2 p-3 text-m-sm outline-none" />
          </div>
        </div>
      </Sheet>
    </div>
  )
}
