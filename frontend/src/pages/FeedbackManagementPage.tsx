import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import {
  Flag, Bug, Lightbulb, MessageSquare, Search, RefreshCw, Trash2,
  MessageSquareReply, Clock, CheckCircle2, XCircle, Loader2, Inbox,
  ChevronLeft, ChevronRight, ExternalLink,
} from 'lucide-react'
import {
  feedbackService,
  type FeedbackCategory,
  type FeedbackItem,
  type FeedbackStatus,
} from '@/services/api'
import { useConfirm } from '@/components/common/ConfirmProvider'
import { toast } from 'sonner'

const CATEGORY_META: Record<FeedbackCategory, { label: string; icon: typeof Flag; color: string }> = {
  report: { label: '违规举报', icon: Flag, color: 'text-rose-500' },
  bug: { label: 'Bug 反馈', icon: Bug, color: 'text-amber-500' },
  suggestion: { label: '功能建议', icon: Lightbulb, color: 'text-cyan-500' },
  other: { label: '其他反馈', icon: MessageSquare, color: 'text-violet-500' },
}

const STATUS_META: Record<FeedbackStatus, { label: string; icon: typeof Clock; className: string }> = {
  pending: { label: '待处理', icon: Clock, className: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30' },
  processing: { label: '处理中', icon: Loader2, className: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/30' },
  resolved: { label: '已解决', icon: CheckCircle2, className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' },
  rejected: { label: '已驳回', icon: XCircle, className: 'bg-muted text-muted-foreground border-border' },
}

const TARGET_LABEL: Record<string, string> = {
  user: '用户', shop: '店铺', team: '战队', listing: '交易商品 / 卡册',
  order: '订单', message: '聊天消息', other: '其他',
}

function formatTime(iso?: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('zh-CN', { hour12: false })
}

const PAGE_SIZE = 20

export function FeedbackManagementPage() {
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const [category, setCategory] = useState<FeedbackCategory | ''>('')
  const [status, setStatus] = useState<FeedbackStatus | ''>('')
  const [q, setQ] = useState('')
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<FeedbackItem | null>(null)
  const [editStatus, setEditStatus] = useState<FeedbackStatus>('pending')
  const [editReply, setEditReply] = useState('')

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['feedbackAdminList', { category, status, keyword, page }],
    queryFn: () => feedbackService.getAdminList({
      category: category || undefined,
      status: status || undefined,
      q: keyword || undefined,
      page,
      limit: PAGE_SIZE,
    }),
    staleTime: 20_000,
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['feedbackAdminList'] })
    queryClient.invalidateQueries({ queryKey: ['feedbackMine'] })
  }

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { status: FeedbackStatus; adminReply: string } }) =>
      feedbackService.update(id, payload),
    onSuccess: (res) => {
      toast.success(res.message || '已保存处理结果')
      setEditing(null)
      invalidate()
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || '保存失败'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => feedbackService.remove(id),
    onSuccess: (res) => {
      toast.success(res.message || '已删除')
      invalidate()
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || '删除失败'),
  })

  const openHandle = (item: FeedbackItem) => {
    setEditing(item)
    setEditStatus(item.status)
    setEditReply(item.adminReply || '')
  }

  const handleDelete = async (item: FeedbackItem) => {
    const ok = await confirm({
      title: '删除反馈',
      description: `确定删除「${item.title}」吗？此操作不可恢复。`,
    })
    if (ok) deleteMutation.mutate(item.id)
  }

  const stats = data?.stats
  const items = data?.data || []
  const totalPages = Math.max(1, Math.ceil((data?.total || 0) / PAGE_SIZE))

  return (
    <div className="space-y-3 max-h-[calc(100vh-150px)] overflow-y-auto pr-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-rose-500 to-orange-500 flex items-center justify-center shadow-sm">
            <Flag className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-base font-bold">反馈管理</h1>
            <p className="text-xs text-muted-foreground">处理举报、Bug 与建议，回复后自动通知提交人</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()}>
          <RefreshCw className="w-3.5 h-3.5 mr-1" />刷新
        </Button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {[
          { key: 'pending', label: '待处理', value: stats?.pending ?? 0, cls: 'text-amber-500' },
          { key: 'processing', label: '处理中', value: stats?.processing ?? 0, cls: 'text-cyan-500' },
          { key: 'resolved', label: '已解决', value: stats?.resolved ?? 0, cls: 'text-emerald-500' },
          { key: 'rejected', label: '已驳回', value: stats?.rejected ?? 0, cls: 'text-muted-foreground' },
          { key: 'total', label: '全部反馈', value: stats?.total ?? 0, cls: 'text-primary' },
        ].map(s => (
          <Card key={s.key}>
            <CardContent className="p-2.5 flex items-center justify-between">
              <span className="text-xs text-muted-foreground">{s.label}</span>
              <span className={`text-lg font-bold tabular-nums ${s.cls}`}>{s.value}</span>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardContent className="p-2.5 flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[160px] relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-8 h-9"
              value={q}
              onChange={e => setQ(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { setPage(1); setKeyword(q.trim()) } }}
              placeholder="搜索标题、内容、提交人或被举报对象"
              maxLength={100}
            />
          </div>
          <Select value={category || '__all__'} onValueChange={v => { setCategory(v === '__all__' ? '' : v as FeedbackCategory); setPage(1) }}>
            <SelectTrigger className="w-32 h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">全部渠道</SelectItem>
              {(Object.keys(CATEGORY_META) as FeedbackCategory[]).map(c => (
                <SelectItem key={c} value={c}>{CATEGORY_META[c].label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={status || '__all__'} onValueChange={v => { setStatus(v === '__all__' ? '' : v as FeedbackStatus); setPage(1) }}>
            <SelectTrigger className="w-28 h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">全部状态</SelectItem>
              {(Object.keys(STATUS_META) as FeedbackStatus[]).map(s => (
                <SelectItem key={s} value={s}>{STATUS_META[s].label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button size="sm" onClick={() => { setPage(1); setKeyword(q.trim()) }}>搜索</Button>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="py-10 text-center text-sm text-muted-foreground">加载中…</div>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground flex flex-col items-center gap-2">
            <Inbox className="w-8 h-8 opacity-50" />暂无符合条件的反馈
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {items.map(item => {
            const cat = CATEGORY_META[item.category] || CATEGORY_META.other
            const CatIcon = cat.icon
            const st = STATUS_META[item.status] || STATUS_META.pending
            const StatusIcon = st.icon
            const submitter = typeof item.user === 'object' ? item.user : null
            return (
              <Card key={item.id}>
                <CardContent className="p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge variant="outline" className={`text-[10px] shrink-0 gap-1 ${cat.color}`}>
                        <CatIcon className="w-3 h-3" />{cat.label}
                      </Badge>
                      <span className="text-sm font-semibold truncate">{item.title}</span>
                    </div>
                    <Badge variant="outline" className={`text-[10px] shrink-0 gap-1 ${st.className}`}>
                      <StatusIcon className="w-3 h-3" />{st.label}
                    </Badge>
                  </div>

                  <p className="text-xs whitespace-pre-wrap break-words">{item.content}</p>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                    <span>提交人：{submitter?.username || '未知用户'}{submitter?.level ? ` (Lv.${submitter.level})` : ''}</span>
                    <span>时间：{formatTime(item.createdAt)}</span>
                    {item.category === 'report' && (
                      <span>被举报：{TARGET_LABEL[item.targetType || ''] || '其他'} · {item.targetName || '未填名称'}{item.targetId ? ` (${item.targetId})` : ''}</span>
                    )}
                    {item.pageUrl && (
                      <span className="inline-flex items-center gap-1 break-all">
                        页面：{item.pageUrl}
                        {/^https?:\/\//i.test(item.pageUrl) && (
                          <a href={item.pageUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </span>
                    )}
                    {item.contact && <span>联系方式：{item.contact}</span>}
                    {item.handledAt && <span>处理于 {formatTime(item.handledAt)}</span>}
                  </div>

                  {item.adminReply && (
                    <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-1.5 text-xs">
                      <span className="font-semibold text-primary">管理员回复：</span>
                      <span className="whitespace-pre-wrap break-words">{item.adminReply}</span>
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <Button variant="outline" size="sm" onClick={() => openHandle(item)}>
                      <MessageSquareReply className="w-3.5 h-3.5 mr-1" />
                      {item.adminReply ? '编辑处理' : '处理 / 回复'}
                    </Button>
                    <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => handleDelete(item)}>
                      <Trash2 className="w-3.5 h-3.5 mr-1" />删除
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 text-xs text-muted-foreground">
          <Button variant="outline" size="icon" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <span>第 {page} / {totalPages} 页（共 {data?.total ?? 0} 条）</span>
          <Button variant="outline" size="icon" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>
      )}

      <Dialog open={Boolean(editing)} onOpenChange={open => { if (!open) setEditing(null) }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base">处理反馈</DialogTitle>
            <CardDescription className="text-xs truncate">{editing?.title}</CardDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <Label>处理状态</Label>
              <Select value={editStatus} onValueChange={v => setEditStatus(v as FeedbackStatus)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(STATUS_META) as FeedbackStatus[]).map(s => (
                    <SelectItem key={s} value={s}>{STATUS_META[s].label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fb-reply">回复内容（提交后通知用户）</Label>
              <Textarea
                id="fb-reply"
                value={editReply}
                onChange={e => setEditReply(e.target.value)}
                maxLength={1000}
                rows={4}
                placeholder="填写处理结果或说明，留空则仅更新状态"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>取消</Button>
            <Button
              disabled={updateMutation.isPending}
              onClick={() => editing && updateMutation.mutate({
                id: editing.id,
                payload: { status: editStatus, adminReply: editReply },
              })}
            >
              保存并通知
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
