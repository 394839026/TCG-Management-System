import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Send } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, StickyBar, SubHeader } from '@/components/mobile'
import { messageService, type Conversation, type TradeMessage } from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'
import { useMobileFooter } from '@/mobile/footer'

function dayLabel(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const today = new Date()
  if (d.toDateString() === today.toDateString()) return '今天'
  const yesterday = new Date(today.getTime() - 86_400_000)
  if (d.toDateString() === yesterday.toDateString()) return '昨天'
  return d.toLocaleDateString('zh-CN')
}

function timeLabel(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
}

export default function MobileChat() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const [content, setContent] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)
  const readOnce = useRef<string | null>(null)

  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate('/m/messages', { replace: true }))

  const conversationsQuery = useQuery({ queryKey: ['conversations'], queryFn: () => messageService.getConversations() })
  const conversation: Conversation | undefined = (conversationsQuery.data?.data || []).find((c: Conversation) => c._id === id)

  const messagesQuery = useQuery({
    queryKey: ['messages', id],
    queryFn: () => messageService.getMessages(id!),
    enabled: Boolean(id),
  })
  const messages: TradeMessage[] = messagesQuery.data?.data || []

  useEffect(() => {
    if (!id || readOnce.current === id) return
    readOnce.current = id
    messageService.markAsRead(id)
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ['conversations'] })
        queryClient.invalidateQueries({ queryKey: ['unreadMessagesCount'] })
      })
      .catch(() => {})
  }, [id, queryClient])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  const sendMutation = useMutation({
    mutationFn: (text: string) => messageService.sendMessage(id!, text),
    onSuccess: () => {
      setContent('')
      queryClient.invalidateQueries({ queryKey: ['messages', id] })
      queryClient.invalidateQueries({ queryKey: ['conversations'] })
    },
    onError: () => toast.error('消息没发出去，请重试'),
  })

  const otherName = (() => {
    const fromConversation = conversation?.participants?.find((p) => String(p._id) !== String(user?._id))?.username
    if (fromConversation) return fromConversation
    const fromMessage = messages.find((m) => String(m.sender?._id) !== String(user?._id))?.sender?.username
    return fromMessage || '对话'
  })()

  const submit = () => {
    const text = content.trim()
    if (!text || sendMutation.isPending) return
    sendMutation.mutate(text)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }

  let lastDay = ''

  useMobileFooter(() => (
    <StickyBar className="!pb-[calc(12px+var(--m-safe-bottom))]">
      <input
        type="text"
        value={content}
        onChange={(e) => setContent(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="输入消息…"
        aria-label="输入消息"
        className="h-[44px] min-w-0 flex-1 rounded-[14px] border border-m-line bg-m-surface2 px-3.5 text-m-sm text-m-text outline-none focus:border-m-brand/70 placeholder:text-m-text3"
      />
      <button
        type="button"
        aria-label="发送"
        disabled={!content.trim() || sendMutation.isPending}
        onClick={submit}
        className="grid h-[44px] w-[44px] flex-none place-items-center rounded-[14px] bg-m-brand text-white disabled:opacity-40"
      >
        <Send className="h-[18px] w-[18px]" />
      </button>
    </StickyBar>
  ), [content, sendMutation.isPending])

  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title={otherName} onBack={goBack} />

      {messagesQuery.isLoading ? (
        <ListSkeleton count={5} />
      ) : messagesQuery.isError && messages.length === 0 ? (
        <ErrorState message="消息没能加载出来" onRetry={messagesQuery.refetch} />
      ) : messages.length === 0 ? (
        <EmptyState title="还没有消息" description="发一句打个招呼吧。" />
      ) : (
        <div className="space-y-2.5">
          {messages.map((m) => {
            const mine = String(m.sender?._id) === String(user?._id)
            const day = dayLabel(m.createdAt)
            const showDay = day && day !== lastDay
            lastDay = day
            return (
              <div key={m._id}>
                {showDay ? <p className="my-3 text-center text-m-2xs text-m-text3">{day}</p> : null}
                <div className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}>
                  {!mine ? (
                    <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-m-surface3 text-m-xs font-bold text-m-text2">
                      {(m.sender?.username || '玩').slice(0, 1)}
                    </span>
                  ) : null}
                  <div className={`max-w-[76%] ${mine ? 'items-end' : 'items-start'} flex flex-col`}>
                    <div className={`rounded-[16px] px-3.5 py-2.5 text-m-sm leading-relaxed break-words ${mine ? 'rounded-br-[5px] bg-m-brand text-white' : 'rounded-bl-[5px] border border-m-line bg-m-surface text-m-text'}`}>
                      {m.content}
                    </div>
                    <span className="mt-1 px-1 text-[10px] text-m-text3 tabular-nums">{timeLabel(m.createdAt)}</span>
                  </div>
                </div>
              </div>
            )
          })}
          {sendMutation.isPending ? (
            <div className="flex justify-end"><span className="rounded-[16px] bg-m-brand/50 px-3.5 py-2 text-m-xs text-white">发送中…</span></div>
          ) : null}
          <div ref={bottomRef} />
        </div>
      )}

    </div>
  )
}
