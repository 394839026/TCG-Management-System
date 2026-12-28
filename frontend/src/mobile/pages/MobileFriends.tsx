import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Search, Trash2, UserPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  ConfirmSheet,
  EmptyState,
  ErrorState,
  ListSkeleton,
  MButton,
  Segmented,
  SubHeader,
} from '@/components/mobile'
import { friendService, type Friend, type FriendRequest } from '@/services/api'
import { useMobileTheme } from '@/mobile/theme'

type Tab = 'list' | 'requests' | 'add'
type SearchUser = { _id: string; username: string; avatar?: string; isFriend?: boolean; hasRequest?: boolean }

function useDebounced<T>(v: T, ms = 300): T {
  const [s, setS] = useState(v)
  useEffect(() => {
    const t = window.setTimeout(() => setS(v), ms)
    return () => window.clearTimeout(t)
  }, [v, ms])
  return s
}

export default function MobileFriends() {
  const queryClient = useQueryClient()
  const theme = useMobileTheme()
  const [tab, setTab] = useState<Tab>('list')
  const [search, setSearch] = useState('')
  const [removeTarget, setRemoveTarget] = useState<Friend | null>(null)
  const debounced = useDebounced(search.trim(), 300)

  const friendsQuery = useQuery({
    queryKey: ['friends'],
    queryFn: () => friendService.getFriends(),
    enabled: tab === 'list',
  })
  const requestsQuery = useQuery({
    queryKey: ['friendRequests'],
    queryFn: () => friendService.getRequests(),
    enabled: tab === 'requests',
  })
  const searchQuery = useQuery({
    queryKey: ['searchUsers', debounced],
    queryFn: () => friendService.searchUsers(debounced),
    enabled: tab === 'add' && Boolean(debounced),
  })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['friends'] })
    queryClient.invalidateQueries({ queryKey: ['friendRequests'] })
    queryClient.invalidateQueries({ queryKey: ['searchUsers'] })
  }
  const requestMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'accept' | 'reject' }) =>
      (action === 'accept' ? friendService.acceptRequest(id) : friendService.rejectRequest(id)),
    onSuccess: (_, { action }) => { refresh(); toast.success(action === 'accept' ? '已同意好友申请' : '已拒绝') },
    onError: () => toast.error('操作失败，请重试'),
  })
  const addMutation = useMutation({
    mutationFn: (id: string) => friendService.sendRequest(id),
    onSuccess: () => { refresh(); toast.success('好友申请已发送') },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string } } }
      toast.error(e?.response?.data?.message || '发送失败，请重试')
    },
  })
  const removeMutation = useMutation({
    mutationFn: (id: string) => friendService.removeFriend(id),
    onSuccess: () => { refresh(); setRemoveTarget(null); toast.success('已删除好友') },
    onError: () => toast.error('删除失败，请重试'),
  })

  const activeQuery = tab === 'list' ? friendsQuery : tab === 'requests' ? requestsQuery : searchQuery
  const raw: unknown[] = activeQuery.data?.data || []
  const friends: Friend[] = raw.filter((f): f is Friend => Boolean(f) && typeof f === 'object' && 'friendId' in (f as Friend))
  const requests: FriendRequest[] = raw.filter((r): r is FriendRequest => Boolean(r) && typeof r === 'object' && 'from' in (r as FriendRequest))
  const users: SearchUser[] = raw.filter((u): u is SearchUser => Boolean(u) && typeof u === 'object' && 'username' in (u as SearchUser))
  const visibleFriends = friends.filter((f) => (f.friend?.username || '').includes(search))

  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="好友" onBack={() => history.back()} />
      <Segmented<Tab>
        ariaLabel="好友分类"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'list', label: '好友' },
          { value: 'requests', label: '申请' },
          { value: 'add', label: '添加' },
        ]}
      />

      {tab === 'add' ? (
        <div className="mb-3 flex h-[44px] items-center gap-2 rounded-[13px] border border-m-line bg-m-surface2 px-3">
          <Search className="h-4 w-4 flex-none text-m-text3" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索用户名" className="min-w-0 flex-1 bg-transparent text-m-sm outline-none" />
        </div>
      ) : null}

      {activeQuery.isLoading ? <ListSkeleton count={4} /> : activeQuery.isError && raw.length === 0 ? (
        <ErrorState message="没能加载出来" onRetry={activeQuery.refetch} />
      ) : raw.length === 0 ? (
        <EmptyState
          icon={tab === 'add' ? Search : UserPlus}
          title={tab === 'list' ? '还没有好友' : tab === 'requests' ? '暂无好友申请' : debounced ? '没找到用户' : '输入用户名开始搜索'}
          description={tab === 'list' ? '在「添加」里搜索用户名即可发起申请。' : tab === 'requests' ? '有人申请加好友时会出现在这里。' : '支持按用户名模糊搜索。'}
        />
      ) : (
        <div className="space-y-2.5">
          {tab === 'list' ? visibleFriends.map((f) => (
            <div key={f._id} className="flex min-h-[64px] items-center gap-3 rounded-m-md border border-m-line bg-m-surface px-3.5">
              <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-m-brand/15 text-m-base font-bold text-m-brand">{(f.friend?.username || '玩').slice(0, 1)}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-m-sm font-bold">{f.friend?.username || '未知用户'}</p>
                <p className="text-m-2xs text-m-text3">已成为好友</p>
              </div>
              <button type="button" aria-label="删除好友" onClick={() => setRemoveTarget(f)} className="grid h-11 w-11 place-items-center rounded-full text-m-danger"><Trash2 className="h-4 w-4" /></button>
            </div>
          )) : null}

          {tab === 'requests' ? requests.map((r) => (
            <div key={r._id} className="flex min-h-[64px] items-center gap-3 rounded-m-md border border-m-line bg-m-surface px-3.5">
              <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-m-brand/15 text-m-base font-bold text-m-brand">{(r.from?.username || '玩').slice(0, 1)}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-m-sm font-bold">{r.from?.username || '未知用户'}</p>
                <p className="text-m-2xs text-m-text3">{new Date(r.createdAt).toLocaleDateString('zh-CN')} 申请添加好友</p>
              </div>
              <button type="button" aria-label="同意" disabled={requestMutation.isPending} onClick={() => requestMutation.mutate({ id: r._id, action: 'accept' })} className="grid h-10 w-10 place-items-center rounded-full bg-m-brand/15 text-m-brand"><Check className="h-4 w-4" /></button>
              <button type="button" aria-label="拒绝" disabled={requestMutation.isPending} onClick={() => requestMutation.mutate({ id: r._id, action: 'reject' })} className="grid h-10 w-10 place-items-center rounded-full bg-m-surface3 text-m-text2"><X className="h-4 w-4" /></button>
            </div>
          )) : null}

          {tab === 'add' ? users.map((u) => (
            <div key={u._id} className="flex min-h-[64px] items-center gap-3 rounded-m-md border border-m-line bg-m-surface px-3.5">
              <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-m-brand/15 text-m-base font-bold text-m-brand">{u.username.slice(0, 1)}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-m-sm font-bold">{u.username}</p>
                <p className="text-m-2xs text-m-text3">{u.isFriend ? '已是好友' : u.hasRequest ? '已发送申请' : '可发起好友申请'}</p>
              </div>
              {!u.isFriend && !u.hasRequest ? (
                <MButton size="sm" disabled={addMutation.isPending} onClick={() => addMutation.mutate(u._id)}><UserPlus className="h-3.5 w-3.5" />添加</MButton>
              ) : null}
            </div>
          )) : null}
        </div>
      )}

      <ConfirmSheet
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        theme={theme}
        danger
        title="删除这位好友？"
        description={`删除后你和「${removeTarget?.friend?.username || '该用户'}」将不再互为好友。`}
        confirmText="删除"
        loading={removeMutation.isPending}
        onConfirm={() => { if (removeTarget) removeMutation.mutate(removeTarget.friendId || removeTarget.userId) }}
      />
    </div>
  )
}
