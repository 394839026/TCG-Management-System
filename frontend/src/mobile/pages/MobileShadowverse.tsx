import { useState } from 'react'
import { ChevronDown, ChevronUp, Dices, Minus, Plus, RotateCcw } from 'lucide-react'
import { MButton, Sheet, StickyBar, SubHeader } from '@/components/mobile'
import { useMobileFooter } from '@/mobile/footer'
import { useMobileTheme } from '@/mobile/theme'

export interface ShadowverseProps { embedded?: boolean }

export default function MobileShadowverse({ embedded = false }: ShadowverseProps) {
  const theme = useMobileTheme()
  const [hp, setHp] = useState<[number, number]>([20, 20])
  const [evo, setEvo] = useState<[number, number]>([2, 2])
  const [turn, setTurn] = useState(1)
  const [logs, setLogs] = useState<string[]>(['对战开始，双方 20 血、2 进化点'])
  const [logOpen, setLogOpen] = useState(false)
  const [diceOpen, setDiceOpen] = useState(false)
  const [dice, setDice] = useState<number | null>(null)

  const pushLog = (text: string) => setLogs((prev) => [text, ...prev].slice(0, 40))
  const changeHp = (side: 0 | 1, delta: number) => {
    const who = side === 0 ? '我方' : '对手'
    setHp((prev) => {
      const next: [number, number] = [...prev]
      next[side] = Math.max(0, Math.min(99, prev[side] + delta))
      pushLog(`${who}血量 ${delta > 0 ? '+' : ''}${delta} → ${next[side]}`)
      return next
    })
  }
  const changeEvo = (side: 0 | 1, delta: number) => {
    const who = side === 0 ? '我方' : '对手'
    setEvo((prev) => {
      const next: [number, number] = [...prev]
      next[side] = Math.max(0, Math.min(5, prev[side] + delta))
      pushLog(`${who}进化点 ${delta > 0 ? '+' : ''}${delta} → ${next[side]}`)
      return next
    })
  }
  const reset = () => {
    setHp([20, 20]); setEvo([2, 2]); setTurn(1); setDice(null)
    setLogs(['对战已重置'])
  }
  const roll = () => {
    const v = Math.ceil(Math.random() * 6)
    setDice(v); setDiceOpen(true); pushLog(`掷骰结果 ${v}`)
  }

  useMobileFooter(() => (
    <StickyBar>
      <MButton size="md" variant="ghost" className="flex-none" aria-label="重置对战" onClick={reset}><RotateCcw className="h-4 w-4" /></MButton>
      <MButton size="md" variant="ghost" className="flex-none" onClick={roll}><Dices className="h-4 w-4" />掷骰</MButton>
      <MButton size="md" className="flex-1" onClick={() => { setTurn((t) => t + 1); pushLog(`进入第 ${turn + 1} 回合`) }}>下一回合</MButton>
    </StickyBar>
  ), [turn])

  return (
    <div className={embedded ? 'pb-6' : 'px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]'}>
      {!embedded ? <SubHeader title="影之诗进化对决" onBack={() => history.back()} /> : null}

      <div className="mb-3 flex items-center justify-between rounded-m-md border border-m-line bg-m-surface px-3.5 py-2.5">
        <span className="text-m-xs font-bold">第 {turn} 回合</span>
        <span className="text-m-2xs text-m-text3">先手 2 / 后手 3 进化点</span>
      </div>

      {/* 双方血量 / 进化点置顶 */}
      {([0, 1] as const).map((side) => (
        <section key={side} className="mb-2.5 rounded-m-lg border border-m-line bg-m-surface p-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-m-xs font-bold text-m-text2">{side === 0 ? '我方' : '对手'}</p>
            <p className={`text-m-3xl font-black leading-none tabular-nums ${hp[side] <= 0 ? 'text-m-danger' : side === 0 ? 'text-m-brand' : 'text-m-text'}`}>{hp[side]}</p>
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-1.5">
            <div className="flex gap-1.5">
              <button type="button" aria-label={`${side === 0 ? '我方' : '对手'}减 1 血`} onClick={() => changeHp(side, -1)} className="grid h-9 w-9 place-items-center rounded-full border border-m-line bg-m-surface2"><Minus className="h-4 w-4" /></button>
              <button type="button" aria-label={`${side === 0 ? '我方' : '对手'}加 1 血`} onClick={() => changeHp(side, 1)} className="grid h-9 w-9 place-items-center rounded-full border border-m-line bg-m-surface2"><Plus className="h-4 w-4" /></button>
              {[3, 5].map((n) => <MButton key={n} size="sm" variant="ghost" onClick={() => changeHp(side, -n)}>-{n}</MButton>)}
            </div>
            <div className="flex items-center gap-1 rounded-full border border-m-line bg-m-surface2 px-2 py-1">
              <span className="text-m-2xs text-m-text3">进化</span>
              <span className="text-m-sm font-extrabold text-m-gold tabular-nums">{evo[side]}</span>
              <button type="button" aria-label={`${side === 0 ? '我方' : '对手'}使用进化点`} onClick={() => changeEvo(side, -1)} className="grid h-6 w-6 place-items-center rounded-full text-m-text3"><Minus className="h-3.5 w-3.5" /></button>
              <button type="button" aria-label={`${side === 0 ? '我方' : '对手'}恢复进化点`} onClick={() => changeEvo(side, 1)} className="grid h-6 w-6 place-items-center rounded-full text-m-text3"><Plus className="h-3.5 w-3.5" /></button>
            </div>
          </div>
        </section>
      ))}

      {/* 对战日志折叠 */}
      <div className="rounded-m-md border border-m-line bg-m-surface">
        <button type="button" onClick={() => setLogOpen((v) => !v)} className="flex w-full items-center justify-between px-3.5 py-3 text-m-xs font-bold">
          <span>对战日志（{logs.length}）</span>
          {logOpen ? <ChevronUp className="h-4 w-4 text-m-text3" /> : <ChevronDown className="h-4 w-4 text-m-text3" />}
        </button>
        {logOpen ? (
          <ul className="max-h-[220px] overflow-y-auto border-t border-m-line px-3.5 py-2 text-m-2xs text-m-text3">
            {logs.map((l, i) => <li key={i} className="border-b border-m-line/60 py-1.5 last:border-b-0">{l}</li>)}
          </ul>
        ) : null}
      </div>

      <Sheet open={diceOpen} onClose={() => setDiceOpen(false)} theme={theme} title="掷骰结果" footer={<MButton block onClick={() => setDiceOpen(false)}>关闭</MButton>}>
        <div className="grid place-items-center py-8">
          <div className="grid h-24 w-24 place-items-center rounded-[24px] border border-m-line bg-m-surface2 text-m-3xl font-black text-m-brand">{dice ?? '—'}</div>
        </div>
      </Sheet>
    </div>
  )
}
