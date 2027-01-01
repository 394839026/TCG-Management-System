import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, CheckCircle2, Clock, MapPin, Plus, RefreshCw, Send, Truck } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, MButton, Segmented, Sheet, SubHeader } from '@/components/mobile'
import { transportService, type TransportLine, type TransportTrip } from '@/services/api'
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
  const queryClient = useQueryClient()
  const [seg, setSeg] = useState<'lines' | 'trips'>('lines')
  const [tripDetail, setTripDetail] = useState<TransportTrip | null>(null)
  const [dispatchLine, setDispatchLine] = useState<TransportLine | null>(null)
  const [departAt, setDepartAt] = useState('')

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['transport'] })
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
  const createTrip = () => run(
    () => transportService.createTrip({
      lineId: dispatchLine!._id,
      departAt: departAt ? new Date(`${departAt}:00+08:00`).toISOString() : undefined,
    }),
    '班次已生成',
    () => setDispatchLine(null)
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
        right={<button type="button" onClick={refresh} className="p-2 text-m-text2" aria-label="刷新"><RefreshCw className="h-4 w-4" /></button>}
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
          lines.length === 0 ? <EmptyState icon={Truck} title="暂无运输线路" description="在星轨网页端创建线路后即可在此查看与发车" /> :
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
              <div className="mt-3 flex justify-end">
                <MButton size="sm" onClick={() => {
                  setDispatchLine(line)
                  setDepartAt('')
                }}><Send className="h-3.5 w-3.5" />自定义发车</MButton>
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

      {/* 自定义发车 */}
      <Sheet
        open={Boolean(dispatchLine)}
        onClose={() => setDispatchLine(null)}
        theme={theme}
        title="自定义发车"
        description={dispatchLine?.name}
      >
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
          <MButton block disabled={action.isPending} onClick={createTrip}>
            <Plus className="h-4 w-4" />生成班次
          </MButton>
        </div>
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
    </div>
  )
}
