import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Layers, Package, Users } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, MButton, Segmented, SubHeader } from '@/components/mobile'
import { teamService } from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'

type Tab = 'members' | 'requests' | 'inventory' | 'decks'

export default function MobileTeamDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<Tab>('members')

  const teamQuery = useQuery({ queryKey: ['team', id], queryFn: () => teamService.getById(id), enabled: Boolean(id) })
  const team = teamQuery.data?.data as Record<string, any> | undefined
  const members = Array.isArray(team?.members) ? team.members : []
  const uid = String(user?._id || '')
  const ownerId = typeof team?.owner === 'object' && team?.owner ? String(team.owner._id || team.owner.id) : String(team?.owner || '')
  const isOwner = Boolean(uid) && ownerId === uid
  const isMember = members.some((m: any) => String(m?.user?._id || m?.user?.id || m?.user) === uid)

  const requestsQuery = useQuery({
    queryKey: ['teamJoinRequests', id],
    queryFn: () => teamService.getJoinRequests(id),
    enabled: Boolean(id) && isOwner,
  })
  const requests: any[] = requestsQuery.data?.data || []

  const joinMutation = useMutation({
    mutationFn: () => teamService.joinTeam(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['team', id] })
      queryClient.invalidateQueries({ queryKey: ['myJoinRequests'] })
      toast.success('入队申请已提交，等待队长审批')
    },
    onError: (e: unknown) => toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || '申请失败'),
  })
  const handleMutation = useMutation({
    mutationFn: ({ rid, action }: { rid: string; action: 'approve' | 'reject' }) => teamService.handleJoinRequest(id, rid, action),
    onSuccess: (_, v) => {
      queryClient.invalidateQueries({ queryKey: ['teamJoinRequests', id] })
      queryClient.invalidateQueries({ queryKey: ['team', id] })
      queryClient.invalidateQueries({ queryKey: ['teams'] })
      queryClient.invalidateQueries({ queryKey: ['myJoinRequests'] })
      toast.success(v.action === 'approve' ? '已同意入队' : '已拒绝申请')
    },
    onError: () => toast.error('处理失败，请重试'),
  })

  const options: Array<{ value: Tab; label: string }> = [
    { value: 'members', label: '成员' },
    ...(isOwner ? [{ value: 'requests' as Tab, label: requests.length ? `申请(${requests.length})` : '申请' }] : []),
    { value: 'inventory', label: '库存' },
    { value: 'decks', label: '卡组' },
  ]

  return (
    <div className="px-4 pb-8 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="战队详情" onBack={() => history.back()} />
      {teamQuery.isLoading ? <ListSkeleton count={3} /> : (teamQuery.error as any)?.response?.status === 403 ? (
        <ErrorState message="只有战队成员可以查看战队详情，请先申请加入并等待队长审批" />
      ) : teamQuery.isError || !team ? (
        <ErrorState message="战队信息没能加载出来" onRetry={teamQuery.refetch} />
      ) : (
        <>
          <section className="rounded-m-lg border border-m-line bg-m-surface p-4">
            <div className="flex items-start gap-3">
              <div className="grid h-14 w-14 flex-none place-items-center overflow-hidden rounded-[16px] border border-m-line bg-m-surface2 text-m-xl font-black text-m-brand">
                {team.logo ? <img src={team.logo} alt="" className="h-full w-full object-cover" /> : (team.name || '战').slice(0, 1)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-m-md font-extrabold">{team.name}</p>
                  <span className="flex-none rounded-md bg-m-surface3 px-1.5 py-0.5 text-m-2xs text-m-text2">{team.settings?.isPublic ? '公开' : '私密'}</span>
                </div>
                {team.description ? <p className="mt-1 text-m-xs text-m-text3">{team.description}</p> : null}
                <p className="mt-1.5 text-m-2xs text-m-text3 tabular-nums">{members.length} 人 · {team.currentPoints || 0} 积分 · 赞助 {team.signingStats?.totalSponsorshipRevenue || 0}</p>
              </div>
            </div>
            {!isMember ? (
              <MButton size="sm" block className="mt-3" disabled={joinMutation.isPending} onClick={() => joinMutation.mutate()}>申请加入战队</MButton>
            ) : null}
          </section>

          <div className="mt-3">
            <Segmented<Tab> ariaLabel="战队分区" value={tab} onChange={setTab} options={options} />
          </div>

          {tab === 'members' ? (
            members.length === 0 ? <EmptyState icon={Users} title="暂无成员" /> : (
              <div className="mt-3 space-y-2">
                {members.map((m: any, i: number) => (
                  <div key={m?._id || i} className="flex items-center gap-3 rounded-m-md border border-m-line bg-m-surface p-3">
                    <div className="grid h-10 w-10 flex-none place-items-center rounded-full bg-m-surface2 text-m-sm font-bold text-m-brand">
                      {String(m?.user?.username || '玩').slice(0, 1)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-m-sm font-bold">{m?.user?.username || '成员'}</p>
                      <p className="text-m-2xs text-m-text3">{m?.role === 'owner' ? '队长' : '队员'}</p>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : tab === 'requests' ? (
            requestsQuery.isLoading ? <ListSkeleton count={3} /> : requests.length === 0 ? (
              <EmptyState icon={Users} title="暂无入队申请" />
            ) : (
              <div className="mt-3 space-y-2">
                {requests.map((r: any) => (
                  <div key={r._id} className="rounded-m-md border border-m-line bg-m-surface p-3.5">
                    <p className="text-m-sm font-bold">{r?.user?.username || r?.applicant?.username || '申请者'}</p>
                    <div className="mt-2.5 flex gap-2">
                      <MButton size="sm" className="flex-1" disabled={handleMutation.isPending} onClick={() => handleMutation.mutate({ rid: r._id, action: 'approve' })}>同意</MButton>
                      <MButton size="sm" variant="ghost" className="flex-1" disabled={handleMutation.isPending} onClick={() => handleMutation.mutate({ rid: r._id, action: 'reject' })}>拒绝</MButton>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="mt-3 space-y-2">
              <button type="button" onClick={() => navigate(`/m/teams/${id}/inventory`)} className="flex w-full items-center gap-3 rounded-m-md border border-m-line bg-m-surface p-3.5 text-left">
                <Package className="h-5 w-5 flex-none text-m-brand" />
                <span className="min-w-0 flex-1"><span className="block text-m-sm font-bold">战队库存</span><span className="block text-m-2xs text-m-text3">查看共享物品与借用</span></span>
                <span className="text-m-text3">›</span>
              </button>
              <button type="button" onClick={() => navigate(`/m/teams/${id}/decks`)} className="flex w-full items-center gap-3 rounded-m-md border border-m-line bg-m-surface p-3.5 text-left">
                <Layers className="h-5 w-5 flex-none text-m-brand" />
                <span className="min-w-0 flex-1"><span className="block text-m-sm font-bold">战队构筑</span><span className="block text-m-2xs text-m-text3">查看共享卡组与借用</span></span>
                <span className="text-m-text3">›</span>
              </button>
              <p className="pt-2 text-center text-m-2xs text-m-text3">资金明细、赞助签约与成员管理请在电脑上操作。</p>
            </div>
          )}
        </>
      )}
    </div>
  )
}
