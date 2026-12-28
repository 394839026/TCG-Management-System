import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, Shield } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, MButton, PermissionDenied, Sheet, SubHeader } from '@/components/mobile'
import apiClient from '@/lib/api'
import { useAuth } from '@/contexts/AuthContext'
import { useMobileTheme } from '@/mobile/theme'

interface UserRow {
  _id: string
  username: string
  email: string
  role: string
}

const ROLE_LABEL: Record<string, string> = { user: '普通用户', admin: '管理员', superadmin: '超级管理员' }

export default function MobilePermissions() {
  const { user } = useAuth()
  const theme = useMobileTheme()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [target, setTarget] = useState<UserRow | null>(null)
  const [role, setRole] = useState('user')

  const isSuper = user?.role === 'superadmin'
  const query = useQuery({
    queryKey: ['authUsers'],
    queryFn: async () => (await apiClient.get('/auth/users')).data,
    enabled: isSuper,
  })
  const users: UserRow[] = (query.data?.data || []).filter((u: UserRow) =>
    !search || (u.username || '').includes(search) || (u.email || '').includes(search),
  )

  const roleMutation = useMutation({
    mutationFn: () => apiClient.put(`/auth/users/${target!._id}/role`, { role }),
    onSuccess: () => {
      setTarget(null)
      queryClient.invalidateQueries({ queryKey: ['authUsers'] })
      toast.success('角色已更新')
    },
    onError: (e: unknown) => toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || '更新失败'),
  })

  if (!isSuper) {
    return (
      <div className="px-4 pt-[calc(14px+env(safe-area-inset-top))]">
        <PermissionDenied title="仅超级管理员可用" description="用户角色与页面权限管理仅对超级管理员开放。" />
      </div>
    )
  }

  return (
    <div className="px-4 pb-8 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="权限管理" onBack={() => history.back()} />
      <div className="my-3 flex h-[44px] items-center gap-2 rounded-[13px] border border-m-line bg-m-surface2 px-3">
        <Search className="h-4 w-4 flex-none text-m-text3" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索用户名或邮箱" className="min-w-0 flex-1 bg-transparent text-m-sm outline-none" />
      </div>

      {query.isLoading ? <ListSkeleton count={4} /> : query.isError ? (
        <ErrorState message="用户列表没能加载出来" onRetry={query.refetch} />
      ) : users.length === 0 ? (
        <EmptyState icon={Shield} title="没有匹配的用户" description="换个关键词试试。" />
      ) : (
        <div className="space-y-2">
          {users.map((u) => (
            <div key={u._id} className="flex items-center gap-3 rounded-m-md border border-m-line bg-m-surface p-3">
              <div className="grid h-10 w-10 flex-none place-items-center rounded-full bg-m-brand/15 text-m-sm font-bold text-m-brand">{u.username?.slice(0, 1) || '用'}</div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-m-sm font-bold">{u.username}</p>
                <p className="truncate text-m-2xs text-m-text3">{u.email}</p>
              </div>
              <MButton size="sm" variant="ghost" className="flex-none" onClick={() => { setTarget(u); setRole(u.role || 'user') }}>
                {ROLE_LABEL[u.role] || u.role}
              </MButton>
            </div>
          ))}
        </div>
      )}
      <p className="mt-4 text-center text-m-2xs text-m-text3">页面权限矩阵、改名与删除用户请在电脑上操作。</p>

      <Sheet
        open={Boolean(target)}
        onClose={() => setTarget(null)}
        theme={theme}
        title="修改用户角色"
        description={target?.username}
        footer={<MButton block disabled={roleMutation.isPending || role === target?.role} onClick={() => roleMutation.mutate()}>{roleMutation.isPending ? '保存中…' : '保存角色'}</MButton>}
      >
        <div className="space-y-2">
          {Object.entries(ROLE_LABEL).map(([v, label]) => (
            <button key={v} type="button" onClick={() => setRole(v)} className={`flex w-full items-center justify-between rounded-[12px] border px-3 py-3 text-m-sm ${role === v ? 'border-m-brand bg-m-brand/10 text-m-brand' : 'border-m-line bg-m-surface2 text-m-text2'}`}>
              <span className="font-semibold">{label}</span>
              <span className="text-m-2xs">{role === v ? '已选择' : ''}</span>
            </button>
          ))}
        </div>
      </Sheet>
    </div>
  )
}
