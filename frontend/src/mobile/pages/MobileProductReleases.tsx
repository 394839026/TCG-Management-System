import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, BellOff, CalendarDays } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, MButton, Segmented, SubHeader } from '@/components/mobile'
import { productReleaseService, type ProductRelease } from '@/services/api'

type View = 'list' | 'calendar'
const TYPE_LABEL: Record<string, string> = { booster: '补充包', box: '整盒', starter: '预组', collab: '联动', promo: '限定', other: '其他' }
const STATUS_LABEL: Record<string, string> = { planned: '即将发售', released: '已发售', cancelled: '已取消' }

function dayKey(d: Date | string): string {
  const dt = typeof d === 'string' ? new Date(d) : d
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

export default function MobileProductReleases() {
  const queryClient = useQueryClient()
  const [view, setView] = useState<View>('list')
  const [month, setMonth] = useState(() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}` })
  const [selectedDay, setSelectedDay] = useState<string | null>(null)

  const query = useQuery({
    queryKey: ['productReleases', month],
    queryFn: () => productReleaseService.getReleases({ month }),
  })
  const releases: ProductRelease[] = query.data?.data || []
  const byDay = useMemo(() => {
    const m = new Map<string, ProductRelease[]>()
    for (const r of releases) {
      const k = dayKey(r.releaseDate)
      m.set(k, [...(m.get(k) || []), r])
    }
    return m
  }, [releases])
  const visible = selectedDay ? (byDay.get(selectedDay) || []) : releases

  const followMutation = useMutation({
    mutationFn: ({ id, followed }: { id: string; followed: boolean }) =>
      followed ? productReleaseService.unfollow(id) : productReleaseService.follow(id),
    onSuccess: (_, v) => {
      queryClient.invalidateQueries({ queryKey: ['productReleases'] })
      toast.success(v.followed ? '已取消关注' : '已关注，发售前会提醒你')
    },
    onError: () => toast.error('操作失败，请稍后重试'),
  })

  const [y, mo] = month.split('-').map(Number)
  const first = new Date(y, mo - 1, 1)
  const daysInMonth = new Date(y, mo, 0).getDate()
  const lead = first.getDay()
  const cells = Array.from({ length: lead + daysInMonth }, (_, i) => (i < lead ? null : i - lead + 1))
  const shiftMonth = (delta: number) => {
    const d = new Date(y, mo - 1 + delta, 1)
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
    setSelectedDay(null)
  }

  return (
    <div className="px-4 pb-8 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="发售日历" onBack={() => history.back()} />
      <Segmented<View> ariaLabel="视图" value={view} onChange={setView} options={[{ value: 'list', label: '列表' }, { value: 'calendar', label: '月历' }]} />

      {view === 'calendar' ? (
        <div className="mt-3 rounded-m-md border border-m-line bg-m-surface p-3">
          <div className="mb-3 flex items-center justify-between">
            <MButton size="sm" variant="ghost" onClick={() => shiftMonth(-1)}>‹</MButton>
            <span className="text-m-sm font-extrabold tabular-nums">{y} 年 {mo} 月</span>
            <MButton size="sm" variant="ghost" onClick={() => shiftMonth(1)}>›</MButton>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-m-2xs text-m-text3">
            {['日', '一', '二', '三', '四', '五', '六'].map((w) => <span key={w} className="py-1">{w}</span>)}
            {cells.map((day, i) => {
              if (!day) return <span key={`e${i}`} />
              const key = `${month}-${String(day).padStart(2, '0')}`
              const count = (byDay.get(key) || []).length
              const active = selectedDay === key
              return (
                <button key={key} type="button" onClick={() => setSelectedDay(active ? null : key)} aria-label={`${key} ${count} 项发售`} className={`flex h-10 flex-col items-center justify-center gap-1 rounded-[9px] text-m-xs tabular-nums ${active ? 'bg-m-brand/20 text-m-brand' : 'hover:bg-m-surface2'}`}>
                  <span>{day}</span>
                  <span className="flex gap-0.5">{Array.from({ length: Math.min(3, count) }).map((_, j) => <i key={j} className="h-1 w-1 rounded-full bg-m-brand" />)}</span>
                </button>
              )
            })}
          </div>
          {selectedDay ? <p className="mt-2 text-center text-m-2xs text-m-text3">{selectedDay} 共 {visible.length} 项</p> : null}
        </div>
      ) : null}

      <div className={view === 'calendar' ? 'mt-3' : 'mt-3'}>
        {query.isLoading ? <ListSkeleton count={4} withAvatar={false} /> :
        query.isError ? <ErrorState message="发售日历没能加载出来" onRetry={query.refetch} /> :
        visible.length === 0 ? (
          <EmptyState icon={CalendarDays} title={selectedDay ? '这一天没有发售安排' : '暂无发售计划'} description="换个日期或月份看看。" />
        ) : (
          <div className="space-y-2.5">
            {visible.map((r) => {
              const followed = Boolean(r.isFollowed)
              return (
                <div key={r._id} className="rounded-m-md border border-m-line bg-m-surface p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-m-sm font-bold">{r.name}</p>
                      <p className="mt-1 text-m-2xs text-m-text3 tabular-nums">
                        {dayKey(r.releaseDate)} · {TYPE_LABEL[r.type] || r.type} · {STATUS_LABEL[r.status] || r.status}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={followed ? '取消提醒' : '设置提醒'}
                      onClick={() => followMutation.mutate({ id: r._id, followed })}
                      className={`grid h-9 w-9 flex-none place-items-center rounded-full border border-m-line ${followed ? 'bg-m-brand/15 text-m-brand' : 'bg-m-surface2 text-m-text3'}`}
                    >
                      {followed ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
                    </button>
                  </div>
                  {r.description ? <p className="mt-2 line-clamp-2 text-m-xs text-m-text3">{r.description}</p> : null}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
