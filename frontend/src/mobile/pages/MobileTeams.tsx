import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, Trash2, UserPlus, Users } from 'lucide-react'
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
import { teamService, type Team } from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'
import { useMobileTheme } from '@/mobile/theme'

type Tab = 'all' | 'mine'
const ownerId = (o: Team['owner']) => (typeof o === 'object' && o ? String((o as { _id?: string; id?: string })._id || (o as { id?: string }).id) : String(o))

export default function MobileTeams() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const theme = useMobileTheme()
  const [tab, setTab] = useState<Tab>('all')
  const [search, setSearch] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [isPublic, setIsPublic] = useState(true)
  const [deleteTarget, setDeleteTarget] = useState<Team | null>(null)

  const allQuery = useQuery({ queryKey: ['teams'], queryFn: () => teamService.getAll(), enabled: tab === 'all' })
  const mineQuery = useQuery({ queryKey: ['myTeams'], queryFn: () => teamService.getMyTeams(), enabled: tab === 'mine' })

  const createMutation = useMutation({
    mutationFn: () => teamService.create({ name: name.trim(), description: description.trim(), settings: { isPublic, allowJoinRequests: true } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['teams'] })
      queryClient.invalidateQueries({ queryKey: ['myTeams'] })
      setCreateOpen(false); setName(''); setDescription('')
      toast.success('战队已创建')
    },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string } } }
      toast.error(e?.response?.data?.message || '创建失败，请稍后重试')
    },
  })
  const myRequestsQuery = useQuery({
    queryKey: ['myJoinRequests'],
    queryFn: () => teamService.getMyJoinRequests(),
  })
  const pendingTeamIds = new Set<string>(
    (myRequestsQuery.data?.data || []).map((r: any) => String(r.team?._id || r.team))
  )

  const joinMutation = useMutation({
    mutationFn: (id: string) => teamService.joinTeam(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['teams'] })
      queryClient.invalidateQueries({ queryKey: ['myJoinRequests'] })
      toast.success('申请已提交，等待队长审核')
    },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string } } }
      toast.error(e?.response?.data?.message || '申请失败，请重试')
    },
  })
  const deleteMutation = useMutation({
    mutationFn: (id: string) => teamService.delete(id),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['teams'] }); queryClient.invalidateQueries({ queryKey: ['myTeams'] }); setDeleteTarget(null); toast.success('战队已删除') },
    onError: () => toast.error('删除失败，请稍后重试'),
  })

  const activeQuery = tab === 'all' ? allQuery : mineQuery
  const teams: Team[] = activeQuery.data?.data || []
  const visible = teams.filter((t) => !search || (t.name || '').includes(search))

  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader
        title="战队"
        onBack={() => history.back()}
        right={
          <button type="button" onClick={() => setCreateOpen(true)} aria-label="创建战队" className="grid h-10 w-10 place-items-center rounded-full text-m-brand"><UserPlus className="h-5 w-5" /></button>
        }
      />
      <Segmented<Tab>
        ariaLabel="战队范围"
        value={tab}
        onChange={setTab}
        options={[{ value: 'all', label: '全部战队' }, { value: 'mine', label: '我的战队' }]}
      />
      <div className="mb-3 flex h-[44px] items-center gap-2 rounded-[13px] border border-m-line bg-m-surface2 px-3">
        <Search className="h-4 w-4 flex-none text-m-text3" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索战队名称" className="min-w-0 flex-1 bg-transparent text-m-sm outline-none" />
      </div>

      {activeQuery.isLoading ? <ListSkeleton count={4} /> : activeQuery.isError && visible.length === 0 ? (
        <ErrorState message="战队列表没能加载出来" onRetry={activeQuery.refetch} />
      ) : visible.length === 0 ? (
        <EmptyState icon={Users} title={tab === 'mine' ? '还没有加入战队' : '暂无战队'} description="点右上角 + 创建战队，或在全部列表里申请加入。" />
      ) : (
        <div className="space-y-2.5">
          {visible.map((t) => {
            const id = String(t._id || t.id || '')
            const mine = t.members?.some((m) => {
              const mid = typeof m.user === 'object' && m.user ? String((m.user as { _id?: string; id?: string })._id || (m.user as { id?: string }).id) : String(m.user)
              return mid === String(user?._id)
            })
            const canDelete = ownerId(t.owner) === String(user?._id)
            return (
              <div key={id} className="rounded-m-md border border-m-line bg-m-surface p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-m-sm font-bold">{t.name}</p>
                  {t.settings?.isPublic ? <span className="flex-none rounded-md bg-m-surface3 px-1.5 py-0.5 text-m-2xs text-m-text2">公开</span> : null}
                </div>
                {t.description ? <p className="mt-1.5 line-clamp-2 text-m-xs text-m-text3">{t.description}</p> : null}
                <p className="mt-1.5 text-m-2xs text-m-text3 tabular-nums">{t.members?.length || 0} 人 · {t.currentPoints || 0} 积分</p>
                <div className="mt-2.5 flex gap-2">
                  <MButton size="sm" className="flex-1" disabled={!mine && ownerId(t.owner) !== String(user?._id) && user?.role !== 'superadmin'} onClick={() => navigate(`/m/teams/${id}`)}>{mine ? '查看战队' : '入队后查看'}</MButton>
                  {!mine ? <MButton size="sm" variant="ghost" className="flex-1" disabled={joinMutation.isPending || pendingTeamIds.has(id)} onClick={() => joinMutation.mutate(id)}>{pendingTeamIds.has(id) ? '待队长审批' : '申请加入'}</MButton> : null}
                  {canDelete ? <MButton size="sm" variant="danger" className="flex-none" onClick={() => setDeleteTarget(t)}><Trash2 className="h-3.5 w-3.5" /></MButton> : null}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Sheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        theme={theme}
        title="创建战队"
        description="创建后可邀请成员加入"
        footer={
          <MButton block disabled={!name.trim() || createMutation.isPending} onClick={() => createMutation.mutate()}>
            {createMutation.isPending ? '创建中…' : '创建'}
          </MButton>
        }
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="team-name" className="mb-1.5 block text-m-xs font-semibold">战队名称</label>
            <input id="team-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="给战队起个名字" className="h-[46px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3 text-m-sm outline-none" />
          </div>
          <div>
            <label htmlFor="team-desc" className="mb-1.5 block text-m-xs font-semibold">简介（可选）</label>
            <textarea id="team-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="w-full resize-none rounded-[12px] border border-m-line bg-m-surface2 p-3 text-m-sm outline-none" />
          </div>
          <button type="button" onClick={() => setIsPublic((v) => !v)} className="flex min-h-[46px] w-full items-center justify-between rounded-[12px] border border-m-line bg-m-surface2 px-3 text-m-sm">
            <span>公开战队</span>
            <span className={`rounded-md px-2 py-1 text-m-2xs ${isPublic ? 'bg-m-brand/15 text-m-brand' : 'bg-m-surface3 text-m-text2'}`}>{isPublic ? '是' : '否'}</span>
          </button>
        </div>
      </Sheet>

      <ConfirmSheet
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        theme={theme}
        danger
        title="删除这支战队？"
        description={`「${deleteTarget?.name || ''}」及其成员关系将被删除，此操作无法撤销。`}
        confirmText="删除战队"
        loading={deleteMutation.isPending}
        onConfirm={() => { if (deleteTarget) deleteMutation.mutate(String(deleteTarget._id || deleteTarget.id)) }}
      />
    </div>
  )
}
