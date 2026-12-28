import { useConfirm } from '@/components/common/ConfirmProvider'
import { useEffect, useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  CalendarClock, Plus, Pencil, Trash2, Users, Coins, Sparkles,
  Gift, Clock, CheckCircle2, XCircle, ListOrdered, Search, RefreshCw,
  ShieldCheck, PackageCheck, Eye, AlertCircle, Minus, Lock, Wallet,
} from 'lucide-react'
import { preorderService, type PreorderCampaign, type PreorderEntry, type PreorderTier } from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'
import { AvatarDisplay } from '@/components/common/AvatarDisplay'
import { toast } from 'sonner'

interface TierForm {
  label: string
  deadline: string
  capacity: string
  minLevel: string
  rewardPoints: string
  rewardCoins: string
  costPoints: string
  costCoins: string
  maxPerUser: string
  note: string
}

const emptyTier = (): TierForm => ({
  label: '', deadline: '', capacity: '0', minLevel: '1',
  rewardPoints: '0', rewardCoins: '0',
  costPoints: '0', costCoins: '0', maxPerUser: '0', note: '',
})

const emptyCampaignForm = {
  title: '', productName: '', gameType: '', description: '',
  imageUrl: '', releaseDate: '', status: 'active',
  type: 'normal' as 'normal' | 'special',
  maxTotalPerUser: '0', allowCancel: true,
  tiers: [emptyTier()] as TierForm[],
}

const STATUS_LABEL: Record<string, { text: string; className: string }> = {
  draft: { text: '草稿', className: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  active: { text: '进行中', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
  closed: { text: '已关闭', className: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' },
  cancelled: { text: '已取消', className: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300' },
}

const ENTRY_STATUS: Record<string, { text: string; className: string }> = {
  pending: { text: '待领取', className: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' },
  fulfilled: { text: '已领取', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
  rejected: { text: '已驳回', className: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300' },
  cancelled: { text: '已取消', className: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' },
}

const MAX_QUANTITY = 50
const QUICK_QUANTITIES = [1, 2, 3, 5, 10]

const REWARD_LABEL = (p?: number, c?: number) => {
  const parts: string[] = []
  if (p && p > 0) parts.push(`积分 +${p}`)
  if (c && c > 0) parts.push(`星币 +${c}`)
  return parts.length ? parts.join(' · ') : '无虚拟奖励'
}

const COST_LABEL = (p?: number, c?: number) => {
  const parts: string[] = []
  if (p && p > 0) parts.push(`积分 -${p}`)
  if (c && c > 0) parts.push(`星币 -${c}`)
  return parts.length ? parts.join(' · ') : '无消耗'
}

const isSpecialCampaign = (c?: PreorderCampaign | null) => (c?.type || 'normal') === 'special'
const isSpecialEntry = (e?: PreorderEntry | null) => {
  const c = campaignOf(e?.campaign as PreorderEntry['campaign'])
  return (c?.type || 'normal') === 'special'
}
const entryQuantity = (e?: PreorderEntry | null) => Math.max(1, Number(e?.quantity) || 1)
const totalRewardLabel = (p?: number, c?: number, qty = 1) =>
  REWARD_LABEL((p || 0) * qty, (c || 0) * qty)
const totalCostLabel = (p?: number, c?: number, qty = 1) =>
  COST_LABEL((p || 0) * qty, (c || 0) * qty)
const entryCostLabel = (e?: PreorderEntry | null) => {
  if (!e || !isSpecialEntry(e)) return ''
  const p = Number(e.paid?.points) || Number(e.costSnapshot?.points || 0) * entryQuantity(e)
  const c = Number(e.paid?.coins) || Number(e.costSnapshot?.coins || 0) * entryQuantity(e)
  return COST_LABEL(p, c)
}
const tierRestrictions = (c: PreorderCampaign, t?: PreorderTier | null): string[] => {
  if (!t || !isSpecialCampaign(c)) return []
  const out: string[] = []
  if ((t.minLevel || 1) > 1) out.push(`等级 ≥ LV${t.minLevel}`)
  if ((t.capacity || 0) > 0) out.push(`名额 ${t.capacity} 份`)
  if ((t.maxPerUser || 0) > 0) out.push(`每人限购 ${t.maxPerUser} 份`)
  if ((c.specialRules?.maxTotalPerUser || 0) > 0) out.push(`活动累计限购 ${c.specialRules?.maxTotalPerUser} 份`)
  if (c.specialRules?.allowCancel === false) out.push('不可取消')
  return out
}

const tierOpen = (t?: PreorderTier | null) => !!t && new Date(t.deadline).getTime() > Date.now()
const myEntryOfTier = (c: PreorderCampaign, tierIndex: number) =>
  (c.myEntries || []).find(e => e.tierIndex === tierIndex && e.status !== 'cancelled') || null
const openTierIndices = (c: PreorderCampaign) =>
  (c.tiers || []).map((t, i) => ({ t, i })).filter(({ t }) => tierOpen(t)).map(({ i }) => i)

function toLocalInput(iso?: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatDateTime(iso?: string | null) {
  if (!iso) return '-'
  return new Date(iso).toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function countdownText(iso?: string | null, nowTick = 0) {
  if (!iso) return ''
  const diff = new Date(iso).getTime() - Date.now()
  if (diff <= 0) return '已截止'
  const d = Math.floor(diff / 86400000)
  const h = Math.floor((diff % 86400000) / 3600000)
  const m = Math.floor((diff % 3600000) / 60000)
  if (d > 0) return `剩余 ${d}天 ${h}小时`
  if (h > 0) return `剩余 ${h}小时 ${m}分`
  return `剩余 ${m}分`
}

const userOf = (u: PreorderEntry['user']) =>
  typeof u === 'object' && u ? u : null
const campaignOf = (c: PreorderEntry['campaign']) =>
  typeof c === 'object' && c ? c : null

export function PreordersPage() {
  const confirm = useConfirm()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const isSuper = user?.role === 'superadmin'

  const [tab, setTab] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [detailId, setDetailId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<PreorderCampaign | null>(null)
  const [form, setForm] = useState({ ...emptyCampaignForm })
  const [nowTick, setNowTick] = useState(0)
  const [fulfillDrafts, setFulfillDrafts] = useState<Record<string, { points: string; coins: string }>>({})
  const [rejectDrafts, setRejectDrafts] = useState<Record<string, string>>({})
  const [qtyDialog, setQtyDialog] = useState<{ campaign: PreorderCampaign; mode: 'join' | 'edit'; entry?: PreorderEntry } | null>(null)
  const [qtyInput, setQtyInput] = useState('1')
  const [qtyTierIndex, setQtyTierIndex] = useState<number>(0)

  useEffect(() => {
    const timer = setInterval(() => setNowTick(t => t + 1), 60000)
    return () => clearInterval(timer)
  }, [])

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['preorders'] })
    queryClient.invalidateQueries({ queryKey: ['preorderDetail'] })
    queryClient.invalidateQueries({ queryKey: ['preorderPending'] })
    queryClient.invalidateQueries({ queryKey: ['preorderMyPending'] })
  }

  const { data: campaignsData, isLoading } = useQuery({
    queryKey: ['preorders', tab, keyword, typeFilter],
    queryFn: () => preorderService.getCampaigns({
      ...(tab === 'mine' ? { mine: 'true' } : {}),
      ...(keyword.trim() ? { keyword: keyword.trim() } : {}),
      ...(typeFilter ? { type: typeFilter } : {}),
    }),
  })
  const campaigns: PreorderCampaign[] = campaignsData?.data || []

  const { data: detailData } = useQuery({
    queryKey: ['preorderDetail', detailId],
    queryFn: () => preorderService.getCampaign(detailId!),
    enabled: !!detailId,
  })
  const detail = detailData?.data || null

  const { data: myPendingData } = useQuery({
    queryKey: ['preorderMyPending'],
    queryFn: () => preorderService.getMyPending(),
  })
  const myPending: PreorderEntry[] = myPendingData?.data || []

  const { data: pendingEntriesData } = useQuery({
    queryKey: ['preorderPending'],
    queryFn: () => preorderService.getPendingEntries(),
    enabled: isSuper,
  })
  const pendingEntries: PreorderEntry[] = pendingEntriesData?.data || []

  const activeCampaigns = useMemo(
    () => campaigns.filter(c => c.status === 'active' && c.activeTier),
    [campaigns],
  )

  const joinMutation = useMutation({
    mutationFn: ({ id, quantity, tierIndex }: { id: string; quantity: number; tierIndex: number }) =>
      preorderService.join(id, quantity, tierIndex),
    onSuccess: (res) => { toast.success(res.message); setQtyDialog(null); invalidate() },
    onError: (e: any) => toast.error(e?.response?.data?.message || '预定失败'),
  })
  const quantityMutation = useMutation({
    mutationFn: ({ id, quantity, entryId }: { id: string; quantity: number; entryId?: string }) =>
      preorderService.changeQuantity(id, quantity, entryId),
    onSuccess: (res) => { toast.success(res.message); setQtyDialog(null); setFulfillDrafts({}); invalidate() },
    onError: (e: any) => toast.error(e?.response?.data?.message || '修改份数失败'),
  })
  const leaveMutation = useMutation({
    mutationFn: ({ id, entryId }: { id: string; entryId?: string }) => preorderService.leave(id, entryId),
    onSuccess: (res) => { toast.success(res.message); invalidate() },
    onError: (e: any) => toast.error(e?.response?.data?.message || '取消失败'),
  })
  const saveMutation = useMutation({
    mutationFn: (payload: any) => editing
      ? preorderService.updateCampaign(editing._id, payload)
      : preorderService.createCampaign(payload),
    onSuccess: (res) => { toast.success(res.message); setFormOpen(false); setEditing(null); invalidate() },
    onError: (e: any) => toast.error(e?.response?.data?.message || '保存失败'),
  })
  const deleteMutation = useMutation({
    mutationFn: (id: string) => preorderService.deleteCampaign(id),
    onSuccess: (res) => { toast.success(res.message); invalidate() },
    onError: (e: any) => toast.error(e?.response?.data?.message || '删除失败'),
  })
  const fulfillMutation = useMutation({
    mutationFn: ({ entryId, payload }: { entryId: string; payload: { action: 'approve' | 'reject'; points?: number; coins?: number; reason?: string } }) =>
      preorderService.fulfill(entryId, payload),
    onSuccess: (res) => { toast.success(res.message); invalidate() },
    onError: (e: any) => toast.error(e?.response?.data?.message || '核销失败'),
  })

  const openQtyDialog = (campaign: PreorderCampaign, mode: 'join' | 'edit', tierIndex?: number, entry?: PreorderEntry) => {
    setQtyDialog({ campaign, mode, entry })
    if (mode === 'edit' && entry) {
      setQtyTierIndex(entry.tierIndex)
      setQtyInput(String(entryQuantity(entry)))
    } else {
      const open = openTierIndices(campaign)
      const preferred = tierIndex !== undefined && open.includes(tierIndex)
        ? tierIndex
        : (campaign.activeTier?.index !== undefined && open.includes(campaign.activeTier.index)
          ? campaign.activeTier.index
          : open[0] ?? 0)
      setQtyTierIndex(preferred)
      setQtyInput('1')
    }
  }

  const submitQty = () => {
    if (!qtyDialog) return
    const quantity = Number(qtyInput)
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      return toast.error(`预定份数必须为 1～${MAX_QUANTITY} 的整数`)
    }
    if (qtyDialog.mode === 'join') {
      joinMutation.mutate({ id: qtyDialog.campaign._id, quantity, tierIndex: qtyTierIndex })
    } else {
      quantityMutation.mutate({ id: qtyDialog.campaign._id, quantity, entryId: qtyDialog.entry?._id })
    }
  }

  const openCreate = () => {
    setEditing(null)
    setForm({ ...emptyCampaignForm, tiers: [emptyTier()] })
    setFormOpen(true)
  }

  const openEdit = (c: PreorderCampaign) => {
    setEditing(c)
    setForm({
      title: c.title,
      productName: c.productName,
      gameType: c.gameType || '',
      description: c.description || '',
      imageUrl: c.imageUrl || '',
      releaseDate: toLocalInput(c.releaseDate),
      status: c.status,
      type: c.type || 'normal',
      maxTotalPerUser: String(c.specialRules?.maxTotalPerUser ?? 0),
      allowCancel: c.specialRules?.allowCancel !== false,
      tiers: (c.tiers || []).map(t => ({
        label: t.label,
        deadline: toLocalInput(t.deadline),
        capacity: String(t.capacity ?? 0),
        minLevel: String(t.minLevel ?? 1),
        rewardPoints: String(t.rewardPoints ?? 0),
        rewardCoins: String(t.rewardCoins ?? 0),
        costPoints: String(t.costPoints ?? 0),
        costCoins: String(t.costCoins ?? 0),
        maxPerUser: String(t.maxPerUser ?? 0),
        note: t.note || '',
      })),
    })
    setFormOpen(true)
  }

  const hasJoinedEntries = !!editing && (editing.stats?.totalJoined || 0) > 0

  const updateTier = (index: number, patch: Partial<TierForm>) => {
    setForm(prev => ({
      ...prev,
      tiers: prev.tiers.map((t, i) => (i === index ? { ...t, ...patch } : t)),
    }))
  }

  const submitCampaign = () => {
    if (!form.title.trim()) return toast.error('请填写活动标题')
    if (!form.productName.trim()) return toast.error('请填写新品名称')
    if (form.tiers.length === 0) return toast.error('请至少配置一个档位')
    for (const [i, t] of form.tiers.entries()) {
      if (!t.label.trim()) return toast.error(`第 ${i + 1} 档缺少名称`)
      if (!t.deadline) return toast.error(`第 ${i + 1} 档缺少截止时间`)
      if (form.type === 'normal' && Number(t.rewardPoints || 0) + Number(t.rewardCoins || 0) <= 0) {
        return toast.error(`第 ${i + 1} 档普通预定必须设置积分或星币激励`)
      }
      if (form.type === 'special' && Number(t.costPoints || 0) + Number(t.costCoins || 0) <= 0) {
        return toast.error(`第 ${i + 1} 档特殊预定必须设置积分或星币消耗`)
      }
    }
    const tiers = form.tiers.map(t => ({
      label: t.label.trim(),
      deadline: new Date(t.deadline).toISOString(),
      capacity: Number(t.capacity || 0),
      minLevel: Number(t.minLevel || 1),
      rewardPoints: Number(t.rewardPoints || 0),
      rewardCoins: Number(t.rewardCoins || 0),
      costPoints: form.type === 'special' ? Number(t.costPoints || 0) : 0,
      costCoins: form.type === 'special' ? Number(t.costCoins || 0) : 0,
      maxPerUser: form.type === 'special' ? Number(t.maxPerUser || 0) : 0,
      note: t.note.trim(),
    }))
    saveMutation.mutate({
      title: form.title.trim(),
      productName: form.productName.trim(),
      gameType: form.gameType.trim(),
      description: form.description.trim(),
      imageUrl: form.imageUrl.trim(),
      releaseDate: form.releaseDate ? new Date(form.releaseDate).toISOString() : null,
      status: form.status,
      ...(editing && hasJoinedEntries ? {} : {
        type: form.type,
        specialRules: form.type === 'special'
          ? { maxTotalPerUser: Number(form.maxTotalPerUser || 0), allowCancel: form.allowCancel }
          : { maxTotalPerUser: 0, allowCancel: true },
        tiers,
      }),
    })
  }

  const renderStatusBadge = (status: string) => {
    const cfg = STATUS_LABEL[status] || STATUS_LABEL.active
    return <Badge className={cfg.className}>{cfg.text}</Badge>
  }

  const renderEntryBadge = (status: string) => {
    const cfg = ENTRY_STATUS[status] || ENTRY_STATUS.pending
    return <Badge className={cfg.className}>{cfg.text}</Badge>
  }

  return (
    <div className="space-y-3 max-w-6xl mx-auto pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <PackageCheck className="h-5 w-5 text-cyan-500" />新品预定接龙
          </h1>
          <p className="text-sm text-muted-foreground">
            普通预定有激励；特殊预定需消耗积分/星币并受额外限制，待超管核销领取
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => invalidate()} title="刷新">
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
          <Badge variant="secondary" className="gap-1 px-2.5 py-1">
            <Gift className="h-3.5 w-3.5 text-amber-500" />待领取 {myPending.length}
          </Badge>
          {isSuper && (
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4 mr-1" />发布预定
            </Button>
          )}
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <TabsList className={`grid w-full ${isSuper ? 'grid-cols-4' : 'grid-cols-3'}`}>
          <TabsTrigger value="all" className="gap-1.5"><CalendarClock className="w-4 h-4" />全部活动</TabsTrigger>
          <TabsTrigger value="mine" className="gap-1.5"><ListOrdered className="w-4 h-4" />我参与的</TabsTrigger>
          <TabsTrigger value="my-rewards" className="gap-1.5"><Gift className="w-4 h-4" />我的待领取{myPending.length > 0 ? ` (${myPending.length})` : ''}</TabsTrigger>
          {isSuper && (
            <TabsTrigger value="pending" className="gap-1.5"><ShieldCheck className="w-4 h-4" />待领取核销{pendingEntries.length > 0 ? ` (${pendingEntries.length})` : ''}</TabsTrigger>
          )}
        </TabsList>

        {(tab === 'all' || tab === 'mine') && (
          <TabsContent value={tab} className="mt-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  className="pl-9"
                  placeholder="搜索活动或新品名称"
                  value={keyword}
                  onChange={e => setKeyword(e.target.value)}
                />
              </div>
              <Select value={typeFilter || 'all'} onValueChange={v => setTypeFilter(v === 'all' ? '' : v)}>
                <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部类型</SelectItem>
                  <SelectItem value="normal">普通预定</SelectItem>
                  <SelectItem value="special">特殊预定</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {isLoading && <div className="py-10 text-center text-sm text-muted-foreground">加载中…</div>}
            {!isLoading && campaigns.length === 0 && (
              <Card>
                <CardContent className="py-12 text-center text-sm text-muted-foreground">
                  暂无{activeCampaigns.length === 0 && tab === 'all' ? '' : '符合条件的'}预定活动{isSuper ? '，点击右上角「发布预定」创建' : ''}
                </CardContent>
              </Card>
            )}

            <div className="grid gap-3 md:grid-cols-2">
              {campaigns.map(c => {
                const tier = c.activeTier
                const myEntries = c.myEntries || []
                const openIndices = c.status === 'active' ? openTierIndices(c) : []
                const total = tier?.capacity || 0
                const used = tier?.usedCount || 0
                const pct = total > 0 ? Math.min(100, (used / total) * 100) : 0
                return (
                  <Card key={c._id} className="overflow-hidden shadow-sm">
                    <div className="flex gap-3 p-3">
                      <div className="h-20 w-20 rounded-lg overflow-hidden shrink-0 border bg-gradient-to-br from-cyan-100 to-violet-100 dark:from-cyan-950 dark:to-violet-950 flex items-center justify-center">
                        {c.imageUrl ? (
                          <img src={c.imageUrl} alt={c.productName} className="h-full w-full object-cover" />
                        ) : (
                          <PackageCheck className="h-8 w-8 text-cyan-500" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <h2 className="font-bold text-sm leading-snug truncate" title={c.title}>{c.title}</h2>
                          <div className="flex items-center gap-1 shrink-0">
                            <Badge variant={isSpecialCampaign(c) ? 'default' : 'secondary'} className={isSpecialCampaign(c) ? 'bg-violet-600 text-white' : ''}>
                              {isSpecialCampaign(c) ? '特殊预定' : '普通预定'}
                            </Badge>
                            {renderStatusBadge(c.status)}
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground truncate">新品：{c.productName}{c.releaseDate ? ` · 发售 ${new Date(c.releaseDate).toLocaleDateString('zh-CN')}` : ''}</p>
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                            <Clock className="h-3 w-3" />{tier ? `${tier.label} · ${countdownText(tier.deadline, nowTick)}` : '全部档位已截止'}
                          </span>
                          <span className="flex items-center gap-1 text-muted-foreground">
                            <Users className="h-3 w-3" />{c.stats?.totalPeople || 0} 人 · {c.stats?.totalJoined || 0} 份预定
                          </span>
                        </div>
                      </div>
                    </div>

                    {tier && (
                      <div className="px-3 pb-2">
                        <div className="rounded-lg border border-cyan-200/60 dark:border-cyan-900/60 bg-cyan-50/40 dark:bg-cyan-950/20 p-2.5 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                            <span className="font-semibold text-cyan-700 dark:text-cyan-300">当前档位：{tier.label}</span>
                            <span className="text-[11px] text-muted-foreground">截止 {formatDateTime(tier.deadline)}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <Badge variant="outline" className="text-[10px]">等级 ≥ LV{tier.minLevel}</Badge>
                            <span className="text-muted-foreground">
                              {tier.capacity > 0 ? `名额 ${used}/${tier.capacity} 份（余 ${tier.remaining} 份）` : '名额不限'}
                            </span>
                            {isSpecialCampaign(c) && (
                              <>
                                <span className="flex items-center gap-1 text-rose-600 dark:text-rose-400"><Wallet className="h-3 w-3" />{COST_LABEL(tier.costPoints, tier.costCoins)} / 份</span>
                                {tierRestrictions(c, tier).filter(s => !s.startsWith('等级 ≥') && !s.startsWith('名额 ')).map(s => (
                                  <Badge key={s} variant="outline" className="text-[10px] border-violet-300 text-violet-700 dark:text-violet-300"><Lock className="h-2.5 w-2.5 mr-0.5" />{s}</Badge>
                                ))}
                              </>
                            )}
                            <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400"><Sparkles className="h-3 w-3" />{REWARD_LABEL(tier.rewardPoints, tier.rewardCoins)}{isSpecialCampaign(c) ? '（可选额外激励）' : ''} / 份</span>
                          </div>
                          {tier.capacity > 0 && (
                            <div className="h-1.5 rounded-full bg-background overflow-hidden border">
                              <div className="h-full bg-gradient-to-r from-cyan-400 to-violet-500 transition-all" style={{ width: `${pct}%` }} />
                            </div>
                          )}
                          {tier.note && <p className="text-[11px] text-muted-foreground">{tier.note}</p>}
                          {openIndices.length > 1 && (
                            <p className="text-[11px] text-cyan-700 dark:text-cyan-300">
                              共 {openIndices.length} 个未截止档位可分别预定，点「预定接龙」选择档位
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    {myEntries.length > 0 && (
                      <div className="px-3 pb-2 space-y-1 text-[11px] bg-muted/30 py-1.5">
                        {myEntries.map(e => (
                          <div key={e._id} className="flex flex-wrap items-center justify-between gap-1">
                            <span className="flex items-center gap-1.5">
                              我的接龙 <b className="font-mono">#{e.serialNo}</b>
                              <Badge variant="secondary" className="text-[10px] px-1.5 py-0">×{entryQuantity(e)} 份</Badge>
                              <span className="text-muted-foreground">{e.rewardSnapshot?.tierLabel}</span>
                              {renderEntryBadge(e.status)}
                            </span>
                            <span className="flex items-center gap-1.5">
                              <span className="text-amber-600 dark:text-amber-400">
                                {e.status === 'fulfilled'
                                  ? `已发 ${REWARD_LABEL(e.granted?.points, e.granted?.coins)}`
                                  : totalRewardLabel(e.rewardSnapshot?.points, e.rewardSnapshot?.coins, entryQuantity(e))}
                              </span>
                              {isSpecialCampaign(c) && entryCostLabel(e) && (
                                <span className="text-rose-600 dark:text-rose-400">已扣 {entryCostLabel(e)}</span>
                              )}
                              {e.status === 'pending' && c.specialRules?.allowCancel !== false && (
                                <>
                                  <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" onClick={() => openQtyDialog(c, 'edit', e.tierIndex, e)}>
                                    改份数
                                  </Button>
                                  <Button
                                    variant="ghost" size="sm" className="h-6 px-1.5 text-[11px] text-destructive"
                                    onClick={async () => { if (await confirm(`确定取消「${e.rewardSnapshot?.tierLabel || '该档位'}」的预定？所占名额将释放${isSpecialCampaign(c) ? '，已扣消耗将退还' : ''}`)) leaveMutation.mutate({ id: c._id, entryId: e._id }) }}
                                  >取消</Button>
                                </>
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <CardContent className="pt-1 pb-3 flex flex-wrap items-center justify-between gap-2">
                      <Button variant="outline" size="sm" onClick={() => setDetailId(c._id)}>
                        <Eye className="h-3.5 w-3.5 mr-1" />详情与接龙名单
                      </Button>
                      <div className="flex items-center gap-1.5">
                        {isSuper && (
                          <>
                            <Button variant="ghost" size="sm" onClick={() => openEdit(c)}><Pencil className="h-3.5 w-3.5" /></Button>
                            <Button
                              variant="ghost" size="sm"
                              onClick={async () => { if (await confirm('确定删除该活动及其接龙记录？')) deleteMutation.mutate(c._id) }}
                              title="删除"
                            ><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
                          </>
                        )}
                        {openIndices.some(i => !myEntryOfTier(c, i) && (c.tiers[i].capacity === 0 || (c.tiers[i].remaining ?? 0) > 0)) && (
                          <Button size="sm" disabled={joinMutation.isPending} onClick={() => openQtyDialog(c, 'join')}>
                            {myEntries.length > 0 ? '预定其他档位' : '预定接龙'}
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          </TabsContent>
        )}

        <TabsContent value="my-rewards" className="mt-3 space-y-2">
          {myPending.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">暂无待领取的预定激励</CardContent></Card>
          ) : myPending.map(entry => {
            const c = campaignOf(entry.campaign)
            return (
              <Card key={entry._id}>
                <CardContent className="p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm flex items-center gap-2">
                      <Gift className="h-4 w-4 text-amber-500" />{c?.productName || '预定活动'}
                      {renderEntryBadge(entry.status)}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      接龙 #{entry.serialNo} · ×{entryQuantity(entry)} 份 · {entry.rewardSnapshot?.tierLabel || '预定档位'} · 提交于 {formatDateTime(entry.createdAt)}
                      {isSpecialEntry(entry) && <span className="text-rose-600 dark:text-rose-400"> · 已扣 {entryCostLabel(entry)}</span>}
                    </p>
                  </div>
                  <Badge variant="outline" className="text-amber-600 dark:text-amber-400">
                    {totalRewardLabel(entry.rewardSnapshot?.points, entry.rewardSnapshot?.coins, entryQuantity(entry))}
                  </Badge>
                </CardContent>
              </Card>
            )
          })}
        </TabsContent>

        {isSuper && (
          <TabsContent value="pending" className="mt-3 space-y-2">
            <CardDescription className="text-xs">
              核销后积分 / 星币将直接入账并发送通知；驳回会释放名额并退还特殊预定已扣消耗。
            </CardDescription>
            {pendingEntries.length === 0 ? (
              <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">当前没有待核销的预定激励</CardContent></Card>
            ) : pendingEntries.map(entry => {
              const u = userOf(entry.user)
              const c = campaignOf(entry.campaign)
              const qty = entryQuantity(entry)
              const draft = fulfillDrafts[entry._id] || {
                points: String((entry.rewardSnapshot?.points ?? 0) * qty),
                coins: String((entry.rewardSnapshot?.coins ?? 0) * qty),
              }
              return (
                <Card key={entry._id}>
                  <CardContent className="p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <AvatarDisplay
                          src={u?.avatar} alt={u?.username || '用户'} shape="circle"
                          className="h-9 w-9 bg-primary/10 text-primary text-xs font-bold"
                        >
                          {(u?.username || 'U').slice(0, 1).toUpperCase()}
                        </AvatarDisplay>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold truncate">{u?.username || '未知用户'} <span className="text-xs font-mono text-muted-foreground">#{entry.serialNo}</span> <Badge variant="secondary" className="text-[10px] px-1.5 py-0">×{qty} 份</Badge>
                            {c?.type === 'special' && <Badge className="ml-1 text-[10px] px-1.5 py-0 bg-violet-600 text-white">特殊</Badge>}
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate">
                            {c?.productName || '预定活动'} · {entry.rewardSnapshot?.tierLabel} · 单份 {REWARD_LABEL(entry.rewardSnapshot?.points, entry.rewardSnapshot?.coins)}
                            {c?.type === 'special' ? ` · 已扣 ${entryCostLabel(entry)}` : ''} · {formatDateTime(entry.createdAt)}
                          </div>
                        </div>
                      </div>
                      {renderEntryBadge(entry.status)}
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px]">实发积分</Label>
                        <Input
                          type="number" min={0} className="h-8 w-24"
                          value={draft.points}
                          onChange={e => setFulfillDrafts(p => ({ ...p, [entry._id]: { ...draft, points: e.target.value } }))}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px]">实发星币</Label>
                        <Input
                          type="number" min={0} className="h-8 w-24"
                          value={draft.coins}
                          onChange={e => setFulfillDrafts(p => ({ ...p, [entry._id]: { ...draft, coins: e.target.value } }))}
                        />
                      </div>
                      <Button
                        size="sm" disabled={fulfillMutation.isPending}
                        onClick={() => fulfillMutation.mutate({
                          entryId: entry._id,
                          payload: { action: 'approve', points: Number(draft.points || 0), coins: Number(draft.coins || 0) },
                        })}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1" />批准发放
                      </Button>
                      <Input
                        className="h-8 w-40"
                        placeholder="驳回原因（可选）"
                        value={rejectDrafts[entry._id] || ''}
                        onChange={e => setRejectDrafts(p => ({ ...p, [entry._id]: e.target.value }))}
                      />
                      <Button
                        variant="destructive" size="sm" disabled={fulfillMutation.isPending}
                        onClick={async () => {
                          if (!await confirm('确定驳回该条预定激励？名额将释放')) return
                          fulfillMutation.mutate({
                            entryId: entry._id,
                            payload: { action: 'reject', reason: rejectDrafts[entry._id] || '' },
                          })
                        }}
                      >
                        <XCircle className="h-3.5 w-3.5 mr-1" />驳回
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </TabsContent>
        )}
      </Tabs>

      {/* 活动详情与接龙名单 */}
      <Dialog open={!!detailId} onOpenChange={open => { if (!open) setDetailId(null) }}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PackageCheck className="h-5 w-5 text-cyan-500" />{detail?.title || '活动详情'}
            </DialogTitle>
            <DialogDescription>{detail?.productName}</DialogDescription>
          </DialogHeader>
          {detail && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge variant={isSpecialCampaign(detail) ? 'default' : 'secondary'} className={isSpecialCampaign(detail) ? 'bg-violet-600 text-white' : ''}>
                  {isSpecialCampaign(detail) ? '特殊预定' : '普通预定'}
                </Badge>
                {renderStatusBadge(detail.status)}
                <Badge variant="outline"><Users className="h-3 w-3 mr-1" />{detail.stats?.totalPeople || 0} 人 · {detail.stats?.totalJoined || 0} 份预定</Badge>
                {detail.activeTier && (
                  <Badge variant="secondary"><Clock className="h-3 w-3 mr-1" />当前 {detail.activeTier.label} · {countdownText(detail.activeTier.deadline, nowTick)}</Badge>
                )}
                {detail.description && <p className="w-full text-sm text-muted-foreground">{detail.description}</p>}
              </div>

              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold flex items-center gap-1.5"><CalendarClock className="h-4 w-4 text-cyan-500" />档位阶梯</h3>
                <div className="space-y-1.5">
                  {detail.tiers.map((t, i) => {
                    const mine = myEntryOfTier(detail, i)
                    const open = detail.status === 'active' && tierOpen(t)
                    const canJoinTier = open && !mine && (t.capacity === 0 || (t.remaining ?? 0) > 0)
                    return (
                      <div key={i} className={`rounded-lg border p-2.5 text-xs ${
                        detail.activeTier?.index === i
                          ? 'border-cyan-400 bg-cyan-50/60 dark:bg-cyan-950/30'
                          : 'border-border bg-muted/20'
                      }`}>
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-semibold">
                            {t.label}
                            {detail.activeTier?.index === i && <Badge className="ml-1 text-[10px] px-1.5 py-0">当前</Badge>}
                            {!open && <Badge variant="outline" className="ml-1 text-[10px] px-1.5 py-0">已截止</Badge>}
                          </span>
                          <span className="text-muted-foreground">截止 {formatDateTime(t.deadline)} · {countdownText(t.deadline, nowTick)}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px]">
                          <Badge variant="outline" className="text-[10px]">等级 ≥ LV{t.minLevel}</Badge>
                          <span className="text-muted-foreground">{t.capacity > 0 ? `名额 ${t.usedCount || 0}/${t.capacity} 份（余 ${t.remaining} 份）` : '名额不限'}</span>
                          {isSpecialCampaign(detail) && (
                            <>
                              <span className="text-rose-600 dark:text-rose-400">{COST_LABEL(t.costPoints, t.costCoins)} / 份</span>
                              {tierRestrictions(detail, t).filter(s => !s.startsWith('等级 ≥') && !s.startsWith('名额 ')).map(s => (
                                <Badge key={s} variant="outline" className="text-[10px] border-violet-300 text-violet-700 dark:text-violet-300"><Lock className="h-2.5 w-2.5 mr-0.5" />{s}</Badge>
                              ))}
                            </>
                          )}
                          <span className="text-amber-600 dark:text-amber-400">{REWARD_LABEL(t.rewardPoints, t.rewardCoins)}{isSpecialCampaign(detail) ? '（可选激励）' : ''} / 份</span>
                          {canJoinTier && (
                            <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => openQtyDialog(detail, 'join', i)}>
                              预定本档
                            </Button>
                          )}
                        </div>
                        {mine && (
                          <div className="flex flex-wrap items-center justify-between gap-1 mt-1.5 pt-1.5 border-t text-[11px]">
                            <span className="flex items-center gap-1.5">
                              我的 <b className="font-mono">#{mine.serialNo}</b>
                              <Badge variant="secondary" className="text-[10px] px-1.5 py-0">×{entryQuantity(mine)} 份</Badge>
                              {renderEntryBadge(mine.status)}
                              <span className="text-amber-600 dark:text-amber-400">
                                {mine.status === 'fulfilled'
                                  ? `已发 ${REWARD_LABEL(mine.granted?.points, mine.granted?.coins)}`
                                  : totalRewardLabel(mine.rewardSnapshot?.points, mine.rewardSnapshot?.coins, entryQuantity(mine))}
                              </span>
                              {isSpecialCampaign(detail) && entryCostLabel(mine) && (
                                <span className="text-rose-600 dark:text-rose-400">已扣 {entryCostLabel(mine)}</span>
                              )}
                            </span>
                            {mine.status === 'pending' && detail.specialRules?.allowCancel !== false && (
                              <span className="flex items-center gap-1">
                                <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" onClick={() => openQtyDialog(detail, 'edit', i, mine)}>改份数</Button>
                                <Button
                                  variant="ghost" size="sm" className="h-6 px-1.5 text-[11px] text-destructive"
                                  onClick={async () => { if (await confirm(`确定取消「${t.label}」的预定？所占名额将释放${isSpecialCampaign(detail) ? '，已扣消耗将退还' : ''}`)) leaveMutation.mutate({ id: detail._id, entryId: mine._id }) }}
                                >取消</Button>
                              </span>
                            )}
                          </div>
                        )}
                        {t.note && <p className="text-[11px] text-muted-foreground mt-1">{t.note}</p>}
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold flex items-center gap-1.5"><ListOrdered className="h-4 w-4 text-violet-500" />接龙名单（{detail.entries?.length || 0}）</h3>
                {(!detail.entries || detail.entries.length === 0) ? (
                  <p className="text-xs text-muted-foreground py-4 text-center">还没有人预定，抢先接龙吧</p>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {detail.tiers.map((t, i) => {
                      const group = (detail.entries || []).filter(e => e.tierIndex === i)
                      if (group.length === 0) return null
                      const sum = group.reduce((s, e) => s + entryQuantity(e), 0)
                      return (
                        <div key={i} className="space-y-1">
                          <div className="text-[11px] font-semibold text-muted-foreground flex items-center justify-between">
                            <span>{t.label}</span>
                            <span>{group.length} 人 · {sum} 份</span>
                          </div>
                          {group.map(e => {
                            const u = userOf(e.user)
                            return (
                              <div key={e._id} className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-mono font-bold text-cyan-600 dark:text-cyan-400 w-8 shrink-0">#{e.serialNo}</span>
                                  <AvatarDisplay src={u?.avatar} alt={u?.username || '用户'} shape="circle" className="h-6 w-6 bg-primary/10 text-[10px] font-bold">
                                    {(u?.username || 'U').slice(0, 1).toUpperCase()}
                                  </AvatarDisplay>
                                  <span className="truncate font-medium">{u?.username || '未知用户'}</span>
                                  <Badge variant="secondary" className="text-[10px] px-1.5 py-0">×{entryQuantity(e)} 份</Badge>
                                </div>
                                {renderEntryBadge(e.status)}
                              </div>
                            )
                          })}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            {detail && detail.status === 'active' && detail.tiers.some((t, i) => tierOpen(t) && !myEntryOfTier(detail, i) && (t.capacity === 0 || (t.remaining ?? 0) > 0)) && (
              <Button onClick={() => { setDetailId(null); openQtyDialog(detail, 'join') }}>选择档位预定</Button>
            )}
            <Button variant="secondary" onClick={() => setDetailId(null)}>关闭</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 超管发布 / 编辑活动 */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? '编辑预定接龙' : '发布新品预定接龙'}</DialogTitle>
            <DialogDescription>区分普通预定（有激励）与特殊预定（消耗积分/星币并受额外限制），按截止时间配置档位</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>活动标题 *</Label>
                <Input value={form.title} onChange={e => setForm(p => ({ ...p, title: e.target.value }))} placeholder="如：BP21 限定礼盒预定" />
              </div>
              <div className="space-y-1">
                <Label>新品名称 *</Label>
                <Input value={form.productName} onChange={e => setForm(p => ({ ...p, productName: e.target.value }))} placeholder="如：BP21 补充包礼盒" />
              </div>
              <div className="space-y-1">
                <Label>品类</Label>
                <Select value={form.gameType || 'none'} onValueChange={v => setForm(p => ({ ...p, gameType: v === 'none' ? '' : v }))}>
                  <SelectTrigger><SelectValue placeholder="选择品类" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">不限</SelectItem>
                    <SelectItem value="rune">符文战场</SelectItem>
                    <SelectItem value="shadowverse-evolve">影之诗</SelectItem>
                    <SelectItem value="other">其他</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>发售日期</Label>
                <Input type="date" value={form.releaseDate} onChange={e => setForm(p => ({ ...p, releaseDate: e.target.value }))} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>预定类型 *</Label>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button" size="sm" disabled={hasJoinedEntries}
                    variant={form.type === 'normal' ? 'default' : 'outline'}
                    onClick={() => setForm(p => ({ ...p, type: 'normal' }))}
                  ><Sparkles className="h-3.5 w-3.5 mr-1" />普通预定（有激励，无消耗）</Button>
                  <Button
                    type="button" size="sm" disabled={hasJoinedEntries}
                    variant={form.type === 'special' ? 'default' : 'outline'}
                    onClick={() => setForm(p => ({ ...p, type: 'special' }))}
                  ><Wallet className="h-3.5 w-3.5 mr-1" />特殊预定（消耗积分 / 星币 + 限制）</Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {form.type === 'normal'
                    ? '普通预定：每档须设置积分或星币激励，接龙不扣费。'
                    : '特殊预定：每档须设置积分或星币消耗，并至少配置一项额外限制（等级门槛 / 名额上限 / 每人限购 / 禁止取消）；消耗在接龙时扣除，取消或驳回时原路退还。'}
                </p>
              </div>
              {form.type === 'special' && (
                <div className="space-y-2 rounded-lg border border-violet-200 dark:border-violet-900/60 bg-violet-50/40 dark:bg-violet-950/20 p-2.5 sm:col-span-2">
                  <Label className="text-xs font-semibold flex items-center gap-1"><Lock className="h-3.5 w-3.5" />特殊预定额外限制</Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label className="text-[11px]">每人本活动累计限购份数（0 不限）</Label>
                      <Input disabled={hasJoinedEntries} type="number" min={0} value={form.maxTotalPerUser}
                        onChange={e => setForm(p => ({ ...p, maxTotalPerUser: e.target.value }))} />
                    </div>
                    <div className="flex items-end">
                      <label className="flex items-center gap-2 text-xs cursor-pointer pb-2">
                        <input type="checkbox" disabled={hasJoinedEntries} checked={!form.allowCancel}
                          onChange={e => setForm(p => ({ ...p, allowCancel: !e.target.checked }))} />
                        不允许取消 / 修改份数（已扣消耗不退）
                      </label>
                    </div>
                  </div>
                </div>
              )}
              <div className="space-y-1 sm:col-span-2">
                <Label>新品图片 URL</Label>
                <Input value={form.imageUrl} onChange={e => setForm(p => ({ ...p, imageUrl: e.target.value }))} placeholder="可选" />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>活动说明</Label>
                <Textarea rows={2} value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))} placeholder="预定规则、取货说明等" />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-semibold">截止时间档位（按截止越早越靠前）</Label>
                <Button
                  variant="outline" size="sm" disabled={hasJoinedEntries}
                  onClick={() => setForm(p => ({ ...p, tiers: [...p.tiers, emptyTier()] }))}
                >
                  <Plus className="h-3.5 w-3.5 mr-1" />新增档位
                </Button>
              </div>
              {hasJoinedEntries && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
                  <AlertCircle className="h-3.5 w-3.5" />已有用户接龙，档位条件与激励已锁定，仅可修改活动标题/说明/状态等。
                </p>
              )}
              {form.tiers.map((t, i) => (
                <div key={i} className="rounded-lg border p-2.5 space-y-2 bg-muted/20">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">档位 {i + 1}</span>
                    <Button
                      variant="ghost" size="sm" disabled={hasJoinedEntries || form.tiers.length <= 1}
                      onClick={() => setForm(p => ({ ...p, tiers: p.tiers.filter((_, idx) => idx !== i) }))}
                    ><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label className="text-[11px]">档位名称 *</Label>
                      <Input disabled={hasJoinedEntries} value={t.label} onChange={e => updateTier(i, { label: e.target.value })} placeholder="如：早鸟档" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">截止时间 *</Label>
                      <Input disabled={hasJoinedEntries} type="datetime-local" value={t.deadline} onChange={e => updateTier(i, { deadline: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">名额上限（0 不限）</Label>
                      <Input disabled={hasJoinedEntries} type="number" min={0} value={t.capacity} onChange={e => updateTier(i, { capacity: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">等级门槛</Label>
                      <Input disabled={hasJoinedEntries} type="number" min={1} value={t.minLevel} onChange={e => updateTier(i, { minLevel: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">{form.type === 'special' ? '额外奖励积分（可选）' : '奖励积分 *'}</Label>
                      <Input disabled={hasJoinedEntries} type="number" min={0} value={t.rewardPoints} onChange={e => updateTier(i, { rewardPoints: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">{form.type === 'special' ? '额外奖励星币（可选）' : '奖励星币 *'}</Label>
                      <Input disabled={hasJoinedEntries} type="number" min={0} value={t.rewardCoins} onChange={e => updateTier(i, { rewardCoins: e.target.value })} />
                    </div>
                    {form.type === 'special' && (
                      <>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-rose-600 dark:text-rose-400">每份消耗积分 *</Label>
                          <Input disabled={hasJoinedEntries} type="number" min={0} value={t.costPoints} onChange={e => updateTier(i, { costPoints: e.target.value })} />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-rose-600 dark:text-rose-400">每份消耗星币 *</Label>
                          <Input disabled={hasJoinedEntries} type="number" min={0} value={t.costCoins} onChange={e => updateTier(i, { costCoins: e.target.value })} />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px]">每人本档限购份数（0 不限）</Label>
                          <Input disabled={hasJoinedEntries} type="number" min={0} value={t.maxPerUser} onChange={e => updateTier(i, { maxPerUser: e.target.value })} />
                        </div>
                      </>
                    )}
                    <div className="space-y-1 sm:col-span-3">
                      <Label className="text-[11px]">档位说明</Label>
                      <Input disabled={hasJoinedEntries} value={t.note} onChange={e => updateTier(i, { note: e.target.value })} placeholder="可选，如：优先配货 / 限定赠品" />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {editing && (
              <div className="space-y-1">
                <Label>活动状态</Label>
                <Select value={form.status} onValueChange={v => setForm(p => ({ ...p, status: v }))}>
                  <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">进行中</SelectItem>
                    <SelectItem value="draft">草稿</SelectItem>
                    <SelectItem value="closed">已关闭</SelectItem>
                    <SelectItem value="cancelled">已取消</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>取消</Button>
            <Button disabled={saveMutation.isPending} onClick={submitCampaign}>
              {editing ? '保存修改' : '发布活动'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 选择 / 修改预定份数 */}
      <Dialog open={!!qtyDialog} onOpenChange={open => { if (!open) setQtyDialog(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{qtyDialog?.mode === 'edit' ? '修改预定份数' : '选择预定份数'}</DialogTitle>
            <DialogDescription>{qtyDialog?.campaign.productName}</DialogDescription>
          </DialogHeader>
          {qtyDialog && (() => {
            const c = qtyDialog.campaign
            const isEdit = qtyDialog.mode === 'edit'
            const tier = isEdit ? c.tiers[qtyDialog.entry?.tierIndex ?? 0] : c.tiers[qtyTierIndex]
            const quantity = Number(qtyInput) || 0
            return (
              <div className="space-y-3">
                {!isEdit && (
                  <div className="space-y-1.5">
                    <Label className="text-xs">选择预定档位</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {c.tiers.map((t, i) => {
                        const open = tierOpen(t)
                        const mine = myEntryOfTier(c, i)
                        const full = t.capacity > 0 && (t.remaining ?? 0) <= 0
                        const selectable = open && !mine && !full
                        return (
                          <Button
                            key={i} size="sm"
                            variant={qtyTierIndex === i ? 'default' : 'outline'}
                            disabled={!selectable}
                            onClick={() => setQtyTierIndex(i)}
                            className="text-xs"
                          >
                            {t.label}{!open ? ' · 已截止' : mine ? ' · 已参与' : full ? ' · 已满' : ''}
                          </Button>
                        )
                      })}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      可分别参与多个未截止档位，各档名额与激励独立核算、独立核销
                    </p>
                  </div>
                )}
                <div className="rounded-lg border bg-muted/30 p-3 text-xs space-y-1">
                  <div>档位：<b>{tier?.label || '-'}</b>{isEdit ? '（保持原档位与接龙序号）' : ''} · {isSpecialCampaign(c) ? '特殊预定' : '普通预定'}</div>
                  <div className="text-muted-foreground">单份激励：{REWARD_LABEL(tier?.rewardPoints, tier?.rewardCoins)}</div>
                  {isSpecialCampaign(c) && (
                    <>
                      <div className="text-rose-600 dark:text-rose-400">单份消耗：{COST_LABEL(tier?.costPoints, tier?.costCoins)}</div>
                      {tierRestrictions(c, tier).length > 0 && (
                        <div className="text-muted-foreground">限制：{tierRestrictions(c, tier).join(' · ')}</div>
                      )}
                      {c.specialRules?.allowCancel === false && (
                        <div className="text-amber-600 dark:text-amber-400 flex items-center gap-1"><Lock className="h-3 w-3" />不可取消或修改份数，已扣消耗不退</div>
                      )}
                    </>
                  )}
                  <div className="text-muted-foreground">
                    当前剩余：{(tier?.capacity ?? 0) > 0 ? `${tier?.remaining ?? 0} 份` : '名额不限'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline" size="sm"
                    onClick={() => setQtyInput(String(Math.max(1, (Number(qtyInput) || 1) - 1)))}
                  ><Minus className="h-3.5 w-3.5" /></Button>
                  <Input
                    type="number" min={1} max={MAX_QUANTITY}
                    className="h-9 w-24 text-center font-mono"
                    value={qtyInput}
                    onChange={e => setQtyInput(e.target.value)}
                  />
                  <Button
                    variant="outline" size="sm"
                    onClick={() => setQtyInput(String(Math.min(MAX_QUANTITY, (Number(qtyInput) || 0) + 1)))}
                  ><Plus className="h-3.5 w-3.5" /></Button>
                  <span className="text-xs text-muted-foreground">份（1～{MAX_QUANTITY}）</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_QUANTITIES.map(n => (
                    <Button
                      key={n} size="sm"
                      variant={quantity === n ? 'default' : 'outline'}
                      onClick={() => setQtyInput(String(n))}
                    >{n} 份</Button>
                  ))}
                </div>
                {tier && quantity > 0 && (
                  <div className="rounded-lg border border-amber-200/70 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 p-2.5 text-xs space-y-1">
                    <div>预计待领取激励：<b className="text-amber-600 dark:text-amber-400">{totalRewardLabel(tier.rewardPoints, tier.rewardCoins, quantity)}</b></div>
                    {isSpecialCampaign(c) && (
                      <div className="text-rose-600 dark:text-rose-400">
                        {isEdit ? '调整后总消耗' : '确认时扣除'}：<b>{totalCostLabel(tier.costPoints, tier.costCoins, quantity)}</b>
                        {c.specialRules?.allowCancel !== false && '（取消或驳回时原路退还）'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })()}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setQtyDialog(null)}>取消</Button>
            <Button disabled={joinMutation.isPending || quantityMutation.isPending} onClick={submitQty}>
              {qtyDialog?.mode === 'edit' ? '保存份数' : '确认预定'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
