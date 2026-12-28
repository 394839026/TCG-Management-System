import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  Flag, Bug, Lightbulb, MessageSquare, Send, Clock, CheckCircle2,
  XCircle, Loader2, Inbox, ShieldAlert,
} from 'lucide-react'
import {
  feedbackService,
  type FeedbackCategory,
  type FeedbackStatus,
  type FeedbackTargetType,
} from '@/services/api'
import { toast } from 'sonner'

const CHANNELS: Array<{
  id: FeedbackCategory
  label: string
  desc: string
  icon: typeof Flag
  color: string
}> = [
  { id: 'report', label: '违规举报', desc: '举报用户、店铺、战队或交易内容', icon: Flag, color: 'text-rose-500' },
  { id: 'bug', label: 'Bug 反馈', desc: '页面异常、功能故障与复现步骤', icon: Bug, color: 'text-amber-500' },
  { id: 'suggestion', label: '功能建议', desc: '新功能想法与体验优化建议', icon: Lightbulb, color: 'text-cyan-500' },
  { id: 'other', label: '其他反馈', desc: '不属于以上渠道的问题或咨询', icon: MessageSquare, color: 'text-violet-500' },
]

const TARGET_TYPES: Array<{ value: FeedbackTargetType; label: string }> = [
  { value: 'user', label: '用户' },
  { value: 'shop', label: '店铺' },
  { value: 'team', label: '战队' },
  { value: 'listing', label: '交易商品 / 卡册' },
  { value: 'order', label: '订单' },
  { value: 'message', label: '聊天消息' },
  { value: 'other', label: '其他' },
]

const STATUS_META: Record<FeedbackStatus, { label: string; icon: typeof Clock; className: string }> = {
  pending: { label: '待处理', icon: Clock, className: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30' },
  processing: { label: '处理中', icon: Loader2, className: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/30' },
  resolved: { label: '已解决', icon: CheckCircle2, className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' },
  rejected: { label: '已驳回', icon: XCircle, className: 'bg-muted text-muted-foreground border-border' },
}

const CATEGORY_LABEL: Record<FeedbackCategory, string> = {
  report: '违规举报',
  bug: 'Bug 反馈',
  suggestion: '功能建议',
  other: '其他反馈',
}

function formatTime(iso?: string) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('zh-CN', { hour12: false })
}

export function FeedbackPage() {
  const location = useLocation()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState('submit')
  const [category, setCategory] = useState<FeedbackCategory>('bug')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [targetType, setTargetType] = useState<FeedbackTargetType>('user')
  const [targetId, setTargetId] = useState('')
  const [targetName, setTargetName] = useState('')
  const [pageUrl, setPageUrl] = useState(() => location.pathname + location.search)
  const [contact, setContact] = useState('')
  const [mineFilter, setMineFilter] = useState<FeedbackCategory | ''>('')

  const { data: mine, isLoading } = useQuery({
    queryKey: ['feedbackMine', mineFilter],
    queryFn: () => feedbackService.getMine({ category: mineFilter || undefined, limit: 50 }),
    staleTime: 30_000,
  })

  const submitMutation = useMutation({
    mutationFn: () => feedbackService.submit({
      category,
      title,
      content,
      ...(category === 'report' ? { targetType, targetId, targetName } : { pageUrl }),
      contact,
    }),
    onSuccess: (res) => {
      toast.success(res.message || '反馈已提交')
      setTitle('')
      setContent('')
      setTargetId('')
      setTargetName('')
      setContact('')
      queryClient.invalidateQueries({ queryKey: ['feedbackMine'] })
      setTab('records')
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || '提交失败，请稍后重试'),
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (title.trim().length < 2) return toast.error('标题至少需要 2 个字符')
    if (content.trim().length < 5) return toast.error('详细描述至少需要 5 个字符')
    if (category === 'report' && !targetId.trim() && !targetName.trim()) {
      return toast.error('请填写被举报对象的 ID / 链接或名称')
    }
    submitMutation.mutate()
  }

  const activeChannel = CHANNELS.find(c => c.id === category)!

  return (
    <div className="space-y-3 max-h-[calc(100vh-150px)] overflow-y-auto pr-1">
      <div className="flex items-center gap-2">
        <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-rose-500 via-amber-500 to-cyan-500 flex items-center justify-center shadow-sm">
          <ShieldAlert className="w-4 h-4 text-white" />
        </div>
        <div>
          <h1 className="text-base font-bold">意见反馈</h1>
          <p className="text-xs text-muted-foreground">违规举报、Bug 反馈、功能建议 —— 我们都会认真处理</p>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <TabsList className="grid w-full max-w-md grid-cols-2">
          <TabsTrigger value="submit">提交反馈</TabsTrigger>
          <TabsTrigger value="records">我的记录{mine?.total ? ` (${mine.total})` : ''}</TabsTrigger>
        </TabsList>

        <TabsContent value="submit" className="mt-3">
          <div className="max-w-3xl space-y-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">选择反馈渠道</CardTitle>
                <CardDescription className="text-xs">不同渠道对应不同处理流程，请选择合适的类型</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {CHANNELS.map(ch => {
                    const Icon = ch.icon
                    const active = category === ch.id
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => setCategory(ch.id)}
                        className={`rounded-xl border p-2.5 text-left transition-all ${
                          active
                            ? 'border-primary bg-primary/10 shadow-sm'
                            : 'border-border hover:border-primary/50 hover:bg-muted/50'
                        }`}
                      >
                        <Icon className={`w-4 h-4 mb-1.5 ${ch.color}`} />
                        <div className="text-xs font-semibold">{ch.label}</div>
                        <div className="text-[10px] text-muted-foreground leading-tight mt-0.5">{ch.desc}</div>
                      </button>
                    )
                  })}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <activeChannel.icon className={`w-4 h-4 ${activeChannel.color}`} />
                  {activeChannel.label}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="fb-title">标题 <span className="text-rose-500">*</span></Label>
                    <Input
                      id="fb-title"
                      value={title}
                      onChange={e => setTitle(e.target.value)}
                      maxLength={100}
                      placeholder={category === 'report' ? '例如：举报某用户恶意刷屏' : '一句话概括问题或建议'}
                    />
                  </div>

                  {category === 'report' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="space-y-1.5">
                        <Label>被举报对象 <span className="text-rose-500">*</span></Label>
                        <Select value={targetType} onValueChange={v => setTargetType(v as FeedbackTargetType)}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {TARGET_TYPES.map(t => (
                              <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="fb-target-id">对象 ID / 链接</Label>
                        <Input
                          id="fb-target-id"
                          value={targetId}
                          onChange={e => setTargetId(e.target.value)}
                          maxLength={100}
                          placeholder="ID 或页面链接"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="fb-target-name">对象名称</Label>
                        <Input
                          id="fb-target-name"
                          value={targetName}
                          onChange={e => setTargetName(e.target.value)}
                          maxLength={100}
                          placeholder="昵称 / 店铺名等"
                        />
                      </div>
                    </div>
                  )}

                  {category !== 'report' && (
                    <div className="space-y-1.5">
                      <Label htmlFor="fb-url">相关页面路径 / 链接（选填）</Label>
                      <Input
                        id="fb-url"
                        value={pageUrl}
                        onChange={e => setPageUrl(e.target.value)}
                        maxLength={300}
                        placeholder="/inventory 或 https://..."
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="fb-content">
                      {category === 'report' ? '举报理由与证据说明' : '详细描述'} <span className="text-rose-500">*</span>
                    </Label>
                    <Textarea
                      id="fb-content"
                      value={content}
                      onChange={e => setContent(e.target.value)}
                      maxLength={2000}
                      rows={5}
                      placeholder={
                        category === 'bug'
                          ? '请描述发生了什么、期望结果、以及复现步骤（操作顺序）'
                          : category === 'report'
                            ? '请说明违规事实、发生时间与相关证据'
                            : '请描述你的想法或建议，越具体越便于我们评估'
                      }
                    />
                    <div className="text-[11px] text-muted-foreground text-right">{content.length} / 2000</div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="fb-contact">联系方式（选填）</Label>
                    <Input
                      id="fb-contact"
                      value={contact}
                      onChange={e => setContact(e.target.value)}
                      maxLength={100}
                      placeholder="便于需要时联系你（如 QQ / 微信）"
                    />
                  </div>

                  <Button type="submit" className="w-full" disabled={submitMutation.isPending}>
                    {submitMutation.isPending ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Send className="w-4 h-4 mr-1.5" />}
                    提交{activeChannel.label}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="records" className="mt-3">
          <div className="max-w-3xl space-y-3">
            <div className="flex items-center gap-2">
              <Select value={mineFilter || '__all__'} onValueChange={v => setMineFilter(v === '__all__' ? '' : v as FeedbackCategory)}>
                <SelectTrigger className="w-40"><SelectValue placeholder="全部渠道" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">全部渠道</SelectItem>
                  {CHANNELS.map(ch => <SelectItem key={ch.id} value={ch.id}>{ch.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <span className="text-xs text-muted-foreground">共 {mine?.total ?? 0} 条</span>
            </div>

            {isLoading ? (
              <div className="py-10 text-center text-sm text-muted-foreground">加载中…</div>
            ) : !mine?.data?.length ? (
              <Card>
                <CardContent className="py-12 text-center text-sm text-muted-foreground flex flex-col items-center gap-2">
                  <Inbox className="w-8 h-8 opacity-50" />
                  暂无反馈记录
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-2">
                {mine.data.map(item => {
                  const status = STATUS_META[item.status] || STATUS_META.pending
                  const StatusIcon = status.icon
                  return (
                    <Card key={item.id}>
                      <CardContent className="p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Badge variant="outline" className="text-[10px] shrink-0">{CATEGORY_LABEL[item.category]}</Badge>
                            <span className="text-sm font-semibold truncate">{item.title}</span>
                          </div>
                          <Badge variant="outline" className={`text-[10px] shrink-0 gap-1 ${status.className}`}>
                            <StatusIcon className="w-3 h-3" />{status.label}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words">{item.content}</p>
                        {item.category === 'report' && (item.targetName || item.targetId) && (
                          <p className="text-[11px] text-muted-foreground">
                            被举报对象：{item.targetName || '未填名称'}{item.targetId ? `（${item.targetId}）` : ''}
                          </p>
                        )}
                        {item.adminReply && (
                          <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
                            <span className="font-semibold text-primary">管理员回复：</span>
                            <span className="whitespace-pre-wrap break-words">{item.adminReply}</span>
                          </div>
                        )}
                        <div className="text-[10px] text-muted-foreground">提交于 {formatTime(item.createdAt)}</div>
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
