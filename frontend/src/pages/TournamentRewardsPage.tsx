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
  Trophy, Plus, Pencil, Trash2, Users, Coins, Gift, Clock,
  Search, Send, CheckCircle2, AlertCircle, ClipboardList, UserPlus,
  X, Wand2, ListChecks, ShieldCheck, Download, Sparkles, Lock, Unlock, TrendingUp,
} from 'lucide-react'
import {
  tournamentService,
  type OfficialAccount,
  type Tournament,
  type TournamentCandidate,
  type TournamentGrantItem,
  type TournamentMilestoneStatus,
  type TournamentMilestoneTier,
  type TournamentRegistration,
  type TournamentRewardRecord,
} from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'
import { AvatarDisplay } from '@/components/common/AvatarDisplay'
import { gameOptionsWithLegacy, isSupportedOfficialGame, normalizeOfficialGame } from '@/lib/officialGames'
import { toast } from 'sonner'

interface Template {
  label: string
  rank: string
  slots: number // 覆盖名次人数；0 表示兜底（其余全部）
  points: string
  coins: string
  exp: string
  otherReward: string
}

interface GrantRow {
  userId: string
  username: string
  level: number
  tierLabel: string
  rank: string
  points: string
  coins: string
  exp: string
  otherReward: string
  note: string
  officialAccounts?: OfficialAccount[]
  officialId?: string
  officialNickname?: string
  source?: 'registration' | 'manual'
}

const DEFAULT_TEMPLATES: Template[] = [
  { label: '冠军', rank: '1', slots: 1, points: '200', coins: '20', exp: '50', otherReward: '' },
  { label: '亚军', rank: '2', slots: 1, points: '120', coins: '12', exp: '30', otherReward: '' },
  { label: '四强', rank: '', slots: 2, points: '80', coins: '8', exp: '20', otherReward: '' },
  { label: '参与奖', rank: '', slots: 0, points: '20', coins: '2', exp: '5', otherReward: '' },
]

interface MilestoneFormTier {
  minParticipants: string
  label: string
  description: string
  points: string
  coins: string
  exp: string
  otherReward: string
}

const emptyMilestoneTier = (): MilestoneFormTier => ({
  minParticipants: '', label: '', description: '', points: '0', coins: '0', exp: '0', otherReward: '',
})

const RECOMMENDED_MILESTONES: MilestoneFormTier[] = [
  { minParticipants: '8', label: '人气达标', description: '报名满 8 人解锁', points: '10', coins: '1', exp: '2', otherReward: '' },
  { minParticipants: '16', label: '进阶人气', description: '报名满 16 人解锁', points: '20', coins: '2', exp: '5', otherReward: '' },
  { minParticipants: '32', label: '巅峰赛事', description: '报名满 32 人解锁', points: '40', coins: '5', exp: '10', otherReward: '' },
]

const emptyForm = {
  title: '', game: '', description: '', eventDate: '',
  registrationDeadline: '', capacity: '0', minLevel: '1', status: 'active' as 'active' | 'closed',
  milestoneTiers: [] as MilestoneFormTier[],
}

interface TournamentFormPayload {
  title: string
  game: string
  description: string
  eventDate: string | null
  registrationDeadline: string | null
  capacity: number
  minLevel: number
  milestoneTiers: TournamentMilestoneTier[]
  status: 'active' | 'closed'
}

function toLocalInput(iso?: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function formatDateTime(iso?: string | null) {
  if (!iso) return '-'
  return new Date(iso).toLocaleString('zh-CN', {
    hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  })
}

function rewardParts(r: { points?: number; coins?: number; exp?: number; otherReward?: string }) {
  const parts: string[] = []
  if (Number(r.points) > 0) parts.push(`积分 +${r.points}`)
  if (Number(r.coins) > 0) parts.push(`星币 +${r.coins}`)
  if (Number(r.exp) > 0) parts.push(`经验 +${r.exp}`)
  if (r.otherReward) parts.push(r.otherReward)
  return parts
}

function milestoneBonusText(bonus?: TournamentMilestoneStatus['bonus']): string {
  if (!bonus) return ''
  return rewardParts(bonus).join('、')
}

function tierRewardText(t: { points?: number; coins?: number; exp?: number; otherReward?: string }): string {
  return rewardParts(t).join('、') || '无数值奖励'
}

function makeBatchId() {
  return `t-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function rowFromCandidate(c: TournamentCandidate, tpl?: Template, source: GrantRow['source'] = 'manual'): GrantRow {
  return {
    userId: c._id,
    username: c.username,
    level: c.level || 1,
    tierLabel: tpl?.label || '',
    rank: tpl?.rank || '',
    points: tpl?.points || '0',
    coins: tpl?.coins || '0',
    exp: tpl?.exp || '0',
    otherReward: tpl?.otherReward || '',
    note: '',
    officialAccounts: c.officialAccounts || [],
    officialId: c.officialId || '',
    officialNickname: c.officialNickname || '',
    source,
  }
}

function toGrantItem(row: GrantRow): TournamentGrantItem {
  return {
    userId: row.userId,
    tierLabel: row.tierLabel,
    rank: row.rank ? Number(row.rank) : null,
    points: Number(row.points) || 0,
    coins: Number(row.coins) || 0,
    exp: Number(row.exp) || 0,
    otherReward: row.otherReward,
    note: row.note,
  }
}

function rowHasReward(row: GrantRow) {
  return (Number(row.points) || 0) > 0 || (Number(row.coins) || 0) > 0 ||
    (Number(row.exp) || 0) > 0 || Boolean(row.otherReward?.trim())
}

function userOf(u: TournamentRewardRecord['user'] | TournamentRegistration['user']): TournamentCandidate | null {
  return typeof u === 'object' && u ? u : null
}

function accountText(a?: OfficialAccount | null): string {
  const parts: string[] = []
  if (a?.officialId?.trim()) parts.push(`ID ${a.officialId.trim()}`)
  if (a?.officialNickname?.trim()) parts.push(`昵称 ${a.officialNickname.trim()}`)
  return parts.join(' · ')
}

function officialLabel(
  u?: Pick<TournamentCandidate, 'officialId' | 'officialNickname' | 'officialAccounts'> | null,
  game?: string,
): string {
  const accounts = Array.isArray(u?.officialAccounts) ? u.officialAccounts : []
  if (accounts.length) {
    const g = normalizeOfficialGame(game)
    const picked = (g && accounts.find(a => normalizeOfficialGame(a.game) === g)) ||
      accounts.find(a => !normalizeOfficialGame(a.game)) ||
      (accounts.length === 1 ? accounts[0] : null)
    if (picked) {
      const text = accountText(picked)
      return text ? `${picked.game ? `${picked.game} ` : ''}官方 ${text}` : ''
    }
    const all = accounts.map(a => {
      const text = accountText(a)
      return text ? `${a.game ? `${a.game}：` : ''}${text}` : ''
    }).filter(Boolean)
    return all.length ? `官方 ${all.join(' / ')}` : ''
  }
  const text = accountText({ game: '', officialId: u?.officialId || '', officialNickname: u?.officialNickname || '' })
  return text ? `官方 ${text}` : ''
}

function tournamentOf(t: TournamentRewardRecord['tournament']): Tournament | null {
  return typeof t === 'object' && t ? t : null
}

export function TournamentRewardsPage() {
  const confirm = useConfirm()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const isSuper = user?.role === 'superadmin'

  const [tab, setTab] = useState('list')
  const [highlightIds, setHighlightIds] = useState<Set<string>>(new Set())
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Tournament | null>(null)
  const [form, setForm] = useState({ ...emptyForm })
  const [rosterDialog, setRosterDialog] = useState<Tournament | null>(null)
  const [importDialog, setImportDialog] = useState<Tournament | null>(null)
  const [importText, setImportText] = useState('')
  const [importResult, setImportResult] = useState<{
    added: string[]
    reactivated: string[]
    skipped: string[]
    unmatched: string[]
    totalActive: number
  } | null>(null)
  const [grantDialog, setGrantDialog] = useState<Tournament | null>(null)
  const [grantMode, setGrantMode] = useState<'pick' | 'paste'>('pick')
  const [candidateSearch, setCandidateSearch] = useState('')
  const [rows, setRows] = useState<GrantRow[]>([])
  const [pasteText, setPasteText] = useState('')
  const [pasteMissing, setPasteMissing] = useState<string[]>([])
  const [templates, setTemplates] = useState<Template[]>(DEFAULT_TEMPLATES)
  const [historyTournament, setHistoryTournament] = useState('all')
  const [batchId, setBatchId] = useState(makeBatchId)

  // 按名次顺序定位模板：冠军 1 人 → 亚军 1 人 → 四强 2 人 → 其余参与奖
  const templateForIndex = (index: number): Template | undefined => {
    let cursor = 0
    for (const t of templates) {
      const slots = Number(t.slots) || 0
      if (slots === 0) return t
      if (index < cursor + slots) return t
      cursor += slots
    }
    return templates[templates.length - 1]
  }

  const slotHint = (index: number): string => {
    let start = 1
    for (let k = 0; k < index; k++) {
      start += Number(templates[k]?.slots) || 0
    }
    const slots = Number(templates[index]?.slots) || 0
    if (slots === 0) return '其余名次'
    const end = start + slots - 1
    return `${start === end ? `第 ${start} 名` : `第 ${start}-${end} 名`} · ${slots} 人`
  }

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['tournament-my-rewards'] })
    queryClient.invalidateQueries({ queryKey: ['tournament-list'] })
    queryClient.invalidateQueries({ queryKey: ['tournament-rewards'] })
    queryClient.invalidateQueries({ queryKey: ['tournament-registrations'] })
  }

  const { data: myData, isLoading: myLoading } = useQuery({
    queryKey: ['tournament-my-rewards'],
    queryFn: () => tournamentService.getMyRewards(),
  })

  const { data: tournamentsData, isLoading: listLoading } = useQuery({
    queryKey: ['tournament-list'],
    queryFn: () => tournamentService.getTournaments(),
  })

  const { data: historyData, isLoading: historyLoading } = useQuery({
    queryKey: ['tournament-rewards', historyTournament],
    queryFn: () => tournamentService.getRewards(historyTournament),
    enabled: isSuper && tab === 'history',
  })

  const { data: rosterData, isLoading: rosterLoading } = useQuery({
    queryKey: ['tournament-registrations', rosterDialog?._id],
    queryFn: () => tournamentService.getRegistrations(rosterDialog!._id),
    enabled: isSuper && Boolean(rosterDialog),
  })

  const { data: candidatesData, isLoading: candidatesLoading } = useQuery({
    queryKey: ['tournament-candidates', candidateSearch, grantDialog?.game || ''],
    queryFn: () => tournamentService.getCandidates(candidateSearch, grantDialog?.game || ''),
    enabled: isSuper && Boolean(grantDialog) && grantMode === 'pick',
  })

  useEffect(() => {
    if (myData && myData.stats.unreadCount > 0) {
      setHighlightIds(new Set(myData.data.filter(r => !myData.lastViewAt || r.grantedAt > myData.lastViewAt).map(r => r._id)))
      tournamentService.markRead().then(() => {
        queryClient.invalidateQueries({ queryKey: ['tournament-my-rewards'] })
      }).catch(() => {})
    }
  }, [myData, queryClient])

  const registerMutation = useMutation({
    mutationFn: (id: string) => tournamentService.register(id),
    onSuccess: (res) => { toast.success(res.message); invalidate() },
    onError: (e: any) => toast.error(e?.response?.data?.message || '报名失败'),
  })

  const unregisterMutation = useMutation({
    mutationFn: (id: string) => tournamentService.unregister(id),
    onSuccess: (res) => { toast.success(res.message); invalidate() },
    onError: (e: any) => toast.error(e?.response?.data?.message || '取消报名失败'),
  })

  const saveMutation = useMutation({
    mutationFn: ({ id, data }: { id?: string; data: TournamentFormPayload }) =>
      id ? tournamentService.updateTournament(id, data) : tournamentService.createTournament(data),
    onSuccess: (res) => {
      toast.success(res.message)
      setFormOpen(false)
      invalidate()
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || '保存赛事失败'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => tournamentService.deleteTournament(id),
    onSuccess: (res) => { toast.success(res.message); invalidate() },
    onError: (e: any) => toast.error(e?.response?.data?.message || '删除赛事失败'),
  })

  const grantMutation = useMutation({
    mutationFn: ({ id, items }: { id: string; items: TournamentGrantItem[] }) =>
      tournamentService.grantRewards(id, batchId, items),
    onSuccess: (res) => {
      toast.success(res.message)
      setGrantDialog(null)
      setRows([])
      setPasteText('')
      setPasteMissing([])
      invalidate()
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || '发放失败'),
  })

  const resolveMutation = useMutation({
    mutationFn: (names: string[]) => tournamentService.resolveUsers(names, grantDialog?.game || ''),
    onSuccess: (res) => {
      const { matches, missing } = res.data
      setPasteMissing(missing)
      const parsed = matches.map(({ query, user: u }) => {
        const cells = query.split(/[,，\t|]/).map(s => s.trim())
        const tpl = templates.find(t => t.label === cells[1])
        return {
          ...rowFromCandidate(u, tpl, 'manual'),
          points: cells[2] !== undefined && cells[2] !== '' ? cells[2] : (tpl?.points || '0'),
          coins: cells[3] !== undefined && cells[3] !== '' ? cells[3] : (tpl?.coins || '0'),
          exp: cells[4] !== undefined && cells[4] !== '' ? cells[4] : (tpl?.exp || '0'),
          otherReward: cells[5] !== undefined && cells[5] !== '' ? cells[5] : (tpl?.otherReward || ''),
        }
      })
      if (parsed.length) {
        setRows(prev => [...prev.filter(r => !parsed.some(p => p.userId === r.userId)), ...parsed])
        setGrantMode('pick')
        toast.success(`已解析 ${parsed.length} 位玩家${missing.length ? `，${missing.length} 个未匹配` : ''}`)
      } else {
        toast.error('未匹配到任何玩家，请检查用户名或 UID')
      }
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || '解析名单失败'),
  })

  const tournaments = tournamentsData?.data || []
  const myRewards = myData?.data || []
  const myStats = myData?.stats || { totalCount: 0, totalPoints: 0, totalCoins: 0, totalExp: 0, unreadCount: 0 }
  const candidates = candidatesData?.data || []
  const roster = rosterData?.data || []

  const openCreate = () => {
    setEditing(null)
    setForm({ ...emptyForm })
    setFormOpen(true)
  }

  const openEdit = (t: Tournament) => {
    setEditing(t)
    setForm({
      title: t.title, game: t.game || '', description: t.description || '',
      eventDate: toLocalInput(t.eventDate),
      registrationDeadline: toLocalInput(t.registrationDeadline),
      capacity: String(t.capacity ?? 0), minLevel: String(t.minLevel ?? 1),
      status: t.status,
      milestoneTiers: (t.milestoneTiers || []).map(m => ({
        minParticipants: String(m.minParticipants),
        label: m.label,
        description: m.description || '',
        points: String(m.points ?? 0),
        coins: String(m.coins ?? 0),
        exp: String(m.exp ?? 0),
        otherReward: m.otherReward || '',
      })),
    })
    setFormOpen(true)
  }

  const submitForm = () => {
    if (!form.title.trim()) return toast.error('请填写赛事名称')
    const capacity = Number(form.capacity || 0)
    const minLevel = Number(form.minLevel || 1)
    if (!Number.isInteger(capacity) || capacity < 0) return toast.error('报名名额上限需为非负整数')
    if (!Number.isInteger(minLevel) || minLevel < 1 || minLevel > 100) return toast.error('报名最低等级需为 1～100')
    if (form.milestoneTiers.length > 8) return toast.error('人数达标分级激励最多 8 档')
    const milestoneTiers: TournamentMilestoneTier[] = []
    for (let i = 0; i < form.milestoneTiers.length; i++) {
      const m = form.milestoneTiers[i]
      const minParticipants = Number(m.minParticipants)
      if (!Number.isInteger(minParticipants) || minParticipants < 1 || minParticipants > 10000) {
        return toast.error(`第 ${i + 1} 档达标人数需为 1～10000 的整数`)
      }
      if (!m.label.trim() || m.label.trim().length > 40) return toast.error(`第 ${i + 1} 档名称必填且不超过 40 字`)
      const nums = [['积分', Number(m.points || 0)], ['星币', Number(m.coins || 0)], ['经验', Number(m.exp || 0)]] as const
      for (const [name, val] of nums) {
        if (!Number.isInteger(val) || val < 0 || val > 100000) return toast.error(`第 ${i + 1} 档${name}需为 0～100000 的整数`)
      }
      if (Number(m.points || 0) === 0 && Number(m.coins || 0) === 0 && Number(m.exp || 0) === 0 && !m.otherReward.trim()) {
        return toast.error(`第 ${i + 1} 档未填写任何解锁奖励`)
      }
      milestoneTiers.push({
        minParticipants,
        label: m.label.trim(),
        description: m.description.trim(),
        points: Number(m.points || 0),
        coins: Number(m.coins || 0),
        exp: Number(m.exp || 0),
        otherReward: m.otherReward.trim(),
      })
    }
    const thresholds = milestoneTiers.map(m => m.minParticipants)
    if (new Set(thresholds).size !== thresholds.length) return toast.error('人数达标门槛不能重复')
    milestoneTiers.sort((a, b) => a.minParticipants - b.minParticipants)
    if (capacity > 0) {
      const unreachable = milestoneTiers.find(m => m.minParticipants > capacity)
      if (unreachable) return toast.error(`「${unreachable.label}」门槛 ${unreachable.minParticipants} 人超过名额上限 ${capacity} 人，无法解锁`)
    }
    saveMutation.mutate({
      id: editing?._id,
      data: {
        title: form.title.trim(),
        game: form.game.trim(),
        description: form.description.trim(),
        eventDate: form.eventDate ? new Date(form.eventDate).toISOString() : null,
        registrationDeadline: form.registrationDeadline ? new Date(form.registrationDeadline).toISOString() : null,
        capacity,
        minLevel,
        milestoneTiers,
        status: form.status,
      },
    })
  }

  const importRegMutation = useMutation({
    mutationFn: ({ id, names }: { id: string; names: string[] }) => tournamentService.importRegistrations(id, names),
    onSuccess: (res) => {
      setImportResult(res.data)
      // 未匹配的条目留在输入框，便于修正后重试
      setImportText(res.data.unmatched.join('\n'))
      toast.success(res.message)
      invalidate()
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || '导入参赛名单失败'),
  })

  const openImport = (t: Tournament) => {
    setImportDialog(t)
    setImportText('')
    setImportResult(null)
  }

  const submitImport = () => {
    if (!importDialog) return
    const lines = importText.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    if (!lines.length) return toast.error('请先粘贴参赛名单')
    if (lines.length > 200) return toast.error('单次最多导入 200 行')
    const names = [...new Set(lines.map(l => l.split(/[,，\t|]/)[0]?.trim()).filter(Boolean))]
    if (!names.length) return toast.error('名单格式不正确')
    importRegMutation.mutate({ id: importDialog._id, names })
  }

  const openGrant = (t: Tournament) => {
    setGrantDialog(t)
    setGrantMode('pick')
    setRows([])
    setPasteText('')
    setPasteMissing([])
    setCandidateSearch('')
    setBatchId(makeBatchId())
  }

  const importRegistrations = async (tournamentId: string) => {
    try {
      const res = await tournamentService.getRegistrations(tournamentId)
      const regs = res.data || []
      if (!regs.length) return toast.error('该赛事暂无报名玩家')
      setRows(prev => {
        const existing = new Set(prev.map(r => r.userId))
        const added: GrantRow[] = []
        let offset = prev.length
        for (const reg of regs) {
          const c = userOf(reg.user)
          if (!c || existing.has(c._id)) continue
          const tpl = templateForIndex(offset)
          added.push(rowFromCandidate(c, tpl, 'registration'))
          offset++
        }
        return [...prev, ...added]
      })
      toast.success(`已导入报名名单，可按名次模板调整奖励`)
    } catch (e: any) {
      toast.error(e?.response?.data?.message || '导入报名名单失败')
    }
  }

  const addCandidate = (c: TournamentCandidate) => {
    if (rows.some(r => r.userId === c._id)) return toast.info('该玩家已在名单中')
    setRows(prev => [...prev, rowFromCandidate(c, templateForIndex(prev.length), 'manual')])
  }

  const updateRow = (userId: string, patch: Partial<GrantRow>) => {
    setRows(prev => prev.map(r => r.userId === userId ? { ...r, ...patch } : r))
  }

  const applyTemplate = (row: GrantRow, label: string) => {
    const tpl = templates.find(t => t.label === label)
    if (!tpl) return
    updateRow(row.userId, {
      tierLabel: tpl.label, rank: tpl.rank,
      points: tpl.points, coins: tpl.coins, exp: tpl.exp, otherReward: tpl.otherReward,
    })
  }

  const applyTemplatesByOrder = () => {
    setRows(prev => prev.map((r, idx) => {
      const tpl = templateForIndex(idx)
      if (!tpl) return r
      return {
        ...r, tierLabel: tpl.label, rank: tpl.rank,
        points: tpl.points, coins: tpl.coins, exp: tpl.exp, otherReward: tpl.otherReward,
      }
    }))
    toast.success('已按名单顺序套用模板')
  }

  const parsePaste = () => {
    const lines = pasteText.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
    if (!lines.length) return toast.error('请先粘贴名单')
    if (lines.length > 200) return toast.error('单次最多解析 200 行')
    const names = [...new Set(lines.map(l => l.split(/[,，\t|]/)[0]?.trim()).filter(Boolean))]
    if (!names.length) return toast.error('名单格式不正确')
    resolveMutation.mutate(names)
  }

  const submitGrant = () => {
    if (!grantDialog) return
    if (!rows.length) return toast.error('请先导入报名名单或手动添加获奖玩家')
    const empty = rows.find(r => !rowHasReward(r))
    if (empty) return toast.error(`「${empty.username}」未填写任何奖励内容`)
    for (const r of rows) {
      for (const [key, val] of [['积分', r.points], ['星币', r.coins], ['经验', r.exp]] as const) {
        const n = Number(val)
        if (!Number.isInteger(n) || n < 0 || n > 100000) return toast.error(`${r.username} 的${key}需为 0～100000 的整数`)
      }
    }
    grantMutation.mutate({ id: grantDialog._id, items: rows.map(toGrantItem) })
  }

  const historyRows = historyData?.data || []
  const historyTournamentMap = useMemo(
    () => new Map(tournaments.map(t => [t._id, t.title])),
    [tournaments]
  )
  const historyGameMap = useMemo(
    () => new Map(tournaments.map(t => [t._id, t.game || ''])),
    [tournaments]
  )

  return (
    <div className="container mx-auto p-4 md:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Trophy className="h-6 w-6 text-amber-500" />赛事清单
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            浏览并报名赛事；赛后超管以报名名单为主、手动补充发放赛事激励
          </p>
        </div>
        {isSuper && <Button onClick={openCreate}><Plus className="h-4 w-4 mr-1" />新建赛事</Button>}
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="list">赛事清单</TabsTrigger>
          <TabsTrigger value="my">我的赛事激励</TabsTrigger>
          {isSuper && <TabsTrigger value="history">发放记录</TabsTrigger>}
        </TabsList>

        {/* 赛事清单（默认） */}
        <TabsContent value="list" className="mt-4 space-y-3">
          {listLoading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">加载中...</p>
          ) : tournaments.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">
              暂无赛事{isSuper ? '，点击右上角「新建赛事」创建' : ''}
            </CardContent></Card>
          ) : tournaments.map(t => {
            const reg = t.registration
            const mine = t.myRegistration?.status === 'active' ? t.myRegistration : null
            const used = reg?.usedCount || 0
            const cap = reg?.capacity || 0
            const pct = cap > 0 ? Math.min(100, (used / cap) * 100) : 0
            const levelOk = (user?.level || 1) >= (reg?.minLevel || 1)
            return (
              <Card key={t._id}>
                <CardContent className="p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Trophy className="h-4 w-4 text-amber-500 shrink-0" />
                        <span className="text-base font-semibold">{t.title}</span>
                        {t.game && <Badge variant="outline" className="text-[10px]">{t.game}</Badge>}
                        <Badge variant={t.status === 'active' ? (reg?.open ? 'default' : 'secondary') : 'secondary'} className="text-[10px]">
                          {t.status !== 'active' ? '已结束' : reg?.open ? '报名中' : (reg?.reason || '报名已截止')}
                        </Badge>
                        {mine && <Badge className="text-[10px] bg-emerald-600 text-white"><CheckCircle2 className="h-3 w-3 mr-0.5" />已报名</Badge>}
                      </div>
                      {t.description && <p className="text-xs text-muted-foreground whitespace-pre-wrap">{t.description}</p>}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1"><Clock className="h-3 w-3" />赛事时间：{formatDateTime(t.eventDate)}</span>
                        <span className="flex items-center gap-1"><Clock className="h-3 w-3" />报名截止：{formatDateTime(reg?.deadline)}</span>
                        <span className="flex items-center gap-1"><ShieldCheck className="h-3 w-3" />等级 ≥ LV{reg?.minLevel || 1}</span>
                        <span className="flex items-center gap-1"><Users className="h-3 w-3" />已报名 {used}{cap > 0 ? ` / ${cap} 人（余 ${reg?.remaining}）` : ' 人（不限）'}</span>
                        {t.stats && t.stats.count > 0 && <span className="text-amber-600 dark:text-amber-400">已发奖 {t.stats.count} 人次</span>}
                      </div>
                      {cap > 0 && <div className="h-1.5 w-full max-w-sm rounded-full bg-muted overflow-hidden">
                        <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${pct}%` }} />
                      </div>}
                      {t.milestones && t.milestones.tiers.length > 0 && (() => {
                        const ms = t.milestones
                        const next = ms.nextTier
                        const prevThreshold = next
                          ? Math.max(0, ...ms.tiers.filter(x => x.unlocked).map(x => x.minParticipants))
                          : 0
                        const span = next ? Math.max(1, next.minParticipants - prevThreshold) : 1
                        const milestonePct = next ? Math.min(100, Math.max(0, ((used - prevThreshold) / span) * 100)) : 100
                        return (
                          <div className="rounded-lg border border-amber-400/30 bg-amber-50/50 dark:bg-amber-950/20 p-2.5 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-semibold flex items-center gap-1">
                                <Sparkles className="h-3.5 w-3.5 text-amber-500" />人数达标分级激励
                              </span>
                              <span className="text-muted-foreground">
                                已解锁 {ms.unlockedCount}/{ms.tiers.length} 档
                                {ms.unlockedCount > 0 && <span className="text-emerald-600 dark:text-emerald-400 ml-2">当前叠加：{milestoneBonusText(ms.bonus)}</span>}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {ms.tiers.map(tier => (
                                <Badge key={tier.label} variant={tier.unlocked ? 'default' : 'outline'}
                                  className={`text-[10px] font-normal ${tier.unlocked ? 'bg-emerald-600 text-white' : 'text-muted-foreground'}`}>
                                  {tier.unlocked ? <Unlock className="h-2.5 w-2.5 mr-0.5" /> : <Lock className="h-2.5 w-2.5 mr-0.5" />}
                                  {tier.minParticipants}人 · {tier.label}（{tierRewardText(tier)}）
                                </Badge>
                              ))}
                            </div>
                            {next && <div className="space-y-1">
                              <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                                <TrendingUp className="h-3 w-3" />再报名 {next.remaining} 人解锁「{next.label}」：{tierRewardText(next)}
                              </div>
                              <div className="h-1.5 w-full max-w-sm rounded-full bg-muted overflow-hidden">
                                <div className="h-full bg-amber-500 rounded-full transition-all" style={{ width: `${milestonePct}%` }} />
                              </div>
                            </div>}
                          </div>
                        )
                      })()}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {mine ? (
                        reg?.open && (
                          <Button variant="outline" size="sm" disabled={unregisterMutation.isPending}
                            onClick={async () => { if (await confirm(`确定取消「${t.title}」的报名？名额将释放`)) unregisterMutation.mutate(t._id) }}>
                            取消报名
                          </Button>
                        )
                      ) : reg?.open ? (
                        <Button size="sm" disabled={registerMutation.isPending || !levelOk}
                          title={!levelOk ? `需等级 ≥ LV${reg.minLevel}` : undefined}
                          onClick={() => registerMutation.mutate(t._id)}>
                          报名赛事
                        </Button>
                      ) : (
                        <Button size="sm" variant="secondary" disabled>{reg?.reason || '报名未开放'}</Button>
                      )}
                      {!levelOk && reg?.open && <span className="text-[11px] text-destructive">需 LV{reg?.minLevel}</span>}
                      {isSuper && <>
                        <Button variant="outline" size="sm" onClick={() => setRosterDialog(t)}>
                          <ListChecks className="h-3.5 w-3.5 mr-1" />报名名单（{used}）
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => openGrant(t)}>
                          <Send className="h-3.5 w-3.5 mr-1" />发放激励
                        </Button>
                        <Button variant="ghost" size="icon" title="编辑赛事" onClick={() => openEdit(t)}><Pencil className="h-4 w-4" /></Button>
                        <Button variant="ghost" size="icon" title="删除赛事" onClick={async () => {
                          if (await confirm(`确定删除赛事「${t.title}」？已有报名或发放记录的赛事不可删除`)) deleteMutation.mutate(t._id)
                        }}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                      </>}
                    </div>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </TabsContent>

        {/* 玩家视角：我的赛事激励 */}
        <TabsContent value="my" className="space-y-4 mt-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card><CardContent className="p-4">
              <div className="text-xs text-muted-foreground">获得次数</div>
              <div className="text-2xl font-bold mt-1 flex items-center gap-1"><Gift className="h-5 w-5 text-primary" />{myStats.totalCount}</div>
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <div className="text-xs text-muted-foreground">累计积分</div>
              <div className="text-2xl font-bold mt-1 text-amber-600 dark:text-amber-400">+{myStats.totalPoints}</div>
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <div className="text-xs text-muted-foreground">累计星币</div>
              <div className="text-2xl font-bold mt-1 text-cyan-600 dark:text-cyan-400">+{myStats.totalCoins}</div>
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <div className="text-xs text-muted-foreground">累计经验</div>
              <div className="text-2xl font-bold mt-1 text-violet-600 dark:text-violet-400">+{myStats.totalExp}</div>
            </CardContent></Card>
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                我的获奖记录
                {myStats.unreadCount > 0 && <Badge variant="destructive">{myStats.unreadCount} 条新激励</Badge>}
              </CardTitle>
              <CardDescription>积分、星币、经验已即时到账；其他奖励为超管登记的额外激励</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {myLoading ? (
                <p className="text-sm text-muted-foreground py-6 text-center">加载中...</p>
              ) : myRewards.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  <Trophy className="h-8 w-8 mx-auto mb-2 opacity-40" />
                  暂未获得赛事激励，报名参赛后由超管统一发放
                </div>
              ) : myRewards.map(r => {
                const t = tournamentOf(r.tournament)
                const parts = rewardParts(r)
                const isNew = highlightIds.has(r._id)
                return (
                  <div key={r._id} className={`rounded-lg border p-3 text-sm ${isNew ? 'border-amber-400 bg-amber-50/60 dark:bg-amber-950/20' : 'bg-muted/20'}`}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {isNew && <Badge className="text-[10px] px-1.5 py-0">NEW</Badge>}
                          <span className="font-semibold">{t?.title || '赛事'}</span>
                          {t?.game && <Badge variant="outline" className="text-[10px] px-1.5 py-0">{t.game}</Badge>}
                          {r.tierLabel && <Badge variant="secondary" className="text-[10px] px-1.5 py-0">{r.tierLabel}{r.rank ? ` · 第 ${r.rank} 名` : ''}</Badge>}
                          {r.milestoneLabels && r.milestoneLabels.length > 0 && (
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 text-amber-600 dark:text-amber-400 border-amber-400/40">
                              <Sparkles className="h-2.5 w-2.5 mr-0.5" />人数达标：{r.milestoneLabels.join('、')}
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {parts.map((p, i) => <Badge key={i} variant="outline" className="text-amber-600 dark:text-amber-400 text-[11px]">{p}</Badge>)}
                          {r.milestoneBonus && milestoneBonusText(r.milestoneBonus) && (
                            <Badge variant="outline" className="text-[10px] text-emerald-600 dark:text-emerald-400 border-emerald-400/40">
                              含达标加成 {milestoneBonusText(r.milestoneBonus)}
                            </Badge>
                          )}
                        </div>
                        {r.note && <p className="text-xs text-muted-foreground">备注：{r.note}</p>}
                      </div>
                      <span className="text-xs text-muted-foreground flex items-center gap-1 shrink-0">
                        <Clock className="h-3 w-3" />{formatDateTime(r.grantedAt)}
                      </span>
                    </div>
                  </div>
                )
              })}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 超管：发放记录 */}
        {isSuper && <TabsContent value="history" className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Label className="text-xs shrink-0">筛选赛事</Label>
            <Select value={historyTournament} onValueChange={setHistoryTournament}>
              <SelectTrigger className="w-64"><SelectValue placeholder="全部赛事" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部赛事</SelectItem>
                {tournaments.map(t => <SelectItem key={t._id} value={t._id}>{t.title}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Card>
            <CardContent className="p-0">
              {historyLoading ? (
                <p className="text-sm text-muted-foreground py-8 text-center">加载中...</p>
              ) : historyRows.length === 0 ? (
                <p className="text-sm text-muted-foreground py-8 text-center">暂无发放记录</p>
              ) : <div className="divide-y">
                {historyRows.map(r => {
                  const u = userOf(r.user)
                  const official = officialLabel(u, tournamentOf(r.tournament)?.game || historyGameMap.get(String(r.tournament)))
                  return (
                    <div key={r._id} className="p-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                      <div className="flex items-center gap-2 min-w-0">
                        <AvatarDisplay src={u?.avatar} alt={u?.username || '用户'} shape="circle" className="h-7 w-7 bg-primary/10 text-xs font-bold">
                          {(u?.username || 'U').slice(0, 1).toUpperCase()}
                        </AvatarDisplay>
                        <div className="min-w-0">
                          <div className="font-medium truncate">{u?.username || '未知用户'}</div>
                          {official && <div className="text-[11px] text-cyan-600 dark:text-cyan-400 truncate">{official}</div>}
                          <div className="text-[11px] text-muted-foreground truncate">
                            {r.tournament ? (tournamentOf(r.tournament)?.title || historyTournamentMap.get(String(r.tournament)) || '赛事') : '赛事'}
                            {r.tierLabel ? ` · ${r.tierLabel}` : ''} · 批次 {r.batchId}
                          </div>
                          {r.milestoneLabels && r.milestoneLabels.length > 0 && (
                            <div className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
                              <Sparkles className="h-3 w-3" />人数达标解锁：{r.milestoneLabels.join('、')}
                              {r.milestoneBonus && milestoneBonusText(r.milestoneBonus) && `（加成 ${milestoneBonusText(r.milestoneBonus)}）`}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {rewardParts(r).map((p, i) => <Badge key={i} variant="outline" className="text-[11px] text-amber-600 dark:text-amber-400">{p}</Badge>)}
                        {r.note && <span className="text-[11px] text-muted-foreground">备注：{r.note}</span>}
                        <span className="text-[11px] text-muted-foreground ml-2">{formatDateTime(r.grantedAt)}</span>
                      </div>
                    </div>
                  )
                })}
              </div>}
            </CardContent>
          </Card>
        </TabsContent>}
      </Tabs>

      {/* 新建 / 编辑赛事弹窗 */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? '编辑赛事' : '新建赛事'}</DialogTitle>
            <DialogDescription>配置赛事信息与报名条件，玩家可据此报名</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>赛事名称 *</Label>
              <Input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="如：2026 冬季杯" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>赛事项目</Label>
                <Select value={form.game || undefined} onValueChange={v => setForm(f => ({ ...f, game: v }))}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="选择游戏 IP" /></SelectTrigger>
                  <SelectContent>
                    {gameOptionsWithLegacy(form.game).map(g => (
                      <SelectItem key={g} value={g}>{isSupportedOfficialGame(g) ? g : `${g}（旧）`}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>赛事时间</Label>
                <Input type="datetime-local" value={form.eventDate} onChange={e => setForm(f => ({ ...f, eventDate: e.target.value }))} />
              </div>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
              <div className="text-xs font-semibold">报名条件</div>
              <div className="space-y-1">
                <Label className="text-xs">报名截止时间（留空跟随赛事时间）</Label>
                <Input type="datetime-local" value={form.registrationDeadline} onChange={e => setForm(f => ({ ...f, registrationDeadline: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">名额上限（0 = 不限）</Label>
                  <Input type="number" min="0" value={form.capacity} onChange={e => setForm(f => ({ ...f, capacity: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">最低等级</Label>
                  <Input type="number" min="1" max="100" value={form.minLevel} onChange={e => setForm(f => ({ ...f, minLevel: e.target.value }))} />
                </div>
              </div>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold flex items-center gap-1">
                    <Sparkles className="h-3.5 w-3.5 text-amber-500" />人数达标解锁分级激励（选填）
                  </div>
                  <p className="text-[11px] text-muted-foreground">报名人数达标即解锁对应档位，发奖时自动累进叠加到每位获奖者</p>
                </div>
                <div className="flex gap-1.5">
                  <Button type="button" variant="outline" size="sm" className="h-7 text-xs"
                    onClick={() => setForm(f => ({ ...f, milestoneTiers: RECOMMENDED_MILESTONES.map(m => ({ ...m })) }))}>
                    推荐档位
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="h-7 text-xs"
                    disabled={form.milestoneTiers.length >= 8}
                    onClick={() => setForm(f => ({ ...f, milestoneTiers: [...f.milestoneTiers, emptyMilestoneTier()] }))}>
                    <Plus className="h-3 w-3 mr-0.5" />添加档位
                  </Button>
                </div>
              </div>
              {form.milestoneTiers.length > 0 ? (
                <div className="space-y-2">
                  {form.milestoneTiers.map((m, idx) => (
                    <div key={idx} className="rounded-lg border bg-background p-2.5 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-semibold text-muted-foreground shrink-0">档位 {idx + 1}</span>
                        <Input className="h-7 w-20 text-xs" type="number" min="1" max="10000" placeholder="达标人数" value={m.minParticipants}
                          onChange={e => setForm(f => ({
                            ...f, milestoneTiers: f.milestoneTiers.map((x, i) => i === idx ? { ...x, minParticipants: e.target.value } : x),
                          }))} />
                        <span className="text-[11px] text-muted-foreground shrink-0">人</span>
                        <Input className="h-7 flex-1 min-w-[110px] text-xs" placeholder="档位名称（如：人气达标）" value={m.label}
                          onChange={e => setForm(f => ({
                            ...f, milestoneTiers: f.milestoneTiers.map((x, i) => i === idx ? { ...x, label: e.target.value } : x),
                          }))} />
                        <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0" title="删除档位"
                          onClick={() => setForm(f => ({ ...f, milestoneTiers: f.milestoneTiers.filter((_, i) => i !== idx) }))}>
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {([['额外积分', 'points'], ['额外星币', 'coins'], ['额外经验', 'exp']] as const).map(([label, key]) => (
                          <label key={key} className="block space-y-1">
                            <span className="block text-[11px] text-muted-foreground">{label}</span>
                            <Input className="h-7 text-xs" type="number" min="0" value={m[key]}
                              onChange={e => setForm(f => ({
                                ...f, milestoneTiers: f.milestoneTiers.map((x, i) => i === idx ? { ...x, [key]: e.target.value } : x),
                              }))} />
                          </label>
                        ))}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <Input className="h-7 text-xs" placeholder="额外其他奖励（选填）" value={m.otherReward}
                          onChange={e => setForm(f => ({
                            ...f, milestoneTiers: f.milestoneTiers.map((x, i) => i === idx ? { ...x, otherReward: e.target.value } : x),
                          }))} />
                        <Input className="h-7 text-xs" placeholder="档位说明（选填）" value={m.description}
                          onChange={e => setForm(f => ({
                            ...f, milestoneTiers: f.milestoneTiers.map((x, i) => i === idx ? { ...x, description: e.target.value } : x),
                          }))} />
                      </div>
                    </div>
                  ))}
                  <p className="text-[11px] text-muted-foreground">按达标人数自动升序；多档同时达标时奖励累加。修改档位不追溯此前已发放的激励。</p>
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">未启用；可点击「推荐档位」快速添加 8 / 16 / 32 人三档。</p>
              )}
            </div>
            <div className="space-y-1">
              <Label>赛事说明</Label>
              <Textarea rows={3} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="赛制、奖励规则等说明" />
            </div>
            {editing && <div className="space-y-1">
              <Label>状态</Label>
              <Select value={form.status} onValueChange={(v: 'active' | 'closed') => setForm(f => ({ ...f, status: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">进行中</SelectItem>
                  <SelectItem value="closed">已结束</SelectItem>
                </SelectContent>
              </Select>
            </div>}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>取消</Button>
            <Button disabled={saveMutation.isPending} onClick={submitForm}>{editing ? '保存修改' : '创建赛事'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 超管：报名名单弹窗 */}
      <Dialog open={Boolean(rosterDialog)} onOpenChange={open => { if (!open) setRosterDialog(null) }}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ListChecks className="h-5 w-5 text-primary" />报名名单 · {rosterDialog?.title}</DialogTitle>
            <DialogDescription>可手动导入线下 / 外部参赛名单；赛后可直接按此名单一键导入发放激励，也可继续手动补充</DialogDescription>
          </DialogHeader>
          {rosterLoading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">加载中...</p>
          ) : roster.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">暂无报名玩家</p>
          ) : <div className="divide-y rounded-lg border">
            {roster.map((reg, idx) => {
              const u = userOf(reg.user)
              const official = officialLabel(u, rosterDialog?.game)
              return (
                <div key={reg._id} className="p-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-mono text-muted-foreground w-6">#{idx + 1}</span>
                    <AvatarDisplay src={u?.avatar} alt={u?.username || '用户'} shape="circle" className="h-7 w-7 bg-primary/10 text-xs font-bold">
                      {(u?.username || 'U').slice(0, 1).toUpperCase()}
                    </AvatarDisplay>
                    <div className="min-w-0">
                      <div className="font-medium truncate">{u?.username || '未知用户'} <span className="text-xs text-muted-foreground">LV{u?.level || 1}</span></div>
                      {official && <div className="text-[11px] text-cyan-600 dark:text-cyan-400 truncate">{official}</div>}
                      {reg.note && <div className="text-[11px] text-muted-foreground truncate">备注：{reg.note}</div>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    {reg.rewarded && <Badge variant="secondary" className="text-[10px]">已发奖</Badge>}
                    <span>{formatDateTime(reg.registeredAt)}</span>
                  </div>
                </div>
              )
            })}
          </div>}
          <DialogFooter className="gap-2">
            <Button variant="secondary" onClick={() => setRosterDialog(null)}>关闭</Button>
            {rosterDialog && (
              <Button variant="outline" onClick={() => openImport(rosterDialog)}>
                <UserPlus className="h-4 w-4 mr-1" />手动导入参赛名单
              </Button>
            )}
            {rosterDialog && <Button disabled={!roster.length} onClick={() => { const t = rosterDialog; setRosterDialog(null); openGrant(t); setTimeout(() => importRegistrations(t._id), 0) }}>
              <Send className="h-4 w-4 mr-1" />按报名名单发放激励
            </Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 超管：手动导入参赛名单 */}
      <Dialog open={Boolean(importDialog)} onOpenChange={open => { if (!open) setImportDialog(null) }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-primary" />手动导入参赛名单 · {importDialog?.title}
            </DialogTitle>
            <DialogDescription>
              每行一个玩家：用户名 / UID / 邮箱 / 官方 ID / 官方昵称；按精确匹配加入报名名单，已在名单中的自动跳过。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="import-registrations-text">参赛名单（每行一个）</Label>
            <Textarea
              id="import-registrations-text"
              rows={8}
              value={importText}
              onChange={e => setImportText(e.target.value)}
              placeholder={'例如：\nplayer001\nTCG20260001\nplayer@example.com\n官方 ID 或官方昵称'}
            />
            <p className="text-[11px] text-muted-foreground">
              支持从表格直接复制，每行只取第一列作为识别标识；超管导入不受报名截止时间、等级与名额限制，未匹配的行不影响其余条目导入。
            </p>
          </div>
          {importResult && (
            <div className="rounded-lg border p-3 text-xs space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">导入结果</span>
                <Badge variant="secondary">新增 {importResult.added.length}</Badge>
                {importResult.reactivated.length > 0 && <Badge variant="secondary">恢复 {importResult.reactivated.length}</Badge>}
                {importResult.skipped.length > 0 && <Badge variant="outline">已在名单 {importResult.skipped.length}</Badge>}
                {importResult.unmatched.length > 0 && <Badge variant="destructive">未匹配 {importResult.unmatched.length}</Badge>}
              </div>
              {importResult.added.length > 0 && (
                <p className="text-muted-foreground break-all">新增：{importResult.added.join('、')}</p>
              )}
              {importResult.reactivated.length > 0 && (
                <p className="text-muted-foreground break-all">恢复报名：{importResult.reactivated.join('、')}</p>
              )}
              {importResult.unmatched.length > 0 && (
                <p className="text-destructive break-all">未匹配（已留在输入框中便于修正重试）：{importResult.unmatched.join('、')}</p>
              )}
              <p className="text-muted-foreground">当前报名名单共 {importResult.totalActive} 人</p>
            </div>
          )}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setImportDialog(null)}>关闭</Button>
            <Button onClick={submitImport} disabled={importRegMutation.isPending || !importText.trim()}>
              {importRegMutation.isPending ? '导入中…' : '解析并导入'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 一键发放弹窗 */}
      <Dialog open={Boolean(grantDialog)} onOpenChange={open => { if (!open) setGrantDialog(null) }}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Trophy className="h-5 w-5 text-amber-500" />一键发放赛事激励 · {grantDialog?.title}</DialogTitle>
            <DialogDescription>以报名名单为主，可手动搜索或粘贴补充；奖励即时到账并发送通知</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* 人数达标解锁状态与自动叠加说明 */}
            {grantDialog?.milestones && grantDialog.milestones.tiers.length > 0 && (() => {
              const ms = grantDialog.milestones!
              const bonusText = milestoneBonusText(ms.bonus)
              return (
                <div className="rounded-lg border border-amber-400/30 bg-amber-50/40 dark:bg-amber-950/20 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold flex items-center gap-1">
                      <Sparkles className="h-3.5 w-3.5 text-amber-500" />人数达标解锁状态
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      当前报名 {ms.participantCount} 人 · 已解锁 {ms.unlockedCount}/{ms.tiers.length} 档
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ms.tiers.map(tier => (
                      <Badge key={tier.label} variant={tier.unlocked ? 'default' : 'outline'}
                        className={`text-[10px] font-normal ${tier.unlocked ? 'bg-emerald-600 text-white' : 'text-muted-foreground'}`}>
                        {tier.unlocked ? <Unlock className="h-2.5 w-2.5 mr-0.5" /> : <Lock className="h-2.5 w-2.5 mr-0.5" />}
                        {tier.minParticipants}人 · {tier.label}（{tierRewardText(tier)}）
                      </Badge>
                    ))}
                  </div>
                  {ms.unlockedCount > 0 ? (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      发奖时自动叠加已解锁档位加成：{bonusText}（以发放瞬间服务端有效报名人数为准，无需手动填写）
                    </p>
                  ) : ms.nextTier ? (
                    <p className="text-[11px] text-muted-foreground">
                      再报名 {ms.nextTier.remaining} 人解锁「{ms.nextTier.label}」：{tierRewardText(ms.nextTier)}
                    </p>
                  ) : null}
                </div>
              )
            })()}

            {/* 快捷导入报名名单 */}
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs">
                <span className="font-semibold">报名名单</span>
                <span className="text-muted-foreground ml-2">按报名顺序套用名次模板，导入后可逐行调整奖励</span>
              </div>
              <Button variant="outline" size="sm" onClick={() => grantDialog && importRegistrations(grantDialog._id)}>
                <Download className="h-3.5 w-3.5 mr-1" />一键导入报名名单
              </Button>
            </div>

            {/* 名次模板设置 */}
            <div className="rounded-lg border bg-muted/20 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <span className="text-xs font-semibold flex items-center gap-1"><Wand2 className="h-3.5 w-3.5" />名次奖励模板（可调整）</span>
                  <p className="text-[11px] text-muted-foreground">
                    {templates.map((t, i) => `${t.label || `模板${i + 1}`} · ${slotHint(i)}`).join(' → ')}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={applyTemplatesByOrder} disabled={!rows.length}>
                  按名单顺序套用模板
                </Button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {templates.map((t, i) => (
                  <div key={i} className="rounded-lg border bg-background p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <Input className="h-8 w-36 text-sm font-semibold" value={t.label}
                        onChange={e => setTemplates(prev => prev.map((x, idx) => idx === i ? { ...x, label: e.target.value } : x))} />
                      <Badge variant="secondary" className="text-[10px] shrink-0">{slotHint(i)}</Badge>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {([['积分', 'points'], ['星币', 'coins'], ['经验', 'exp']] as const).map(([label, key]) => (
                        <label key={key} className="block space-y-1">
                          <span className="block text-[11px] text-muted-foreground">{label}</span>
                          <Input className="h-8 text-xs" type="number" min="0" placeholder={label} value={t[key]}
                            onChange={e => setTemplates(prev => prev.map((x, idx) => idx === i ? { ...x, [key]: e.target.value } : x))} />
                        </label>
                      ))}
                    </div>
                    <label className="block space-y-1">
                      <span className="block text-[11px] text-muted-foreground">其他奖励（选填）</span>
                      <Input className="h-8 text-xs" placeholder="如：限定卡包×1、专属称号" value={t.otherReward}
                        onChange={e => setTemplates(prev => prev.map((x, idx) => idx === i ? { ...x, otherReward: e.target.value } : x))} />
                    </label>
                  </div>
                ))}
              </div>
            </div>

            {/* 手动补充模式 */}
            <Tabs value={grantMode} onValueChange={v => setGrantMode(v as 'pick' | 'paste')}>
              <TabsList>
                <TabsTrigger value="pick"><UserPlus className="h-3.5 w-3.5 mr-1" />手动搜索加人</TabsTrigger>
                <TabsTrigger value="paste"><ClipboardList className="h-3.5 w-3.5 mr-1" />粘贴名单补充</TabsTrigger>
              </TabsList>
              <TabsContent value="pick" className="space-y-2 mt-3">
                <div className="relative">
                  <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
                  <Input className="pl-8" value={candidateSearch} onChange={e => setCandidateSearch(e.target.value)} placeholder="搜索用户名 / UID / 游戏 IP / 官方 ID / 官方昵称后点击添加" />
                </div>
                {candidatesLoading ? (
                  <p className="text-xs text-muted-foreground">搜索中...</p>
                ) : candidates.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {candidates.map(c => (
                      <Button key={c._id} variant={rows.some(r => r.userId === c._id) ? 'secondary' : 'outline'} size="sm" className="h-7 text-xs" onClick={() => addCandidate(c)}>
                        + {c.username} <span className="text-muted-foreground ml-1">LV{c.level || 1}</span>
                        {officialLabel(c, grantDialog?.game) && <span className="text-cyan-600 dark:text-cyan-400 ml-1">{officialLabel(c, grantDialog?.game)}</span>}
                      </Button>
                    ))}
                  </div>
                ) : <p className="text-xs text-muted-foreground">无匹配玩家</p>}
              </TabsContent>
              <TabsContent value="paste" className="space-y-2 mt-3">
                <p className="text-xs text-muted-foreground">
                  每行一位玩家，格式：<code className="bg-muted px-1 rounded">用户名/UID/官方ID/官方昵称,档位,积分,星币,经验,其他奖励</code>；档位可留空或填模板名（冠军/亚军/四强/参与奖），数值留空则沿用模板
                </p>
                <Textarea rows={5} value={pasteText} onChange={e => setPasteText(e.target.value)}
                  placeholder={'玩家A,冠军\n玩家B,亚军\n玩家C,四强\n玩家D,四强\n官方昵称E,参与奖,50,5,10,限定卡包×1'} />
                <Button variant="outline" size="sm" disabled={resolveMutation.isPending} onClick={parsePaste}>
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" />解析名单并加入待发列表
                </Button>
                {pasteMissing.length > 0 && (
                  <div className="text-xs text-destructive flex items-start gap-1">
                    <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                    <span>未匹配：{pasteMissing.join('、')}</span>
                  </div>
                )}
              </TabsContent>
            </Tabs>

            {/* 待发名单 */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">待发名单（{rows.length} 人） · 批次 {batchId}</span>
                {rows.length > 0 && <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setRows([])}><X className="h-3 w-3 mr-1" />清空</Button>}
              </div>
              {rows.length === 0 ? (
                <div className="rounded-lg border border-dashed py-8 text-center text-xs text-muted-foreground">
                  尚未添加获奖玩家，可先「一键导入报名名单」或手动补充
                </div>
              ) : <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {rows.map((r, idx) => (
                  <div key={r.userId} className="rounded-lg border p-2.5 space-y-2 bg-background">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-mono text-muted-foreground w-5">#{idx + 1}</span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-medium truncate">{r.username}</span>
                            <Badge variant="outline" className="text-[10px]">LV{r.level}</Badge>
                            <Badge variant={r.source === 'registration' ? 'secondary' : 'outline'} className="text-[10px]">
                              {r.source === 'registration' ? '报名名单' : '手动补充'}
                            </Badge>
                          </div>
                          {officialLabel(r, grantDialog?.game) && <div className="text-[11px] text-cyan-600 dark:text-cyan-400 truncate">{officialLabel(r, grantDialog?.game)}</div>}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Select value={templates.some(t => t.label === r.tierLabel) ? r.tierLabel : 'custom'} onValueChange={v => v !== 'custom' && applyTemplate(r, v)}>
                          <SelectTrigger className="h-7 w-28 text-xs"><SelectValue placeholder="选档位" /></SelectTrigger>
                          <SelectContent>
                            {templates.map((t, i) => <SelectItem key={i} value={t.label || `模板${i + 1}`}>{t.label || `模板${i + 1}`}</SelectItem>)}
                            <SelectItem value="custom">自定义</SelectItem>
                          </SelectContent>
                        </Select>
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setRows(prev => prev.filter(x => x.userId !== r.userId))}>
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                      <Input className="h-7 text-xs" placeholder="名次/档位" value={r.tierLabel} onChange={e => updateRow(r.userId, { tierLabel: e.target.value })} />
                      <Input className="h-7 text-xs" type="number" min="0" placeholder="积分" value={r.points} onChange={e => updateRow(r.userId, { points: e.target.value })} />
                      <Input className="h-7 text-xs" type="number" min="0" placeholder="星币" value={r.coins} onChange={e => updateRow(r.userId, { coins: e.target.value })} />
                      <Input className="h-7 text-xs" type="number" min="0" placeholder="经验" value={r.exp} onChange={e => updateRow(r.userId, { exp: e.target.value })} />
                      <Input className="h-7 text-xs" placeholder="其他奖励" value={r.otherReward} onChange={e => updateRow(r.userId, { otherReward: e.target.value })} />
                    </div>
                    <Input className="h-7 text-xs" placeholder="发放备注（选填，玩家可见）" value={r.note} onChange={e => updateRow(r.userId, { note: e.target.value })} />
                    {grantDialog?.milestones && milestoneBonusText(grantDialog.milestones.bonus) && (() => {
                      const b = grantDialog.milestones!.bonus
                      return (
                        <p className="text-[11px] text-amber-600 dark:text-amber-400">
                          实发预览：{tierRewardText({
                            points: Number(r.points || 0) + b.points,
                            coins: Number(r.coins || 0) + b.coins,
                            exp: Number(r.exp || 0) + b.exp,
                            otherReward: [r.otherReward, b.otherReward].filter(Boolean).join('；'),
                          })}
                          <span className="text-muted-foreground ml-1">（已含人数达标加成）</span>
                        </p>
                      )
                    })()}
                  </div>
                ))}
              </div>}
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="secondary" onClick={() => setGrantDialog(null)}>取消</Button>
            <Button disabled={grantMutation.isPending || !rows.length} onClick={submitGrant}>
              <Send className="h-4 w-4 mr-1" />确认一键发放（{rows.length} 人）
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
