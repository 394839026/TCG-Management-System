import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Check, MessageSquare, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  EmptyState,
  ErrorState,
  ListSkeleton,
  MButton,
  OfflineBanner,
  Segmented,
} from '@/components/mobile'
import {
  friendService,
  groupChatService,
  messageService,
  notificationService,
  type Conversation,
  type FriendRequest,
  type Notification,
} from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'

type MsgTab = 'friend-messages' | 'group-chats' | 'system-notifications' | 'friend-requests'

function lastMessageText(v: unknown): string {
  if (typeof v === 'string') return v
  if (v && typeof v === 'object') {
    const o = v as { content?: unknown; type?: string }
    if (o.type === 'image') return '[图片]'
    return typeof o.content === 'string' ? o.content : ''
  }
  return ''
}

function relativeTime(iso?: string): string {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const diff = Date.now() - t
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`
  return new Date(t).toLocaleDateString('zh-CN')
}

function unreadText(n: number): string {
  return n > 99 ? '99+' : String(n)
}

export default function MobileMessages() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const [tab, setTab] = useState<MsgTab>('friend-messages')
  const [expandedNotify, setExpandedNotify] = useState<string | null>(null)

  const conversationsQuery = useQuery({ queryKey: ['conversations'], queryFn: () => messageService.getConversations() })
  const groupsQuery = useQuery({ queryKey: ['myGroups'], queryFn: () => groupChatService.getMyGroups(), enabled: tab === 'group-chats' })
  const notificationsQuery = useQuery({ queryKey: ['notifications'], queryFn: () => notificationService.getNotifications(), enabled: tab === 'system-notifications' })
  const requestsQuery = useQuery({ queryKey: ['friendRequests'], queryFn: () => friendService.getRequests(), enabled: tab === 'friend-requests' })

  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationService.markAsRead(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      queryClient.invalidateQueries({ queryKey: ['unreadNotificationsCount'] })
    },
  })
  const requestMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'accept' | 'reject' }) =>
      (action === 'accept' ? friendService.acceptRequest(id) : friendService.rejectRequest(id)),
    onSuccess: (_, { action }) => {
      queryClient.invalidateQueries({ queryKey: ['friendRequests'] })
      queryClient.invalidateQueries({ queryKey: ['friends'] })
      toast.success(action === 'accept' ? '已同意好友申请' : '已拒绝')
    },
    onError: () => toast.error('操作失败，请重试'),
  })

  const conversations: Conversation[] = conversationsQuery.data?.data || []
  const groups = groupsQuery.data?.data || []
  const notifications: Notification[] = notificationsQuery.data?.data || []
  const requests: FriendRequest[] = requestsQuery.data?.data || []

  const activeQuery = tab === 'friend-messages' ? conversationsQuery : tab === 'group-chats' ? groupsQuery : tab === 'system-notifications' ? notificationsQuery : requestsQuery
  const emptyCopy: Record<MsgTab, { title: string; desc: string }> = {
    'friend-messages': { title: '还没有私信会话', desc: '在星网点开挂单联系卖家，对话会出现在这里。' },
    'group-chats': { title: '还没有群聊', desc: '加入战队或店铺后，群聊会显示在这里。' },
    'system-notifications': { title: '暂无通知', desc: '系统消息与交易提醒会出现在这里。' },
    'friend-requests': { title: '暂无好友申请', desc: '有人向你发送好友申请时会出现在这里。' },
  }

  const otherName = (c: Conversation) => {
    const other = c.participants?.find((p) => String(p._id) !== String(user?._id))
    return other?.username || c.participants?.[0]?.username || '对话'
  }

  return (
    <div className="px-4 pb-4 pt-[calc(14px+env(safe-area-inset-top))]">
      <div className="mb-3 flex items-baseline justify-between">
        <h1 className="text-m-xl font-extrabold tracking-tight">消息</h1>
        <span className="text-m-2xs text-m-text3">会话与通知</span>
      </div>
      <Segmented<MsgTab>
        ariaLabel="消息分类"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'friend-messages', label: '会话' },
          { value: 'group-chats', label: '群聊' },
          { value: 'system-notifications', label: '通知' },
          { value: 'friend-requests', label: '好友申请' },
        ]}
      />

      {activeQuery.isError && (activeQuery.data?.data || []).length > 0 ? <OfflineBanner className="mb-3" /> : null}
      {activeQuery.isLoading ? (
        <ListSkeleton count={4} />
      ) : activeQuery.isError && (activeQuery.data?.data || []).length === 0 ? (
        <ErrorState message="消息没能加载出来" onRetry={activeQuery.refetch} />
      ) : (activeQuery.data?.data || []).length === 0 ? (
        <EmptyState
          icon={tab === 'system-notifications' ? Bell : tab === 'friend-requests' ? Users : MessageSquare}
          title={emptyCopy[tab].title}
          description={emptyCopy[tab].desc}
        />
      ) : (
        <div>
          {tab === 'friend-requests' ? (
            <div className="mb-2.5 grid grid-cols-2 gap-2">
              <MButton size="sm" variant="ghost" onClick={() => navigate('/m/friends')}>好友列表</MButton>
              <MButton size="sm" variant="ghost" onClick={() => navigate('/m/team-invites')}>战队邀请</MButton>
            </div>
          ) : null}
          <div className="overflow-hidden rounded-m-md border border-m-line bg-m-surface">
          {tab === 'friend-messages' ? conversations.map((c) => (
            <button
              key={c._id}
              type="button"
              onClick={() => navigate(`/m/messages/${c._id}`)}
              className="flex min-h-[68px] w-full items-center gap-3 border-b border-m-line px-3.5 py-3 text-left last:border-b-0"
            >
              <span className="grid h-11 w-11 flex-none place-items-center rounded-full bg-m-brand/15 text-m-base font-extrabold text-m-brand">
                {otherName(c).slice(0, 1)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-m-sm font-bold">{otherName(c)}</span>
                  <span className="flex-none text-m-2xs text-m-text3">{relativeTime(c.lastMessage?.createdAt || c.updatedAt)}</span>
                </span>
                <span className="mt-1 flex items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 truncate text-m-xs text-m-text3">{c.lastMessage?.content || '开始聊聊吧'}</span>
                  {c.unreadCount > 0 ? (
                    <span className="grid h-[18px] min-w-[18px] flex-none place-items-center rounded-full bg-m-danger px-1 text-[10px] font-extrabold text-white tabular-nums">{unreadText(c.unreadCount)}</span>
                  ) : null}
                </span>
              </span>
            </button>
          )) : null}

          {tab === 'group-chats' ? groups.map((g: { _id: string; name?: string; groupName?: string; lastMessage?: string; updatedAt?: string }) => (
            <button
              key={g._id}
              type="button"
              onClick={() => navigate(`/m/group-chats/${g._id}`)}
              className="flex min-h-[68px] w-full items-center gap-3 border-b border-m-line px-3.5 py-3 text-left last:border-b-0"
            >
              <span className="grid h-11 w-11 flex-none place-items-center rounded-full bg-[#B18CFF]/15 text-[#B18CFF]"><Users className="h-5 w-5" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-m-sm font-bold">{g.name || g.groupName || '群聊'}</span>
                <span className="mt-1 block truncate text-m-xs text-m-text3">{lastMessageText(g.lastMessage) || '点击进入群聊'}</span>
              </span>
              <span className="flex-none text-m-2xs text-m-text3">{relativeTime(g.updatedAt)}</span>
            </button>
          )) : null}

          {tab === 'system-notifications' ? notifications.map((n) => {
            const expanded = expandedNotify === n._id
            return (
              <button
                key={n._id}
                type="button"
                onClick={() => {
                  setExpandedNotify(expanded ? null : n._id)
                  if (!n.isRead) markReadMutation.mutate(n._id)
                }}
                className="flex min-h-[64px] w-full items-start gap-2.5 border-b border-m-line px-3.5 py-3 text-left last:border-b-0"
              >
                <span className="mt-1.5 flex-none">
                  {n.isRead ? <span className="block h-2 w-2 rounded-full bg-m-surface3" /> : <span className="block h-2 w-2 rounded-full bg-m-brand" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-m-sm font-bold">{n.title}</span>
                    <span className="flex-none text-m-2xs text-m-text3">{relativeTime(n.createdAt)}</span>
                  </span>
                  <span className={`mt-1 block text-m-xs leading-relaxed text-m-text2 ${expanded ? '' : 'line-clamp-2'}`}>{n.content}</span>
                </span>
              </button>
            )
          }) : null}

          {tab === 'friend-requests' ? requests.map((r) => (
            <div key={r._id} className="flex min-h-[68px] items-center gap-3 border-b border-m-line px-3.5 py-3 last:border-b-0">
              <span className="grid h-11 w-11 flex-none place-items-center rounded-full bg-m-brand/15 text-m-base font-extrabold text-m-brand">
                {(r.from?.username || '玩').slice(0, 1)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-m-sm font-bold">{r.from?.username || '未知玩家'}</p>
                <p className="text-m-2xs text-m-text3">{relativeTime(r.createdAt)} 申请添加好友</p>
              </div>
              <div className="flex flex-none items-center gap-1.5">
                <button
                  type="button"
                  aria-label="同意好友申请"
                  disabled={requestMutation.isPending}
                  onClick={() => requestMutation.mutate({ id: r._id, action: 'accept' })}
                  className="grid h-10 w-10 place-items-center rounded-full bg-m-brand/15 text-m-brand"
                ><Check className="h-4 w-4" /></button>
                <button
                  type="button"
                  aria-label="拒绝好友申请"
                  disabled={requestMutation.isPending}
                  onClick={() => requestMutation.mutate({ id: r._id, action: 'reject' })}
                  className="grid h-10 w-10 place-items-center rounded-full bg-m-surface3 text-m-text2"
                ><X className="h-4 w-4" /></button>
              </div>
            </div>
          )) : null}
          </div>
        </div>
      )}
    </div>
  )
}
