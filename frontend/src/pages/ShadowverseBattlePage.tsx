import { useState, useRef, useEffect, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import {
  Swords, Heart, Zap, Sparkles, Crown, RotateCcw, Minus, Plus,
  ArrowLeft, Check, Maximize, Minimize, History, Undo2, Redo2, Clock, ChevronRight,
  Flag, Play, Star, UserRound, ScanLine, Upload, Loader2, Camera, ImagePlus,
} from 'lucide-react'
import { toast } from 'sonner'
import { inventoryService, type SveLeader } from '@/services/inventory'
import { proxiedImageUrl } from '@/lib/image'
import { prepareLeaderFeatures, recognizeLeader, type RecognitionResult } from '@/lib/sveLeaderRecognition'
import { recognizeByOcr } from '@/lib/sveLeaderOcr'

/**
 * 影之诗进化对决（实体卡 SVE）对战计分工具。
 * 只记录对局关键数值，不统计手牌 / 卡组 / 场面随从。
 * 规则要点（参考官方 Play Guide 与实体规则书）：
 * - 主战者体力初始 20，降至 0 以下判负
 * - PP：与先后攻无关，双方第 1 回合均 1 点；之后每回合最大 +1（上限 10），回合开始时剩余 PP 回满；后攻补偿为多抽 1 张牌 + 3 EP
 * - 主动进化次数：每回合 1 次，先攻后攻都有，是本回合的「次数」资源；支付进化时需消耗 1 点剩余 PP（不足则提示），或用 1 EP 代替 PP
 * - 进化点 EP：是可消耗的「点数」资源，只有后攻获得（先攻 0 点）；
 *   支付进化费用时可代替 1 点 PP，每回合最多用 1 点，用完即少
 * - 超进化点：每方每局 1 次；先攻从第 7 回合起、后攻从第 6 回合起可用；
 *   不消耗 EP，也不占用当回合的主动进化次数
 * - 双方各自记录当前回合数：先攻方先行动，因此始终领先后攻方 1 回合
 *
 * 纯前端状态，不做持久化（与符文战场工具一致）。
 */

type PlayerIdx = 0 | 1
type NumField = 'hp' | 'maxPp' | 'pp' | 'ep'

/** 与卡册职业筛选保持同一套命名：基础职业 + 联动 IP 专属职业 */
const SVE_BASE_PROFESSIONS = ['龙族', '皇家', '妖精', '巫师', '梦魇', '主教', '中立'] as const
const SVE_LINKAGE_PROFESSIONS = ['赛马娘', '偶像大师', '卡片战斗先导者', '公主连结'] as const
const SVE_PROFESSIONS = [...SVE_BASE_PROFESSIONS, ...SVE_LINKAGE_PROFESSIONS]

interface SvePlayerState {
  hp: number
  maxPp: number
  pp: number
  ep: number
  turns: number
  evolveUsed: boolean      // 本回合主动进化次数是否已用
  epUsedThisTurn: boolean  // 本回合是否已用过 1 点 EP
  ultraUsed: boolean
}

interface SveBattleState {
  players: [SvePlayerState, SvePlayerState] // 0=对手，1=我方
  active: PlayerIdx
  first: PlayerIdx
  professions: [string, string]
  solo: boolean // 单人练习：只显示我方，回合推进只作用我方
}

interface SveAction {
  id: number
  time: number
  description: string
  playerName?: string
  after: SveBattleState
}

interface SetupConfig {
  solo: boolean // 单人练习：只需要玩家一个人
  first: PlayerIdx
  hp: number
  secondEp: number // 只有后攻获得进化点，先攻固定 0
  professions: [string, string]
}

const FIELD_LABELS: Record<NumField, string> = {
  hp: '主战者体力', maxPp: '最大PP', pp: '剩余PP', ep: '进化点',
}

/** 超进化最早可用回合：先攻第 7 回合，后攻第 6 回合 */
const ultraUnlockTurn = (isFirst: boolean) => (isFirst ? 7 : 6)

const ACCENTS: Record<string, { text: string; border: string; hover: string; fill: string }> = {
  rose: {
    text: 'text-rose-600 dark:text-rose-400', border: 'border-rose-300/70 dark:border-rose-500/40',
    hover: 'hover:border-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15',
    fill: 'from-rose-300 via-rose-500 to-rose-700',
  },
  indigo: {
    text: 'text-indigo-600 dark:text-indigo-400', border: 'border-indigo-300/70 dark:border-indigo-500/40',
    hover: 'hover:border-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/15',
    fill: 'from-indigo-300 via-indigo-500 to-indigo-700',
  },
  amber: {
    text: 'text-amber-600 dark:text-amber-400', border: 'border-amber-300/70 dark:border-amber-500/40',
    hover: 'hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/15',
    fill: 'from-amber-300 via-amber-500 to-amber-700',
  },
  violet: {
    text: 'text-violet-600 dark:text-violet-400', border: 'border-violet-300/70 dark:border-violet-500/40',
    hover: 'hover:border-violet-400 hover:bg-violet-50 dark:hover:bg-violet-500/15',
    fill: 'from-violet-300 via-violet-500 to-violet-700',
  },
  sky: {
    text: 'text-sky-600 dark:text-sky-400', border: 'border-sky-300/70 dark:border-sky-500/40',
    hover: 'hover:border-sky-400 hover:bg-sky-50 dark:hover:bg-sky-500/15',
    fill: 'from-sky-300 via-sky-500 to-sky-700',
  },
  emerald: {
    text: 'text-emerald-600 dark:text-emerald-400', border: 'border-emerald-300/70 dark:border-emerald-500/40',
    hover: 'hover:border-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/15',
    fill: 'from-emerald-300 via-emerald-500 to-emerald-700',
  },
}

const playerName = (p: PlayerIdx) => (p === 0 ? '对手' : '我方')

/** 主战者识别弹窗：上传卡图/截图 → 图像比对 → 候选确认 */
function LeaderIdentifyDialog({ open, onOpenChange, onPick }: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onPick: (leader: SveLeader) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<string>('')
  const [candidates, setCandidates] = useState<RecognitionResult[]>([])
  const [ocrText, setOcrText] = useState('')
  const [preparing, setPreparing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [stage, setStage] = useState('')
  const [error, setError] = useState('')

  const { data: leadersData, isLoading } = useQuery({
    queryKey: ['sve-leaders'],
    queryFn: () => inventoryService.getSveLeaders(),
    enabled: open,
  })
  const leaders = leadersData?.success ? leadersData.data : []

  const reset = () => { setPreview(''); setCandidates([]); setOcrText(''); setPreparing(false); setProgress(0); setStage(''); setError('') }
  const handleClose = (v: boolean) => { if (!v) reset(); onOpenChange(v) }

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    setCandidates([]); setError('')
    if (!file) { setPreview(''); return }
    if (!file.type.startsWith('image/')) { setError('请选择图片文件'); return }
    const reader = new FileReader()
    reader.onload = () => setPreview(String(reader.result))
    reader.readAsDataURL(file)
  }

  const runIdentify = async () => {
    const file = fileRef.current?.files?.[0]
    if (!file) { setError('请先上传主战者卡图或截图'); return }
    if (!leaders.length) { setError('主战者库尚未加载完成'); return }
    setPreparing(true); setProgress(0); setError(''); setCandidates([]); setOcrText('')
    try {
      // 第一步：OCR 识别卡名（准确率高，对截图/翻拍/裁剪鲁棒）
      setStage('正在 OCR 识别卡名…')
      let ocrResults: RecognitionResult[] = []
      try {
        const ocr = await recognizeByOcr(file, leaders, 6, (p, status) => {
          setStage(`正在 OCR 识别卡名… ${Math.round(p * 100)}%`)
          if (status === 'recognizing text') setProgress(Math.round(p * 100))
        })
        setOcrText(ocr.rawText.replace(/\s+/g, ' ').trim().slice(0, 120))
        ocrResults = ocr.matches.map(m => ({ leader: m.leader, score: m.score }))
      } catch (ocrErr) {
        // OCR 失败（如语言包加载失败）时降级到纯图像比对
        console.warn('OCR 识别失败，降级到图像比对:', ocrErr)
        setOcrText('（OCR 不可用，已切换为图像比对）')
      }

      // 第二步：图像比对作为兜底/补充（pHash + 多窗口）
      setStage('正在图像比对…')
      const features = await prepareLeaderFeatures(leaders, (done, total) => setProgress(total ? Math.round(done / total * 100) : 0))
      const imageResults = await recognizeLeader(file, leaders, features, 6)

      // 第三步：合并去重。OCR 命中（score≥0.85）优先，图像候选补足到 6 个。
      const merged = new Map<string, RecognitionResult>()
      for (const r of ocrResults) merged.set(r.leader.itemNo, r)
      for (const r of imageResults) {
        const prev = merged.get(r.leader.itemNo)
        if (!prev) merged.set(r.leader.itemNo, r)
        else if (r.score > prev.score && prev.score < 0.85) merged.set(r.leader.itemNo, r)
      }
      const results = [...merged.values()].sort((a, b) => b.score - a.score).slice(0, 6)
      setCandidates(results)
      if (!results.length) setError('未能识别，请手动选择职业')
    } catch (err) {
      setError(err instanceof Error ? err.message : '识别失败，请重试')
    } finally {
      setPreparing(false)
      setStage('')
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ScanLine className="h-5 w-5 text-emerald-500" />识别主战者</DialogTitle>
          <DialogDescription>
            上传主战者卡图或游戏截图，先 OCR 识别卡名、再图像比对兜底，与库中 {leaders.length || 129} 张官方主战者卡匹配并自动带出职业。识别后请点击候选确认。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onFile} />
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} className="gap-1.5">
              <Upload className="h-4 w-4" />上传图片
            </Button>
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} className="gap-1.5">
              <ImagePlus className="h-4 w-4" />重新选择
            </Button>
            <Button size="sm" onClick={runIdentify} disabled={preparing || isLoading || !preview} className="gap-1.5 ml-auto">
              {preparing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />}
              {preparing ? (stage || '识别中…') : '开始识别'}
            </Button>
          </div>

          {preview && (
            <div className="rounded-lg border bg-muted/30 p-2 flex justify-center">
              <img src={preview} alt="待识别图片" className="max-h-48 max-w-full object-contain rounded" />
            </div>
          )}
          {preparing && (
            <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${progress}%` }} />
            </div>
          )}
          {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
          {isLoading && <p className="text-xs text-muted-foreground">正在加载主战者库…</p>}
          {ocrText && !preparing && (
            <p className="text-[11px] text-muted-foreground">OCR 识别文字：{ocrText}</p>
          )}

          {candidates.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold">识别结果（点击确认）：</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {candidates.map((c, i) => (
                  <button
                    key={c.leader.itemNo}
                    onClick={() => { onPick(c.leader); handleClose(false) }}
                    className="rounded-lg border p-1.5 text-left hover:border-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/20 transition-colors"
                  >
                    <div className="aspect-[3/4] w-full overflow-hidden rounded bg-muted">
                      <img
                        src={proxiedImageUrl(c.leader.images?.[0])}
                        alt={c.leader.itemName}
                        className="w-full h-full object-contain"
                        onError={(e) => { const img = e.currentTarget; if (!img.src.endsWith('/card-placeholder.svg')) img.src = '/card-placeholder.svg' }}
                      />
                    </div>
                    <div className="mt-1 text-xs font-medium truncate">{c.leader.itemName}</div>
                    <div className="flex items-center justify-between gap-1 mt-0.5">
                      <span className="text-[10px] text-muted-foreground truncate">{c.leader.isLinkage ? (c.leader.linkageIp || '联动') : c.leader.profession}</span>
                      <Badge variant={i === 0 ? 'default' : 'secondary'} className="text-[10px] px-1 py-0">
                        {Math.round(c.score * 100)}%
                      </Badge>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function ShadowverseBattlePage() {
  const [step, setStep] = useState<'setup' | 'battle'>('setup')
  const [config, setConfig] = useState<SetupConfig>({
    solo: true, first: 1, hp: 20, secondEp: 3, professions: ['龙族', '妖精'],
  })
  const [battle, setBattle] = useState<SveBattleState>({
    players: [
      { hp: 20, maxPp: 0, pp: 0, ep: 3, turns: 0, evolveUsed: false, epUsedThisTurn: false, ultraUsed: false },
      { hp: 20, maxPp: 1, pp: 1, ep: 0, turns: 1, evolveUsed: false, epUsedThisTurn: false, ultraUsed: false },
    ],
    active: 1, first: 1, professions: ['龙族', '妖精'], solo: true,
  })
  const [actions, setActions] = useState<SveAction[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [diceResult, setDiceResult] = useState<number | null>(null)
  const [diceOpen, setDiceOpen] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  // 主战者识别（单人练习）
  const [identifyOpen, setIdentifyOpen] = useState(false)
  const [identifiedLeader, setIdentifiedLeader] = useState<SveLeader | null>(null)

  const battleRef = useRef(battle)
  const historyIndexRef = useRef(historyIndex)
  const initialRef = useRef<SveBattleState | null>(null)
  useEffect(() => { battleRef.current = battle }, [battle])
  useEffect(() => { historyIndexRef.current = historyIndex }, [historyIndex])

  // 统一状态提交：计算新状态 → 更新界面 → 记录快照（撤销后再操作截断未来分支）
  const commit = (updater: (prev: SveBattleState) => SveBattleState, description: string, who?: string) => {
    const next = updater(battleRef.current)
    battleRef.current = next
    setBattle(next)
    setActions(prev => {
      const trimmed = prev.slice(0, historyIndexRef.current + 1)
      const updated = [...trimmed, {
        id: Date.now() + Math.random(), time: Date.now(), description, playerName: who, after: next,
      }]
      historyIndexRef.current = updated.length - 1
      setHistoryIndex(updated.length - 1)
      return updated
    })
  }

  const jumpToAction = (index: number) => {
    const target = actions[index]
    if (!target) return
    battleRef.current = target.after
    setBattle(target.after)
    historyIndexRef.current = index
    setHistoryIndex(index)
  }

  const jumpToStart = () => {
    if (!initialRef.current) return
    battleRef.current = initialRef.current
    setBattle(initialRef.current)
    historyIndexRef.current = -1
    setHistoryIndex(-1)
  }

  const undo = () => {
    if (historyIndex < 0) return
    if (historyIndex === 0) { jumpToStart(); return }
    jumpToAction(historyIndex - 1)
  }
  const redo = () => {
    if (historyIndex >= actions.length - 1) return
    jumpToAction(historyIndex + 1)
  }

  const startBattle = () => {
    // PP 与先后攻无关：先攻开局即 T1/1 PP；后攻开局 T0/0 PP，首次行动 +1 变 T1/1 PP。只有后攻获得 EP（实体卡规则）
    const mk = (ep: number, turns: number, isFirst: boolean): SvePlayerState => ({
      hp: config.hp, maxPp: isFirst ? 1 : 0, pp: isFirst ? 1 : 0, ep, turns, evolveUsed: false, epUsedThisTurn: false, ultraUsed: false,
    })
    const players: [SvePlayerState, SvePlayerState] = config.first === 0
      ? [mk(0, 1, true), mk(config.secondEp, 0, false)]
      : [mk(config.secondEp, 0, false), mk(0, 1, true)]
    const initial: SveBattleState = {
      players, active: config.first, first: config.first, professions: [...config.professions] as [string, string],
      solo: config.solo,
    }
    initialRef.current = initial
    battleRef.current = initial
    setBattle(initial)
    setActions([])
    setHistoryIndex(-1)
    historyIndexRef.current = -1
    setStep('battle')
  }

  const backToSetup = () => {
    setStep('setup')
    setActions([])
    setHistoryIndex(-1)
    historyIndexRef.current = -1
    initialRef.current = null
    setIsFullscreen(false)
  }

  const resetBattle = () => {
    if (!initialRef.current) return
    battleRef.current = initialRef.current
    setBattle(initialRef.current)
    setActions([])
    setHistoryIndex(-1)
    historyIndexRef.current = -1
  }

  const clampValue = (field: NumField, value: number, state: SveBattleState, p: PlayerIdx) => {
    let v = Math.max(0, Math.round(value))
    if (field === 'maxPp') v = Math.min(10, v)
    if (field === 'pp') v = Math.min(Math.max(state.players[p].maxPp, 20), v)
    return v
  }

  const setValue = (p: PlayerIdx, field: NumField, raw: number) => {
    const who = playerName(p)
    const clamped = clampValue(field, raw, battleRef.current, p)
    commit(prev => {
      const players = [...prev.players] as [SvePlayerState, SvePlayerState]
      players[p] = { ...players[p], [field]: clamped }
      return { ...prev, players }
    }, `${who} ${FIELD_LABELS[field]} → ${clamped}`, who)
  }

  const bumpValue = (p: PlayerIdx, field: NumField, delta: number) => {
    setValue(p, field, battleRef.current.players[p][field] + delta)
  }

  /**
   * 主动进化：每回合 1 次，先攻后攻均可（次数资源）。
   * useEp=false 支付 1 点剩余 PP；useEp=true 用 1 点 EP 代替 PP（EP 仅后攻拥有，每回合最多用 1 点）。
   */
  const doEvolve = (p: PlayerIdx, useEp: boolean) => {
    const pl = battleRef.current.players[p]
    const who = playerName(p)
    if (pl.evolveUsed) return
    if (useEp) {
      if (pl.ep <= 0) { toast.warning(`${who}没有进化点 EP，无法用 EP 进化`); return }
      if (pl.epUsedThisTurn) { toast.warning(`${who}本回合已用过 1 点 EP`); return }
    } else if (pl.pp <= 0) {
      toast.warning(`${who}剩余 PP 不足，无法支付进化`)
      return
    }
    commit(prev => {
      const players = [...prev.players] as [SvePlayerState, SvePlayerState]
      players[p] = {
        ...players[p],
        evolveUsed: true,
        ...(useEp
          ? { ep: Math.max(0, players[p].ep - 1), epUsedThisTurn: true }
          : { pp: Math.max(0, players[p].pp - 1) }),
      }
      return { ...prev, players }
    }, `${who} 主动进化${useEp ? '（使用 1 EP 代替 1 PP）' : '（支付 1 PP）'}`, who)
  }

  const doUltraEvolve = (p: PlayerIdx) => {
    const prev = battleRef.current
    const pl = prev.players[p]
    const unlockTurn = ultraUnlockTurn(prev.first === p)
    if (pl.ultraUsed || pl.turns < unlockTurn) return
    const who = playerName(p)
    commit(() => {
      const players = [...prev.players] as [SvePlayerState, SvePlayerState]
      players[p] = { ...players[p], ultraUsed: true }
      return { ...prev, players }
    }, `${who} 超进化（第 ${pl.turns} 回合 · 每局 1 次）`, who)
  }

  const endTurn = () => {
    const current = battleRef.current
    const next = (current.active === 0 ? 1 : 0) as PlayerIdx
    commit(prev => {
      const players = [...prev.players] as [SvePlayerState, SvePlayerState]
      const np = players[next]
      // PP 与先后攻无关：双方第 1 回合均 1 PP，之后每回合 +1（上限 10）
      const newMaxPp = Math.min(10, np.maxPp + 1)
      players[next] = {
        ...np, maxPp: newMaxPp, pp: newMaxPp, turns: np.turns + 1,
        evolveUsed: false, epUsedThisTurn: false,
      }
      return { ...prev, players, active: next }
    }, `结束回合 → ${playerName(next)} 第 ${current.players[next].turns + 1} 回合`, playerName(current.active))
  }

  /** 单人练习：只推进我方回合，不切换行动方；PP 与先后攻无关，双方每回合 +1 */
  const nextSoloTurn = () => {
    commit(prev => {
      const players = [...prev.players] as [SvePlayerState, SvePlayerState]
      const me = players[1]
      const newMaxPp = Math.min(10, me.maxPp + 1)
      players[1] = {
        ...me, maxPp: newMaxPp, pp: newMaxPp, turns: me.turns + 1,
        evolveUsed: false, epUsedThisTurn: false,
      }
      return { ...prev, players, active: 1 }
    }, `下一回合 → 我方第 ${battleRef.current.players[1].turns + 1} 回合`, '我方')
  }

  const rollDice = () => {
    const result = Math.floor(Math.random() * 6) + 1
    setDiceResult(result)
    setDiceOpen(true)
    if (step === 'battle') commit(prev => prev, `掷骰子：${result} 点`)
  }

  // ---------- 可编辑数字显示（点击进入输入，失焦/回车提交） ----------
  const EditableNumber = ({ value, onCommit, className = '' }: { value: number; onCommit: (v: number) => void; className?: string }) => {
    const [draft, setDraft] = useState(String(value))
    useEffect(() => { setDraft(String(value)) }, [value])
    const submit = () => {
      const parsed = parseInt(draft, 10)
      if (!Number.isNaN(parsed)) onCommit(parsed)
      else setDraft(String(value))
    }
    return (
      <input
        inputMode="numeric"
        aria-label="数值输入"
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={submit}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
        className={`w-full min-w-0 bg-transparent text-center font-bold tabular-nums outline-none ${className}`}
      />
    )
  }

  const StepperControl = ({
    value, onDelta, onSet, accent = 'indigo', compact = false, disableDec = false,
  }: {
    value: number
    onDelta: (d: number) => void
    onSet: (v: number) => void
    accent?: string
    compact?: boolean
    disableDec?: boolean
  }) => {
    const a = ACCENTS[accent] || ACCENTS.indigo
    const h = compact ? 'h-9' : 'h-11'
    return (
      <div className="flex items-center gap-1">
        <Button
          variant="outline" size="icon"
          className={`${h} ${compact ? 'w-9' : 'w-10'} shrink-0 rounded-lg border-2 border-border/60 bg-background/80 text-foreground shadow-sm transition-all hover:border-primary/50 hover:bg-primary/10 active:scale-95 disabled:opacity-40 ${a.hover}`}
          onClick={() => onDelta(-1)} disabled={disableDec || value <= 0}
        >
          <Minus className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        </Button>
        <div className={`flex-1 min-w-0 ${h} flex items-center justify-center rounded-lg border border-border/60 bg-background/70 shadow-inner ${a.border}`}>
          <EditableNumber value={value} onCommit={onSet} className={`${compact ? 'text-lg' : 'text-2xl'} ${a.text}`} />
        </div>
        <Button
          variant="outline" size="icon"
          className={`${h} ${compact ? 'w-9' : 'w-10'} shrink-0 rounded-lg border-2 border-border/60 bg-background/80 text-foreground shadow-sm transition-all hover:border-primary/50 hover:bg-primary/10 active:scale-95 ${a.hover}`}
          onClick={() => onDelta(1)}
        >
          <Plus className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        </Button>
      </div>
    )
  }

  const StatBox = ({
    label, value, field, p, icon: Icon, accent, compact = true,
  }: {
    label: string
    value: number
    field: NumField
    p: PlayerIdx
    icon: ReactNode
    accent: string
    compact?: boolean
  }) => (
    <div className={`space-y-1 ${compact ? '' : 'space-y-2'}`}>
      <Label className={`flex items-center gap-1.5 text-muted-foreground ${compact ? 'text-[11px]' : 'text-sm'}`}>
        <span className="h-4 w-4 rounded flex items-center justify-center">{Icon}</span>
        <span className="truncate">{label}</span>
      </Label>
      <StepperControl
        value={value} accent={accent} compact={compact}
        onDelta={d => bumpValue(p, field, d)} onSet={v => setValue(p, field, v)}
      />
    </div>
  )

  const PlayerPanel = ({ p, compact = true }: { p: PlayerIdx; compact?: boolean }) => {
    const pl = battle.players[p]
    const isActive = battle.active === p
    const isFirst = battle.first === p
    const unlockTurn = ultraUnlockTurn(isFirst)
    const ultraReady = pl.turns >= unlockTurn
    const theme = p === 0
      ? { border: 'border-rose-200 dark:border-rose-900/60', bg: 'bg-rose-50/40 dark:bg-rose-950/20', text: 'text-rose-700 dark:text-rose-300', accent: 'rose' }
      : { border: 'border-indigo-200 dark:border-indigo-900/60', bg: 'bg-indigo-50/40 dark:bg-indigo-950/20', text: 'text-indigo-700 dark:text-indigo-300', accent: 'indigo' }
    const hpPct = Math.min(100, Math.max(0, (pl.hp / Math.max(1, config.hp)) * 100))
    const defeated = pl.hp <= 0

    return (
      <Card className={`${theme.border} ${theme.bg} shadow-sm ${isActive ? 'ring-2 ring-primary/40' : ''}`}>
        <CardHeader className={compact ? 'pb-1.5 px-3 pt-2' : 'pb-2'}>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className={`${theme.text} flex flex-wrap items-center gap-1.5 ${compact ? 'text-sm' : 'text-base'}`}>
              <Swords className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
              {playerName(p)}
              <Badge variant="secondary" className="text-[10px] px-1.5 py-0">{battle.professions[p]}</Badge>
              <Badge variant={isFirst ? 'default' : 'outline'} className="text-[10px] px-1.5 py-0 gap-1">
                {isFirst ? <Crown className="h-3 w-3" /> : <Flag className="h-3 w-3" />}
                {isFirst ? '先攻' : '后攻'}
              </Badge>
              {isActive && <Badge className="text-[10px] px-1.5 py-0">行动中</Badge>}
              {defeated && <Badge variant="destructive" className="text-[10px] px-1.5 py-0">败北</Badge>}
            </CardTitle>
            <div className="flex items-center gap-1 shrink-0">
              <span className="text-[10px] text-muted-foreground whitespace-nowrap">当前回合</span>
              <Badge variant="outline" className="text-xs font-bold tabular-nums px-2 py-0">{pl.turns}</Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent className={`${compact ? 'px-3 pb-2 pt-0 space-y-1.5' : 'space-y-4'}`}>
          {/* 主战者体力：顶部独占一行 */}
          <div className={`flex items-center gap-2 rounded-lg border border-rose-300/50 bg-rose-50/60 dark:bg-rose-500/10 ${compact ? 'px-2 py-1.5' : 'px-3 py-2'}`}>
            <div className="flex items-center gap-1.5 shrink-0">
              <Heart className={`${compact ? 'h-4 w-4' : 'h-5 w-5'} text-rose-500 fill-rose-400`} />
              <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 whitespace-nowrap">主战者体力</span>
            </div>
            <div className="flex-1 min-w-0 flex items-center gap-1">
              <Button
                variant="outline" size="icon"
                className={`${compact ? 'h-8 w-8' : 'h-10 w-10'} shrink-0 rounded-lg border-2 border-border/60 bg-background/80 shadow-sm active:scale-95 disabled:opacity-40 hover:border-rose-400 hover:bg-rose-100 dark:hover:bg-rose-500/20`}
                onClick={() => bumpValue(p, 'hp', -1)} disabled={pl.hp <= 0}
              >
                <Minus className="h-4 w-4" />
              </Button>
              <div className="relative flex-1 min-w-0 overflow-hidden rounded-lg border border-rose-300/60 bg-background/70 shadow-inner h-8">
                <div className="absolute inset-y-0 left-0 bg-gradient-to-r from-rose-300 via-rose-500 to-rose-600 transition-all duration-300" style={{ width: `${hpPct}%` }} />
                <div className="absolute inset-0 flex items-center justify-center">
                  <EditableNumber value={pl.hp} onCommit={v => setValue(p, 'hp', v)} className="text-xl text-rose-700 dark:text-rose-200" />
                </div>
              </div>
              <Button
                variant="outline" size="icon"
                className={`${compact ? 'h-8 w-8' : 'h-10 w-10'} shrink-0 rounded-lg border-2 border-border/60 bg-background/80 shadow-sm active:scale-95 hover:border-rose-400 hover:bg-rose-100 dark:hover:bg-rose-500/20`}
                onClick={() => bumpValue(p, 'hp', 1)}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* PP / EP 行 */}
          <div className="grid grid-cols-3 gap-1.5">
            <StatBox label="最大 PP" value={pl.maxPp} field="maxPp" p={p} icon={<Zap className="h-3.5 w-3.5 text-amber-500" />} accent="amber" />
            <StatBox label="剩余 PP" value={pl.pp} field="pp" p={p} icon={<Zap className="h-3.5 w-3.5 text-sky-500" />} accent="sky" />
            <StatBox label={isFirst ? '进化点 EP（先攻 0）' : '进化点 EP'} value={pl.ep} field="ep" p={p} icon={<Sparkles className="h-3.5 w-3.5 text-violet-500" />} accent="violet" />
          </div>

          {/* 主动进化次数（每回合 1 次，先攻后攻都有） / 进化点 EP（点数资源，仅后攻拥有） */}
          <div className={`rounded-lg border px-2 py-1 flex items-center justify-between gap-1.5 ${
            pl.evolveUsed
              ? 'border-border/60 bg-muted/30'
              : 'border-violet-200/70 dark:border-violet-900/60 bg-violet-50/50 dark:bg-violet-950/25'
          }`}>
            <div className="flex items-center gap-1 min-w-0">
              <Sparkles className="h-3.5 w-3.5 text-violet-500 shrink-0" />
              <span className="text-[11px] text-muted-foreground truncate">
                {pl.evolveUsed ? '本回合进化次数已用' : '主动进化 · 本回合 1 次'}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Button
                size="sm" variant={pl.evolveUsed ? 'outline' : 'default'}
                className="h-7 text-[11px] px-2 gap-1"
                onClick={() => doEvolve(p, false)} disabled={pl.evolveUsed}
                title="消耗本回合 1 次进化机会并支付 1 PP；PP 不足时会提示"
              >
                <Sparkles className="h-3 w-3" />进化
              </Button>
              <Button
                size="sm" variant="outline"
                className="h-7 text-[11px] px-2 gap-1"
                onClick={() => doEvolve(p, true)}
                disabled={pl.evolveUsed || pl.ep <= 0 || pl.epUsedThisTurn}
                title="消耗本回合 1 次进化机会，并用 1 EP 代替 1 PP；EP 每回合最多用 1 点"
              >
                <Sparkles className="h-3 w-3" />用EP
              </Button>
            </div>
          </div>

          {/* 超进化点（每局 1 次，先攻 T7 / 后攻 T6 解锁） */}
          <div className={`rounded-lg border px-2 py-1 flex items-center justify-between gap-1.5 ${
            pl.ultraUsed
              ? 'border-border/60 bg-muted/30'
              : ultraReady
                ? 'border-amber-300/80 dark:border-amber-700/70 bg-amber-50/70 dark:bg-amber-950/30'
                : 'border-border/60 bg-muted/30'
          }`}>
            <div className="flex items-center gap-1 min-w-0">
              <Star className={`h-3.5 w-3.5 shrink-0 ${ultraReady && !pl.ultraUsed ? 'text-amber-500 fill-amber-400' : 'text-muted-foreground'}`} />
              <span className="text-[11px] text-muted-foreground truncate">
                {pl.ultraUsed ? '超进化已用' : ultraReady ? '超进化可用' : `第 ${unlockTurn} 回合解锁`}
              </span>
            </div>
            <Button
              size="sm" variant={ultraReady && !pl.ultraUsed ? 'default' : 'outline'}
              className="h-7 text-[11px] px-2.5 gap-1 shrink-0"
              onClick={() => doUltraEvolve(p)} disabled={!ultraReady || pl.ultraUsed}
            >
              <Star className="h-3.5 w-3.5" />超进化
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  const HistoryDialog = () => (
    <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
      <DialogContent className="sm:max-w-lg max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><History className="w-5 h-5" />操作记录</DialogTitle>
          <DialogDescription>共 {actions.length} 条记录，点击任意记录可回溯到该时刻的对局状态</DialogDescription>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto min-h-0 space-y-1 pr-1">
          <button
            type="button" onClick={() => { jumpToStart(); setHistoryOpen(false) }}
            className={`w-full flex items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
              historyIndex === -1 ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50'
            }`}
          >
            <div className="h-7 w-7 rounded-full bg-muted flex items-center justify-center flex-shrink-0"><RotateCcw className="w-3.5 h-3.5" /></div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium">对局开始</div>
              <div className="text-xs text-muted-foreground">体力、PP、EP 与回合数按设置初始化</div>
            </div>
            {historyIndex === -1 && <Badge>当前</Badge>}
          </button>
          {actions.map((action, index) => (
            <button
              key={action.id} type="button" onClick={() => { jumpToAction(index); setHistoryOpen(false) }}
              className={`w-full flex items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                historyIndex === index ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50'
              }`}
            >
              <div className="h-7 w-7 rounded-full bg-muted flex items-center justify-center text-xs font-semibold flex-shrink-0">{index + 1}</div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium truncate">{action.description}</div>
                <div className="text-xs text-muted-foreground flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {new Date(action.time).toLocaleTimeString('zh-CN', { hour12: false })}
                  {action.playerName && <span>· {action.playerName}</span>}
                </div>
              </div>
              {historyIndex === index ? <Badge>当前</Badge> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
            </button>
          ))}
          {actions.length === 0 && <div className="py-6 text-center text-muted-foreground text-sm">暂无操作记录</div>}
        </div>
      </DialogContent>
    </Dialog>
  )

  const DiceButton = () => (
    <Button variant="premium" size="icon" onClick={rollDice} className="h-12 w-12 rounded-full text-2xl shadow-lg hover:shadow-xl transition-all" title="掷骰子">🎲</Button>
  )

  const DiceDialog = () => (
    <Dialog open={diceOpen} onOpenChange={setDiceOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-center text-2xl">骰子结果</DialogTitle>
          <DialogDescription className="text-center">可用于决定先后手或随机判定</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-center py-6">
          <div className="text-7xl font-bold bg-gradient-to-r from-indigo-500 via-violet-500 to-rose-500 bg-clip-text text-transparent animate-bounce">{diceResult}</div>
        </div>
        <div className="flex justify-center gap-2">
          {step === 'setup' && (
            <Button variant="outline" onClick={() => { setConfig(c => ({ ...c, first: (diceResult ?? 1) % 2 === 0 ? 0 : 1 })); setDiceOpen(false) }}>
              设为{(diceResult ?? 1) % 2 === 0 ? '对手' : '我方'}先攻
            </Button>
          )}
          <Button onClick={() => setDiceOpen(false)}>确定</Button>
        </div>
      </DialogContent>
    </Dialog>
  )

  // ---------- 设置界面 ----------
  if (step === 'setup') {
    const SetupStepper = ({ label, value, onChange, min = 0, max = 99 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number }) => (
      <div className="space-y-1">
        <Label className="text-xs text-muted-foreground">{label}</Label>
        <StepperControl
          value={value} compact accent="violet"
          onDelta={d => onChange(Math.max(min, Math.min(max, value + d)))}
          onSet={v => onChange(Math.max(min, Math.min(max, v)))}
        />
      </div>
    )
    const setProfession = (p: PlayerIdx, profession: string) => {
      setConfig(c => {
        const professions = [...c.professions] as [string, string]
        professions[p] = profession
        return { ...c, professions }
      })
    }
    // 识别确认：自动带出基础职业；联动主战保留基础职业，联动 IP 由用户手动切换
    const onLeaderPicked = (leader: SveLeader) => {
      setProfession(1, leader.profession)
      setIdentifiedLeader(leader)
      if (leader.isLinkage) {
        toast.info(`已识别「${leader.itemName}」，基础职业 ${leader.profession}；如需联动职业请手动选择「${leader.linkageIp || '对应 IP'}」`)
      } else {
        toast.success(`已识别「${leader.itemName}」，职业已设为 ${leader.profession}`)
      }
    }
    return (
      <div className="space-y-3 max-w-3xl mx-auto">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">影之诗进化对决 · 对战工具</h1>
            <p className="text-sm text-muted-foreground">设置双方职业与对局参数，开始记录</p>
          </div>
          <DiceButton />
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2"><UserRound className="h-4 w-4 text-emerald-500" />对局模式</CardTitle>
            <CardDescription className="text-xs">单人练习只需一个人，双人对战记录双方状态</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="grid grid-cols-2 gap-2">
              <Button variant={config.solo ? 'default' : 'outline'} onClick={() => setConfig(c => ({ ...c, solo: true }))} className="gap-1.5">
                <UserRound className="h-4 w-4" />单人练习
              </Button>
              <Button variant={!config.solo ? 'default' : 'outline'} onClick={() => setConfig(c => ({ ...c, solo: false }))} className="gap-1.5">
                <Swords className="h-4 w-4" />双人对战
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2"><Swords className="h-4 w-4 text-emerald-500" />{config.solo ? '我方职业' : '双方职业'}</CardTitle>
            <CardDescription className="text-xs">{config.solo ? '选择我的主战者职业，面板会同步标注' : '选择双方主战者职业，对局面板会同步标注'}</CardDescription>
          </CardHeader>
          <CardContent className="pt-0 space-y-2">
            {config.solo && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200/70 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/15 px-2.5 py-2">
                <Button size="sm" variant="outline" onClick={() => setIdentifyOpen(true)} className="gap-1.5 shrink-0">
                  <ScanLine className="h-4 w-4 text-emerald-500" />识别主战者
                </Button>
                {identifiedLeader ? (
                  <div className="flex items-center gap-1.5 min-w-0">
                    {proxiedImageUrl(identifiedLeader.images?.[0]) && (
                      <img src={proxiedImageUrl(identifiedLeader.images?.[0])} alt="" className="h-9 w-7 object-contain rounded shrink-0"
                        onError={(e) => { const img = e.currentTarget; if (!img.src.endsWith('/card-placeholder.svg')) img.src = '/card-placeholder.svg' }} />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{identifiedLeader.itemName}</div>
                      <div className="text-[10px] text-muted-foreground truncate">
                        职业 {config.professions[1]}{identifiedLeader.isLinkage ? ` · 联动(${identifiedLeader.linkageIp || identifiedLeader.setName})` : ''}
                      </div>
                    </div>
                    <button onClick={() => setIdentifiedLeader(null)} className="ml-auto text-[10px] text-muted-foreground hover:text-rose-500 shrink-0">清除</button>
                  </div>
                ) : (
                  <span className="text-[11px] text-muted-foreground">上传卡图或截图，自动识别主战者并带出职业</span>
                )}
              </div>
            )}
            {(config.solo ? ([1] as PlayerIdx[]) : ([0, 1] as PlayerIdx[])).map(p => (
              <div key={p} className="space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`text-xs font-semibold w-10 shrink-0 ${p === 0 ? 'text-rose-600 dark:text-rose-400' : 'text-indigo-600 dark:text-indigo-400'}`}>
                    {playerName(p)}
                  </span>
                  {SVE_BASE_PROFESSIONS.map(prof => (
                    <Button
                      key={prof} size="sm"
                      variant={config.professions[p] === prof ? 'default' : 'outline'}
                      className="h-7 text-[11px] px-2.5"
                      onClick={() => setProfession(p, prof)}
                    >
                      {prof}
                    </Button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pl-10">
                  <span className="text-[10px] text-muted-foreground shrink-0">联动 IP</span>
                  {SVE_LINKAGE_PROFESSIONS.map(prof => (
                    <Button
                      key={prof} size="sm"
                      variant={config.professions[p] === prof ? 'default' : 'outline'}
                      className="h-7 text-[11px] px-2.5"
                      onClick={() => setProfession(p, prof)}
                    >
                      {prof}
                    </Button>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2"><Crown className="h-4 w-4 text-amber-500" />{config.solo ? '我方先后攻' : '先攻方'}</CardTitle>
            <CardDescription className="text-xs">{config.solo ? '单人练习按先后攻获得对应的 PP 与进化点' : '可用骰子决定；后攻方通常获得更多进化点'}</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="grid grid-cols-2 gap-2">
              <Button variant={config.first === 1 ? 'default' : 'outline'} onClick={() => setConfig(c => ({ ...c, first: 1 }))}>
                <Check className={`h-4 w-4 mr-1 ${config.first === 1 ? '' : 'opacity-0'}`} />我方先攻
              </Button>
              <Button variant={config.first === 0 ? 'default' : 'outline'} onClick={() => setConfig(c => ({ ...c, first: 0 }))}>
                <Check className={`h-4 w-4 mr-1 ${config.first === 0 ? '' : 'opacity-0'}`} />{config.solo ? '我方后攻' : '对手先攻'}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2"><Zap className="h-4 w-4 text-violet-500" />对局参数</CardTitle>
            <CardDescription className="text-xs">按实体卡规则预设，数值可直接点击输入修改</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="grid grid-cols-2 gap-2.5">
              <SetupStepper label="初始体力" value={config.hp} min={1} max={99} onChange={v => setConfig(c => ({ ...c, hp: v }))} />
              <SetupStepper label="后攻进化点 EP" value={config.secondEp} max={20} onChange={v => setConfig(c => ({ ...c, secondEp: v }))} />
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
              规则速记：体力降至 0 判负 · <b>双方第 1 回合均为 1 PP</b>（先后攻一致），之后最大 PP 每回合 +1（上限 10）；后攻补偿为多抽 1 张牌 + 3 EP · <b>主动进化</b>每回合 1 次，先攻后攻都有，支付 1 PP（不足会提示）；<b>进化点 EP</b> 是点数资源，只有后攻获得（先攻 0），可代替 1 PP、每回合最多用 1 点 · 超进化点每方每局 1 次，先攻第 7 回合起、后攻第 6 回合起可用，不消耗 EP。
            </p>
          </CardContent>
        </Card>

        <div className="flex justify-center">
          <Button size="lg" onClick={startBattle} className="gap-2 px-8">
            <Play className="h-4 w-4" />开始对局
          </Button>
        </div>
        <DiceDialog />
        <LeaderIdentifyDialog open={identifyOpen} onOpenChange={setIdentifyOpen} onPick={onLeaderPicked} />
      </div>
    )
  }

  // ---------- 对战界面 ----------
  return (
    <div className={isFullscreen ? 'fixed inset-0 bg-background z-50 overflow-y-auto p-3' : 'space-y-2'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" className="rounded-xl shadow-sm" onClick={backToSetup} title="返回设置">
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-md flex items-center justify-center">
            <Swords className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-sm font-bold leading-tight">影之诗进化对决 · {battle.solo ? '单人练习' : '对战工具'}</h1>
            <p className="text-[11px] text-muted-foreground">
              {battle.solo
                ? `单人练习 · 我方${battle.first === 1 ? '先攻' : '后攻'} · 第 ${battle.players[1].turns} 回合`
                : `${battle.first === 1 ? '我方' : '对手'}先攻 · 我方第 ${battle.players[1].turns} 回合 / 对手第 ${battle.players[0].turns} 回合 · ${playerName(battle.active)}行动中`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <DiceButton />
          <div className="h-6 w-px bg-border mx-0.5" />
          <Button variant="outline" size="icon" className="rounded-xl" onClick={undo} disabled={historyIndex < 0} title="撤销上一步">
            <Undo2 className="w-4 h-4" />
          </Button>
          <Button variant="outline" size="icon" className="rounded-xl" onClick={redo} disabled={historyIndex >= actions.length - 1} title="重做">
            <Redo2 className="w-4 h-4" />
          </Button>
          <Button variant="outline" size="sm" className="rounded-xl" onClick={() => setHistoryOpen(true)}>
            <History className="w-3.5 h-3.5 mr-1" />记录{actions.length > 0 ? ` (${actions.length})` : ''}
          </Button>
          <div className="h-6 w-px bg-border mx-0.5" />
          <Button variant="outline" size="icon" className="rounded-xl" onClick={() => setIsFullscreen(!isFullscreen)} title={isFullscreen ? '退出全屏' : '全屏'}>
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </Button>
          <Button variant="outline" size="sm" className="rounded-xl" onClick={resetBattle}>
            <RotateCcw className="w-3.5 h-3.5 mr-1" />重置
          </Button>
        </div>
      </div>

      <div className="max-w-2xl mx-auto space-y-1.5">
        {battle.solo && identifiedLeader && (
          <div className="flex flex-col items-center gap-1 py-1">
            {proxiedImageUrl(identifiedLeader.images?.[0]) && (
              <img
                src={proxiedImageUrl(identifiedLeader.images?.[0])}
                alt={identifiedLeader.itemName}
                className="h-40 w-auto max-w-full object-contain rounded-lg drop-shadow-md"
                onError={(e) => { const img = e.currentTarget; if (!img.src.endsWith('/card-placeholder.svg')) img.src = '/card-placeholder.svg' }}
              />
            )}
            <div className="text-[11px] font-medium text-muted-foreground">
              {identifiedLeader.itemName} · {battle.professions[1]}{identifiedLeader.isLinkage ? ` · 联动(${identifiedLeader.linkageIp || identifiedLeader.setName})` : ''}
            </div>
          </div>
        )}
        {!battle.solo && <PlayerPanel p={0} />}
        <div className="flex items-center gap-2 py-0.5">
          <Separator className="flex-1" />
          <div className="flex items-center gap-2">
            {!battle.solo && <span className="text-[11px] font-bold tracking-widest text-muted-foreground">VS</span>}
            <Button size="sm" className="gap-1 h-8" onClick={battle.solo ? nextSoloTurn : endTurn}>
              <Play className="h-3.5 w-3.5" />{battle.solo ? '下一回合' : '结束回合'}
            </Button>
            {battle.solo
              ? <span className="text-[11px] text-muted-foreground">我方 T{battle.players[1].turns} · 点击推进自己的回合</span>
              : <span className="text-[11px] text-muted-foreground">我方 T{battle.players[1].turns} · 对手 T{battle.players[0].turns}</span>}
          </div>
          <Separator className="flex-1" />
        </div>
        <PlayerPanel p={1} />
      </div>

      <DiceDialog />
      <HistoryDialog />
    </div>
  )
}
