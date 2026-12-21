import { useConfirm } from '@/components/common/ConfirmProvider'
import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Heart, CalendarDays, List, Plus, Pencil, Trash2, ExternalLink, ChevronLeft, ChevronRight, Package } from 'lucide-react'
import { productReleaseService, ProductRelease } from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

const TYPE_MAP: Record<string, { label: string; color: string }> = {
  booster: { label: '补充包', color: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300' },
  box: { label: '礼盒', color: 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300' },
  starter: { label: '预组', color: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300' },
  collab: { label: '联动', color: 'bg-pink-100 text-pink-800 dark:bg-pink-900/30 dark:text-pink-300' },
  promo: { label: 'Promo', color: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300' },
  other: { label: '其他', color: 'bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-300' },
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']

function startOfDay(d: Date) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()) }
function daysUntil(dateStr: string) {
  const d = new Date(dateStr)
  return Math.round((startOfDay(d).getTime() - startOfDay(new Date()).getTime()) / 86400000)
}
function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
}
function countdownLabel(diff: number) {
  if (diff < 0) return '已发售'
  if (diff === 0) return '今天发售'
  if (diff === 1) return '明天发售'
  if (diff <= 3) return `还有 ${diff} 天`
  return `还有 ${diff} 天`
}

const emptyForm = {
  name: '', releaseDate: '', type: 'booster', series: '', imageUrl: '', description: '', purchaseUrl: '', tags: '', status: 'planned',
}

export function ProductReleasesPage() {
  const confirm = useConfirm()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin'

  const [view, setView] = useState<'calendar' | 'list'>('calendar')
  const [cursor, setCursor] = useState(() => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), 1) })
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<ProductRelease | null>(null)
  const [form, setForm] = useState({ ...emptyForm })

  const { data, isLoading } = useQuery({
    queryKey: ['productReleases'],
    queryFn: () => productReleaseService.getReleases(),
  })

  const releases: ProductRelease[] = data?.data || []

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['productReleases'] })

  const followMutation = useMutation({
    mutationFn: ({ id, followed }: { id: string; followed: boolean }) =>
      followed ? productReleaseService.unfollow(id) : productReleaseService.follow(id),
    onSuccess: (_, vars) => { toast.success(vars.followed ? '已取消关注，将不再提醒' : '已关注，发售前会提醒你'); invalidate() },
    onError: () => toast.error('操作失败，请重试'),
  })

  const saveMutation = useMutation({
    mutationFn: (payload: any) => editing
      ? productReleaseService.updateRelease(editing._id, payload)
      : productReleaseService.createRelease(payload),
    onSuccess: () => { toast.success(editing ? '已更新' : '已添加发售信息'); setFormOpen(false); setEditing(null); invalidate() },
    onError: (e: any) => toast.error(e?.response?.data?.message || '保存失败'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => productReleaseService.deleteRelease(id),
    onSuccess: () => { toast.success('已删除'); invalidate() },
    onError: () => toast.error('删除失败'),
  })

  const openCreate = () => { setEditing(null); setForm({ ...emptyForm }); setFormOpen(true) }
  const openEdit = (r: ProductRelease) => {
    setEditing(r)
    setForm({
      name: r.name,
      releaseDate: r.releaseDate ? new Date(r.releaseDate).toISOString().slice(0, 10) : '',
      type: r.type,
      series: r.series || '',
      imageUrl: r.imageUrl || '',
      description: r.description || '',
      purchaseUrl: r.purchaseUrl || '',
      tags: (r.tags || []).join(', '),
      status: r.status,
    })
    setFormOpen(true)
  }

  const submit = () => {
    if (!form.name.trim()) return toast.error('请填写产品名称')
    if (!form.releaseDate) return toast.error('请选择发售日期')
    saveMutation.mutate({
      ...form,
      tags: form.tags.split(/[,，]/).map(t => t.trim()).filter(Boolean),
    })
  }

  // 日历格子：当月 1 号是周几（周一为 0），补齐前置空格
  const calendarCells = useMemo(() => {
    const year = cursor.getFullYear()
    const month = cursor.getMonth()
    const first = new Date(year, month, 1)
    const lead = (first.getDay() + 6) % 7
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const byDay = new Map<number, ProductRelease[]>()
    releases.forEach(r => {
      const d = new Date(r.releaseDate)
      if (d.getFullYear() === year && d.getMonth() === month) {
        const arr = byDay.get(d.getDate()) || []
        arr.push(r)
        byDay.set(d.getDate(), arr)
      }
    })
    return { lead, daysInMonth, byDay }
  }, [cursor, releases])

  const upcoming = useMemo(() =>
    releases
      .filter(r => daysUntil(r.releaseDate) >= 0 && r.status !== 'cancelled')
      .sort((a, b) => new Date(a.releaseDate).getTime() - new Date(b.releaseDate).getTime())
      .slice(0, 10),
    [releases]
  )

  const changeMonth = (delta: number) => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1))

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold">产品发售日历</h1>
          <p className="text-muted-foreground mt-1">官方卡包发售一览，关注后发售前会提醒你</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center border rounded-md">
            <Button variant={view === 'calendar' ? 'default' : 'ghost'} size="sm" onClick={() => setView('calendar')}>
              <CalendarDays className="w-4 h-4 mr-1" /> 月历
            </Button>
            <Button variant={view === 'list' ? 'default' : 'ghost'} size="sm" onClick={() => setView('list')}>
              <List className="w-4 h-4 mr-1" /> 列表
            </Button>
          </div>
          {isAdmin && <Button size="sm" onClick={openCreate}><Plus className="w-4 h-4 mr-1" /> 新增发售</Button>}
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" /></div>
      ) : (
        <Tabs value={view} onValueChange={v => setView(v as 'calendar' | 'list')}>
          <TabsContent value="calendar" className="mt-0">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-lg">{cursor.getFullYear()} 年 {cursor.getMonth() + 1} 月</CardTitle>
                <div className="flex gap-1">
                  <Button variant="outline" size="sm" onClick={() => changeMonth(-1)}><ChevronLeft className="w-4 h-4" /></Button>
                  <Button variant="outline" size="sm" onClick={() => { const n = new Date(); setCursor(new Date(n.getFullYear(), n.getMonth(), 1)) }}>今天</Button>
                  <Button variant="outline" size="sm" onClick={() => changeMonth(1)}><ChevronRight className="w-4 h-4" /></Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-7 gap-1 mb-1">
                  {WEEKDAYS.map(w => <div key={w} className="text-center text-xs font-medium text-muted-foreground py-1">{w}</div>)}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {Array.from({ length: calendarCells.lead }).map((_, i) => <div key={`lead-${i}`} />)}
                  {Array.from({ length: calendarCells.daysInMonth }).map((_, i) => {
                    const day = i + 1
                    const items = calendarCells.byDay.get(day) || []
                    const isToday = (() => { const n = new Date(); return n.getFullYear() === cursor.getFullYear() && n.getMonth() === cursor.getMonth() && n.getDate() === day })()
                    return (
                      <div key={day} className={cn('min-h-[76px] border rounded-md p-1.5', isToday && 'ring-1 ring-primary')}>
                        <div className={cn('text-xs mb-1', isToday ? 'font-bold text-primary' : 'text-muted-foreground')}>{day}</div>
                        <div className="space-y-1">
                          {items.map(r => (
                            <button
                              key={r._id}
                              onClick={() => { if (isAdmin) openEdit(r) }}
                              className={cn('block w-full text-left text-[11px] leading-tight px-1 py-0.5 rounded truncate', TYPE_MAP[r.type]?.color || 'bg-muted', !isAdmin && 'cursor-default')}
                              title={r.name}
                            >
                              {r.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="list" className="mt-0 space-y-4">
            <div>
              <h2 className="text-lg font-semibold mb-3">即将发售</h2>
              {upcoming.length === 0 ? (
                <Card><CardContent className="py-12 text-center text-muted-foreground">暂无即将发售的产品</CardContent></Card>
              ) : (
                <div className="space-y-3">
                  {upcoming.map(r => {
                    const diff = daysUntil(r.releaseDate)
                    const typeInfo = TYPE_MAP[r.type] || TYPE_MAP.other
                    return (
                      <Card key={r._id}>
                        <CardContent className="p-4 flex items-center gap-4">
                          <div className="w-16 h-20 rounded-md bg-muted flex items-center justify-center overflow-hidden flex-shrink-0">
                            {r.imageUrl ? <img src={r.imageUrl} alt={r.name} className="w-full h-full object-cover" /> : <Package className="w-7 h-7 text-muted-foreground" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold">{r.name}</span>
                              <Badge className={typeInfo.color}>{typeInfo.label}</Badge>
                              {r.series && <span className="text-xs text-muted-foreground">{r.series}</span>}
                            </div>
                            <div className="text-sm text-muted-foreground mt-1">{formatDate(r.releaseDate)}</div>
                            {r.description && <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{r.description}</p>}
                            {r.purchaseUrl && (
                              <a href={r.purchaseUrl} target="_blank" rel="noreferrer" className="text-xs text-primary inline-flex items-center gap-1 mt-1 hover:underline">
                                购买链接 <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                          <div className="flex flex-col items-end gap-2 flex-shrink-0">
                            <span className={cn('text-sm font-medium', diff <= 3 ? 'text-primary' : 'text-muted-foreground')}>{countdownLabel(diff)}</span>
                            <div className="flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => followMutation.mutate({ id: r._id, followed: !!r.isFollowed })}
                                title={r.isFollowed ? '取消关注' : '关注并提醒我'}
                              >
                                <Heart className={cn('w-5 h-5', r.isFollowed && 'fill-red-500 text-red-500')} />
                              </Button>
                              {isAdmin && (
                                <>
                                  <Button variant="ghost" size="sm" onClick={() => openEdit(r)} title="编辑"><Pencil className="w-4 h-4" /></Button>
                                  <Button variant="ghost" size="sm" onClick={async () => { if (await confirm('确定删除这条发售信息？')) deleteMutation.mutate(r._id) }} title="删除"><Trash2 className="w-4 h-4 text-destructive" /></Button>
                                </>
                              )}
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    )
                  })}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-[520px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? '编辑发售信息' : '新增发售信息'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>产品名称 *</Label>
              <Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="如：星辉补充包 第3弹" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>发售日期 *</Label>
                <Input type="date" value={form.releaseDate} onChange={e => setForm({ ...form, releaseDate: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>产品类型</Label>
                <Select value={form.type} onValueChange={v => setForm({ ...form, type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(TYPE_MAP).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>系列</Label>
                <Input value={form.series} onChange={e => setForm({ ...form, series: e.target.value })} placeholder="选填" />
              </div>
              <div className="space-y-2">
                <Label>状态</Label>
                <Select value={form.status} onValueChange={v => setForm({ ...form, status: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="planned">计划中</SelectItem>
                    <SelectItem value="released">已发售</SelectItem>
                    <SelectItem value="cancelled">已取消</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>产品图片链接</Label>
              <Input value={form.imageUrl} onChange={e => setForm({ ...form, imageUrl: e.target.value })} placeholder="选填，图片 URL" />
            </div>
            <div className="space-y-2">
              <Label>购买链接</Label>
              <Input value={form.purchaseUrl} onChange={e => setForm({ ...form, purchaseUrl: e.target.value })} placeholder="选填" />
            </div>
            <div className="space-y-2">
              <Label>简介</Label>
              <Textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="选填" rows={3} />
            </div>
            <div className="space-y-2">
              <Label>标签</Label>
              <Input value={form.tags} onChange={e => setForm({ ...form, tags: e.target.value })} placeholder="用逗号分隔，如：限定, 首发" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>取消</Button>
            <Button onClick={submit} disabled={saveMutation.isPending}>{saveMutation.isPending ? '保存中…' : '保存'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
