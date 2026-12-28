import { useState } from 'react'
import { Dices, Minus, Plus, RotateCcw } from 'lucide-react'
import { MButton, Sheet, StickyBar, SubHeader } from '@/components/mobile'
import { useMobileFooter } from '@/mobile/footer'
import { useMobileTheme } from '@/mobile/theme'

export interface RuneBattleProps { embedded?: boolean }

const INITIAL_HP = 20

export default function MobileRuneBattle({ embedded = false }: RuneBattleProps) {
  const theme = useMobileTheme()
  const [hp, setHp] = useState<[number, number]>([INITIAL_HP, INITIAL_HP])
  const [turn, setTurn] = useState(1)
  const [first, setFirst] = useState<'me' | 'opponent'>('me')
  const [diceOpen, setDiceOpen] = useState(false)
  const [dice, setDice] = useState<[number, number] | null>(null)

  const change = (side: 0 | 1, delta: number) => {
    setHp((prev) => {
      const next: [number, number] = [...prev]
      next[side] = Math.max(0, Math.min(99, prev[side] + delta))
      return next
    })
  }
  const reset = () => { setHp([INITIAL_HP, INITIAL_HP]); setTurn(1); setDice(null) }
  const roll = () => { setDice([Math.ceil(Math.random() * 6), Math.ceil(Math.random() * 6)]); setDiceOpen(true) }
  const nextTurn = () => { setTurn((t) => t + 1); setFirst((f) => (f === 'me' ? 'opponent' : 'me')) }

  useMobileFooter(() => (
    <StickyBar>
      <MButton size="md" variant="ghost" className="flex-none" aria-label="重置计分" onClick={reset}><RotateCcw className="h-4 w-4" /></MButton>
      <MButton size="md" variant="ghost" className="flex-none" onClick={roll}><Dices className="h-4 w-4" />掷骰</MButton>
      <MButton size="md" className="flex-1" onClick={nextTurn}>下一回合</MButton>
    </StickyBar>
  ), [])

  return (
    <div className={embedded ? 'pb-6' : 'px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]'}>
      {!embedded ? <SubHeader title="符文战场计分" onBack={() => history.back()} /> : null}

      {/* 比分置顶 */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-m-lg border border-m-line bg-m-surface p-3.5">
        {([0, 1] as const).map((side) => (
          <div key={side} className="min-w-0 text-center">
            <p className="text-m-2xs font-semibold text-m-text3">{side === 0 ? '我方' : '对手'}</p>
            <p className={`mt-1 text-m-3xl font-black leading-none tabular-nums ${hp[side] <= 0 ? 'text-m-danger' : side === 0 ? 'text-m-brand' : 'text-m-text'}`}>{hp[side]}</p>
            <div className="mt-2.5 flex justify-center gap-1.5">
              <button type="button" aria-label={`${side === 0 ? '我方' : '对手'}减 1`} onClick={() => change(side, -1)} className="grid h-9 w-9 place-items-center rounded-full border border-m-line bg-m-surface2 text-m-text2"><Minus className="h-4 w-4" /></button>
              <button type="button" aria-label={`${side === 0 ? '我方' : '对手'}加 1`} onClick={() => change(side, 1)} className="grid h-9 w-9 place-items-center rounded-full border border-m-line bg-m-surface2 text-m-text2"><Plus className="h-4 w-4" /></button>
            </div>
          </div>
        ))}
        <div className="text-center">
          <p className="text-m-2xs text-m-text3">回合</p>
          <p className="mt-1 text-m-xl font-extrabold tabular-nums">{turn}</p>
          <p className="mt-0.5 text-m-2xs text-m-text3">{first === 'me' ? '我方先手' : '对手先手'}</p>
        </div>
      </div>

      <div className="mt-3 rounded-m-md border border-m-line bg-m-surface p-3.5">
        <p className="text-m-xs font-bold">快速扣血</p>
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          {([0, 1] as const).map((side) => (
            <div key={side} className="flex gap-1.5">
              {[3, 5, 10].map((n) => (
                <MButton key={n} size="sm" variant="ghost" className="flex-1" onClick={() => change(side, -n)}>-{n}</MButton>
              ))}
            </div>
          ))}
        </div>
        <p className="mt-2.5 text-m-2xs text-m-text3">左侧为我方，右侧为对手；点击快速扣血。</p>
      </div>

      <Sheet open={diceOpen} onClose={() => setDiceOpen(false)} theme={theme} title="掷骰结果" footer={<MButton block onClick={() => setDiceOpen(false)}>关闭</MButton>}>
        <div className="flex items-center justify-center gap-6 py-6">
          {dice?.map((v, i) => (
            <div key={i} className="grid h-20 w-20 place-items-center rounded-[20px] border border-m-line bg-m-surface2 text-m-3xl font-black text-m-brand">{v}</div>
          ))}
        </div>
      </Sheet>
    </div>
  )
}
