import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Inbox, X } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, MButton, SubHeader } from '@/components/mobile'
import { teamService } from '@/services/api'

type Invite = {
  _id: string
  team?: { _id?: string; name?: string } | null
  invitedBy?: { username?: string } | null
  message?: string
  createdAt?: string
}

export default function MobileTeamInvites() {
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: ['myInvites'], queryFn: () => teamService.getMyInvites() })

  const respond = useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) =>
      (accept ? teamService.acceptInvite(id) : teamService.rejectInvite(id)),
    onSuccess: (_, { accept }) => {
      queryClient.invalidateQueries({ queryKey: ['myInvites'] })
      queryClient.invalidateQueries({ queryKey: ['myTeams'] })
      toast.success(accept ? '已加入战队' : '已拒绝邀请')
    },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string } } }
      toast.error(e?.response?.data?.message || '操作失败，请重试')
    },
  })

  const invites: Invite[] = query.data?.data || []

  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="战队邀请" onBack={() => history.back()} />
      {query.isLoading ? <ListSkeleton count={3} /> : query.isError && invites.length === 0 ? (
        <ErrorState message="邀请没能加载出来" onRetry={query.refetch} />
      ) : invites.length === 0 ? (
        <EmptyState icon={Inbox} title="暂无收到的邀请" description="当战队邀请你加入时，会出现在这里。" />
      ) : (
        <div className="space-y-2.5">
          {invites.map((inv) => (
            <div key={inv._id} className="rounded-m-md border border-m-line bg-m-surface p-3.5">
              <p className="text-m-sm font-bold">{inv.team?.name || '未知战队'}</p>
              <p className="mt-1 text-m-xs text-m-text3">邀请人：{inv.invitedBy?.username || '未知'}</p>
              {inv.message ? <p className="mt-2 rounded-[10px] bg-m-surface2 p-2.5 text-m-xs text-m-text2">“{inv.message}”</p> : null}
              <div className="mt-3 flex gap-2">
                <MButton size="sm" className="flex-1" disabled={respond.isPending} onClick={() => respond.mutate({ id: inv._id, accept: true })}>
                  <Check className="h-3.5 w-3.5" />接受
                </MButton>
                <MButton size="sm" variant="ghost" className="flex-1" disabled={respond.isPending} onClick={() => respond.mutate({ id: inv._id, accept: false })}>
                  <X className="h-3.5 w-3.5" />拒绝
                </MButton>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
