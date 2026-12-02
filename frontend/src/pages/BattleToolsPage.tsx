import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Construction, Swords } from 'lucide-react'
import { RuneBattleCalculatorPage } from './RuneBattleCalculatorPage'
import { isGameVisible } from '@/config/features'

// 后续新 IP 的对战工具在这里追加页签即可，不影响已有工具
const UPCOMING_GAMES = [
  {
    id: 'shadowverse-evolve',
    name: '影之诗进化对决',
    description: '规划中：主战者体力、进化点、手牌与场面管理',
  },
  {
    id: 'digimon',
    name: '数码宝贝',
    description: '规划中：安全区、驯兽师与数码兽等级计分',
  },
  {
    id: 'pokemon',
    name: '宝可梦',
    description: '规划中： prize 卡、属性克制与回合计分',
  },
]

export function BattleToolsPage() {
  const visibleGames = UPCOMING_GAMES.filter(game => isGameVisible(game.id))

  return (
    <div className="space-y-2 max-h-[calc(100vh-150px)] overflow-y-auto pr-1">
      <Tabs defaultValue="rune" className="w-full">
        <TabsList
          className="grid w-full"
          style={{ gridTemplateColumns: `repeat(${visibleGames.length + 1}, minmax(0, 1fr))` }}
        >
          <TabsTrigger value="rune" className="gap-2">
            <Swords className="w-4 h-4" />
            符文战场
            <Badge variant="secondary" className="ml-1 text-[10px] px-1.5 py-0">可用</Badge>
          </TabsTrigger>
          {visibleGames.map(game => (
            <TabsTrigger key={game.id} value={game.id} className="gap-1">
              {game.name}
              <Badge variant="outline" className="ml-1 text-[10px] px-1.5 py-0">规划中</Badge>
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="rune" className="mt-2 md:mt-3">
          <RuneBattleCalculatorPage />
        </TabsContent>

        {visibleGames.map(game => (
          <TabsContent key={game.id} value={game.id} className="mt-2 md:mt-3">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Construction className="w-5 h-5 text-muted-foreground" />
                  {game.name} · 对战工具
                </CardTitle>
                <CardDescription>{game.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">
                  该 IP 的对战工具尚未接入。后续新增时，会在本页面对应页签中直接开放，无需更换入口。
                </p>
              </CardContent>
            </Card>
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}
