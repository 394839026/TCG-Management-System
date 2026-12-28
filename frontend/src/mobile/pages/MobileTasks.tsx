import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Gift, Target } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, MButton, Segmented, SubHeader } from '@/components/mobile'
import { taskService, type Task } from '@/services/api'

type Tab = 'daily' | 'weekly' | 'achievement'
const TAB_LABEL: Record<Tab, string> = { daily: '每日', weekly: '每周', achievement: '成就' }

function rewardText(r: Task['rewards']): string {
  const parts: string[] = []
  if (r?.exp) parts.push(`经验 +${r.exp}`)
  if (r?.points) parts.push(`积分 +${r.points}`)
  if (r?.coins) parts.push(`星币 +${r.coins}`)
  return parts.join(' · ') || '完成即得奖励'
}

export default function MobileTasks() {
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<Tab>('daily')
  const query = useQuery({ queryKey: ['tasks'], queryFn: () => taskService.getMyTasks() })
  const tasks: Task[] = query.data?.data || []
  const visible = tasks.filter((t) => t.type === tab)

  const claimMutation = useMutation({
    mutationFn: (id: string) => taskService.claimReward(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['userProfile'] })
      toast.success('奖励已领取')
    },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string } } }
      toast.error(e?.response?.data?.message || '领取失败，请稍后重试')
    },
  })

  return (
    <div className="px-4 pb-8 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="任务中心" onBack={() => history.back()} />
      <Segmented<Tab>
        ariaLabel="任务类型"
        value={tab}
        onChange={setTab}
        options={(['daily', 'weekly', 'achievement'] as Tab[]).map((v) => ({ value: v, label: TAB_LABEL[v] }))}
      />

      {query.isLoading ? <ListSkeleton count={4} /> : query.isError && visible.length === 0 ? (
        <ErrorState message="任务列表没能加载出来" onRetry={query.refetch} />
      ) : visible.length === 0 ? (
        <EmptyState icon={Target} title={`暂无${TAB_LABEL[tab]}任务`} description="稍后再来看看，或去首页完成每日签到。" />
      ) : (
        <div className="space-y-2.5">
          {visible.map((t) => {
            const progress = t.userProgress?.progress || 0
            const target = Math.max(1, t.target?.value || 1)
            const pct = Math.min(100, Math.round((progress / target) * 100))
            const status = t.userProgress?.status
            const claimable = status === 'completed'
            const claimed = status === 'claimed'
            return (
              <div key={t._id} className="rounded-m-md border border-m-line bg-m-surface p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-m-sm font-bold">{t.name}</p>
                    {t.description ? <p className="mt-0.5 line-clamp-2 text-m-xs text-m-text3">{t.description}</p> : null}
                  </div>
                  <span className="flex-none rounded-md bg-m-brand/15 px-1.5 py-0.5 text-m-2xs font-semibold text-m-brand tabular-nums">
                    {progress}/{target}
                  </span>
                </div>
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-m-surface3">
                  <div className="h-full rounded-full bg-gradient-to-r from-m-brand to-m-cyan" style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1 text-m-2xs text-m-gold">
                    <Gift className="h-3.5 w-3.5 flex-none" aria-hidden="true" />
                    <span className="truncate">{rewardText(t.rewards)}</span>
                  </span>
                  {claimed ? (
                    <span className="flex flex-none items-center gap-1 text-m-2xs text-m-text3"><Check className="h-3.5 w-3.5" />已领取</span>
                  ) : (
                    <MButton size="sm" variant={claimable ? 'primary' : 'ghost'} className="flex-none" disabled={!claimable || claimMutation.isPending} onClick={() => claimMutation.mutate(t._id)}>
                      {claimable ? '领取奖励' : '进行中'}
                    </MButton>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
