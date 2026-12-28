import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Coins, Swords } from 'lucide-react'
import { RuneBattleCalculatorPage } from './RuneBattleCalculatorPage'
import { ShadowverseBattlePage } from './ShadowverseBattlePage'
import { DigimonBattlePage } from './DigimonBattlePage'
import { PokemonBattlePage } from './PokemonBattlePage'
import { isGameVisible } from '@/config/features'

// 后续新 IP 的对战工具在这里追加页签即可，不影响已有工具
// 数码宝贝、宝可梦对战工具已上线；卡册中对应品类仍按 VITE_HIDDEN_GAMES 保持隐藏
export function BattleToolsPage() {
  const shadowverseVisible = isGameVisible('shadowverse-evolve')
  const tabCount = 3 + (shadowverseVisible ? 1 : 0)

  return (
    <div className="space-y-2 max-h-[calc(100vh-150px)] overflow-y-auto pr-1">
      <Tabs defaultValue="rune" className="w-full">
        <TabsList
          className="grid w-full"
          style={{ gridTemplateColumns: `repeat(${tabCount}, minmax(0, 1fr))` }}
        >
          <TabsTrigger value="rune" className="gap-2">
            <Swords className="w-4 h-4" />
            符文战场
            <Badge variant="secondary" className="ml-1 text-[10px] px-1.5 py-0">可用</Badge>
          </TabsTrigger>
          <TabsTrigger value="digimon" className="gap-2">
            <Swords className="w-4 h-4" />
            数码宝贝
            <Badge variant="secondary" className="ml-1 text-[10px] px-1.5 py-0">可用</Badge>
          </TabsTrigger>
          <TabsTrigger value="pokemon" className="gap-2">
            <Coins className="w-4 h-4" />
            宝可梦
            <Badge variant="secondary" className="ml-1 text-[10px] px-1.5 py-0">可用</Badge>
          </TabsTrigger>
          {shadowverseVisible && (
            <TabsTrigger value="shadowverse-evolve" className="gap-2">
              <Swords className="w-4 h-4" />
              影之诗进化对决
              <Badge variant="secondary" className="ml-1 text-[10px] px-1.5 py-0">可用</Badge>
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="rune" className="mt-2 md:mt-3">
          <RuneBattleCalculatorPage />
        </TabsContent>

        <TabsContent value="digimon" className="mt-2 md:mt-3">
          <DigimonBattlePage />
        </TabsContent>

        <TabsContent value="pokemon" className="mt-2 md:mt-3">
          <PokemonBattlePage />
        </TabsContent>

        {shadowverseVisible && (
          <TabsContent value="shadowverse-evolve" className="mt-2 md:mt-3">
            <ShadowverseBattlePage />
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}
