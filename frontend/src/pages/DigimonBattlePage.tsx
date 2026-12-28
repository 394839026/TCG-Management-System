import { useState, useRef, useEffect } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import {
  Swords, Brain, RotateCcw,
  Maximize, Minimize, History, Undo2, Redo2, Clock,
  ChevronRight, Crown, Flag, BookOpen, Zap,
} from 'lucide-react'

/**
 * 数码宝贝卡牌对战 · 极简记录工具（纯前端状态，不做持久化）。
 *
 * 只记录两项内容，无回合开始 / 结束概念：
 * - 先后手（first）：我方先攻或对手先攻。
 * - 内存值（memory）：双方共用一条刻度，范围 -10～+10，
 *   显示为我方 10 9 8 7 6 5 4 3 2 1 0 1 2 3 4 5 6 7 8 9 10 对方。
 *   负数为我方侧，正数为对方侧，0 居中；没有各自独立的内存条。
 */

type PlayerIdx = 0 | 1

interface DmState {
  memory: number // -10（我方 10）～ 0 ～ +10（对方 10）
  first: PlayerIdx
}

interface DmAction {
  id: number
  time: number
  description: string
  after: DmState
}

const MEMORY_LIMIT = 10
const SLOTS = Array.from({ length: MEMORY_LIMIT * 2 + 1 }, (_, i) => i - MEMORY_LIMIT)
const playerName = (p: PlayerIdx) => (p === 0 ? '对手' : '我方')
const clampMemory = (v: number) => Math.max(-MEMORY_LIMIT, Math.min(MEMORY_LIMIT, Math.round(v)))
const memoryLabel = (v: number) => (v < 0 ? `我方 ${-v}` : v > 0 ? `对方 ${v}` : '0')

const TECH_STYLES = `
.dm-tech-btn { position: relative; overflow: hidden; transition: all .18s ease; }
.dm-tech-btn::after {
  content: ''; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(115deg, transparent 32%, rgba(255,255,255,.22) 50%, transparent 68%);
  transform: translateX(-130%); transition: transform .48s ease;
}
.dm-tech-btn:hover::after { transform: translateX(130%); }
.dm-tech-btn:hover { box-shadow: 0 0 14px rgba(6,182,212,.32); border-color: rgba(34,211,238,.65); }
.dm-tech-action {
  background: linear-gradient(110deg, #06b6d4 0%, #2563eb 52%, #7c3aed 100%);
  border: 1px solid rgba(255,255,255,.28);
  box-shadow: 0 0 16px rgba(37,99,235,.45), inset 0 1px 0 rgba(255,255,255,.32);
  color: #fff;
}
.dm-tech-action:hover {
  background: linear-gradient(110deg, #22d3ee 0%, #3b82f6 52%, #8b5cf6 100%);
  box-shadow: 0 0 24px rgba(59,130,246,.7), inset 0 1px 0 rgba(255,255,255,.45);
  filter: brightness(1.05);
}
.dm-tech-selected-cyan {
  box-shadow: 0 0 0 1px rgba(6,182,212,.75), 0 0 16px rgba(6,182,212,.45), inset 0 0 10px rgba(255,255,255,.22);
}
.dm-tech-selected-rose {
  box-shadow: 0 0 0 1px rgba(244,63,94,.75), 0 0 16px rgba(244,63,94,.45), inset 0 0 10px rgba(255,255,255,.22);
}
.dm-tech-selected-core {
  box-shadow: 0 0 0 1px rgba(139,92,246,.8), 0 0 18px rgba(139,92,246,.5), inset 0 0 10px rgba(255,255,255,.25);
}
.dm-tech-slot {
  position: relative; transition: transform .15s ease, box-shadow .15s ease, background .15s ease;
}
.dm-tech-slot:hover { transform: translateY(-2px); }
.dm-tech-slot-active { transform: translateY(-3px) scale(1.1); z-index: 10; }
.dm-tech-slot-active::before {
  content: ''; position: absolute; left: 50%; top: -6px; width: 5px; height: 5px;
  margin-left: -2.5px; border-radius: 9999px; background: #fff;
  box-shadow: 0 0 8px 2px rgba(255,255,255,.85);
}
.dm-tech-rail {
  background-image:
    linear-gradient(90deg, rgba(6,182,212,.09) 0%, transparent 48%, transparent 52%, rgba(244,63,94,.09) 100%),
    repeating-linear-gradient(90deg, transparent 0, transparent 23px, rgba(148,163,184,.07) 23px, rgba(148,163,184,.07) 24px);
}
`

export function DigimonBattlePage() {
  const [state, setState] = useState<DmState>({ memory: 0, first: 1 })
  const [actions, setActions] = useState<DmAction[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [rulesOpen, setRulesOpen] = useState(false)
  const [diceResult, setDiceResult] = useState<number | null>(null)
  const [diceOpen, setDiceOpen] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  const stateRef = useRef(state)
  const historyIndexRef = useRef(historyIndex)
  const initialRef = useRef<DmState>({ memory: 0, first: 1 })
  useEffect(() => { stateRef.current = state }, [state])
  useEffect(() => { historyIndexRef.current = historyIndex }, [historyIndex])

  const commit = (updater: (prev: DmState) => DmState, description: string) => {
    const next = updater(stateRef.current)
    stateRef.current = next
    setState(next)
    setActions(prev => {
      const trimmed = prev.slice(0, historyIndexRef.current + 1)
      const updated = [...trimmed, {
        id: Date.now() + Math.random(), time: Date.now(), description, after: next,
      }]
      historyIndexRef.current = updated.length - 1
      setHistoryIndex(updated.length - 1)
      return updated
    })
  }

  const jumpToAction = (index: number) => {
    const target = actions[index]
    if (!target) return
    stateRef.current = target.after
    setState(target.after)
    historyIndexRef.current = index
    setHistoryIndex(index)
  }

  const jumpToStart = () => {
    if (!initialRef.current) return
    stateRef.current = initialRef.current
    setState(initialRef.current)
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

  const reset = () => {
    if (!initialRef.current) return
    stateRef.current = initialRef.current
    setState(initialRef.current)
    setActions([])
    setHistoryIndex(-1)
    historyIndexRef.current = -1
  }

  const setFirst = (first: PlayerIdx) => {
    if (first === stateRef.current.first) return
    commit(prev => ({ ...prev, first }), `先攻 → ${playerName(first)}`)
  }

  const setMemory = (raw: number) => {
    const next = clampMemory(raw)
    if (next === stateRef.current.memory) return
    commit(prev => ({ ...prev, memory: next }), `内存值 → ${memoryLabel(next)}`)
  }

  const rollDice = () => {
    const result = Math.floor(Math.random() * 6) + 1
    setDiceResult(result)
    setDiceOpen(true)
  }

  const toolBtn = 'dm-tech-btn rounded-xl border-border/70 hover:border-cyan-400/60 hover:shadow-[0_0_12px_rgba(6,182,212,.3)]'

  const HistoryDialog = () => (
    <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
      <DialogContent className="sm:max-w-lg max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><History className="w-5 h-5" />操作记录</DialogTitle>
          <DialogDescription>仅记录先后手与内存值变更，点击任意记录可回溯</DialogDescription>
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
              <div className="text-sm font-medium">初始状态</div>
              <div className="text-xs text-muted-foreground">{initialRef.current.first === 1 ? '我方' : '对手'}先攻 · 内存值 0</div>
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

  const DiceDialog = () => (
    <Dialog open={diceOpen} onOpenChange={setDiceOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-center text-2xl">骰子结果</DialogTitle>
          <DialogDescription className="text-center">可用于决定先后手</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-center py-6">
          <div className="text-7xl font-bold bg-gradient-to-r from-cyan-500 via-blue-500 to-violet-500 bg-clip-text text-transparent animate-bounce">{diceResult}</div>
        </div>
        <div className="flex justify-center gap-2">
          <Button
            className="dm-tech-btn"
            variant="outline"
            onClick={() => { setFirst((diceResult ?? 1) % 2 === 0 ? 0 : 1); setDiceOpen(false) }}
          >
            设为{(diceResult ?? 1) % 2 === 0 ? '对手' : '我方'}先攻
          </Button>
          <Button className="dm-tech-action" onClick={() => setDiceOpen(false)}>确定</Button>
        </div>
      </DialogContent>
    </Dialog>
  )

  const RulesDialog = () => (
    <Dialog open={rulesOpen} onOpenChange={setRulesOpen}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><BookOpen className="w-5 h-5 text-cyan-500" />数码宝贝对战记录说明</DialogTitle>
          <DialogDescription>本工具只记录先后手与内存值，不记录其他数值</DialogDescription>
        </DialogHeader>
        <div className="space-y-2.5 text-sm text-muted-foreground leading-relaxed">
          <p><b className="text-foreground">先后手</b>：直接选择我方先攻或对手先攻，也可用骰子决定；双方面板显示先攻 / 后攻标记。</p>
          <p><b className="text-foreground">内存值</b>：双方共用一条刻度，从我方 10 经 0 到对方 10，没有各自独立的内存条。出牌消耗或效果回复时，直接点击对应刻度移动标记即可。</p>
        </div>
      </DialogContent>
    </Dialog>
  )

  return (
    <div className={isFullscreen ? 'fixed inset-0 bg-background z-50 overflow-y-auto p-3' : 'space-y-2'}>
      <style>{TECH_STYLES}</style>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-cyan-500 via-blue-500 to-violet-600 shadow-[0_0_14px_rgba(59,130,246,.45)] flex items-center justify-center">
            <Swords className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-sm font-bold bg-gradient-to-r from-cyan-500 via-blue-500 to-violet-500 bg-clip-text text-transparent">数码宝贝 · 对战工具</h1>
            <p className="text-[11px] text-muted-foreground">只记录先后手与内存值</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="premium" size="icon" onClick={rollDice}
            className="dm-tech-btn h-10 w-10 rounded-xl text-xl shadow-lg hover:scale-105 transition-all"
            title="掷骰子决定先后手"
          >🎲</Button>
          <div className="h-6 w-px bg-border mx-0.5" />
          <Button className={toolBtn} variant="outline" size="icon" onClick={undo} disabled={historyIndex < 0} title="撤销上一步">
            <Undo2 className="w-4 h-4" />
          </Button>
          <Button className={toolBtn} variant="outline" size="icon" onClick={redo} disabled={historyIndex >= actions.length - 1} title="重做">
            <Redo2 className="w-4 h-4" />
          </Button>
          <Button className={toolBtn} variant="outline" size="sm" onClick={() => setHistoryOpen(true)}>
            <History className="w-3.5 h-3.5 mr-1" />记录{actions.length > 0 ? ` (${actions.length})` : ''}
          </Button>
          <Button className={toolBtn} variant="outline" size="icon" onClick={() => setRulesOpen(true)} title="记录说明">
            <BookOpen className="w-4 h-4" />
          </Button>
          <div className="h-6 w-px bg-border mx-0.5" />
          <Button className={toolBtn} variant="outline" size="icon" onClick={() => setIsFullscreen(!isFullscreen)} title={isFullscreen ? '退出全屏' : '全屏'}>
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </Button>
          <Button className={toolBtn} variant="outline" size="sm" onClick={reset}>
            <RotateCcw className="w-3.5 h-3.5 mr-1" />重置
          </Button>
        </div>
      </div>

      <div className="max-w-3xl mx-auto space-y-2">
        {/* 先后手 */}
        <Card className="border-cyan-300/40 dark:border-cyan-800/50 shadow-[0_0_20px_rgba(6,182,212,.08)]">
          <CardHeader className="pb-2 px-3 pt-2.5 flex flex-row items-center justify-between gap-2 space-y-0">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <Crown className="h-4 w-4 text-amber-500" />先后手
            </CardTitle>
            <span className="text-[10px] font-mono tracking-wider text-muted-foreground">FIRST PLAYER</span>
          </CardHeader>
          <CardContent className="px-3 pb-3 pt-0 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <Button
                className={`dm-tech-btn ${state.first === 1 ? 'dm-tech-selected-cyan border-cyan-400/80' : ''}`}
                variant={state.first === 1 ? 'default' : 'outline'} onClick={() => setFirst(1)}
              >
                <Zap className={`h-4 w-4 mr-1 ${state.first === 1 ? '' : 'opacity-0'}`} />我方先攻
              </Button>
              <Button
                className={`dm-tech-btn ${state.first === 0 ? 'dm-tech-selected-rose border-rose-400/80' : ''}`}
                variant={state.first === 0 ? 'default' : 'outline'} onClick={() => setFirst(0)}
              >
                <Zap className={`h-4 w-4 mr-1 ${state.first === 0 ? '' : 'opacity-0'}`} />对手先攻
              </Button>
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <div className="rounded-lg border border-cyan-200/70 dark:border-cyan-900/60 bg-cyan-50/40 dark:bg-cyan-950/20 px-3 py-1.5 flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-cyan-700 dark:text-cyan-300 flex items-center gap-1.5"><Swords className="h-3.5 w-3.5" />我方</span>
                <Badge variant={state.first === 1 ? 'default' : 'outline'} className="text-[10px] px-1.5 py-0 gap-1">
                  {state.first === 1 ? <Crown className="h-3 w-3" /> : <Flag className="h-3 w-3" />}
                  {state.first === 1 ? '先攻' : '后攻'}
                </Badge>
              </div>
              <span className="text-[10px] font-mono font-bold tracking-widest text-muted-foreground">VS</span>
              <div className="rounded-lg border border-rose-200/70 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 px-3 py-1.5 flex items-center justify-between gap-2">
                <Badge variant={state.first === 0 ? 'default' : 'outline'} className="text-[10px] px-1.5 py-0 gap-1">
                  {state.first === 0 ? <Crown className="h-3 w-3" /> : <Flag className="h-3 w-3" />}
                  {state.first === 0 ? '先攻' : '后攻'}
                </Badge>
                <span className="text-sm font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">对手<Swords className="h-3.5 w-3.5" /></span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 共用内存值刻度：我方 10 → 0 → 对方 10 */}
        <Card className="shadow-[0_0_22px_rgba(6,182,212,.08)] border-violet-300/40 dark:border-violet-800/50">
          <CardHeader className="pb-2 px-3 pt-2.5 flex flex-row items-center justify-between gap-2 space-y-0">
            <CardTitle className="text-sm flex items-center gap-2">
              <Brain className="h-4 w-4 text-violet-500" />内存值
              <Badge variant="outline" className="text-xs font-mono font-bold tabular-nums px-2 py-0 border-cyan-400/60 text-cyan-700 dark:text-cyan-300">
                {memoryLabel(state.memory)}
              </Badge>
            </CardTitle>
            <span className="text-[10px] font-mono tracking-wider text-muted-foreground">MEMORY GAUGE</span>
          </CardHeader>
          <CardContent className="px-3 pb-3 pt-0 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-mono font-semibold px-0.5">
              <span className="text-cyan-700 dark:text-cyan-300">← 我方 10</span>
              <span className="text-violet-600 dark:text-violet-300">0</span>
              <span className="text-rose-700 dark:text-rose-300">对方 10 →</span>
            </div>
            <div className="dm-tech-rail rounded-lg p-1.5 overflow-x-auto border border-border/50">
              <div
                className="grid gap-1 min-w-[504px]"
                style={{ gridTemplateColumns: `repeat(${SLOTS.length}, minmax(0, 1fr))` }}
              >
                {SLOTS.map(slot => {
                  const selected = state.memory === slot
                  const side = slot < 0 ? 'mine' : slot > 0 ? 'theirs' : 'center'
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setMemory(slot)}
                      aria-label={`内存值 ${memoryLabel(slot)}`}
                      aria-pressed={selected}
                      className={`dm-tech-slot h-11 rounded-md border font-mono text-xs font-bold tabular-nums ${
                        selected
                          ? `dm-tech-slot-active ${
                              side === 'mine'
                                ? 'dm-tech-selected-cyan border-cyan-400 bg-gradient-to-b from-cyan-400 to-cyan-600 text-white'
                                : side === 'theirs'
                                  ? 'dm-tech-selected-rose border-rose-400 bg-gradient-to-b from-rose-400 to-rose-600 text-white'
                                  : 'dm-tech-selected-core border-violet-400 bg-gradient-to-b from-violet-400 to-violet-600 text-white'
                            }`
                          : side === 'mine'
                            ? 'border-cyan-200/70 dark:border-cyan-900/60 bg-cyan-50/60 dark:bg-cyan-950/30 text-cyan-700 dark:text-cyan-300 hover:border-cyan-400 hover:shadow-[0_0_10px_rgba(6,182,212,.3)]'
                            : side === 'theirs'
                              ? 'border-rose-200/70 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:border-rose-400 hover:shadow-[0_0_10px_rgba(244,63,94,.3)]'
                              : 'border-violet-300/70 dark:border-violet-800/60 bg-violet-50/60 dark:bg-violet-950/30 text-violet-700 dark:text-violet-300 hover:border-violet-400 hover:shadow-[0_0_10px_rgba(139,92,246,.3)]'
                      }`}
                    >
                      {Math.abs(slot)}
                    </button>
                  )
                })}
              </div>
            </div>
            <CardDescription className="text-[10px] text-center">
              点击任意刻度直接定位内存位置
            </CardDescription>
          </CardContent>
        </Card>
      </div>

      <DiceDialog />
      <HistoryDialog />
      <RulesDialog />
    </div>
  )
}
