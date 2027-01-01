import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useConfirm } from '@/components/common/ConfirmProvider'
import { useAuth } from '@/contexts/AuthContext'
import { TransportAttachDialog } from '@/components/transport/TransportAttachDialog'
import {
  Truck, Plus, Route as RouteIcon, Clock, MapPin, PackageCheck, ArrowRight,
  Edit, Power, Trash2, Send, CheckCircle2, XCircle, ChevronUp, ChevronDown,
  CalendarClock, Navigation, Package, Search, RefreshCw, Warehouse, ClipboardList, Link2
} from 'lucide-react'
import { toast } from 'sonner'
import {
  transportService,
  shopService,
  consignmentService,
  type TransportLine,
  type TransportTrip,
  type TransportWaypoint,
  type TransportCargoItem,
  type Shop,
} from '@/services/api'

const WEEKDAY_OPTIONS = [
  { key: 0, label: '日' }, { key: 1, label: '一' }, { key: 2, label: '二' },
  { key: 3, label: '三' }, { key: 4, label: '四' }, { key: 5, label: '五' }, { key: 6, label: '六' },
]

const TRIP_STATUS: Record<string, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }> = {
  scheduled: { label: '待发车', variant: 'secondary' },
  in_transit: { label: '运输中', variant: 'default' },
  arrived: { label: '待签收', variant: 'default' },
  completed: { label: '已完成', variant: 'outline' },
  cancelled: { label: '已取消', variant: 'destructive' },
}

const CARGO_LABEL: Record<string, string> = {
  consignment: '寄存卡牌',
  goods: '店铺货物',
  manual: '手动登记',
}

function formatBJ(value?: string | null, withDate = true): string {
  if (!value) return '-'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '-'
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    ...(withDate ? { year: 'numeric', month: '2-digit', day: '2-digit' } : {}),
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(d)
}

function toLocalInput(value?: string | null): string {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)?.value || '00'
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

function fromLocalInput(value: string): string {
  return value ? new Date(`${value}:00+08:00`).toISOString() : ''
}

type LineForm = {
  _id?: string
  name: string
  origin: string
  destination: string
  waypoints: TransportWaypoint[]
  finalTravelMinutes: number
  cargoTypes: Array<'consignment' | 'goods' | 'manual'>
  scheduleMode: 'recurring' | 'custom'
  recurringType: 'weekly' | 'interval'
  weekdays: number[]
  time: string
  everyHours: number
  customAt: string
  note: string
}

const emptyLineForm = (): LineForm => ({
  name: '', origin: '', destination: '', waypoints: [], finalTravelMinutes: 45,
  cargoTypes: ['consignment', 'goods'], scheduleMode: 'recurring', recurringType: 'weekly',
  weekdays: [1, 2, 3, 4, 5], time: '14:00', everyHours: 24, customAt: '', note: '',
})

function RouteChain({ originName, waypoints, destinationName, compact = false }: {
  originName: string
  waypoints: Array<{ shopName?: string; travelMinutes?: number; dwellMinutes?: number }>
  destinationName: string
  compact?: boolean
}) {
  const nodes = [
    { name: originName || '起点', role: '起点' },
    ...(waypoints || []).map((w, i) => ({ name: w.shopName || `中转 ${i + 1}`, role: '中转' })),
    { name: destinationName || '终点', role: '终点' },
  ]
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {nodes.map((n, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <span className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs ${
            n.role === '起点' ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
              : n.role === '终点' ? 'border-sky-300 bg-sky-50 text-sky-700'
                : 'border-amber-300 bg-amber-50 text-amber-700'
          }`}>
            <MapPin className="w-3 h-3" />{n.name}
          </span>
          {i < nodes.length - 1 && <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />}
        </div>
      ))}
      {!compact && waypoints && waypoints.length > 0 && (
        <span className="ml-1 text-[11px] text-muted-foreground">
          （含 {waypoints.length} 个中转点）
        </span>
      )}
    </div>
  )
}

export function TransportPage() {
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const { user } = useAuth()
  const isSuperAdmin = user?.role === 'superadmin'
  const [tab, setTab] = useState('lines')
  const [attachOpen, setAttachOpen] = useState(false)
  const [lineSearch, setLineSearch] = useState('')
  const [tripStatus, setTripStatus] = useState('')
  const [tripLine, setTripLine] = useState('')
  const [lineDialogOpen, setLineDialogOpen] = useState(false)
  const [lineForm, setLineForm] = useState<LineForm>(emptyLineForm())
  const [tripDialogOpen, setTripDialogOpen] = useState(false)
  const [tripConfirm, setTripConfirm] = useState(false)
  const [tripLineId, setTripLineId] = useState('')
  const [tripDepartAt, setTripDepartAt] = useState('')
  const [tripNote, setTripNote] = useState('')
  const [manifest, setManifest] = useState<TransportCargoItem[]>([])
  const [cargoTab, setCargoTab] = useState<'consignment' | 'goods' | 'manual'>('consignment')
  const [manualDraft, setManualDraft] = useState({ name: '', quantity: 1, unit: '件', note: '' })
  const [detailTrip, setDetailTrip] = useState<TransportTrip | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['transport'] })
  }

  const { data: summaryData } = useQuery({
    queryKey: ['transport', 'summary'],
    queryFn: () => transportService.getSummary(),
    refetchInterval: 60000,
  })
  const { data: linesData, isLoading: linesLoading } = useQuery({
    queryKey: ['transport', 'lines'],
    queryFn: () => transportService.getLines(),
  })
  const { data: tripsData, isLoading: tripsLoading } = useQuery({
    queryKey: ['transport', 'trips'],
    queryFn: () => transportService.getTrips({ limit: 150 }),
    refetchInterval: 30000,
  })
  const { data: shopsData } = useQuery({
    queryKey: ['shops'],
    queryFn: () => shopService.getAll(),
  })
  const shops: Shop[] = shopsData?.data || []
  const shopName = (id: string) => shops.find(s => s._id === id)?.name || ''
  const lines: TransportLine[] = linesData?.data || []
  const trips: TransportTrip[] = tripsData?.data || []
  const summary = summaryData?.data

  const filteredLines = useMemo(() => lines.filter(l =>
    !lineSearch.trim() ||
    l.name.toLowerCase().includes(lineSearch.toLowerCase()) ||
    (l.originName || '').includes(lineSearch) ||
    (l.destinationName || '').includes(lineSearch)
  ), [lines, lineSearch])

  const filteredTrips = useMemo(() => trips.filter(t =>
    (!tripStatus || t.status === tripStatus) && (!tripLine || t.line === tripLine)
  ), [trips, tripStatus, tripLine])

  const selectedLine = lines.find(l => l._id === tripLineId)

  // 货物候选：寄存清单（待转交/部分转交）+ 起点门店库存
  const { data: consignmentsData } = useQuery({
    queryKey: ['consignments', 'transport-pool'],
    queryFn: () => consignmentService.list({ status: 'pending', limit: 100 }),
    enabled: tripDialogOpen && (selectedLine?.cargoTypes || []).includes('consignment'),
  })
  const { data: originInventoryData } = useQuery({
    queryKey: ['shops', selectedLine?.origin, 'inventory', 'transport-pool'],
    queryFn: () => shopService.getInventory(selectedLine!.origin),
    enabled: tripDialogOpen && Boolean(selectedLine?.origin) && (selectedLine?.cargoTypes || []).includes('goods'),
  })
  const consignmentPool = (consignmentsData?.data || []) as any[]
  const goodsPool = (originInventoryData?.data || []) as any[]

  const mutate = (fn: () => Promise<any>, successMsg: string, after?: () => void) => {
    setBusy(true)
    fn().then(() => {
      toast.success(successMsg)
      refresh()
      after?.()
    }).catch(err => {
      toast.error(err?.response?.data?.message || err?.message || '操作失败')
    }).finally(() => setBusy(false))
  }

  // ==================== 线路表单 ====================
  const openLineCreate = () => {
    setLineForm(emptyLineForm())
    setLineDialogOpen(true)
  }
  const openLineEdit = (line: TransportLine) => {
    setLineForm({
      _id: line._id,
      name: line.name,
      origin: line.origin,
      destination: line.destination,
      waypoints: (line.waypoints || []).map(w => ({ ...w })),
      finalTravelMinutes: line.finalTravelMinutes || 45,
      cargoTypes: [...(line.cargoTypes || [])],
      scheduleMode: line.scheduleMode,
      recurringType: line.recurring?.type || 'weekly',
      weekdays: line.recurring?.weekdays || [],
      time: line.recurring?.time || '14:00',
      everyHours: line.recurring?.everyHours || 24,
      customAt: toLocalInput(line.customAt),
      note: line.note || '',
    })
    setLineDialogOpen(true)
  }
  const saveLine = () => {
    if (!lineForm.name.trim()) return toast.error('请填写线路名称')
    if (!lineForm.origin || !lineForm.destination) return toast.error('请选择起点与终点牌店')
    if (lineForm.origin === lineForm.destination) return toast.error('起点与终点不能相同')
    if (!lineForm.cargoTypes.length) return toast.error('请至少选择一种承运货物类别')
    const payload = {
      name: lineForm.name.trim(),
      origin: lineForm.origin,
      destination: lineForm.destination,
      waypoints: lineForm.waypoints,
      finalTravelMinutes: Number(lineForm.finalTravelMinutes),
      cargoTypes: lineForm.cargoTypes,
      scheduleMode: lineForm.scheduleMode,
      recurring: {
        type: lineForm.recurringType,
        weekdays: lineForm.weekdays,
        time: lineForm.time,
        everyHours: Number(lineForm.everyHours),
      },
      customAt: lineForm.scheduleMode === 'custom' ? fromLocalInput(lineForm.customAt) : null,
      note: lineForm.note,
    }
    if (lineForm.scheduleMode === 'custom' && !payload.customAt) return toast.error('请选择自定义发车时间')
    const task = lineForm._id
      ? () => transportService.updateLine(lineForm._id!, payload)
      : () => transportService.createLine(payload)
    mutate(task, lineForm._id ? '运输线路已更新' : '运输线路已创建', () => setLineDialogOpen(false))
  }
  const addWaypoint = () => {
    const used = new Set([lineForm.origin, lineForm.destination, ...lineForm.waypoints.map(w => w.shop)])
    const candidate = shops.find(s => !used.has(s._id))
    if (!candidate) return toast.error('没有可用的中转门店了')
    setLineForm(prev => ({
      ...prev,
      waypoints: [...prev.waypoints, { shop: candidate._id, travelMinutes: 45, dwellMinutes: 15, note: '' }],
    }))
  }
  const updateWaypoint = (index: number, patch: Partial<TransportWaypoint>) => {
    setLineForm(prev => ({
      ...prev,
      waypoints: prev.waypoints.map((w, i) => i === index ? { ...w, ...patch } : w),
    }))
  }
  const moveWaypoint = (index: number, dir: -1 | 1) => {
    setLineForm(prev => {
      const next = [...prev.waypoints]
      const target = index + dir
      if (target < 0 || target >= next.length) return prev
      ;[next[index], next[target]] = [next[target], next[index]]
      return { ...prev, waypoints: next }
    })
  }
  const toggleCargoType = (key: 'consignment' | 'goods' | 'manual') => {
    setLineForm(prev => ({
      ...prev,
      cargoTypes: prev.cargoTypes.includes(key)
        ? prev.cargoTypes.filter(t => t !== key)
        : [...prev.cargoTypes, key],
    }))
  }

  // ==================== 发车表单 ====================
  const openTripCreate = (line?: TransportLine) => {
    const picked = line || lines[0]
    if (!picked) return toast.error('请先创建至少一条运输线路')
    setTripLineId(picked._id)
    setTripDepartAt(toLocalInput(picked.customAt || new Date(Date.now() + 30 * 60000).toISOString()))
    setTripNote('')
    setManifest([])
    setTripConfirm(false)
    setCargoTab((picked.cargoTypes || []).includes('consignment') ? 'consignment'
      : (picked.cargoTypes || []).includes('goods') ? 'goods' : 'manual')
    setTripDialogOpen(true)
  }
  const addToManifest = (item: TransportCargoItem) => {
    setManifest(prev => {
      const key = `${item.source}:${item.refId || ''}:${item.name}`
      const hit = prev.find(i => `${i.source}:${i.refId || ''}:${i.name}` === key)
      if (hit) return prev.map(i => i === hit ? { ...i, quantity: i.quantity + item.quantity } : i)
      return [...prev, item]
    })
  }
  const submitTrip = () => {
    if (!tripLineId) return toast.error('请选择运输线路')
    if (!tripDepartAt) return toast.error('请选择发车时间')
    if (Number.isNaN(new Date(fromLocalInput(tripDepartAt)).getTime())) return toast.error('发车时间无效')
    setTripConfirm(true)
  }
  const confirmTrip = () => {
    mutate(
      () => transportService.createTrip({
        lineId: tripLineId,
        departAt: fromLocalInput(tripDepartAt),
        cargo: manifest,
        note: tripNote,
      }),
      '班次已创建',
      () => { setTripDialogOpen(false); setTripConfirm(false) }
    )
  }

  // ==================== 班次状态操作 ====================
  const applyTrip = (res: { data: TransportTrip }, msg: string) => {
    setDetailTrip(res.data)
    toast.success(msg)
    refresh()
  }
  const doDispatch = (trip: TransportTrip) => {
    setBusy(true)
    transportService.dispatch(trip._id)
      .then(r => applyTrip(r, '已发车'))
      .catch(e => toast.error(e?.response?.data?.message || '发车失败'))
      .finally(() => setBusy(false))
  }
  const doArrive = (trip: TransportTrip, index: number) => {
    setBusy(true)
    transportService.arriveStop(trip._id, index)
      .then(r => applyTrip(r, index === trip.stops.length - 1 ? '已到达终点，待签收' : '中转点已登记到站'))
      .catch(e => toast.error(e?.response?.data?.message || '到站登记失败'))
      .finally(() => setBusy(false))
  }
  const doDepartStop = (trip: TransportTrip, index: number) => {
    setBusy(true)
    transportService.departStop(trip._id, index)
      .then(r => applyTrip(r, '已离站，继续前往下一站'))
      .catch(e => toast.error(e?.response?.data?.message || '离站登记失败'))
      .finally(() => setBusy(false))
  }
  const doComplete = (trip: TransportTrip) => {
    setBusy(true)
    transportService.complete(trip._id)
      .then(r => applyTrip(r, '班次已签收完成'))
      .catch(e => toast.error(e?.response?.data?.message || '签收失败'))
      .finally(() => setBusy(false))
  }
  const doCancel = (trip: TransportTrip) => {
    void confirm({
      title: '取消班次',
      description: `确认取消班次 ${trip.tripNo}？货物清单会从待运队列移除。`,
      confirmText: '确认取消',
      variant: 'danger',
    }).then(ok => {
      if (!ok) return
      mutate(() => transportService.cancel(trip._id), '班次已取消', () => setDetailTrip(null))
    })
  }

  const stats = [
    { label: '运输线路', value: summary?.lineCount ?? lines.length, icon: RouteIcon, hint: `启用 ${summary?.activeLines ?? 0} 条` },
    { label: '运输中', value: summary?.running ?? 0, icon: Truck, hint: '在途班次' },
    { label: '今日发车', value: summary?.todayCount ?? 0, icon: CalendarClock, hint: '北京时间' },
    { label: '待终点签收', value: summary?.pendingSign ?? 0, icon: PackageCheck, hint: '已到站未签收' },
  ]

  return (
    <div className="space-y-6">
      {/* 页头 */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Truck className="w-6 h-6 text-primary" />
            <h1 className="text-2xl font-bold">快捷运输</h1>
            <Badge variant="outline">星轨物流</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            由超级管理员建立运输通道并安排定期 / 自定义发车，成员可自由参与站点接力，并主动将寄存订单挂接通道；支持多站中转。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={refresh}><RefreshCw className="w-4 h-4 mr-1" />刷新</Button>
          <Button variant="outline" onClick={() => setAttachOpen(true)}><Link2 className="w-4 h-4 mr-1" />挂接寄存订单</Button>
          {isSuperAdmin && <>
            <Button variant="outline" onClick={() => { openTripCreate(undefined) }}><Send className="w-4 h-4 mr-1" />自定义发车</Button>
            <Button onClick={openLineCreate}><Plus className="w-4 h-4 mr-1" />新建运输通道</Button>
          </>}
        </div>
      </div>

      {/* 概况 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {stats.map(s => (
          <Card key={s.label}>
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <s.icon className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{s.label}</p>
                <p className="text-xl font-bold leading-tight">{s.value}</p>
                <p className="text-[11px] text-muted-foreground">{s.hint}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="lines">运输线路 ({lines.length})</TabsTrigger>
          <TabsTrigger value="trips">班次运单 ({trips.length})</TabsTrigger>
        </TabsList>

        {/* 线路管理 */}
        <TabsContent value="lines" className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-9" placeholder="搜索线路名称或门店" value={lineSearch}
                onChange={e => setLineSearch(e.target.value)} />
            </div>
            <span className="text-xs text-muted-foreground">
              定期班次每分钟自动扫描生成待装车运单；自定义发车仅超级管理员可操作
            </span>
          </div>

          {linesLoading ? <div className="py-12 text-center text-sm text-muted-foreground">加载中...</div>
            : filteredLines.length === 0 ? (
              <Card><CardContent className="py-14 text-center">
                <RouteIcon className="w-10 h-10 mx-auto text-muted-foreground/50" />
                <p className="mt-3 font-medium">还没有运输通道</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {isSuperAdmin ? '先建立一条「起点 → 中转点 → 终点」的定向通道' : '等待超级管理员建立运输通道后即可参与站点接力与寄存挂接'}
                </p>
                {isSuperAdmin && <Button className="mt-4" onClick={openLineCreate}><Plus className="w-4 h-4 mr-1" />新建运输通道</Button>}
              </CardContent></Card>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {filteredLines.map(line => (
                  <Card key={line._id} className={!line.enabled ? 'opacity-70' : ''}>
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <CardTitle className="text-base flex items-center gap-2">
                            {line.name}
                            <Badge variant={line.enabled ? 'default' : 'secondary'}>
                              {line.enabled ? '运行中' : '已停用'}
                            </Badge>
                          </CardTitle>
                          <p className="mt-1 text-xs text-muted-foreground flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />{line.scheduleLabel || '未设置发车计划'}
                          </p>
                        </div>
                        <Badge variant="outline" className="shrink-0">
                          {line.scheduleMode === 'recurring' ? '定期' : '自定义'}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <RouteChain
                        originName={line.originName || shopName(line.origin)}
                        waypoints={line.waypoints}
                        destinationName={line.destinationName || shopName(line.destination)}
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        {(line.cargoTypes || []).map(t => (
                          <Badge key={t} variant="secondary" className="text-[11px]">{CARGO_LABEL[t] || t}</Badge>
                        ))}
                        <span className="text-[11px] text-muted-foreground">
                          全程约 {line.waypoints.reduce((s, w) => s + (w.travelMinutes || 0) + (w.dwellMinutes || 0), 0) + (line.finalTravelMinutes || 45)} 分钟
                        </span>
                      </div>
                      {line.nextDepartures && line.nextDepartures.length > 0 && (
                        <p className="text-xs text-muted-foreground flex items-center gap-1 flex-wrap">
                          <CalendarClock className="w-3.5 h-3.5 shrink-0" />后续发车：
                          {line.nextDepartures.slice(0, 3).map(d => (
                            <span key={d} className="rounded bg-muted px-1.5 py-0.5">{formatBJ(d)}</span>
                          ))}
                        </p>
                      )}
                      {line.note && <p className="text-xs text-muted-foreground line-clamp-2">{line.note}</p>}
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t">
                        {isSuperAdmin && <Button size="sm" onClick={() => openTripCreate(line)}><Send className="w-3.5 h-3.5 mr-1" />自定义发车</Button>}
                        {(line.cargoTypes || []).includes('consignment') && (
                          <Button size="sm" variant="outline" onClick={() => setAttachOpen(true)}>
                            <Link2 className="w-3.5 h-3.5 mr-1" />挂接寄存订单
                          </Button>
                        )}
                        {isSuperAdmin && <>
                          <Button size="sm" variant="outline" onClick={() => openLineEdit(line)}><Edit className="w-3.5 h-3.5 mr-1" />编辑</Button>
                          <Button size="sm" variant="outline" onClick={() =>
                            mutate(() => transportService.toggleLine(line._id, !line.enabled), line.enabled ? '通道已停用' : '通道已启用')
                          }><Power className="w-3.5 h-3.5 mr-1" />{line.enabled ? '停用' : '启用'}</Button>
                          <Button size="sm" variant="ghost" className="ml-auto text-destructive" onClick={() =>
                            void confirm({
                              title: '删除运输通道',
                              description: `确认删除「${line.name}」？已生成的历史班次仍可查询。`,
                              confirmText: '确认删除',
                              variant: 'danger',
                            }).then(ok => { if (ok) mutate(() => transportService.deleteLine(line._id), '通道已删除') })
                          }><Trash2 className="w-3.5 h-3.5" /></Button>
                        </>}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
        </TabsContent>

        {/* 班次运单 */}
        <TabsContent value="trips" className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <select className="h-10 rounded-xl border border-input bg-background px-3 text-sm"
              value={tripStatus} onChange={e => setTripStatus(e.target.value)}>
              <option value="">全部状态</option>
              {Object.entries(TRIP_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <select className="h-10 rounded-xl border border-input bg-background px-3 text-sm max-w-xs"
              value={tripLine} onChange={e => setTripLine(e.target.value)}>
              <option value="">全部线路</option>
              {lines.map(l => <option key={l._id} value={l._id}>{l.name}</option>)}
            </select>
            {isSuperAdmin && <Button variant="outline" onClick={() => { openTripCreate(undefined) }}><Plus className="w-4 h-4 mr-1" />新增班次</Button>}
          </div>

          {tripsLoading ? <div className="py-12 text-center text-sm text-muted-foreground">加载中...</div>
            : filteredTrips.length === 0 ? (
              <Card><CardContent className="py-14 text-center">
                <Truck className="w-10 h-10 mx-auto text-muted-foreground/50" />
                <p className="mt-3 font-medium">暂无运输班次</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  定期线路将自动生成班次{isSuperAdmin ? '，超级管理员也可手动自定义发车' : '；成员可挂接寄存订单参与运输'}
                </p>
              </CardContent></Card>
            ) : (
              <div className="space-y-2">
                {filteredTrips.map(t => (
                  <Card key={t._id} className="cursor-pointer transition hover:border-primary/50"
                    onClick={() => setDetailTrip(t)}>
                    <CardContent className="p-4 flex flex-wrap items-center gap-x-5 gap-y-2">
                      <div className="min-w-[170px]">
                        <p className="text-sm font-semibold flex items-center gap-1">
                          <Navigation className="w-3.5 h-3.5 text-primary" />{t.tripNo}
                        </p>
                        <p className="text-xs text-muted-foreground">{t.lineName || '自定义班次'}</p>
                      </div>
                      <div className="flex-1 min-w-[260px]">
                        <RouteChain
                          originName={t.originName} waypoints={t.stops.filter(s => s.role === 'waypoint')}
                          destinationName={t.destinationName} compact
                        />
                      </div>
                      <div className="text-xs text-muted-foreground min-w-[130px]">
                        <p>计划发车 {formatBJ(t.departAt)}</p>
                        <p>共 {t.cargo?.length || 0} 项 / {t.cargo?.reduce((s, c) => s + c.quantity, 0) || 0} 件</p>
                      </div>
                      <Badge variant={TRIP_STATUS[t.status]?.variant || 'secondary'}>
                        {TRIP_STATUS[t.status]?.label || t.status}
                      </Badge>
                      <Button size="sm" variant="ghost" onClick={e => { e.stopPropagation(); setDetailTrip(t) }}>
                        详情
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
        </TabsContent>
      </Tabs>

      {/* ==================== 线路编辑弹窗 ==================== */}
      <Dialog open={lineDialogOpen} onOpenChange={setLineDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{lineForm._id ? '编辑运输线路' : '新建运输线路'}</DialogTitle>
            <DialogDescription>设置起点、中转点与终点，并配置定期或自定义发车计划。</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>线路名称</Label>
              <Input placeholder="例如：沉星之间 → 橙逯卡牌 · 每日午后班次" value={lineForm.name}
                onChange={e => setLineForm(p => ({ ...p, name: e.target.value }))} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>起点牌店</Label>
                <select className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                  value={lineForm.origin} onChange={e => setLineForm(p => ({ ...p, origin: e.target.value }))}>
                  <option value="">请选择起点</option>
                  {shops.map(s => <option key={s._id} value={s._id}>{s.name}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>终点牌店</Label>
                <select className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                  value={lineForm.destination} onChange={e => setLineForm(p => ({ ...p, destination: e.target.value }))}>
                  <option value="">请选择终点</option>
                  {shops.map(s => <option key={s._id} value={s._id}>{s.name}</option>)}
                </select>
              </div>
            </div>

            {/* 中转点编排 */}
            <div className="rounded-xl border p-3 space-y-3">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-1.5"><MapPin className="w-4 h-4" />中转点（按顺序途经）</Label>
                <Button size="sm" variant="outline" onClick={addWaypoint}><Plus className="w-3.5 h-3.5 mr-1" />添加中转点</Button>
              </div>
              {lineForm.waypoints.length === 0 ? (
                <p className="text-xs text-muted-foreground">暂无中转点，货物将从起点直达终点。</p>
              ) : (
                <div className="space-y-2">
                  {lineForm.waypoints.map((wp, idx) => (
                    <div key={idx} className="rounded-lg bg-muted/40 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">中转 {idx + 1}</span>
                        <div className="flex items-center gap-1">
                          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => moveWaypoint(idx, -1)}>
                            <ChevronUp className="w-3.5 h-3.5" />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => moveWaypoint(idx, 1)}>
                            <ChevronDown className="w-3.5 h-3.5" />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive"
                            onClick={() => setLineForm(p => ({ ...p, waypoints: p.waypoints.filter((_, i) => i !== idx) }))}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="sm:col-span-3">
                          <select className="h-9 w-full rounded-lg border border-input bg-background px-2 text-sm"
                            value={wp.shop} onChange={e => updateWaypoint(idx, { shop: e.target.value })}>
                            <option value="">选择中转牌店</option>
                            {shops.map(s => <option key={s._id} value={s._id}>{s.name}</option>)}
                          </select>
                        </div>
                        <div>
                          <Label className="text-[11px]">行驶(分钟)</Label>
                          <Input type="number" min={1} max={1440} className="h-9" value={wp.travelMinutes}
                            onChange={e => updateWaypoint(idx, { travelMinutes: Number(e.target.value) })} />
                        </div>
                        <div>
                          <Label className="text-[11px]">停留(分钟)</Label>
                          <Input type="number" min={0} max={480} className="h-9" value={wp.dwellMinutes}
                            onChange={e => updateWaypoint(idx, { dwellMinutes: Number(e.target.value) })} />
                        </div>
                        <div>
                          <Label className="text-[11px]">交接备注</Label>
                          <Input className="h-9" placeholder="可选" value={wp.note || ''}
                            onChange={e => updateWaypoint(idx, { note: e.target.value })} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>末段至终点行驶</span>
                <Input type="number" min={1} max={1440} className="h-8 w-24" value={lineForm.finalTravelMinutes}
                  onChange={e => setLineForm(p => ({ ...p, finalTravelMinutes: Number(e.target.value) }))} />
                <span>分钟</span>
              </div>
            </div>

            {/* 承运类别 */}
            <div className="space-y-1.5">
              <Label>承运货物类别</Label>
              <div className="flex flex-wrap gap-2">
                {(['consignment', 'goods', 'manual'] as const).map(k => (
                  <label key={k} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm cursor-pointer ${
                    lineForm.cargoTypes.includes(k) ? 'border-primary bg-primary/10 text-primary' : ''
                  }`}>
                    <input type="checkbox" className="accent-current" checked={lineForm.cargoTypes.includes(k)}
                      onChange={() => toggleCargoType(k)} />
                    {CARGO_LABEL[k]}
                  </label>
                ))}
              </div>
            </div>

            {/* 发车计划 */}
            <div className="rounded-xl border p-3 space-y-3">
              <Label className="flex items-center gap-1.5"><CalendarClock className="w-4 h-4" />发车计划</Label>
              <div className="flex gap-2">
                {(['recurring', 'custom'] as const).map(m => (
                  <Button key={m} type="button" size="sm"
                    variant={lineForm.scheduleMode === m ? 'default' : 'outline'}
                    onClick={() => setLineForm(p => ({ ...p, scheduleMode: m }))}>
                    {m === 'recurring' ? '定期发车' : '自定义发车时间'}
                  </Button>
                ))}
              </div>
              {lineForm.scheduleMode === 'recurring' ? (
                <div className="space-y-3">
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant={lineForm.recurringType === 'weekly' ? 'secondary' : 'ghost'}
                      onClick={() => setLineForm(p => ({ ...p, recurringType: 'weekly' }))}>按星期固定时刻</Button>
                    <Button type="button" size="sm" variant={lineForm.recurringType === 'interval' ? 'secondary' : 'ghost'}
                      onClick={() => setLineForm(p => ({ ...p, recurringType: 'interval' }))}>每隔固定时长</Button>
                  </div>
                  {lineForm.recurringType === 'weekly' ? (
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex items-center gap-1">
                        {WEEKDAY_OPTIONS.map(d => (
                          <button key={d.key} type="button"
                            className={`w-8 h-8 rounded-lg border text-xs font-medium ${
                              lineForm.weekdays.includes(d.key)
                                ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background'
                            }`}
                            onClick={() => setLineForm(p => ({
                              ...p,
                              weekdays: p.weekdays.includes(d.key)
                                ? p.weekdays.filter(x => x !== d.key) : [...p.weekdays, d.key],
                            }))}>
                            {d.label}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-2">
                        <Label className="text-xs">发车时刻(北京)</Label>
                        <Input type="time" className="h-9 w-32" value={lineForm.time}
                          onChange={e => setLineForm(p => ({ ...p, time: e.target.value }))} />
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Label className="text-xs">每隔</Label>
                      <Input type="number" min={1} max={168} className="h-9 w-24" value={lineForm.everyHours}
                        onChange={e => setLineForm(p => ({ ...p, everyHours: Number(e.target.value) }))} />
                      <Label className="text-xs">小时自动发一班</Label>
                    </div>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    启用后每分钟扫描一次，到点自动生成待装车班次（同一时刻不会重复生成）。
                  </p>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <Label className="text-xs">指定发车时间(北京)</Label>
                  <Input type="datetime-local" className="h-9 w-60" value={lineForm.customAt}
                    onChange={e => setLineForm(p => ({ ...p, customAt: e.target.value }))} />
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>备注</Label>
              <Textarea rows={2} placeholder="例如：交接联系人、封装要求等" value={lineForm.note}
                onChange={e => setLineForm(p => ({ ...p, note: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLineDialogOpen(false)}>取消</Button>
            <Button onClick={saveLine} disabled={busy}>{lineForm._id ? '保存修改' : '创建线路'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ==================== 自定义发车弹窗（两步确认） ==================== */}
      <Dialog open={tripDialogOpen} onOpenChange={v => { setTripDialogOpen(v); if (!v) setTripConfirm(false) }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          {!tripConfirm ? (
            <>
          <DialogHeader>
            <DialogTitle>自定义发车</DialogTitle>
            <DialogDescription>选择线路与发车时刻，装载寄存卡牌或店铺货物生成运单。</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>运输线路</Label>
                <select className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                  value={tripLineId} onChange={e => { setTripLineId(e.target.value); setManifest([]) }}>
                  {lines.map(l => <option key={l._id} value={l._id}>{l.name}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>发车时间(北京)</Label>
                <Input type="datetime-local" value={tripDepartAt} onChange={e => setTripDepartAt(e.target.value)} />
              </div>
            </div>

            {selectedLine && (
              <div className="rounded-lg bg-muted/40 p-3 space-y-2">
                <RouteChain
                  originName={selectedLine.originName}
                  waypoints={selectedLine.waypoints}
                  destinationName={selectedLine.destinationName}
                />
              </div>
            )}

            <div className="space-y-2">
              <Label className="flex items-center gap-1.5"><Package className="w-4 h-4" />装载清单</Label>
              <div className="flex gap-1.5">
                {(['consignment', 'goods', 'manual'] as const).map(k => (
                  <Button key={k} type="button" size="sm"
                    variant={cargoTab === k ? 'default' : 'outline'}
                    disabled={!(selectedLine?.cargoTypes || []).includes(k)}
                    onClick={() => setCargoTab(k)}>
                    {CARGO_LABEL[k]}
                  </Button>
                ))}
              </div>

              {cargoTab === 'consignment' && (
                <div className="max-h-48 overflow-y-auto rounded-lg border divide-y">
                  {consignmentPool.filter(c => c.status === 'pending' || c.status === 'partial').length === 0 ? (
                    <p className="p-4 text-xs text-muted-foreground text-center">暂无待转交的寄存清单</p>
                  ) : consignmentPool.filter(c => c.status === 'pending' || c.status === 'partial').map(c => (
                    <div key={c._id} className="p-2.5">
                      <p className="text-xs font-medium">清单 {c.consignmentNumber}
                        <span className="ml-2 text-muted-foreground font-normal">{c.depositorName || ''}</span>
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {(c.items || []).map((it: any) => {
                          const remain = Number(it.quantity || 0) - Number(it.transferredQuantity || 0)
                          if (remain <= 0) return null
                          return (
                            <Button key={it._id} size="sm" variant="outline" className="h-7 text-xs"
                              onClick={() => addToManifest({
                                source: 'consignment', refId: c._id, consignmentNumber: c.consignmentNumber,
                                name: it.name, itemNo: it.itemNo || '', quantity: 1, unit: '件',
                              })}>
                              <Plus className="w-3 h-3 mr-1" />{it.name}（余 {remain}）
                            </Button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {cargoTab === 'goods' && (
                <div className="max-h-48 overflow-y-auto rounded-lg border divide-y">
                  {goodsPool.length === 0 ? (
                    <p className="p-4 text-xs text-muted-foreground text-center">起点牌店暂无库存货物</p>
                  ) : goodsPool.map((g: any) => (
                    <div key={g._id} className="p-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium truncate">{g.name || g.customItem?.name || '店铺卡牌'}</p>
                        <p className="text-[11px] text-muted-foreground">可用 {g.quantity} {g.customItem?.unit || '件'}</p>
                      </div>
                      <Button size="sm" variant="outline" className="h-7 text-xs shrink-0"
                        onClick={() => addToManifest({
                          source: 'goods', refId: g._id, name: g.name || g.customItem?.name || '店铺卡牌',
                          quantity: 1, unit: g.customItem?.unit || '件',
                        })}>
                        <Plus className="w-3 h-3 mr-1" />加入
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {cargoTab === 'manual' && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <Input className="sm:col-span-2" placeholder="货物名称" value={manualDraft.name}
                    onChange={e => setManualDraft(p => ({ ...p, name: e.target.value }))} />
                  <Input type="number" min={1} placeholder="数量" value={manualDraft.quantity}
                    onChange={e => setManualDraft(p => ({ ...p, quantity: Number(e.target.value) }))} />
                  <Button variant="outline" onClick={() => {
                    if (!manualDraft.name.trim()) return toast.error('请填写货物名称')
                    addToManifest({
                      source: 'manual', name: manualDraft.name.trim(),
                      quantity: Math.max(1, manualDraft.quantity), unit: manualDraft.unit,
                    })
                    setManualDraft({ name: '', quantity: 1, unit: '件', note: '' })
                  }}><Plus className="w-4 h-4" />加入</Button>
                </div>
              )}

              {manifest.length > 0 && (
                <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                  <p className="text-xs font-semibold">已选 {manifest.length} 项</p>
                  {manifest.map((m, i) => (
                    <div key={i} className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate">
                        <Badge variant="outline" className="mr-1.5 text-[10px]">{CARGO_LABEL[m.source]}</Badge>
                        {m.name}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Input type="number" min={1} className="h-7 w-16 text-xs" value={m.quantity}
                          onChange={e => setManifest(prev => prev.map((x, j) =>
                            j === i ? { ...x, quantity: Math.max(1, Number(e.target.value)) } : x))} />
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive"
                          onClick={() => setManifest(prev => prev.filter((_, j) => j !== i))}>
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>班次备注</Label>
              <Textarea rows={2} placeholder="可选：交接说明或特殊要求" value={tripNote}
                onChange={e => setTripNote(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTripDialogOpen(false)}>取消</Button>
            <Button onClick={submitTrip} disabled={busy}>下一步：核对发车信息</Button>
          </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>确认自定义发车</DialogTitle>
                <DialogDescription>请核对以下发车信息，确认后将生成待发车班次。</DialogDescription>
              </DialogHeader>
              <div className="space-y-3 py-2">
                <div className="rounded-xl border bg-muted/30 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{selectedLine?.name || '运输线路'}</span>
                    <Badge variant="outline">{formatBJ(fromLocalInput(tripDepartAt))}（北京）</Badge>
                  </div>
                  {selectedLine && (
                    <RouteChain
                      originName={selectedLine.originName}
                      waypoints={selectedLine.waypoints}
                      destinationName={selectedLine.destinationName}
                    />
                  )}
                  <p className="text-xs text-muted-foreground">
                    装载 {manifest.length} 项 · 合计 {manifest.reduce((s, c) => s + Number(c.quantity || 0), 0)} 件
                  </p>
                  {manifest.length > 0 ? (
                    <div className="rounded-lg border divide-y">
                      {manifest.map((c, i) => (
                        <div key={i} className="px-2.5 py-2 flex items-center justify-between gap-2 text-sm">
                          <span className="truncate">
                            <Badge variant="outline" className="mr-2 text-[10px]">{CARGO_LABEL[c.source] || c.source}</Badge>
                            {c.name}
                            {(c as any).consignmentNumber && (
                              <span className="ml-1.5 text-xs text-muted-foreground">{(c as any).consignmentNumber}</span>
                            )}
                          </span>
                          <span className="shrink-0 text-xs font-medium">× {c.quantity} {c.unit || '件'}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">
                      暂无装载货物，将生成待装车空班次
                    </p>
                  )}
                  {tripNote && <p className="text-xs text-muted-foreground">备注：{tripNote}</p>}
                </div>
                <p className="text-xs text-muted-foreground">
                  若该发车时刻已有班次，系统将优先为既有班次补充装载清单；确认后不可在此步骤撤销。
                </p>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setTripConfirm(false)} disabled={busy}>返回修改</Button>
                <Button onClick={confirmTrip} disabled={busy}>确认生成班次</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ==================== 班次详情与流转 ==================== */}
      <Dialog open={Boolean(detailTrip)} onOpenChange={v => { if (!v) setDetailTrip(null) }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          {detailTrip && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Truck className="w-5 h-5 text-primary" />{detailTrip.tripNo}
                  <Badge variant={TRIP_STATUS[detailTrip.status]?.variant || 'secondary'}>
                    {TRIP_STATUS[detailTrip.status]?.label || detailTrip.status}
                  </Badge>
                </DialogTitle>
                <DialogDescription>
                  {detailTrip.lineName || '自定义班次'} · 取件码 {detailTrip.trackingCode || '-'} · 计划发车 {formatBJ(detailTrip.departAt)}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-2">
                {/* 站点时间轴 */}
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5"><RouteIcon className="w-4 h-4" />运输路线与站点登记</Label>
                  <div className="space-y-2">
                    {detailTrip.stops.map((s, idx) => (
                      <div key={s._id || idx} className="flex items-start gap-3 rounded-xl border p-3">
                        <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                          s.status === 'arrived' || s.status === 'departed' ? 'bg-emerald-500 text-white'
                            : s.status === 'skipped' ? 'bg-muted text-muted-foreground' : 'bg-primary/15 text-primary'
                        }`}>{idx + 1}</div>
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium">{s.shopName || shopName(s.shop)}</span>
                            <Badge variant="outline" className="text-[10px]">
                              {s.role === 'origin' ? '起点' : s.role === 'destination' ? '终点' : '中转点'}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              预计 {formatBJ(s.plannedArrival)}
                              {s.travelMinutes > 0 && ` · 行驶 ${s.travelMinutes} 分`}
                              {s.dwellMinutes > 0 && ` · 停留 ${s.dwellMinutes} 分`}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            {s.arrivedAt && `实际到站 ${formatBJ(s.arrivedAt)}`}
                            {s.departedAt && ` · 离站 ${formatBJ(s.departedAt)}`}
                            {s.note && ` · ${s.note}`}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {detailTrip.status === 'in_transit' && s.role !== 'origin' && s.status === 'pending' && (
                            <Button size="sm" onClick={() => doArrive(detailTrip, idx)} disabled={busy}>
                              <CheckCircle2 className="w-3.5 h-3.5 mr-1" />到站
                            </Button>
                          )}
                          {detailTrip.status === 'in_transit' && s.role === 'waypoint' && s.status === 'arrived' && (
                            <Button size="sm" variant="outline" onClick={() => doDepartStop(detailTrip, idx)} disabled={busy}>
                              <Send className="w-3.5 h-3.5 mr-1" />离站
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 货物清单 */}
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5"><ClipboardList className="w-4 h-4" />装载清单</Label>
                  {detailTrip.cargo?.length ? (
                    <div className="rounded-xl border divide-y">
                      {detailTrip.cargo.map((c, i) => (
                        <div key={c._id || i} className="p-2.5 flex items-center justify-between gap-2 text-sm">
                          <span className="truncate">
                            <Badge variant="outline" className="mr-2 text-[10px]">{CARGO_LABEL[c.source]}</Badge>
                            {c.name}
                            {c.consignmentNumber && <span className="ml-1.5 text-xs text-muted-foreground">{c.consignmentNumber}</span>}
                            {c.attachedByName && <span className="ml-1.5 text-[11px] text-muted-foreground">挂接人：{c.attachedByName}</span>}
                          </span>
                          <span className="shrink-0 text-xs font-medium">× {c.quantity} {c.unit || '件'}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-xl border border-dashed p-4 text-center text-xs text-muted-foreground">
                      待装车（暂无货物登记）
                    </p>
                  )}
                </div>
                {detailTrip.note && <p className="text-xs text-muted-foreground">备注：{detailTrip.note}</p>}

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t">
                  {detailTrip.status === 'scheduled' && (
                    <>
                      <Button onClick={() => doDispatch(detailTrip)} disabled={busy}>
                        <Send className="w-4 h-4 mr-1" />确认发车
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => setAttachOpen(true)}>
                        <Link2 className="w-4 h-4 mr-1" />挂接寄存订单
                      </Button>
                      <Button variant="outline" size="sm" disabled={busy}
                        onClick={() => mutate(
                          () => transportService.updateCargo(detailTrip._id, detailTrip.cargo, detailTrip.note),
                          '班次已更新', () => setDetailTrip(null)
                        )}>
                        <Package className="w-4 h-4 mr-1" />登记货物
                      </Button>
                    </>
                  )}
                  {(detailTrip.status === 'arrived' || detailTrip.status === 'in_transit') && (
                    <Button onClick={() => doComplete(detailTrip)} disabled={busy}>
                      <PackageCheck className="w-4 h-4 mr-1" />终点签收完成
                    </Button>
                  )}
                  {(detailTrip.status === 'scheduled' || detailTrip.status === 'in_transit') && (
                    <Button variant="outline" className="text-destructive" onClick={() => doCancel(detailTrip)} disabled={busy}>
                      <XCircle className="w-4 h-4 mr-1" />取消班次
                    </Button>
                  )}
                  <Button variant="ghost" className="ml-auto" onClick={() => setDetailTrip(null)}>关闭</Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <TransportAttachDialog open={attachOpen} onOpenChange={setAttachOpen} onAttached={refresh} />
    </div>
  )
}
