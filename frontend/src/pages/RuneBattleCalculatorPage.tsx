import { useState, useRef, useEffect } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Swords, Zap, Sparkles, RotateCcw, Minus, Plus, Users, ArrowLeft, Trophy, Check, Star, Maximize, Minimize, History, Undo2, Redo2, Clock, ChevronRight, UserRound } from 'lucide-react'

type GameMode = 'solo' | '1v1' | '2v2' | '4player' | null
type AppStep = 'mode' | 'colors' | 'battle'

interface PlayerState {
  score: number
  mana: number
  rune1: number
  rune2: number
  coloredRunes: number
  experience: number
}

interface PlayerColorSelection {
  colors: [string, string] | [null, null]
  confirmed: boolean
}

interface BattleState {
  players: PlayerState[]
  teamScores?: [number, number] // 2v2模式的阵营分数: [红方, 绿方]
  playerColors?: PlayerColorSelection[]
}

// 单条操作记录：保存操作完成后的完整状态快照，用于回溯
interface BattleAction {
  id: number
  time: number
  description: string
  playerName?: string
  after: BattleState
}

const RUNE_COLORS = [
  { name: '红色', value: 'red', bg: 'bg-red-500', border: 'border-red-500', text: 'text-red-600' },
  { name: '黄色', value: 'yellow', bg: 'bg-yellow-500', border: 'border-yellow-500', text: 'text-yellow-600' },
  { name: '蓝色', value: 'blue', bg: 'bg-blue-500', border: 'border-blue-500', text: 'text-blue-600' },
  { name: '绿色', value: 'green', bg: 'bg-green-500', border: 'border-green-500', text: 'text-green-600' },
  { name: '紫色', value: 'purple', bg: 'bg-purple-500', border: 'border-purple-500', text: 'text-purple-600' },
  { name: '橙色', value: 'orange', bg: 'bg-orange-500', border: 'border-orange-500', text: 'text-orange-600' },
]

// 经验条每级满值（游戏风格进度条基准）
const EXP_BAR_MAX = 20

export function RuneBattleCalculatorPage() {
  const [gameMode, setGameMode] = useState<GameMode>(null)
  const [appStep, setAppStep] = useState<AppStep>('mode')
  const [battleState, setBattleState] = useState<BattleState>({
    players: [],
  })
  const [diceResult, setDiceResult] = useState<number | null>(null)
  const [diceOpen, setDiceOpen] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  // 操作记录与回溯：actions 保存每次操作完成后的状态快照，historyIndex 指向当前所处记录（-1 为初始状态）
  const [actions, setActions] = useState<BattleAction[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)
  const [historyOpen, setHistoryOpen] = useState(false)
  const battleStateRef = useRef(battleState)
  const historyIndexRef = useRef(historyIndex)
  useEffect(() => { battleStateRef.current = battleState }, [battleState])
  useEffect(() => { historyIndexRef.current = historyIndex }, [historyIndex])

  // 统一的状态提交：计算新状态 → 更新界面 → 记录操作（撤销后产生新操作时截断未来分支）
  const commitState = (
    updater: (prev: BattleState) => BattleState,
    description: string,
    playerName?: string,
  ) => {
    const next = updater(battleStateRef.current)
    battleStateRef.current = next
    setBattleState(next)
    setActions(prev => {
      const trimmed = prev.slice(0, historyIndexRef.current + 1)
      const updated = [...trimmed, {
        id: Date.now() + Math.random(),
        time: Date.now(),
        description,
        playerName,
        after: next,
      }]
      historyIndexRef.current = updated.length - 1
      setHistoryIndex(updated.length - 1)
      return updated
    })
  }

  // 回溯到指定记录：恢复该操作完成后的状态
  const jumpToAction = (index: number) => {
    const target = actions[index]
    if (!target) return
    battleStateRef.current = target.after
    setBattleState(target.after)
    historyIndexRef.current = index
    setHistoryIndex(index)
  }

  // 回到初始状态（操作开始前）
  const jumpToStart = () => {
    // 从第一条记录的操作前快照恢复：若第一条记录存在，其 after 是第一次操作后的状态；
    // 初始状态需要从 selectMode 的干净状态推导，这里用第一条记录重建：直接清零
    const resetState: BattleState = {
      players: battleState.players.map(() => ({
        score: 0, mana: 0, rune1: 0, rune2: 0, coloredRunes: 0, experience: 0,
      })),
      teamScores: battleState.teamScores ? [0, 0] : undefined,
      playerColors: battleState.playerColors,
    }
    battleStateRef.current = resetState
    setBattleState(resetState)
    historyIndexRef.current = -1
    setHistoryIndex(-1)
  }

  const undo = () => {
    if (historyIndex < 0) return
    if (historyIndex === 0) {
      jumpToStart()
      return
    }
    jumpToAction(historyIndex - 1)
  }

  const redo = () => {
    if (historyIndex >= actions.length - 1) return
    jumpToAction(historyIndex + 1)
  }

  const playerThemes = [
    { border: 'border-red-200', bg: 'bg-red-50/50', text: 'text-red-700', score: 'text-red-600' },
    { border: 'border-green-200', bg: 'bg-green-50/50', text: 'text-green-700', score: 'text-green-600' },
    { border: 'border-blue-200', bg: 'bg-blue-50/50', text: 'text-blue-700', score: 'text-blue-600' },
    { border: 'border-purple-200', bg: 'bg-purple-50/50', text: 'text-purple-700', score: 'text-purple-600' },
  ]

  const getPlayerNames = (mode: GameMode) => {
    if (mode === 'solo') return ['我方']
    if (mode === '1v1') return ['对手', '我方']
    if (mode === '2v2') return ['红方1', '红方2', '绿方1', '绿方2']
    return ['玩家1', '玩家2', '玩家3', '玩家4']
  }

  const selectMode = (mode: GameMode) => {
    let playerCount = 2
    if (mode === 'solo') {
      playerCount = 1
    } else if (mode === '2v2' || mode === '4player') {
      playerCount = 4
    }
    const players: PlayerState[] = []
    const playerColors: PlayerColorSelection[] = []
    for (let i = 0; i < playerCount; i++) {
      players.push({
        score: 0,
        mana: 0,
        rune1: 0,
        rune2: 0,
        coloredRunes: 0,
        experience: 0,
      })
      playerColors.push({
        colors: [null, null],
        confirmed: false,
      })
    }
    setBattleState({ 
      players,
      teamScores: mode === '2v2' ? [0, 0] : undefined,
      playerColors,
    })
    setGameMode(mode)
    setAppStep('colors')
    // 新对局清空操作记录
    setActions([])
    setHistoryIndex(-1)
    historyIndexRef.current = -1
  }

  const toggleColor = (playerIndex: number, colorValue: string) => {
    setBattleState(prev => {
      if (!prev.playerColors) return prev
      
      const newPlayerColors = [...prev.playerColors]
      const playerColor = { ...newPlayerColors[playerIndex] }
      const currentColors = [...playerColor.colors]
      
      // 如果颜色已选，取消选择
      if (currentColors.includes(colorValue)) {
        const index = currentColors.indexOf(colorValue)
        currentColors[index] = null
      } 
      // 如果有空位，添加颜色
      else if (currentColors.includes(null)) {
        const emptyIndex = currentColors.indexOf(null)
        currentColors[emptyIndex] = colorValue
      }
      // 已满，替换第一个
      else {
        currentColors[0] = colorValue
      }
      
      playerColor.colors = currentColors as [string, string] | [null, null]
      newPlayerColors[playerIndex] = playerColor
      
      return { ...prev, playerColors: newPlayerColors }
    })
  }

  const confirmPlayerColors = (playerIndex: number) => {
    setBattleState(prev => {
      if (!prev.playerColors) return prev
      const newPlayerColors = [...prev.playerColors]
      newPlayerColors[playerIndex] = {
        ...newPlayerColors[playerIndex],
        confirmed: true,
      }
      return { ...prev, playerColors: newPlayerColors }
    })
  }

  const allColorsConfirmed = () => {
    if (!battleState.playerColors) return false
    return battleState.playerColors.every(pc => pc.confirmed && pc.colors[0] && pc.colors[1])
  }

  const startBattle = () => {
    if (allColorsConfirmed()) {
      setAppStep('battle')
    }
  }

  const goBack = () => {
    if (appStep === 'colors') {
      setAppStep('mode')
      setGameMode(null)
    } else if (appStep === 'battle') {
      setAppStep('colors')
    }
  }

  const resetBattle = () => {
    if (!gameMode) return
    selectMode(gameMode)
  }

  const ColorSelectionCard = ({ playerIndex, playerName, is2v2 = false }: { playerIndex: number; playerName: string; is2v2?: boolean }) => {
    const playerColor = battleState.playerColors?.[playerIndex]
    const theme = is2v2 ? 
      (playerIndex < 2 ? playerThemes[0] : playerThemes[1]) : 
      playerThemes[playerIndex]

    if (!playerColor) return null

    const selectedColors = playerColor.colors.filter(c => c !== null)
    const canConfirm = selectedColors.length === 2

    return (
      <Card className={`${theme.border} ${theme.bg}`}>
        <CardHeader className="pb-1 pt-3">
          <div className="flex items-center justify-between">
            <CardTitle className={`${theme.text} flex items-center gap-2 text-base`}>
              <Swords className="w-4 h-4" />
              {playerName}
            </CardTitle>
            {playerColor.confirmed && (
              <Badge variant="default" className="bg-green-500">
                <Check className="w-3 h-3 mr-1" />
                已确认
              </Badge>
            )}
          </div>
          <CardDescription>选择两个符能颜色</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 pt-2">
          {/* 已选颜色显示 */}
          <div className="flex items-center justify-center gap-2">
            {[0, 1].map(index => (
              <div key={index} className="w-9 h-9 rounded-full border-2 border-dashed border-gray-300 flex items-center justify-center">
                {playerColor.colors[index] ? (
                  <div 
                    className={`w-7 h-7 rounded-full ${RUNE_COLORS.find(c => c.value === playerColor.colors[index])?.bg}`}
                  />
                ) : (
                  <span className="text-gray-400">?</span>
                )}
              </div>
            ))}
          </div>

          {!playerColor.confirmed && (
            <>
              {/* 颜色选择按钮 */}
              <div className="grid grid-cols-3 gap-2">
                {RUNE_COLORS.map(color => {
                  const isSelected = (playerColor.colors as string[]).includes(color.value)
                  return (
                    <Button
                      key={color.value}
                      variant={isSelected ? "default" : "outline"}
                      className={`h-9 text-xs ${isSelected ? color.bg : ''}`}
                      onClick={() => toggleColor(playerIndex, color.value)}
                    >
                      <div className={`w-4 h-4 rounded-full ${color.bg} mr-2`} />
                      {color.name}
                    </Button>
                  )
                })}
              </div>

              {/* 确认按钮 */}
              <Button 
                className="w-full" 
                disabled={!canConfirm}
                onClick={() => confirmPlayerColors(playerIndex)}
              >
                确认颜色
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    )
  }

  const FIELD_LABELS: Partial<Record<keyof PlayerState, string>> = {
    experience: '经验值', score: '分数', mana: '法力',
    rune1: '符能1', rune2: '符能2', coloredRunes: '总符能',
  }

  const updatePlayerValue = (playerIndex: number, field: keyof PlayerState, delta: number) => {
    const playerName = getPlayerNames(gameMode)[playerIndex] || `玩家${playerIndex + 1}`
    commitState(prev => ({
      ...prev,
      players: prev.players.map((player, idx) => {
        if (idx === playerIndex) {
          let updates: Partial<PlayerState> = {}
          const newValue = Math.max(0, player[field] + delta)
          updates[field] = newValue

          // 如果修改的是符能，需要更新总符能
          if (field === 'rune1' || field === 'rune2') {
            const otherRuneField = field === 'rune1' ? 'rune2' : 'rune1'
            const totalRunes = newValue + player[otherRuneField]
            let newColoredRunes
            if (delta > 0) {
              newColoredRunes = Math.max(player.coloredRunes, totalRunes)
            } else {
              newColoredRunes = Math.max(totalRunes, player.coloredRunes + delta)
            }
            updates.coloredRunes = newColoredRunes
          }

          return { ...player, ...updates }
        }
        return player
      }),
    }), `${playerName} ${FIELD_LABELS[field] || field} ${delta > 0 ? '+' : ''}${delta}`, playerName)
  }

  const setPlayerValue = (playerIndex: number, field: keyof PlayerState, value: number) => {
    setBattleState(prev => ({
      ...prev,
      players: prev.players.map((player, idx) => {
        if (idx === playerIndex) {
          let newColoredRunes = player.coloredRunes
          // 如果修改的是符能，需要检查并更新总符能
          if (field === 'rune1' || field === 'rune2') {
            const otherRuneField = field === 'rune1' ? 'rune2' : 'rune1'
            const newValue = Math.max(0, value)
            const totalRunes = newValue + player[otherRuneField]
            const oldValue = player[field]
            const delta = newValue - oldValue
            // 如果是增加符能，确保总符能不小于当前符能总量
            // 如果是减少符能，总符能也要相应减少
            if (delta > 0) {
              newColoredRunes = Math.max(player.coloredRunes, totalRunes)
            } else {
              newColoredRunes = Math.max(totalRunes, player.coloredRunes + delta)
            }
          }
          // 如果修改的是总符能，确保不小于当前符能总量
          if (field === 'coloredRunes') {
            const totalRunes = player.rune1 + player.rune2
            newColoredRunes = Math.max(value, totalRunes)
          }
          return {
            ...player,
            [field]: field === 'coloredRunes' ? newColoredRunes : Math.max(0, value),
            ...(field === 'rune1' || field === 'rune2' ? { coloredRunes: newColoredRunes } : {}),
          }
        }
        return player
      }),
    }))
  }

  const updateRuneValue = (playerIndex: number, runeField: 'rune1' | 'rune2', delta: number) => {
    const playerName = getPlayerNames(gameMode)[playerIndex] || `玩家${playerIndex + 1}`
    const color = battleState.playerColors?.[playerIndex]?.colors[runeField === 'rune1' ? 0 : 1]
    const colorLabel = RUNE_COLORS.find(c => c.value === color)?.name || (runeField === 'rune1' ? '符能1' : '符能2')
    commitState(prev => ({
      ...prev,
      players: prev.players.map((player, idx) => {
        if (idx === playerIndex) {
          const newValue = Math.max(0, player[runeField] + delta)
          const otherRuneField = runeField === 'rune1' ? 'rune2' : 'rune1'
          const totalRunes = newValue + player[otherRuneField]
          let newColoredRunes
          if (delta > 0) {
            newColoredRunes = Math.max(player.coloredRunes, totalRunes)
          } else {
            newColoredRunes = Math.max(totalRunes, player.coloredRunes + delta)
          }
          return {
            ...player,
            [runeField]: newValue,
            coloredRunes: newColoredRunes,
          }
        }
        return player
      }),
    }), `${playerName} ${colorLabel} ${delta > 0 ? '+' : ''}${delta}`, playerName)
  }

  const updateTotalRunes = (playerIndex: number, delta: number) => {
    const playerName = getPlayerNames(gameMode)[playerIndex] || `玩家${playerIndex + 1}`
    commitState(prev => ({
      ...prev,
      players: prev.players.map((player, idx) => {
        if (idx === playerIndex) {
          const totalRunes = player.rune1 + player.rune2
          const newValue = Math.max(totalRunes, player.coloredRunes + delta)
          return { ...player, coloredRunes: newValue }
        }
        return player
      }),
    }), `${playerName} 总符能 ${delta > 0 ? '+' : ''}${delta}`, playerName)
  }

  const updateTeamScore = (teamIndex: number, delta: number) => {
    const teamName = teamIndex === 0 ? '红方' : '绿方'
    commitState(prev => ({
      ...prev,
      teamScores: prev.teamScores ? [
        teamIndex === 0 ? Math.max(0, prev.teamScores[0] + delta) : prev.teamScores[0],
        teamIndex === 1 ? Math.max(0, prev.teamScores[1] + delta) : prev.teamScores[1],
      ] : undefined,
    }), `${teamName} 阵营分数 ${delta > 0 ? '+' : ''}${delta}`, teamName)
  }

  const setTeamScore = (teamIndex: number, value: number) => {
    setBattleState(prev => ({
      ...prev,
      teamScores: prev.teamScores ? [
        teamIndex === 0 ? Math.max(0, value) : prev.teamScores[0],
        teamIndex === 1 ? Math.max(0, value) : prev.teamScores[1],
      ] : undefined,
    }))
  }

  const rollDice = () => {
    const result = Math.floor(Math.random() * 6) + 1
    setDiceResult(result)
    setDiceOpen(true)
    // 骰子也记入操作记录（不改变战斗状态，仅保留快照）
    commitState(prev => prev, `掷骰子：${result} 点`)
  }

  const DiceButton = () => (
    <Button
      variant="premium"
      size="icon"
      onClick={rollDice}
      className="h-14 w-14 rounded-full text-2xl shadow-lg hover:shadow-xl transition-all"
    >
      🎲
    </Button>
  )

  const DiceDialog = () => (
    <Dialog open={diceOpen} onOpenChange={setDiceOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-center text-2xl">骰子结果</DialogTitle>
          <DialogDescription className="text-center">
            恭喜你掷出了以下点数！
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-center py-8">
          <div className="text-8xl font-bold bg-gradient-to-r from-yellow-500 via-orange-500 to-red-500 bg-clip-text text-transparent animate-bounce">
            {diceResult}
          </div>
        </div>
        <div className="flex justify-center">
          <Button
            variant="default"
            className="px-8"
            onClick={() => setDiceOpen(false)}
          >
            确定
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )

  // 操作记录查看与回溯对话框
  const HistoryDialog = () => (
    <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
      <DialogContent className="sm:max-w-lg max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="w-5 h-5" />
            操作记录
          </DialogTitle>
          <DialogDescription>
            共 {actions.length} 条记录，点击任意记录可回溯到该时刻的战斗状态
          </DialogDescription>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto min-h-0 space-y-1 pr-1">
          {/* 初始状态入口 */}
          <button
            type="button"
            onClick={() => { jumpToStart(); setHistoryOpen(false) }}
            className={`w-full flex items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
              historyIndex === -1 ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50'
            }`}
          >
            <div className="h-7 w-7 rounded-full bg-muted flex items-center justify-center flex-shrink-0">
              <RotateCcw className="w-3.5 h-3.5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium">初始状态</div>
              <div className="text-xs text-muted-foreground">对局开始，所有数值归零</div>
            </div>
            {historyIndex === -1 && <Badge variant="default">当前</Badge>}
          </button>

          {actions.map((action, index) => (
            <button
              key={action.id}
              type="button"
              onClick={() => { jumpToAction(index); setHistoryOpen(false) }}
              className={`w-full flex items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                historyIndex === index ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50'
              }`}
            >
              <div className="h-7 w-7 rounded-full bg-muted flex items-center justify-center text-xs font-semibold flex-shrink-0">
                {index + 1}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium truncate">{action.description}</div>
                <div className="text-xs text-muted-foreground flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {new Date(action.time).toLocaleTimeString('zh-CN', { hour12: false })}
                  {action.playerName && <span>· {action.playerName}</span>}
                </div>
              </div>
              {historyIndex === index ? (
                <Badge variant="default">当前</Badge>
              ) : (
                <ChevronRight className="w-4 h-4 text-muted-foreground" />
              )}
            </button>
          ))}
          {actions.length === 0 && (
            <div className="py-8 text-center text-muted-foreground text-sm">暂无操作记录</div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )

  // 通用数值步进器：[-] 数字显示屏 [+]，数字独立成区、按钮两侧，符合游戏计分器操作习惯
  const StepperControl = ({
    value,
    onDec,
    onInc,
    disableDec = false,
    compact = false,
    valueClassName = '',
    buttonClassName = '',
  }: {
    value: number
    onDec: () => void
    onInc: () => void
    disableDec?: boolean
    compact?: boolean
    valueClassName?: string
    buttonClassName?: string
  }) => (
    <div className="flex items-center gap-1.5">
      <Button
        variant="outline"
        size="icon"
        className={`${compact ? 'h-9 w-9' : 'h-12 w-12'} shrink-0 rounded-xl border-2 border-border/60 bg-background/80 text-foreground shadow-sm transition-all hover:border-primary/50 hover:bg-primary/10 hover:text-primary active:scale-95 disabled:opacity-40 disabled:hover:border-border/60 disabled:hover:bg-background/80 disabled:hover:text-foreground ${buttonClassName}`}
        onClick={onDec}
        disabled={disableDec}
      >
        <Minus className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
      </Button>
      <div
        className={`flex-1 min-w-0 flex items-center justify-center ${compact ? 'h-9 text-2xl' : 'h-12 text-4xl'} rounded-xl border border-border/60 bg-background/70 font-bold tabular-nums shadow-inner ${valueClassName}`}
      >
        {value}
      </div>
      <Button
        variant="outline"
        size="icon"
        className={`${compact ? 'h-9 w-9' : 'h-12 w-12'} shrink-0 rounded-xl border-2 border-border/60 bg-background/80 text-foreground shadow-sm transition-all hover:border-primary/50 hover:bg-primary/10 hover:text-primary active:scale-95 ${buttonClassName}`}
        onClick={onInc}
      >
        <Plus className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
      </Button>
    </div>
  )

  // 游戏风格经验条（MC 风格绿色渐变进度条 + 中央数值 + 两侧加减）
  const ExperienceBar = ({ value, playerIndex, compact = false }: { value: number; playerIndex: number; compact?: boolean }) => {
    const pct = Math.min(100, Math.max(0, (value / EXP_BAR_MAX) * 100))
    const isFull = value >= EXP_BAR_MAX
    const barH = compact ? 'h-8' : 'h-11'
    return (
      <div className={`${compact ? 'space-y-1' : 'space-y-2'} w-full`}>
        <div className="flex items-center justify-between">
          <Label className={`flex items-center gap-1.5 ${compact ? 'text-xs' : 'text-sm'}`}>
            <Star className={`${compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} text-lime-500 fill-lime-400`} />
            <span className="font-medium">经验值</span>
          </Label>
          {!compact && <span className="text-xs text-muted-foreground">每级 {EXP_BAR_MAX}</span>}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="icon"
            className={`${barH} w-9 flex-shrink-0 rounded-lg border-2 border-slate-800 bg-slate-700 text-white shadow-sm transition-all hover:bg-slate-600 active:scale-95 disabled:opacity-40`}
            onClick={() => updatePlayerValue(playerIndex, 'experience', -1)}
            disabled={value <= 0}
          >
            <Minus className="h-4 w-4" />
          </Button>
          <div
            className={`relative flex-1 overflow-hidden rounded-lg border-2 border-slate-800 bg-slate-950 shadow-inner ${barH}`}
            title={`经验值 ${value}`}
          >
            <div
              className={`absolute inset-y-0 left-0 transition-all duration-300 ${
                isFull
                  ? 'bg-gradient-to-b from-amber-300 via-yellow-400 to-amber-600'
                  : 'bg-gradient-to-b from-lime-300 via-green-500 to-green-700'
              }`}
              style={{ width: `${pct}%` }}
            >
              <div className="absolute inset-x-0 top-0 h-1/3 bg-white/25" />
              <div
                className="absolute inset-0 opacity-25"
                style={{
                  backgroundImage: 'repeating-linear-gradient(90deg, transparent 0, transparent 9px, rgba(0,0,0,0.55) 9px, rgba(0,0,0,0.55) 10px)',
                }}
              />
            </div>
            <div
              className={`absolute inset-0 flex items-center justify-center font-bold text-white ${compact ? 'text-xs' : 'text-base'}`}
              style={{ textShadow: '0 1px 2px rgba(0,0,0,0.95), 0 0 4px rgba(0,0,0,0.7)' }}
            >
              {value}
            </div>
          </div>
          <Button
            variant="outline"
            size="icon"
            className={`${barH} w-9 flex-shrink-0 rounded-lg border-2 border-slate-800 bg-slate-700 text-white shadow-sm transition-all hover:bg-slate-600 active:scale-95`}
            onClick={() => updatePlayerValue(playerIndex, 'experience', 1)}
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      </div>
    )
  }

  // 玩家卡片顶部的分数条（独占一行）
  const PlayerScoreBar = ({ playerIndex, score, compact = false }: { playerIndex: number; score: number; compact?: boolean }) => (
    <div className={`flex items-center gap-2 rounded-xl border border-amber-400/50 bg-gradient-to-r from-amber-50 to-yellow-50 dark:from-amber-500/10 dark:to-yellow-500/10 shadow-sm ${compact ? 'px-2 py-1.5' : 'px-3 py-2'}`}>
      <div className="flex items-center gap-1.5 flex-shrink-0">
        <div className="h-7 w-7 rounded-lg bg-amber-400/20 flex items-center justify-center">
          <Trophy className={`${compact ? 'h-4 w-4' : 'h-5 w-5'} text-amber-600 dark:text-amber-400`} />
        </div>
        <span className="text-xs font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap">分数</span>
      </div>
      <div className="flex-1 min-w-0">
        <StepperControl
          value={score}
          onDec={() => updatePlayerValue(playerIndex, 'score', -1)}
          onInc={() => updatePlayerValue(playerIndex, 'score', 1)}
          disableDec={score <= 0}
          compact={compact}
          valueClassName="text-amber-700 dark:text-amber-300"
          buttonClassName="hover:border-amber-400 hover:bg-amber-100 hover:text-amber-700 dark:hover:bg-amber-500/20"
        />
      </div>
    </div>
  )

  const ValueControl = ({
    label,
    value,
    playerIndex,
    field,
    icon: Icon,
    className = '',
    compact = false,
  }: {
    label: string
    value: number
    playerIndex: number
    field: keyof PlayerState
    icon: any
    className?: string
    compact?: boolean
  }) => (
    <div className={`${compact ? 'space-y-1' : 'space-y-2'} ${className}`}>
      <Label className={`flex items-center gap-1.5 text-muted-foreground ${compact ? 'text-xs' : 'text-sm'}`}>
        <div className="h-5 w-5 rounded-md bg-blue-500/15 flex items-center justify-center">
          <Icon className={`${compact ? 'h-3 w-3' : 'h-4 w-4'} text-blue-600 dark:text-blue-400`} />
        </div>
        {label}
      </Label>
      <StepperControl
        value={value}
        onDec={() => updatePlayerValue(playerIndex, field, -1)}
        onInc={() => updatePlayerValue(playerIndex, field, 1)}
        disableDec={value <= 0}
        compact={compact}
        valueClassName="text-blue-700 dark:text-blue-300"
        buttonClassName="hover:border-blue-400 hover:bg-blue-100 hover:text-blue-700 dark:hover:bg-blue-500/20"
      />
    </div>
  )

  const RuneControl = ({
    label,
    value,
    playerIndex,
    runeField,
    color,
    className = '',
    compact = false,
  }: {
    label: string
    value: number
    playerIndex: number
    runeField: 'rune1' | 'rune2'
    color: string
    className?: string
    compact?: boolean
  }) => {
    const colorData = RUNE_COLORS.find(c => c.value === color)
    const bgColor = colorData?.bg || 'bg-gray-400'
    const textColor = colorData?.text || 'text-gray-600'
    
    return (
      <div className={`${compact ? 'space-y-1' : 'space-y-2'} ${className}`}>
        <Label className={`flex items-center gap-1.5 ${textColor} ${compact ? 'text-xs' : 'text-sm'}`}>
          <div className={`${compact ? 'h-3 w-3' : 'h-4 w-4'} rounded-full ${bgColor} ring-2 ring-white/60 dark:ring-black/20`} />
          {label}
        </Label>
        <StepperControl
          value={value}
          onDec={() => updateRuneValue(playerIndex, runeField, -1)}
          onInc={() => updateRuneValue(playerIndex, runeField, 1)}
          disableDec={value <= 0}
          compact={compact}
          valueClassName={textColor}
          buttonClassName={`hover:border-current ${colorData?.bg || ''}`}
        />
      </div>
    )
  }

  const TotalRuneControl = ({
    value,
    playerIndex,
    minValue,
    className = '',
    compact = false,
  }: {
    value: number
    playerIndex: number
    minValue: number
    className?: string
    compact?: boolean
  }) => (
    <div className={`${compact ? 'space-y-1' : 'space-y-2'} ${className}`}>
      <Label className={`flex items-center gap-1.5 ${compact ? 'text-xs' : 'text-sm'}`}>
        <div className={`${compact ? 'h-3 w-3' : 'h-4 w-4'} rounded-full bg-gradient-to-r from-red-500 via-yellow-500 to-blue-500 ring-2 ring-white/60 dark:ring-black/20`} />
        <span className="bg-gradient-to-r from-red-600 via-yellow-600 to-blue-600 bg-clip-text text-transparent font-semibold">
          总符能
        </span>
        {!compact && (
          <span className="text-xs text-muted-foreground">
            (≥ {minValue})
          </span>
        )}
      </Label>
      <StepperControl
        value={value}
        onDec={() => updateTotalRunes(playerIndex, -1)}
        onInc={() => updateTotalRunes(playerIndex, 1)}
        disableDec={value <= minValue}
        compact={compact}
        valueClassName="bg-gradient-to-r from-red-600 via-yellow-600 to-blue-600 bg-clip-text text-transparent"
        buttonClassName="hover:border-amber-400 hover:bg-amber-100 dark:hover:bg-amber-500/20"
      />
    </div>
  )

  const PlayerCard = ({ playerIndex, name, is2v2 = false, compact = false }: { playerIndex: number; name: string; is2v2?: boolean; compact?: boolean }) => {
    const player = battleState.players[playerIndex]
    const playerColor = battleState.playerColors?.[playerIndex]
    // 2v2模式下，前两名玩家是红方，后两名玩家是绿方
    const theme = is2v2 ? 
      (playerIndex < 2 ? playerThemes[0] : playerThemes[1]) : 
      playerThemes[playerIndex]
    
    const totalRunes = player.rune1 + player.rune2
    
    return (
      <Card className={`${theme.border} ${theme.bg} shadow-sm ${compact ? 'h-full flex flex-col' : ''}`}>
        <CardHeader className={compact ? 'pb-1.5 px-3 py-2' : 'pb-2'}>
          <div className="flex items-center justify-between">
            <CardTitle className={`${theme.text} flex items-center gap-2 ${compact ? 'text-base' : ''}`}>
              <div className={`${compact ? 'h-7 w-7' : 'h-9 w-9'} rounded-lg bg-white/70 dark:bg-black/20 shadow-sm flex items-center justify-center`}>
                <Swords className={`${compact ? 'h-4 w-4' : 'h-5 w-5'}`} />
              </div>
              {name}
            </CardTitle>
            {/* 显示符能颜色 */}
            <div className="flex gap-1.5">
              {playerColor?.colors.map((color, idx) => color && (
                <div
                  key={idx}
                  className={`${compact ? 'h-4 w-4' : 'h-6 w-6'} rounded-full ${RUNE_COLORS.find(c => c.value === color)?.bg} ring-2 ring-white/70 dark:ring-black/30 shadow-sm`}
                />
              ))}
            </div>
          </div>
          {!compact && <CardDescription>当前战斗状态</CardDescription>}
        </CardHeader>
        <CardContent className={`${compact ? 'px-3 py-1 flex-1 space-y-1' : 'space-y-6'}`}>
          {/* 分数：每个玩家卡片顶部独占一行 */}
          <PlayerScoreBar
            playerIndex={playerIndex}
            score={player.score}
            compact={compact}
          />
          <ExperienceBar
            value={player.experience}
            playerIndex={playerIndex}
            compact={compact}
          />
          {!compact && <Separator />}
          <div className={`grid grid-cols-2 ${compact ? 'gap-2 mt-1' : 'gap-4'}`}>
            <ValueControl
              label="法力"
              value={player.mana}
              playerIndex={playerIndex}
              field="mana"
              icon={Zap}
              compact={compact}
            />
            <TotalRuneControl
              value={player.coloredRunes}
              playerIndex={playerIndex}
              minValue={totalRunes}
              compact={compact}
            />
          </div>
          {!compact && <Separator />}
          <div className={`grid grid-cols-2 ${compact ? 'gap-2 mt-1' : 'gap-4'}`}>
            {playerColor?.colors[0] && (
              <RuneControl
                label={`${RUNE_COLORS.find(c => c.value === playerColor.colors[0])?.name}符能`}
                value={player.rune1}
                playerIndex={playerIndex}
                runeField="rune1"
                color={playerColor.colors[0]}
                compact={compact}
              />
            )}
            {playerColor?.colors[1] && (
              <RuneControl
                label={`${RUNE_COLORS.find(c => c.value === playerColor.colors[1])?.name}符能`}
                value={player.rune2}
                playerIndex={playerIndex}
                runeField="rune2"
                color={playerColor.colors[1]}
                compact={compact}
              />
            )}
          </div>
        </CardContent>
      </Card>
    )
  }

  const TeamScoreControl = ({ teamIndex, teamName, score, compact = true }: { teamIndex: number; teamName: string; score: number; compact?: boolean }) => {
    const colors = teamIndex === 0 ? playerThemes[0] : playerThemes[1]
    
    return (
      <div className={`${compact ? 'space-y-1' : 'space-y-2'} w-full`}>
        <Label className={`flex items-center justify-center gap-1.5 font-semibold ${colors.text} ${compact ? 'text-sm' : ''}`}>
          <div className={`${compact ? 'h-5 w-5' : 'h-6 w-6'} rounded-md ${teamIndex === 0 ? 'bg-red-500/15' : 'bg-green-500/15'} flex items-center justify-center`}>
            <Trophy className={`${compact ? 'h-3 w-3' : 'h-4 w-4'}`} />
          </div>
          {teamName} 分数
        </Label>
        <StepperControl
          value={score}
          onDec={() => updateTeamScore(teamIndex, -1)}
          onInc={() => updateTeamScore(teamIndex, 1)}
          disableDec={score <= 0}
          compact={compact}
          valueClassName={colors.text}
          buttonClassName={teamIndex === 0 ? 'hover:border-red-400 hover:bg-red-100 dark:hover:bg-red-500/20' : 'hover:border-green-400 hover:bg-green-100 dark:hover:bg-green-500/20'}
        />
      </div>
    )
  }

  // 模式选择界面
  if (appStep === 'mode') {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
          <h1 className="text-xl font-bold">对战工具</h1>
          <p className="text-muted-foreground">选择游戏模式开始</p>
        </div>
          <DiceButton />
        </div>

        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          <Card className="cursor-pointer hover:bg-accent/50 transition-colors border-primary/50 bg-primary/5" onClick={() => selectMode('solo')}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserRound className="w-5 h-5" />
                单人练习
              </CardTitle>
              <CardDescription>一个人记录自己的分数与资源</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-muted-foreground">只显示我方面板，适合 solo 练习与卡组测算</p>
            </CardContent>
          </Card>

          <Card className="cursor-pointer hover:bg-accent/50 transition-colors" onClick={() => selectMode('1v1')}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Swords className="w-5 h-5" />
                1v1 模式
              </CardTitle>
              <CardDescription>经典1对1对战</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-muted-foreground">两名玩家一对一进行战斗</p>
            </CardContent>
          </Card>

          <Card className="cursor-pointer hover:bg-accent/50 transition-colors" onClick={() => selectMode('2v2')}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="w-5 h-5" />
                2v2 模式
              </CardTitle>
              <CardDescription>双人组队对战</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-muted-foreground">四名玩家分成两队进行2v2战斗</p>
            </CardContent>
          </Card>

          <Card className="cursor-pointer hover:bg-accent/50 transition-colors" onClick={() => selectMode('4player')}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Trophy className="w-5 h-5" />
                4人混战模式
              </CardTitle>
              <CardDescription>四人自由对战</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-muted-foreground">四名玩家各自为战的大混战</p>
            </CardContent>
          </Card>
        </div>
        <DiceDialog />
      </div>
    )
  }

  // 颜色选择界面
  if (appStep === 'colors' && gameMode) {
    const playerNames = getPlayerNames(gameMode)
    const is2v2 = gameMode === '2v2'

    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Button variant="outline" size="icon" onClick={goBack}>
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <div>
              <h1 className="text-2xl font-bold">选择符能颜色</h1>
              <p className="text-muted-foreground">为每名玩家选择两个符能颜色</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <DiceButton />
            <Button onClick={startBattle} disabled={!allColorsConfirmed()}>
              开始战斗
            </Button>
          </div>
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          {playerNames.map((name, index) => (
            <ColorSelectionCard 
              key={index} 
              playerIndex={index} 
              playerName={name}
              is2v2={is2v2}
            />
          ))}
        </div>
        <DiceDialog />
      </div>
    )
  }

  return (
    <div className={isFullscreen ? "fixed inset-0 bg-background z-50" : "space-y-3"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="icon" className="rounded-xl shadow-sm" onClick={goBack}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 shadow-md flex items-center justify-center">
            <Swords className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold leading-tight">
              对战工具 <span className="text-sm font-normal text-muted-foreground">· {gameMode === 'solo' ? '单人练习' : gameMode === '1v1' ? '1v1 模式' : gameMode === '2v2' ? '2v2 模式' : '4 人混战'}</span>
            </h1>
            <p className="text-xs text-muted-foreground">实时追踪{gameMode === 'solo' ? '我方' : '各方'}的分数、法力与符能状态</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <DiceButton />
          <div className="h-7 w-px bg-border mx-1" />
          <Button variant="outline" size="icon" className="rounded-xl" onClick={undo} disabled={historyIndex < 0} title="撤销上一步">
            <Undo2 className="w-4 h-4" />
          </Button>
          <Button variant="outline" size="icon" className="rounded-xl" onClick={redo} disabled={historyIndex >= actions.length - 1} title="重做">
            <Redo2 className="w-4 h-4" />
          </Button>
          <Button variant="outline" size="sm" className="rounded-xl" onClick={() => setHistoryOpen(true)}>
            <History className="w-3.5 h-3.5 mr-1" />
            操作记录{actions.length > 0 ? ` (${actions.length})` : ''}
          </Button>
          <div className="h-7 w-px bg-border mx-1" />
          <Button variant="outline" size="icon" className="rounded-xl" onClick={() => setIsFullscreen(!isFullscreen)} title={isFullscreen ? '退出全屏' : '全屏'}>
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </Button>
          <Button variant="outline" size="sm" className="rounded-xl" onClick={resetBattle}>
            <RotateCcw className="w-3.5 h-3.5 mr-1" />
            重置
          </Button>
        </div>
      </div>

      {gameMode === 'solo' && (
        <div className={isFullscreen ? "h-[calc(100vh-120px)] flex items-start justify-center pt-2" : "max-w-2xl mx-auto"}>
          <PlayerCard playerIndex={0} name="我方" />
        </div>
      )}

      {gameMode === '1v1' && (
        <div className={isFullscreen ? "h-[calc(100vh-120px)] flex flex-col justify-between" : "space-y-3 max-w-2xl mx-auto"}>
          <div className={isFullscreen ? "h-[45%]" : ""}>
            <PlayerCard playerIndex={0} name="对手" compact />
          </div>
          <div className="flex items-center justify-center py-1">
            <Separator className="flex-1" />
            <span className="mx-3 rounded-full border border-border bg-muted/60 px-3 py-0.5 text-xs font-bold tracking-widest text-muted-foreground">VS</span>
            <Separator className="flex-1" />
          </div>
          <div className={isFullscreen ? "h-[45%]" : ""}>
            <PlayerCard playerIndex={1} name="我方" compact />
          </div>
        </div>
      )}

      {gameMode === '2v2' && (
        <div className={isFullscreen ? "h-[calc(100vh-120px)] flex flex-col" : "space-y-3"}>
          {/* 阵营比分（团队分，与个人分数分列） */}
          <Card className="max-w-3xl mx-auto">
            <CardHeader className="py-2">
              <CardTitle className="text-center">阵营比分</CardTitle>
            </CardHeader>
            <CardContent className="py-1">
              <div className="flex items-center justify-center gap-8">
                <TeamScoreControl
                  teamIndex={0}
                  teamName="红方"
                  score={battleState.teamScores?.[0] || 0}
                  compact
                />
                <div className="text-2xl font-bold text-muted-foreground">VS</div>
                <TeamScoreControl
                  teamIndex={1}
                  teamName="绿方"
                  score={battleState.teamScores?.[1] || 0}
                  compact
                />
              </div>
            </CardContent>
          </Card>

          {/* 玩家信息 */}
          <div className="grid grid-cols-2 gap-2 flex-1">
            <div className="space-y-2 h-full flex flex-col">
              <div className="text-center font-semibold text-red-600">红方成员</div>
              <div className="flex-1 flex flex-col gap-2">
                <PlayerCard playerIndex={0} name="红方1" is2v2 compact />
                <PlayerCard playerIndex={1} name="红方2" is2v2 compact />
              </div>
            </div>
            <div className="space-y-2 h-full flex flex-col">
              <div className="text-center font-semibold text-green-600">绿方成员</div>
              <div className="flex-1 flex flex-col gap-2">
                <PlayerCard playerIndex={2} name="绿方1" is2v2 compact />
                <PlayerCard playerIndex={3} name="绿方2" is2v2 compact />
              </div>
            </div>
          </div>
        </div>
      )}

      {gameMode === '4player' && (
        <div className={isFullscreen ? "h-[calc(100vh-120px)] flex flex-col gap-2" : "space-y-3"}>
          <div className="grid grid-cols-2 gap-2 flex-1">
            <PlayerCard playerIndex={0} name="玩家1" compact />
            <PlayerCard playerIndex={1} name="玩家2" compact />
            <PlayerCard playerIndex={2} name="玩家3" compact />
            <PlayerCard playerIndex={3} name="玩家4" compact />
          </div>
        </div>
      )}
      <DiceDialog />
      <HistoryDialog />
    </div>
  )
}
