import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { toast } from 'sonner'
import { Link2, PackageCheck, Unlink, Truck } from 'lucide-react'
import { transportService, type AttachableConsignment } from '@/services/api'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialConsignmentId?: string
  onAttached?: () => void
}

const fmtBJ = (value?: string | null) => {
  if (!value) return ''
  const d = new Date(new Date(value).getTime() + 8 * 3600000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

const LINK_STATUS: Record<string, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }> = {
  attached: { label: '待发车', variant: 'secondary' },
  in_transit: { label: '运输中', variant: 'default' },
  completed: { label: '已签收', variant: 'outline' },
  cancelled: { label: '已解绑', variant: 'destructive' },
}

export function TransportAttachDialog({ open, onOpenChange, initialConsignmentId, onAttached }: Props) {
  const queryClient = useQueryClient()
  const [lineId, setLineId] = useState('')
  const [consignmentId, setConsignmentId] = useState('')
  const [selected, setSelected] = useState<Record<string, number>>({})
  const [tripId, setTripId] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['transport', 'attachable'],
    queryFn: () => transportService.getAttachable(),
    enabled: open,
  })

  const lines = useMemo(() => (data?.lines || []).filter(l => (l.cargoTypes || []).includes('consignment')), [data])
  const consignments = data?.data || []
  const scheduledTrips = (data?.scheduledTrips || []).filter(t => !lineId || t.line === lineId)
  const activeLine = lines.find(l => l._id === lineId)
  const current = consignments.find(c => c._id === consignmentId)
  const activeLinks = (current?.transportLinks || []).filter(l => l.status !== 'cancelled')

  useEffect(() => {
    if (!open) return
    setLineId(prev => prev && lines.some(l => l._id === prev) ? prev : (lines[0]?._id || ''))
    setConsignmentId(prev => {
      if (initialConsignmentId && consignments.some(c => c._id === initialConsignmentId)) return initialConsignmentId
      return prev && consignments.some(c => c._id === prev) ? prev : (consignments[0]?._id || '')
    })
    setTripId('')
    setNote('')
  }, [open, lines, consignments, initialConsignmentId])

  useEffect(() => {
    if (!current) { setSelected({}); return }
    const next: Record<string, number> = {}
    for (const it of current.attachableItems || []) {
      if (it.attachableQuantity > 0) next[it._id] = it.attachableQuantity
    }
    setSelected(next)
  }, [current?._id, current?.attachableItems])

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['transport'] })
    void refetch()
    onAttached?.()
  }

  const submit = () => {
    if (!lineId) return toast.error('请先选择一条开放中的运输通道')
    if (!consignmentId) return toast.error('请选择要挂接的寄存订单')
    const items = Object.entries(selected)
      .filter(([, qty]) => Number(qty) > 0)
      .map(([itemId, quantity]) => ({ itemId, quantity: Number(quantity) }))
    if (!items.length) return toast.error('请至少勾选一件可挂接的寄存物品')
    setBusy(true)
    transportService.attachConsignment({
      lineId,
      consignmentId,
      items,
      tripId: tripId || undefined,
      note: note.trim() || undefined,
    }).then(res => {
      toast.success(res.message || '已挂接寄存订单')
      setNote('')
      refresh()
    }).catch(err => {
      toast.error(err?.response?.data?.message || err?.message || '挂接失败')
    }).finally(() => setBusy(false))
  }

  const detach = (linkId: string) => {
    if (!consignmentId) return
    setBusy(true)
    transportService.detachConsignment(consignmentId, linkId).then(() => {
      toast.success('已解绑寄存挂接')
      refresh()
    }).catch(err => {
      toast.error(err?.response?.data?.message || err?.message || '解绑失败')
    }).finally(() => setBusy(false))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Link2 className="w-5 h-5" />挂接寄存订单到运输通道</DialogTitle>
          <DialogDescription>
            运输通道由超级管理员建立，成员可自由选择通道并主动将本人寄存订单挂上；挂接不会改动原寄存数量，发车前可随时解绑。
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="py-10 text-center text-sm text-muted-foreground">加载中...</div>
        ) : (
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>运输通道</Label>
                <select className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                  value={lineId} onChange={e => { setLineId(e.target.value); setTripId('') }}>
                  {lines.length === 0 && <option value="">暂无开放中的寄存运输通道</option>}
                  {lines.map(l => <option key={l._id} value={l._id}>{l.name}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>寄存订单</Label>
                <select className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                  value={consignmentId} onChange={e => setConsignmentId(e.target.value)}>
                  {consignments.length === 0 && <option value="">暂无可挂接的寄存订单</option>}
                  {consignments.map(c => (
                    <option key={c._id} value={c._id}>
                      {c.consignmentNumber} · {c.depositorName || '寄存人'}（可挂 {c.attachableItems.reduce((s, i) => s + i.attachableQuantity, 0)} 件）
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {activeLine && (
              <div className="rounded-lg bg-muted/40 p-3 text-xs space-y-1">
                <p className="font-medium flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-primary" />
                  {activeLine.originName} → {activeLine.waypoints.map(w => w.shopName).join(' → ')}
                  {activeLine.waypoints.length ? ' → ' : ''}{activeLine.destinationName}
                </p>
                <p className="text-muted-foreground">{activeLine.scheduleLabel || '未设置发车计划'}</p>
              </div>
            )}

            {current && (
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5"><PackageCheck className="w-4 h-4" />选择挂接物品</Label>
                <div className="rounded-lg border divide-y max-h-56 overflow-y-auto">
                  {current.attachableItems.length === 0 ? (
                    <p className="p-4 text-xs text-muted-foreground text-center">该寄存订单暂无可挂接的剩余物品</p>
                  ) : current.attachableItems.map(it => (
                    <div key={it._id} className="flex items-center gap-3 p-3">
                      <input type="checkbox" className="accent-current"
                        checked={Number(selected[it._id] || 0) > 0}
                        onChange={e => setSelected(prev => ({
                          ...prev,
                          [it._id]: e.target.checked ? it.attachableQuantity : 0,
                        }))} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{it.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {it.itemNo ? `${it.itemNo} · ` : ''}库存 {it.quantity}，已转交 {it.transferredQuantity}，在途 {it.inTransportQuantity}，可挂 {it.attachableQuantity}
                        </p>
                      </div>
                      <Input type="number" min={0} max={it.attachableQuantity} className="h-8 w-20"
                        value={selected[it._id] ?? 0}
                        onChange={e => setSelected(prev => ({
                          ...prev,
                          [it._id]: Math.min(it.attachableQuantity, Math.max(0, Number(e.target.value) || 0)),
                        }))} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>目标班次</Label>
                <select className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                  value={tripId} onChange={e => setTripId(e.target.value)}>
                  <option value="">自动匹配下一班（无则新建待发车班次）</option>
                  {scheduledTrips.map(t => (
                    <option key={t._id} value={t._id}>
                      {t.tripNo} · {fmtBJ(t.departAt)} · {t.originName} → {t.destinationName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>交接备注</Label>
                <Input placeholder="可选，例如：寄存柜编号 / 联系人" value={note} onChange={e => setNote(e.target.value)} />
              </div>
            </div>

            {activeLinks.length > 0 && (
              <div className="space-y-2">
                <Label>该寄存订单的运输挂接</Label>
                <div className="rounded-lg border divide-y">
                  {activeLinks.map(l => (
                    <div key={l._id} className="flex flex-wrap items-center gap-2 p-3 text-xs">
                      <Badge variant={LINK_STATUS[l.status]?.variant || 'secondary'}>{LINK_STATUS[l.status]?.label || l.status}</Badge>
                      <span className="font-medium">{l.lineName || '运输通道'}</span>
                      <span className="text-muted-foreground">{l.tripNo} · {fmtBJ(l.attachedAt)}</span>
                      <span className="text-muted-foreground">
                        {l.items.map(i => `${i.name}×${i.quantity}`).join('、')}
                      </span>
                      {l.status === 'attached' && (
                        <Button size="sm" variant="ghost" className="ml-auto h-7 text-destructive"
                          disabled={busy} onClick={() => detach(l._id)}>
                          <Unlink className="w-3.5 h-3.5 mr-1" />解绑
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>关闭</Button>
          <Button onClick={submit} disabled={busy || !lineId || !consignmentId}>
            <Link2 className="w-4 h-4 mr-1" />确认挂接
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
