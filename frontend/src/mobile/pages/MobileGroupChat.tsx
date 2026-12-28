import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Image as ImageIcon, Send, Smile } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, StickyBar, SubHeader } from '@/components/mobile'
import { groupChatService } from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'
import { useMobileFooter } from '@/mobile/footer'

const EMOJIS = ['😀', '😂', '🥹', '😍', '🤔', '👍', '👏', '🎉', '🔥', '💎', '✨', '❤️', '🙏', '🤝', '⚔️', '🎴']

interface GroupMessage {
  _id: string
  content: string
  type?: string
  createdAt?: string
  sender?: { _id?: string; username?: string; avatar?: string } | string
}

const senderId = (s: GroupMessage['sender']) => (typeof s === 'object' && s ? String(s._id || '') : String(s || ''))
const senderName = (s: GroupMessage['sender']) => (typeof s === 'object' && s ? s.username || '成员' : '成员')

function timeLabel(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
}

export default function MobileGroupChat() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [content, setContent] = useState('')
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const groupQuery = useQuery({ queryKey: ['group', id], queryFn: () => groupChatService.getGroup(id), enabled: Boolean(id) })
  const messagesQuery = useQuery({ queryKey: ['groupMessages', id], queryFn: () => groupChatService.getMessages(id), enabled: Boolean(id) })
  const messages: GroupMessage[] = messagesQuery.data?.data || []
  const group = groupQuery.data?.data as { name?: string; participants?: unknown[] } | undefined

  useEffect(() => {
    if (!id) return
    groupChatService.markAsRead(id).catch(() => {})
    queryClient.invalidateQueries({ queryKey: ['myGroups'] })
  }, [id, queryClient])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['groupMessages', id] })
    queryClient.invalidateQueries({ queryKey: ['myGroups'] })
  }

  const sendMutation = useMutation({
    mutationFn: (text: string) => groupChatService.sendMessage(id, text),
    onSuccess: () => { setContent(''); setEmojiOpen(false); invalidate() },
    onError: (e: unknown) => toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || '发送失败，草稿已保留'),
  })

  const imageMutation = useMutation({
    mutationFn: (file: File) => groupChatService.sendImage(id, file),
    onSuccess: () => { invalidate(); toast.success('图片已发送') },
    onError: (e: unknown) => toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || '图片发送失败'),
    onSettled: () => setUploading(false),
  })

  const submit = () => {
    const text = content.trim()
    if (!text || sendMutation.isPending) return
    sendMutation.mutate(text)
  }

  const pickImage = (file?: File) => {
    if (!file) return
    if (!file.type.startsWith('image/')) { toast.error('请选择图片文件'); return }
    if (file.size > 8 * 1024 * 1024) { toast.error('图片不能超过 8 MB'); return }
    setUploading(true)
    imageMutation.mutate(file)
  }

  useMobileFooter(() => (
    <StickyBar className="!pb-[calc(12px+var(--m-safe-bottom))]">
      <button
        type="button"
        aria-label="表情"
        onClick={() => setEmojiOpen((v) => !v)}
        className={`grid h-[44px] w-[40px] flex-none place-items-center rounded-[14px] ${emojiOpen ? 'bg-m-brand/15 text-m-brand' : 'text-m-text3'}`}
      >
        <Smile className="h-5 w-5" />
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => { pickImage(e.target.files?.[0]); e.target.value = '' }}
      />
      <button
        type="button"
        aria-label="发送图片"
        disabled={uploading || imageMutation.isPending}
        onClick={() => fileRef.current?.click()}
        className="grid h-[44px] w-[40px] flex-none place-items-center rounded-[14px] text-m-text3 disabled:opacity-40"
      >
        <ImageIcon className="h-5 w-5" />
      </button>
      <input
        type="text"
        value={content}
        onChange={(e) => setContent(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }}
        placeholder="输入消息…"
        aria-label="输入群聊消息"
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
  ), [content, emojiOpen, uploading, sendMutation.isPending, imageMutation.isPending])

  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader
        title={group?.name || '群聊'}
        onBack={() => history.back()}
        right={group?.participants ? <span className="text-m-2xs text-m-text3 tabular-nums">{group.participants.length} 人</span> : undefined}
      />

      {messagesQuery.isLoading ? <ListSkeleton count={5} /> : messagesQuery.isError ? (
        <ErrorState message="群聊消息没能加载出来" onRetry={messagesQuery.refetch} />
      ) : messages.length === 0 ? (
        <EmptyState title="还没有消息" description="发一条消息打个招呼吧。" />
      ) : (
        <div className="space-y-3">
          {messages.map((m) => {
            if (m.type === 'system') {
              return (
                <p key={m._id} className="mx-auto max-w-[85%] rounded-full bg-m-surface2 px-3 py-1.5 text-center text-m-2xs leading-relaxed text-m-text3">
                  {m.content}
                </p>
              )
            }
            const mine = senderId(m.sender) === String(user?._id)
            return (
              <div key={m._id} className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}>
                {!mine ? (
                  <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-m-surface3 text-m-xs font-bold text-m-text2">
                    {senderName(m.sender).slice(0, 1)}
                  </span>
                ) : null}
                <div className={`flex max-w-[76%] flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  {!mine ? <span className="mb-1 px-1 text-m-2xs text-m-text3">{senderName(m.sender)}</span> : null}
                  {m.type === 'image' ? (
                    <a href={m.content} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-[14px] border border-m-line bg-m-surface">
                      <img src={m.content} alt="群聊图片" className="max-h-56 max-w-full object-contain" loading="lazy" decoding="async" />
                    </a>
                  ) : (
                    <div className={`rounded-[16px] px-3.5 py-2.5 text-m-sm leading-relaxed break-words ${mine ? 'rounded-br-[5px] bg-m-brand text-white' : 'rounded-bl-[5px] border border-m-line bg-m-surface text-m-text'}`}>
                      {m.content}
                    </div>
                  )}
                  <span className="mt-1 px-1 text-[10px] text-m-text3 tabular-nums">{timeLabel(m.createdAt)}</span>
                </div>
              </div>
            )
          })}
          {sendMutation.isPending || uploading ? (
            <div className="flex justify-end"><span className="rounded-[14px] bg-m-brand/50 px-3 py-1.5 text-m-xs text-white">发送中…</span></div>
          ) : null}
          <div ref={bottomRef} />
        </div>
      )}

      {emojiOpen ? (
        <div className="fixed inset-x-0 bottom-[68px] z-20 mx-auto grid max-w-[520px] grid-cols-8 gap-1 border-t border-m-line bg-m-surface2 px-3 py-2">
          {EMOJIS.map((e) => (
            <button key={e} type="button" onClick={() => setContent((c) => c + e)} className="grid h-9 place-items-center rounded-lg text-lg hover:bg-m-surface3" aria-label={`表情 ${e}`}>
              {e}
            </button>
          ))}
        </div>
      ) : null}

    </div>
  )
}
