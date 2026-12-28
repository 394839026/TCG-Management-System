import { useState } from 'react'
import { Segmented, SubHeader } from '@/components/mobile'
import MobileRuneBattle from './MobileRuneBattle'
import MobileShadowverse from './MobileShadowverse'

type Tool = 'rune' | 'shadowverse'

export default function MobileBattleTools() {
  const [tool, setTool] = useState<Tool>('rune')
  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="对战工具" onBack={() => history.back()} />
      <Segmented<Tool>
        ariaLabel="对战工具"
        value={tool}
        onChange={setTool}
        options={[{ value: 'rune', label: '符文战场' }, { value: 'shadowverse', label: '影之诗' }]}
      />
      {tool === 'rune' ? <MobileRuneBattle embedded /> : <MobileShadowverse embedded />}
    </div>
  )
}
