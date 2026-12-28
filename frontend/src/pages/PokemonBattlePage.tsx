import { useState, useRef, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Coins, RotateCcw, Sparkles, History, Volume2, VolumeX } from 'lucide-react'

/**
 * 宝可梦对战工具 · 仅投硬币（纯前端状态，不做持久化）。
 * 只提供正面 / 反面投掷、结果与次数统计，不记录其他战斗数值。
 */

type Side = 'heads' | 'tails'

interface FlipRecord {
  id: number
  time: number
  result: Side
}

const SIDE_LABEL: Record<Side, string> = {
  heads: '正面',
  tails: '反面',
}

/** Web Audio 合成金属硬币音效：旋转轻响 + 落地清脆声，无需外部音频资源 */
const playTone = (
  ctx: AudioContext,
  start: number,
  freq: number,
  duration: number,
  volume: number,
  type: OscillatorType = 'triangle',
) => {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, start)
  osc.frequency.exponentialRampToValueAtTime(freq * 0.82, start + duration)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(start)
  osc.stop(start + duration + 0.02)
}

const playFlipSound = (ctx: AudioContext) => {
  const t = ctx.currentTime
  ;[0, 0.09, 0.18, 0.28, 0.39].forEach((offset, i) => {
    playTone(ctx, t + offset, 1650 + i * 160, 0.06, 0.06)
    playTone(ctx, t + offset, 2600 + i * 120, 0.045, 0.03, 'sine')
  })
  // 与 0.62s 翻转动画落地同步的「叮」
  playTone(ctx, t + 0.6, 1568, 0.36, 0.12, 'sine')
  playTone(ctx, t + 0.6, 2349, 0.28, 0.06, 'sine')
}

const TECH_STYLES = `
.pk-tech-btn { position: relative; overflow: hidden; transition: all .18s ease; }
.pk-tech-btn::after {
  content: ''; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(115deg, transparent 32%, rgba(255,255,255,.26) 50%, transparent 68%);
  transform: translateX(-130%); transition: transform .48s ease;
}
.pk-tech-btn:hover::after { transform: translateX(130%); }
.pk-tech-action {
  background: linear-gradient(110deg, #f59e0b 0%, #f97316 52%, #ec4899 100%);
  border: 1px solid rgba(255,255,255,.32);
  box-shadow: 0 0 18px rgba(245,158,11,.45), inset 0 1px 0 rgba(255,255,255,.38);
  color: #fff;
}
.pk-tech-action:hover {
  background: linear-gradient(110deg, #fbbf24 0%, #fb923c 52%, #f472b6 100%);
  box-shadow: 0 0 26px rgba(249,115,22,.7), inset 0 1px 0 rgba(255,255,255,.5);
  filter: brightness(1.05);
}
.pk-coin-scene { perspective: 900px; }
.pk-coin {
  position: relative;
  transform-style: preserve-3d;
  transition: transform .35s ease;
}
.pk-coin.rest-tails { transform: rotateY(180deg); }
.pk-coin.anim-heads { animation: pk-flip-heads .62s cubic-bezier(.22,.85,.28,1) forwards; }
.pk-coin.anim-tails { animation: pk-flip-tails .62s cubic-bezier(.22,.85,.28,1) forwards; }
@keyframes pk-flip-heads { from { transform: rotateY(0deg); } to { transform: rotateY(720deg); } }
@keyframes pk-flip-tails { from { transform: rotateY(0deg); } to { transform: rotateY(900deg); } }
.pk-coin-face {
  position: absolute; inset: 0;
  backface-visibility: hidden;
  display: flex; align-items: center; justify-content: center;
  border-radius: 9999px;
}
.pk-coin-face-back { transform: rotateY(180deg); }
`

export function PokemonBattlePage() {
  const [result, setResult] = useState<Side | null>(null)
  const [records, setRecords] = useState<FlipRecord[]>([])
  const [flipping, setFlipping] = useState(false)
  const [pending, setPending] = useState<Side | null>(null)
  const [flipKey, setFlipKey] = useState(0)
  const [muted, setMuted] = useState(false)
  const audioCtxRef = useRef<AudioContext | null>(null)

  useEffect(() => () => {
    const ctx = audioCtxRef.current
    audioCtxRef.current = null
    if (ctx && ctx.state !== 'closed') void ctx.close()
  }, [])

  const headsCount = records.filter(r => r.result === 'heads').length
  const tailsCount = records.length - headsCount

  const flip = () => {
    if (flipping) return
    const outcome: Side = Math.random() < 0.5 ? 'heads' : 'tails'
    const now = Date.now()
    setPending(outcome)
    setFlipping(true)
    setFlipKey(k => k + 1)
    if (!muted) {
      try {
        const AudioCtx = window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (AudioCtx) {
          if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx()
          const ctx = audioCtxRef.current
          if (ctx.state === 'suspended') void ctx.resume()
          playFlipSound(ctx)
        }
      } catch {
        // 浏览器禁用音频时静默降级，不影响投掷结果
      }
    }
    window.setTimeout(() => {
      setResult(outcome)
      setRecords(prev => [{ id: now + Math.random(), time: now, result: outcome }, ...prev])
      setFlipping(false)
      setPending(null)
    }, 620)
  }

  const clear = () => {
    setRecords([])
    setResult(null)
  }

  const toolBtn = 'pk-tech-btn rounded-xl border-border/70 hover:border-amber-400/60 hover:shadow-[0_0_12px_rgba(245,158,11,.3)]'

  return (
    <div className="space-y-2">
      <style>{TECH_STYLES}</style>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-amber-400 via-orange-500 to-pink-500 shadow-[0_0_14px_rgba(245,158,11,.45)] flex items-center justify-center">
            <Coins className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-sm font-bold bg-gradient-to-r from-amber-500 via-orange-500 to-pink-500 bg-clip-text text-transparent">宝可梦 · 对战工具</h1>
            <p className="text-[11px] text-muted-foreground">只有投硬币功能</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            className={toolBtn}
            variant="outline"
            size="icon"
            onClick={() => setMuted(m => !m)}
            title={muted ? '开启音效' : '关闭音效'}
            aria-label={muted ? '开启音效' : '关闭音效'}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </Button>
          <Button className={toolBtn} variant="outline" size="sm" onClick={clear} disabled={records.length === 0}>
            <RotateCcw className="w-3.5 h-3.5 mr-1" />清空记录
          </Button>
        </div>
      </div>

      <div className="max-w-3xl mx-auto space-y-2">
        <Card className="shadow-[0_0_22px_rgba(245,158,11,.08)] border-amber-300/40 dark:border-amber-800/50">
          <CardHeader className="pb-2 px-3 pt-2.5 flex flex-row items-center justify-between gap-2 space-y-0">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-amber-500" />投硬币
            </CardTitle>
            <span className="text-[10px] font-mono tracking-wider text-muted-foreground">COIN FLIP</span>
          </CardHeader>
          <CardContent className="px-3 pb-3 pt-0 space-y-3">
            <div className="pk-coin-scene flex items-center justify-center py-2">
              <div
                key={flipKey}
                className={`pk-coin h-28 w-28 sm:h-32 sm:w-32 ${
                  flipping
                    ? pending === 'tails' ? 'anim-tails' : 'anim-heads'
                    : result === 'tails' ? 'rest-tails' : ''
                }`}
              >
                <div className="pk-coin-face border-4 border-amber-400 bg-gradient-to-br from-amber-300 via-yellow-400 to-orange-500 shadow-[0_0_28px_rgba(245,158,11,.45),inset_0_2px_6px_rgba(255,255,255,.55)]">
                  <span className="text-lg font-black tracking-widest text-amber-950">正面</span>
                </div>
                <div className="pk-coin-face pk-coin-face-back border-4 border-orange-400 bg-gradient-to-br from-orange-300 via-amber-400 to-pink-400 shadow-[0_0_28px_rgba(249,115,22,.4),inset_0_2px_6px_rgba(255,255,255,.5)]">
                  <span className="text-lg font-black tracking-widest text-orange-950">反面</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 min-h-7">
              {result ? (
                <Badge variant="outline" className="text-sm px-3 py-1 border-amber-400/70 text-amber-700 dark:text-amber-300 font-bold">
                  结果：{SIDE_LABEL[result]}
                </Badge>
              ) : (
                <span className="text-xs text-muted-foreground">点击下方按钮投掷硬币</span>
              )}
            </div>

            <Button
              className="pk-tech-action w-full h-11 text-base font-bold tracking-wider rounded-xl"
              onClick={flip}
              disabled={flipping}
            >
              <Coins className="w-5 h-5 mr-2" />
              {flipping ? '投掷中…' : '投硬币'}
            </Button>
          </CardContent>
        </Card>

        <Card className="border-border/70">
          <CardHeader className="pb-2 px-3 pt-2.5 flex flex-row items-center justify-between gap-2 space-y-0">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <History className="h-4 w-4 text-amber-500" />投掷统计
            </CardTitle>
            <span className="text-[10px] font-mono tracking-wider text-muted-foreground">共 {records.length} 次</span>
          </CardHeader>
          <CardContent className="px-3 pb-3 pt-0 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-amber-200/70 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 px-3 py-1.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">正面</span>
                <span className="text-sm font-mono font-bold tabular-nums">{headsCount}</span>
              </div>
              <div className="rounded-lg border border-orange-200/70 dark:border-orange-900/60 bg-orange-50/50 dark:bg-orange-950/20 px-3 py-1.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-orange-700 dark:text-orange-300">反面</span>
                <span className="text-sm font-mono font-bold tabular-nums">{tailsCount}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {records.slice(0, 20).map((record, index) => (
                <Badge
                  key={record.id}
                  variant="outline"
                  className={`text-[11px] px-2 py-0.5 ${
                    record.result === 'heads'
                      ? 'border-amber-400/60 text-amber-700 dark:text-amber-300'
                      : 'border-orange-400/60 text-orange-700 dark:text-orange-300'
                  }`}
                  title={new Date(record.time).toLocaleTimeString('zh-CN', { hour12: false })}
                >
                  #{records.length - index} {SIDE_LABEL[record.result]}
                </Badge>
              ))}
              {records.length === 0 && (
                <CardDescription className="text-[11px] text-center w-full py-1">还没有投掷记录</CardDescription>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
