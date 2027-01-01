import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, CheckCircle2, Clock, Link2, MapPin, Plus, RefreshCw, Send, Truck } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, MButton, Segmented, Sheet, SubHeader } from '@/components/mobile'
import { transportService, type AttachableConsignment, type TransportLine, type TransportTrip } from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'
import { useMobileTheme } from '@/mobile/theme'

const STATUS_LABEL: Record<string, string> = {
  scheduled: '待发车', in_transit: '运输中', arrived: '待签收', completed: '已完成', cancelled: '已取消',
}

function formatBJ(value?: string | null): string {
  if (!value) return '-'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '-'
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(d)
}

function RouteLine({ line }: { line: TransportLine }) {
  const names = [
    line.originName || '起点',
    ...(line.waypoints || []).map(w => w.shopName || '中转'),
    line.destinationName || '终点',
  ]
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1 text-m-2xs text-m-text2">
      {names.map((n, i) => (
        <span key={i} className="flex items-center gap-1">
          {i > 0 && <ArrowRight className="h-3 w-3 opacity-60" />}
          <span className="rounded bg-m-surface3 px-1.5 py-0.5">{n}</span>
        </span>
      ))}
    </div>
  )
}

export default function MobileTransport() {
  const navigate = useNavigate()
  const theme = useMobileTheme()
  const { user } = useAuth()
  const isSuperAdmin = user?.role === 'superadmin'
  const queryClient = useQueryClient()
  const [seg, setSeg] = useState<'lines' | 'trips'>('lines')
  const [tripDetail, setTripDetail] = useState<TransportTrip | null>(null)
  const [dispatchLine, setDispatchLine] = useState<TransportLine | null>(null)
  const [dispatchConfirm, setDispatchConfirm] = useState(false)
  const [departAt, setDepartAt] = useState('')
  const [attachOpen, setAttachOpen] = useState(false)
  const [attachLineId, setAttachLineId] = useState('')
  const [attachConsignmentId, setAttachConsignmentId] = useState('')
  const [attachTripId, setAttachTripId] = useState('')
  const [attachQty, setAttachQty] = useState<Record<string, number>>({})

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['transport'] })
  const { data: attachableData } = useQuery({
    queryKey: ['transport', 'attachable'],
    queryFn: () => transportService.getAttachable(),
    enabled: attachOpen,
  })
  const attachLines = (attachableData?.lines || []).filter(l => (l.cargoTypes || []).includes('consignment'))
  const attachConsignments = (attachableData?.data || []) as AttachableConsignment[]
  const activeConsignment = attachConsignments.find(c => c._id === attachConsignmentId)
  const activeLine = attachLines.find(l => l._id === attachLineId)
  const targetTrips = (attachableData?.scheduledTrips || []).filter(t => !attachLineId || t.line === attachLineId)

  useEffect(() => {
    if (!attachOpen || !attachableData) return
    if (!attachLines.some(l => l._id === attachLineId)) setAttachLineId(attachLines[0]?._id || '')
    if (!attachConsignments.some(c => c._id === attachConsignmentId)) {
      setAttachConsignmentId(attachConsignments[0]?._id || '')
    }
  }, [attachOpen, attachableData])

  useEffect(() => {
    if (!activeConsignment) { setAttachQty({}); return }
    const next: Record<string, number> = {}
    for (const it of activeConsignment.attachableItems || []) next[it._id] = it.attachableQuantity
    setAttachQty(next)
  }, [activeConsignment])

  const openAttach = () => {
    setAttachTripId('')
    setAttachOpen(true)
  }
  const submitAttach = () => {
    if (!attachLineId || !attachConsignmentId || !activeConsignment) return toast.error('请选择运输通道与寄存订单')
    const items = Object.entries(attachQty)
      .filter(([, q]) => Number(q) > 0)
      .map(([itemId, quantity]) => ({ itemId, quantity: Number(quantity) }))
    if (!items.length) return toast.error('请至少勾选一件寄存物品')
    run(
      () => transportService.attachConsignment({
        lineId: attachLineId,
        consignmentId: attachConsignmentId,
        items,
        tripId: attachTripId || undefined,
      }),
      '已挂接寄存订单到运输通道',
      () => setAttachOpen(false)
    )
  }
  const detachLink = (linkId: string) => run(
    () => transportService.detachConsignment(attachConsignmentId, linkId),
    '已解绑寄存挂接'
  )
  const { data: linesData, isLoading: linesLoading, isError: linesError, refetch: refetchLines } = useQuery({
    queryKey: ['transport', 'lines'], queryFn: () => transportService.getLines(),
  })
  const { data: tripsData, isLoading: tripsLoading, isError: tripsError, refetch: refetchTrips } = useQuery({
    queryKey: ['transport', 'trips'], queryFn: () => transportService.getTrips({ limit: 100 }),
  })
  const lines = linesData?.data || []
  const trips = tripsData?.data || []

  const action = useMutation({
    mutationFn: (task: { fn: () => Promise<any>; msg: string; after?: () => void }) => task.fn(),
    onSuccess: (_data, task) => { toast.success(task.msg); refresh(); task.after?.() },
    onError: (e: any) => toast.error(e?.response?.data?.message || '操作失败'),
  })
  const run = (fn: () => Promise<any>, msg: string, after?: () => void) => action.mutate({ fn, msg, after })
  const confirmDispatchTime = () => {
    if (!dispatchLine) return
    if (departAt && Number.isNaN(new Date(`${departAt}:00+08:00`).getTime())) return toast.error('发车时间无效')
    setDispatchConfirm(true)
  }
  const createTrip = () => run(
    () => transportService.createTrip({
      lineId: dispatchLine!._id,
      departAt: departAt ? new Date(`${departAt}:00+08:00`).toISOString() : undefined,
    }),
    '班次已生成',
    () => { setDispatchLine(null); setDispatchConfirm(false) }
  )
  const dispatch = () => run(() => transportService.dispatch(tripDetail!._id), '已发车', () => setTripDetail(null))
  const complete = () => run(() => transportService.complete(tripDetail!._id), '已签收完成', () => setTripDetail(null))
  const cancel = () => run(() => transportService.cancel(tripDetail!._id), '班次已取消', () => setTripDetail(null))
  const arriveStop = (index: number) => run(
    () => transportService.arriveStop(tripDetail!._id, index), '已登记到站', () => setTripDetail(null)
  )
  const departStop = (index: number) => run(
    () => transportService.departStop(tripDetail!._id, index), '已离站', () => setTripDetail(null)
  )

  return (
    <div className="pb-6">
      <SubHeader
        title="快捷运输"
        onBack={() => navigate('/m/me')}
        right={<div className="flex items-center gap-1">
          <button type="button" onClick={openAttach} className="p-2 text-m-text2" aria-label="挂接寄存订单"><Link2 className="h-4 w-4" /></button>
          <button type="button" onClick={refresh} className="p-2 text-m-text2" aria-label="刷新"><RefreshCw className="h-4 w-4" /></button>
        </div>}
      >
        <Segmented<'lines' | 'trips'>
          options={[{ value: 'lines', label: '运输线路' }, { value: 'trips', label: '班次运单' }]}
          value={seg} onChange={setSeg} ariaLabel="快捷运输分页"
        />
      </SubHeader>

      <div className="px-4 pt-3 space-y-2.5">
        {seg === 'lines' ? (
          linesError ? <ErrorState onRetry={() => void refetchLines()} /> :
          linesLoading ? <ListSkeleton count={4} /> :
          lines.length === 0 ? <EmptyState icon={Truck} title="暂无运输通道" description="运输通道由超级管理员建立，建立后成员可参与站点接力与寄存挂接" /> :
          lines.map(line => (
            <div key={line._id} className="rounded-m-lg border border-m-line bg-m-surface p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-m-base font-bold">{line.name}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-m-2xs text-m-text3">
                    <Clock className="h-3 w-3" />{line.scheduleLabel}
                  </p>
                </div>
                <span className={`flex-none rounded px-1.5 py-0.5 text-m-2xs font-bold ${
                  line.enabled ? 'bg-emerald-500/15 text-emerald-500' : 'bg-m-surface3 text-m-text3'
                }`}>{line.enabled ? '运行中' : '已停用'}</span>
              </div>
              <RouteLine line={line} />
              {line.nextDepartures && line.nextDepartures.length > 0 && (
                <p className="mt-2 text-m-2xs text-m-text3">下次发车 {formatBJ(line.nextDepartures[0])}</p>
              )}
              <div className="mt-3 flex justify-end gap-2">
                {(line.cargoTypes || []).includes('consignment') && (
                  <MButton size="sm" variant="ghost" onClick={openAttach}>
                    <Link2 className="h-3.5 w-3.5" />挂接寄存订单
                  </MButton>
                )}
                {isSuperAdmin && <MButton size="sm" onClick={() => {
                  setDispatchLine(line)
                  setDepartAt('')
                  setDispatchConfirm(false)
                }}><Send className="h-3.5 w-3.5" />自定义发车</MButton>}
              </div>
            </div>
          ))
        ) : (
          tripsError ? <ErrorState onRetry={() => void refetchTrips()} /> :
          tripsLoading ? <ListSkeleton count={4} /> :
          trips.length === 0 ? <EmptyState icon={Truck} title="暂无班次" description="定期线路会自动生成待装车班次" /> :
          trips.map(t => (
            <button key={t._id} type="button" onClick={() => setTripDetail(t)}
              className="w-full rounded-m-lg border border-m-line bg-m-surface p-3.5 text-left">
              <div className="flex items-center justify-between gap-2">
                <p className="text-m-sm font-bold">{t.tripNo}</p>
                <span className="rounded bg-m-brand/15 px-1.5 py-0.5 text-m-2xs font-bold text-m-brand">
                  {STATUS_LABEL[t.status] || t.status}
                </span>
              </div>
              <p className="mt-1 text-m-2xs text-m-text3">{t.lineName || '自定义班次'}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1 text-m-2xs text-m-text2">
                <MapPin className="h-3 w-3" />{t.originName}
                {(t.stops || []).filter(s => s.role === 'waypoint').map((s, i) => (
                  <span key={i} className="flex items-center gap-1">
                    <ArrowRight className="h-3 w-3" /><span>{s.shopName}</span>
                  </span>
                ))}
                <ArrowRight className="h-3 w-3" />{t.destinationName}
              </div>
              <p className="mt-1.5 text-m-2xs text-m-text3">
                发车 {formatBJ(t.departAt)} · 货物 {t.cargo?.length || 0} 项
              </p>
            </button>
          ))
        )}
      </div>

      {/* 自定义发车（两步确认） */}
      <Sheet
        open={Boolean(dispatchLine)}
        onClose={() => { setDispatchLine(null); setDispatchConfirm(false) }}
        theme={theme}
        title={dispatchConfirm ? '确认自定义发车' : '自定义发车'}
        description={dispatchLine?.name}
      >
        {!dispatchConfirm ? (
          <div className="space-y-3">
            {dispatchLine && <RouteLine line={dispatchLine} />}
            <div>
              <label className="mb-1 block text-m-2xs text-m-text3">发车时间（北京时间，留空为立即）</label>
              <input
                type="datetime-local"
                value={departAt}
                onChange={e => setDepartAt(e.target.value)}
                className="h-10 w-full rounded-m-md border border-m-line bg-m-surface2 px-3 text-m-sm"
              />
            </div>
            <MButton block disabled={action.isPending} onClick={confirmDispatchTime}>
              <Plus className="h-4 w-4" />下一步：核对发车信息
            </MButton>
          </div>
        ) : (
          <div className="space-y-3">
            {dispatchLine && <RouteLine line={dispatchLine} />}
            <div className="rounded-m-md border border-m-line bg-m-surface2 p-3 space-y-1.5">
              <p className="text-m-2xs text-m-text3">发车时间（北京时间）</p>
              <p className="text-m-sm font-bold">
                {departAt ? formatBJ(new Date(`${departAt}:00+08:00`).toISOString()) : '立即发车（以当前时间为准）'}
              </p>
            </div>
            <p className="text-m-2xs text-m-text3">请核对线路与发车时间，确认后将生成待发车班次。</p>
            <div className="flex gap-2">
              <MButton variant="ghost" className="flex-1" disabled={action.isPending}
                onClick={() => setDispatchConfirm(false)}>返回修改</MButton>
              <MButton className="flex-1" disabled={action.isPending} onClick={createTrip}>
                确认生成班次
              </MButton>
            </div>
          </div>
        )}
      </Sheet>

      {/* 班次详情与流转 */}
      <Sheet
        open={Boolean(tripDetail)}
        onClose={() => setTripDetail(null)}
        theme={theme}
        title={tripDetail?.tripNo || '班次详情'}
        description={tripDetail ? `${tripDetail.lineName || '自定义班次'} · ${STATUS_LABEL[tripDetail.status] || tripDetail.status}` : ''}
      >
        {tripDetail && (
          <div className="space-y-3">
            <div className="space-y-2">
              {tripDetail.stops.map((s, i) => (
                <div key={s._id || i} className="rounded-m-md border border-m-line bg-m-surface2 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-m-sm font-bold">{s.shopName}</span>
                    <span className="text-m-2xs text-m-text3">
                      {s.role === 'origin' ? '起点' : s.role === 'destination' ? '终点' : '中转'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-m-2xs text-m-text3">预计 {formatBJ(s.plannedArrival)}</p>
                  {s.arrivedAt && <p className="text-m-2xs text-emerald-500">实际到站 {formatBJ(s.arrivedAt)}</p>}
                  <div className="mt-2 flex gap-2">
                    {tripDetail.status === 'in_transit' && s.role !== 'origin' && s.status === 'pending' && (
                      <MButton size="sm" onClick={() => arriveStop(i)}>
                        <CheckCircle2 className="h-3.5 w-3.5" />到站
                      </MButton>
                    )}
                    {tripDetail.status === 'in_transit' && s.role === 'waypoint' && s.status === 'arrived' && (
                      <MButton size="sm" variant="ghost" onClick={() => departStop(i)}>
                        <Send className="h-3.5 w-3.5" />离站
                      </MButton>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="rounded-m-md border border-m-line p-2.5">
              <p className="text-m-2xs text-m-text3">装载清单</p>
              {tripDetail.cargo?.length ? tripDetail.cargo.map((c, i) => (
                <p key={i} className="mt-1 text-m-xs">· {c.name} × {c.quantity} {c.unit || '件'}</p>
              )) : <p className="mt-1 text-m-xs text-m-text3">待装车</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {tripDetail.status === 'scheduled' && (
                <MButton block onClick={dispatch}><Send className="h-4 w-4" />确认发车</MButton>
              )}
              {(tripDetail.status === 'arrived' || tripDetail.status === 'in_transit') && (
                <MButton block onClick={complete}><CheckCircle2 className="h-4 w-4" />终点签收</MButton>
              )}
              {(tripDetail.status === 'scheduled' || tripDetail.status === 'in_transit') && (
                <MButton block variant="danger" onClick={cancel}>取消班次</MButton>
              )}
            </div>
          </div>
        )}
      </Sheet>

      {/* 挂接寄存订单 */}
      <Sheet
        open={attachOpen}
        onClose={() => setAttachOpen(false)}
        theme={theme}
        title="挂接寄存订单"
        description="通道由超级管理员建立，成员可主动将本人寄存订单挂上"
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-m-2xs text-m-text3">运输通道</label>
            <select value={attachLineId} onChange={e => { setAttachLineId(e.target.value); setAttachTripId('') }}
              className="h-10 w-full rounded-m-md border border-m-line bg-m-surface2 px-3 text-m-sm">
              {attachLines.length === 0 && <option value="">暂无开放中的寄存运输通道</option>}
              {attachLines.map(l => <option key={l._id} value={l._id}>{l.name}</option>)}
            </select>
            {activeLine && <p className="mt-1 text-m-2xs text-m-text3">{activeLine.scheduleLabel}</p>}
          </div>
          <div>
            <label className="mb-1 block text-m-2xs text-m-text3">寄存订单</label>
            <select value={attachConsignmentId} onChange={e => setAttachConsignmentId(e.target.value)}
              className="h-10 w-full rounded-m-md border border-m-line bg-m-surface2 px-3 text-m-sm">
              {attachConsignments.length === 0 && <option value="">暂无可挂接的寄存订单</option>}
              {attachConsignments.map(c => (
                <option key={c._id} value={c._id}>{c.consignmentNumber} · 可挂 {c.attachableItems.reduce((s, i) => s + i.attachableQuantity, 0)} 件</option>
              ))}
            </select>
          </div>
          {activeConsignment && (
            <div className="rounded-m-md border border-m-line p-2.5 space-y-1.5">
              <p className="text-m-2xs text-m-text3">选择挂接物品</p>
              {activeConsignment.attachableItems.length === 0 ? (
                <p className="text-m-xs text-m-text3">无剩余可挂接物品</p>
              ) : activeConsignment.attachableItems.map(it => (
                <div key={it._id} className="flex items-center gap-2">
                  <input type="checkbox" checked={Number(attachQty[it._id] || 0) > 0}
                    onChange={e => setAttachQty(prev => ({ ...prev, [it._id]: e.target.checked ? it.attachableQuantity : 0 }))} />
                  <span className="flex-1 truncate text-m-xs">{it.name}</span>
                  <input type="number" min={0} max={it.attachableQuantity} value={attachQty[it._id] ?? 0}
                    onChange={e => setAttachQty(prev => ({ ...prev, [it._id]: Math.min(it.attachableQuantity, Math.max(0, Number(e.target.value) || 0)) }))}
                    className="h-8 w-16 rounded border border-m-line bg-m-surface2 px-2 text-m-xs" />
                </div>
              ))}
            </div>
          )}
          <div>
            <label className="mb-1 block text-m-2xs text-m-text3">目标班次（可选）</label>
            <select value={attachTripId} onChange={e => setAttachTripId(e.target.value)}
              className="h-10 w-full rounded-m-md border border-m-line bg-m-surface2 px-3 text-m-xs">
              <option value="">自动匹配下一班（无则新建待发车班次）</option>
              {targetTrips.map(t => (
                <option key={t._id} value={t._id}>{t.tripNo} · {formatBJ(t.departAt)} · {t.originName} → {t.destinationName}</option>
              ))}
            </select>
          </div>
          {(activeConsignment?.transportLinks || []).filter(l => l.status !== 'cancelled').length > 0 && (
            <div className="rounded-m-md border border-m-line p-2.5 space-y-2">
              <p className="text-m-2xs text-m-text3">已挂接记录</p>
              {activeConsignment!.transportLinks.filter(l => l.status !== 'cancelled').map(l => (
                <div key={l._id} className="flex items-center justify-between gap-2 text-m-2xs">
                  <span className="truncate">{l.lineName} · {l.tripNo} · {l.status === 'attached' ? '待发车' : l.status === 'in_transit' ? '运输中' : '已签收'}</span>
                  {l.status === 'attached' && (
                    <button type="button" className="text-m-danger" onClick={() => detachLink(l._id)}>解绑</button>
                  )}
                </div>
              ))}
            </div>
          )}
          <MButton block disabled={action.isPending} onClick={submitAttach}>
            <Link2 className="h-4 w-4" />确认挂接
          </MButton>
        </div>
      </Sheet>
    </div>
  )
}
