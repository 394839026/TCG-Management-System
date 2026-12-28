import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Copy, Minus, Plus, Search, Ticket, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  ConfirmSheet,
  EmptyState,
  ErrorState,
  ListSkeleton,
  MButton,
  Segmented,
  Sheet,
  SubHeader,
} from '@/components/mobile'
import { consignmentService, type Consignment, type ConsignmentItem } from '@/services/api'
import { inventoryService } from '@/services/inventory'
import { useMobileTheme } from '@/mobile/theme'

type Filter = 'all' | 'active' | 'done' | 'expired'
type DraftItem = { key: string; source: 'manual' | 'inventory'; name: string; quantity: number; inventoryItemId?: string; images?: string[]; rarity?: string; gameType?: string[] }

const STATUS_LABEL: Record<string, string> = {
  pending: '待转交', partial: '部分转交', completed: '已转交', cancelled: '已取消', expired: '已过期',
}
const FILTER_STATUS: Record<Filter, string[]> = {
  all: [], active: ['pending', 'partial'], done: ['completed'], expired: ['cancelled', 'expired'],
}

function countdown(expiresAt?: string | null): string {
  if (!expiresAt) return '未设置有效期'
  const ms = new Date(expiresAt).getTime() - Date.now()
  if (Number.isNaN(ms) || ms <= 0) return '已过期'
  const d = Math.floor(ms / 86_400_000)
  const h = Math.floor((ms % 86_400_000) / 3_600_000)
  return `剩余 ${d} 天 ${h} 小时`
}

function useDebounced<T>(v: T, ms = 300): T {
  const [s, setS] = useState(v)
  useEffect(() => {
    const t = window.setTimeout(() => setS(v), ms)
    return () => window.clearTimeout(t)
  }, [v, ms])
  return s
}

export default function MobileConsignments() {
  const queryClient = useQueryClient()
  const theme = useMobileTheme()
  const [filter, setFilter] = useState<Filter>('all')
  const [detail, setDetail] = useState<Consignment | null>(null)
  const [cancelTarget, setCancelTarget] = useState<Consignment | null>(null)
  const [wizardOpen, setWizardOpen] = useState(false)
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [source, setSource] = useState<'manual' | 'inventory'>('manual')
  const [manualName, setManualName] = useState('')
  const [manualQty, setManualQty] = useState(1)
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState<DraftItem[]>([])
  const [recipient, setRecipient] = useState('')
  const [note, setNote] = useState('')
  const [deadline, setDeadline] = useState(30)
  const [created, setCreated] = useState<Consignment | null>(null)
  const debouncedSearch = useDebounced(search.trim(), 300)

  const listQuery = useQuery({
    queryKey: ['consignments', '', ''],
    queryFn: () => consignmentService.list({ limit: 50 }),
  })
  const recipientsQuery = useQuery({
    queryKey: ['consignmentRecipients', ''],
    queryFn: () => consignmentService.getRecipients(),
    enabled: wizardOpen,
  })
  const poolQuery = useQuery({
    queryKey: ['consignmentInventory', debouncedSearch],
    queryFn: () => inventoryService.getAll({ search: debouncedSearch || undefined, page: 1, limit: 20, showZeroQuantity: 'false' }),
    enabled: wizardOpen && source === 'inventory' && Boolean(debouncedSearch),
  })

  const createMutation = useMutation({
    mutationFn: () => consignmentService.create({
      items: draft.map((d) => ({
        source: d.source, quantity: d.quantity, name: d.name,
        ...(d.inventoryItemId ? { inventoryItemId: d.inventoryItemId } : {}),
        ...(d.images ? { images: d.images } : {}),
        ...(d.rarity ? { rarity: d.rarity } : {}),
        ...(d.gameType ? { gameType: d.gameType } : {}),
      })),
      recipient: recipient || undefined,
      note: note.trim() || undefined,
      deadlineDays: deadline,
    }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['consignments'] })
      setCreated(res.data)
      setStep(3)
      toast.success('寄存清单已创建')
    },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string } }; message?: string }
      toast.error(e?.response?.data?.message || e?.message || '创建失败，请稍后重试')
    },
  })

  const cancelMutation = useMutation({
    mutationFn: (id: string) => consignmentService.cancel(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['consignments'] })
      setCancelTarget(null); setDetail(null)
      toast.success('寄存清单已取消')
    },
    onError: () => toast.error('取消失败，请稍后重试'),
  })

  const all = listQuery.data?.data || []
  const items = all.filter((c) => !FILTER_STATUS[filter].length || FILTER_STATUS[filter].includes(c.status))

  const openWizard = () => {
    setWizardOpen(true); setStep(1); setCreated(null)
    setDraft([]); setManualName(''); setManualQty(1); setSearch('')
    setRecipient(''); setNote(''); setDeadline(30)
  }

  const addManual = () => {
    const name = manualName.trim()
    if (!name) { toast.error('请输入物品名称'); return }
    setDraft((d) => [...d, { key: `m-${Date.now()}`, source: 'manual', name, quantity: Math.max(1, manualQty) }])
    setManualName(''); setManualQty(1)
  }

  const addInventory = (item: { _id?: string; id?: string; itemName?: string; images?: string[]; rarity?: string; gameType?: string | string[] }) => {
    const id = String(item._id || item.id || '')
    if (!id) return
    setDraft((d) => [...d, {
      key: `i-${id}`, source: 'inventory', name: item.itemName || '未命名卡牌', quantity: 1,
      inventoryItemId: id, images: item.images, rarity: item.rarity,
      gameType: Array.isArray(item.gameType) ? item.gameType : item.gameType ? [item.gameType] : undefined,
    }])
    toast.success('已加入清单')
  }

  const copyCode = async (code?: string) => {
    if (!code) return
    try { await navigator.clipboard.writeText(code); toast.success('取件码已复制') }
    catch { toast.error('复制失败，请长按选择') }
  }

  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader
        title="寄存转交"
        onBack={() => history.back()}
        right={
          <button type="button" onClick={openWizard} aria-label="新建寄存" className="grid h-10 w-10 place-items-center rounded-full text-m-brand">
            <Plus className="h-5 w-5" />
          </button>
        }
      />
      <Segmented<Filter>
        ariaLabel="寄存状态"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: '全部' },
          { value: 'active', label: '寄存中' },
          { value: 'done', label: '已转交' },
          { value: 'expired', label: '已结束' },
        ]}
      />

      {listQuery.isLoading ? <ListSkeleton count={4} /> : listQuery.isError && items.length === 0 ? (
        <ErrorState message="寄存清单没能加载出来" onRetry={listQuery.refetch} />
      ) : items.length === 0 ? (
        <EmptyState icon={Ticket} title="暂无寄存清单" description="点右上角 + 新建寄存，把卡牌寄存给其他玩家。" />
      ) : (
        <div className="space-y-2.5">
          {items.map((c) => (
            <button
              key={c._id}
              type="button"
              onClick={() => setDetail(c)}
              className="w-full rounded-m-md border border-m-line bg-m-surface p-3.5 text-left"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate font-mono text-m-xs text-m-text2">{c.consignmentNumber}</p>
                <span className="flex-none rounded-md bg-m-surface3 px-1.5 py-0.5 text-m-2xs text-m-text2">{STATUS_LABEL[c.status] || c.status}</span>
              </div>
              <p className="mt-1.5 truncate text-m-sm font-bold">{c.items?.map((i) => i.name).join('、') || '未指定物品'}</p>
              <div className="mt-1.5 flex items-center justify-between gap-2 text-m-2xs text-m-text3 tabular-nums">
                <span>{c.items?.length || 0} 种 · {c.items?.reduce((s, i) => s + (i.quantity || 0), 0) || 0} 张</span>
                <span>{countdown(c.expiresAt)}</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* 详情 */}
      <Sheet open={Boolean(detail)} onClose={() => setDetail(null)} theme={theme} title="寄存清单详情" description={detail?.consignmentNumber}>
        {detail ? (
          <div className="space-y-3 text-m-sm">
            <div className="rounded-[12px] border border-m-line bg-m-surface2 p-3">
              <p className="text-m-xs text-m-text3">取件码</p>
              <div className="mt-1 flex items-center gap-2">
                <span className="flex-1 font-mono text-m-lg font-extrabold tracking-widest">{detail.pickupCode || '—'}</span>
                <button type="button" aria-label="复制取件码" onClick={() => copyCode(detail.pickupCode || '')} className="grid h-10 w-10 place-items-center rounded-lg text-m-brand">
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              {detail.items?.map((i: ConsignmentItem, idx) => (
                <div key={i._id || idx} className="flex justify-between gap-2 text-m-xs">
                  <span className="min-w-0 truncate text-m-text2">{i.name}</span>
                  <span className="flex-none tabular-nums">×{i.quantity}</span>
                </div>
              ))}
            </div>
            <p className="text-m-xs text-m-text3">{countdown(detail.expiresAt)}</p>
            {(detail.status === 'pending' || detail.status === 'partial') ? (
              <MButton variant="danger" block onClick={() => setCancelTarget(detail)}><Trash2 className="h-4 w-4" />取消寄存</MButton>
            ) : null}
          </div>
        ) : null}
      </Sheet>

      {/* 新建向导 */}
      <Sheet
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        theme={theme}
        title={created ? '寄存码已生成' : `新建寄存 · 第 ${step} / 2 步`}
        description={created ? '把取件码发给对方即可领取' : step === 1 ? '录入要寄存的物品' : '确认接收人与有效期'}
        footer={created ? (
          <MButton block onClick={() => copyCode(created.pickupCode || '')}>复制取件码</MButton>
        ) : step === 1 ? (
          <MButton block disabled={draft.length === 0} onClick={() => setStep(2)}>下一步</MButton>
        ) : (
          <>
            <MButton variant="ghost" className="flex-1" onClick={() => setStep(1)}>上一步</MButton>
            <MButton className="flex-[1.4]" disabled={createMutation.isPending} onClick={() => createMutation.mutate()}>
              {createMutation.isPending ? '创建中…' : '确认寄存'}
            </MButton>
          </>
        )}
      >
        {created ? (
          <div className="rounded-[12px] border border-m-line bg-m-surface2 p-4 text-center">
            <p className="font-mono text-m-2xl font-extrabold tracking-[0.2em] text-m-brand">{created.pickupCode}</p>
            <p className="mt-2 text-m-xs text-m-text3">{created.consignmentNumber}</p>
          </div>
        ) : step === 1 ? (
          <div className="space-y-3">
            <Segmented<'manual' | 'inventory'>
              ariaLabel="录入方式"
              value={source}
              onChange={setSource}
              options={[{ value: 'manual', label: '手动录入' }, { value: 'inventory', label: '从卡册选' }]}
            />
            {source === 'manual' ? (
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <label htmlFor="cons-name" className="mb-1.5 block text-m-xs font-semibold">物品名称</label>
                  <input id="cons-name" value={manualName} onChange={(e) => setManualName(e.target.value)} placeholder="例如 闪卡一盒" className="h-[44px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3 text-m-sm outline-none" />
                </div>
                <div className="w-[100px] flex-none">
                  <label className="mb-1.5 block text-m-xs font-semibold">数量</label>
                  <div className="flex h-[44px] items-center rounded-[12px] border border-m-line bg-m-surface2">
                    <button type="button" aria-label="减少数量" onClick={() => setManualQty(Math.max(1, manualQty - 1))} className="grid h-11 w-8 place-items-center text-m-text3"><Minus className="h-4 w-4" /></button>
                    <span className="flex-1 text-center text-m-sm font-bold tabular-nums">{manualQty}</span>
                    <button type="button" aria-label="增加数量" onClick={() => setManualQty(manualQty + 1)} className="grid h-11 w-8 place-items-center text-m-text3"><Plus className="h-4 w-4" /></button>
                  </div>
                </div>
                <MButton size="sm" onClick={addManual} className="flex-none">加入</MButton>
              </div>
            ) : (
              <div>
                <div className="mb-2 flex h-[44px] items-center gap-2 rounded-[12px] border border-m-line bg-m-surface2 px-3">
                  <Search className="h-4 w-4 flex-none text-m-text3" />
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索卡册中的卡牌" className="min-w-0 flex-1 bg-transparent text-m-sm outline-none" />
                </div>
                <div className="max-h-[180px] space-y-1 overflow-y-auto">
                  {(poolQuery.data?.data || []).map((item: { _id?: string; id?: string; itemName?: string; images?: string[]; rarity?: string; gameType?: string | string[] }, idx) => (
                    <button key={item._id || item.id || idx} type="button" onClick={() => addInventory(item)} className="flex min-h-[44px] w-full items-center gap-2 rounded-[10px] border border-m-line px-2.5 text-left">
                      <span className="min-w-0 flex-1 truncate text-m-xs">{item.itemName || '未命名卡牌'}</span>
                      <Plus className="h-4 w-4 flex-none text-m-brand" />
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="rounded-[12px] border border-m-line bg-m-surface2 p-2.5">
              <p className="mb-1.5 text-m-xs font-semibold">已选清单（{draft.length}）</p>
              {draft.length === 0 ? <p className="text-m-2xs text-m-text3">还没有物品</p> : draft.map((d) => (
                <div key={d.key} className="flex items-center gap-2 border-t border-m-line py-2 first:border-t-0">
                  <span className="min-w-0 flex-1 truncate text-m-xs">{d.name}</span>
                  <span className="flex-none text-m-xs tabular-nums">×{d.quantity}</span>
                  {d.source === 'manual' ? (
                    <div className="flex flex-none items-center">
                      <button type="button" aria-label="减少" onClick={() => setDraft((prev) => prev.map((x) => x.key === d.key ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x))} className="grid h-9 w-8 place-items-center"><Minus className="h-3.5 w-3.5" /></button>
                      <button type="button" aria-label="增加" onClick={() => setDraft((prev) => prev.map((x) => x.key === d.key ? { ...x, quantity: x.quantity + 1 } : x))} className="grid h-9 w-8 place-items-center"><Plus className="h-3.5 w-3.5" /></button>
                    </div>
                  ) : null}
                  <button type="button" aria-label="移除" onClick={() => setDraft((prev) => prev.filter((x) => x.key !== d.key))} className="grid h-9 w-8 place-items-center text-m-danger"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="mb-1.5 block text-m-xs font-semibold">指定接收人（可选）</label>
              <select value={recipient} onChange={(e) => setRecipient(e.target.value)} className="h-[44px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3 text-m-sm outline-none">
                <option value="">不指定，任何人可凭码领取</option>
                {(recipientsQuery.data?.data || []).map((r: { _id: string; username: string }) => (
                  <option key={r._id} value={r._id}>{r.username}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-m-xs font-semibold">有效期</label>
              <div className="flex gap-2">
                {[7, 15, 30].map((d) => (
                  <button key={d} type="button" onClick={() => setDeadline(d)} className={`min-h-[40px] flex-1 rounded-[11px] border text-m-xs font-semibold ${deadline === d ? 'border-m-brand bg-m-brand/15 text-m-brand' : 'border-m-line bg-m-surface text-m-text2'}`}>{d} 天</button>
                ))}
              </div>
            </div>
            <div>
              <label htmlFor="cons-note" className="mb-1.5 block text-m-xs font-semibold">备注（可选）</label>
              <textarea id="cons-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="给接收人留句话" className="w-full resize-none rounded-[12px] border border-m-line bg-m-surface2 p-3 text-m-sm outline-none" />
            </div>
            <div className="rounded-[12px] border border-m-line bg-m-surface2 p-3 text-m-xs text-m-text2">
              <div className="flex items-center gap-1.5"><Bell className="h-4 w-4 text-m-brand" />共 {draft.length} 种物品，{draft.reduce((s, d) => s + d.quantity, 0)} 张</div>
            </div>
          </div>
        )}
      </Sheet>

      <ConfirmSheet
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        theme={theme}
        danger
        title="取消这张寄存清单？"
        description="取消后取件码立即失效，物品退回寄存人卡册。"
        confirmText="取消寄存"
        loading={cancelMutation.isPending}
        onConfirm={() => { if (cancelTarget) cancelMutation.mutate(cancelTarget._id) }}
      />
    </div>
  )
}
