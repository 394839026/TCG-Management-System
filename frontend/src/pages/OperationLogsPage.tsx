import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  ScrollText, RefreshCw, Search, RotateCcw, ChevronLeft, ChevronRight,
  CheckCircle2, XCircle, ShieldAlert, Inbox, Clock,
} from 'lucide-react'
import {
  operationLogService,
  type OperationLogCategory,
  type OperationLogItem,
  type OperationLogMethod,
} from '@/services/api'

const CATEGORY_META: Record<OperationLogCategory, { label: string; className: string }> = {
  auth: { label: '认证', className: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/30' },
  write: { label: '业务操作', className: 'bg-primary/10 text-primary border-primary/30' },
  admin: { label: '管理操作', className: 'bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/30' },
  security: { label: '安全事件', className: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30' },
}

const ROLE_LABEL: Record<string, string> = {
  superadmin: '超管',
  admin: '管理员',
  user: '用户',
}

const MODULE_LABELS: Record<string, string> = {
  auth: '认证', inventory: '电子卡册', 'user-inventory': '用户背包', teams: '战队',
  'team-inventory': '战队库存', 'team-decks': '战队卡组', 'shop-decks': '店铺卡组',
  shops: '店铺', orders: '订单', decks: '卡组', trade: '星网交易', analytics: '数据分析',
  friends: '好友', activity: '动态', favorites: '收藏', 'level-system': '等级系统',
  notifications: '通知', 'card-types': '卡片类型', 'shop-messages': '店铺消息',
  'group-chats': '群聊', announcements: '公告', 'product-releases': '发售日历',
  preorders: '预定接龙', tournaments: '赛事', tasks: '任务', bounties: '悬赏令',
  'platform-store': '兑换中心', gacha: '抽卡', 'gacha-probability': '抽卡概率',
  'gacha-user': '用户抽卡', 'sve-gacha': '影之诗抽卡', 'inventory-view-requests': '卡册查看申请',
  music: '音乐', backpack: '背包', consignments: '寄存转交', recognition: '卡图识别',
  avatars: '头像', feedback: '意见反馈', 'operation-logs': '操作日志',
}

const METHOD_CLASS: Record<string, string> = {
  GET: 'text-sky-500',
  POST: 'text-emerald-500',
  PUT: 'text-amber-500',
  PATCH: 'text-orange-500',
  DELETE: 'text-rose-500',
}

const PAGE_SIZE = 20

function formatTime(iso?: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('zh-CN', { hour12: false })
}

export function OperationLogsPage() {
  const [q, setQ] = useState('')
  const [keyword, setKeyword] = useState('')
  const [category, setCategory] = useState<OperationLogCategory | ''>('')
  const [success, setSuccess] = useState<'true' | 'false' | ''>('')
  const [method, setMethod] = useState<OperationLogMethod | ''>('')
  const [module, setModule] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const queryParams = {
    page,
    limit: PAGE_SIZE,
    keyword: keyword || undefined,
    category: category || undefined,
    success: success || undefined,
    method: method || undefined,
    module: module || undefined,
    from: from || undefined,
    to: to || undefined,
  }

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['operationLogsList', queryParams],
    queryFn: () => operationLogService.getList(queryParams),
    staleTime: 15_000,
  })

  const { data: statsData } = useQuery({
    queryKey: ['operationLogsStats'],
    queryFn: () => operationLogService.getStats(),
    staleTime: 30_000,
  })

  const stats = statsData?.data
  const items = data?.data || []
  const total = data?.pagination?.total || 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const weekTotal = stats?.trend?.reduce((sum, d) => sum + d.total, 0) ?? 0

  const resetFilters = () => {
    setQ(''); setKeyword(''); setCategory(''); setSuccess(''); setMethod('')
    setModule(''); setFrom(''); setTo(''); setPage(1)
  }

  const hasFilters = Boolean(keyword || category || success || method || module || from || to)

  return (
    <div className="space-y-3 max-h-[calc(100vh-150px)] overflow-y-auto pr-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shadow-sm">
            <ScrollText className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-base font-bold">操作日志</h1>
            <p className="text-xs text-muted-foreground">自动记录全站写操作、登录登出与异常访问，日志只追加不可篡改</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()}>
          <RefreshCw className="w-3.5 h-3.5 mr-1" />刷新
        </Button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { label: '今日操作', value: stats?.todayTotal ?? 0, cls: 'text-primary' },
          { label: '今日失败', value: stats?.todayFailed ?? 0, cls: 'text-rose-500' },
          { label: '今日活跃用户', value: stats?.todayActiveUsers ?? 0, cls: 'text-cyan-500' },
          { label: '近 7 天总量', value: weekTotal, cls: 'text-violet-500' },
        ].map(s => (
          <Card key={s.label}>
            <CardContent className="p-2.5 flex items-center justify-between">
              <span className="text-xs text-muted-foreground">{s.label}</span>
              <span className={`text-lg font-bold tabular-nums ${s.cls}`}>{s.value}</span>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardContent className="p-2.5 flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[170px] relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-8 h-9"
              value={q}
              onChange={e => setQ(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { setPage(1); setKeyword(q.trim()) } }}
              placeholder="搜索操作人、路径、动作或错误"
              maxLength={100}
            />
          </div>
          <Select value={category || '__all__'} onValueChange={v => { setCategory(v === '__all__' ? '' : v as OperationLogCategory); setPage(1) }}>
            <SelectTrigger className="w-28 h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">全部类型</SelectItem>
              {(Object.keys(CATEGORY_META) as OperationLogCategory[]).map(c => (
                <SelectItem key={c} value={c}>{CATEGORY_META[c].label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={success || '__all__'} onValueChange={v => { setSuccess(v === '__all__' ? '' : v as 'true' | 'false'); setPage(1) }}>
            <SelectTrigger className="w-24 h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">全部结果</SelectItem>
              <SelectItem value="true">成功</SelectItem>
              <SelectItem value="false">失败</SelectItem>
            </SelectContent>
          </Select>
          <Select value={method || '__all__'} onValueChange={v => { setMethod(v === '__all__' ? '' : v as OperationLogMethod); setPage(1) }}>
            <SelectTrigger className="w-24 h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">全部方法</SelectItem>
              {(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as OperationLogMethod[]).map(m => (
                <SelectItem key={m} value={m}>{m}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={module || '__all__'} onValueChange={v => { setModule(v === '__all__' ? '' : v); setPage(1) }}>
            <SelectTrigger className="w-28 h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">全部模块</SelectItem>
              {Object.entries(MODULE_LABELS).map(([key, label]) => (
                <SelectItem key={key} value={key}>{label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input type="date" className="w-36 h-9" value={from} onChange={e => { setFrom(e.target.value); setPage(1) }} aria-label="开始日期" />
          <Input type="date" className="w-36 h-9" value={to} onChange={e => { setTo(e.target.value); setPage(1) }} aria-label="结束日期" />
          <Button size="sm" onClick={() => { setPage(1); setKeyword(q.trim()) }}>搜索</Button>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              <RotateCcw className="w-3.5 h-3.5 mr-1" />重置
            </Button>
          )}
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="py-10 text-center text-sm text-muted-foreground">加载中…</div>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground flex flex-col items-center gap-2">
            <Inbox className="w-8 h-8 opacity-50" />暂无符合条件的操作日志
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {items.map((item: OperationLogItem) => {
            const cat = CATEGORY_META[item.category] || CATEGORY_META.write
            const isExpanded = expandedId === item.id
            return (
              <Card key={item.id}>
                <CardContent className="p-3 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <Badge variant="outline" className={`text-[10px] shrink-0 ${cat.className}`}>
                        {item.category === 'security' && <ShieldAlert className="w-3 h-3 mr-1" />}
                        {cat.label}
                      </Badge>
                      <span className={`text-xs font-bold shrink-0 ${METHOD_CLASS[item.method] || ''}`}>{item.method}</span>
                      <span className="text-sm font-semibold truncate">{item.action}</span>
                      <Badge variant={item.success ? 'outline' : 'destructive'} className="text-[10px] shrink-0 gap-1">
                        {item.success
                          ? <CheckCircle2 className="w-3 h-3" />
                          : <XCircle className="w-3 h-3" />}
                        {item.success ? '成功' : `失败 ${item.statusCode}`}
                      </Badge>
                    </div>
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1 shrink-0">
                      <Clock className="w-3 h-3" />{formatTime(item.createdAt)}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                    <span>操作人：{item.username || '匿名'}{item.userRole ? ` (${ROLE_LABEL[item.userRole] || item.userRole})` : ''}</span>
                    <span className="break-all">模块：{MODULE_LABELS[item.module] || item.module}</span>
                    <span className="break-all">路径：{item.path}</span>
                    <span>IP：{item.ip || '-'}</span>
                    <span>耗时：{item.durationMs}ms</span>
                  </div>

                  {item.errorMessage && (
                    <p className="text-[11px] text-rose-500 break-all">原因：{item.errorMessage}</p>
                  )}

                  {item.requestSummary && (
                    <button
                      type="button"
                      className="text-[11px] text-primary hover:underline"
                      onClick={() => setExpandedId(isExpanded ? null : item.id)}
                    >
                      {isExpanded ? '收起请求摘要' : '查看请求摘要（已脱敏）'}
                    </button>
                  )}
                  {isExpanded && item.requestSummary && (
                    <pre className="text-[11px] bg-muted/60 rounded-md p-2 overflow-x-auto whitespace-pre-wrap break-all">
                      {JSON.stringify(item.requestSummary, null, 2)}
                    </pre>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
          <span>共 {total} 条 · 第 {page}/{totalPages} 页</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>
              <ChevronLeft className="w-3.5 h-3.5" />上一页
            </Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))}>
              下一页<ChevronRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
