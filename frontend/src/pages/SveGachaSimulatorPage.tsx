import { useEffect, useRef } from 'react'
import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/contexts/AuthContext'
import { authService } from '@/services/auth'

/**
 * 影之诗 Evolve 模拟抽卡模块。
 *
 * 原项目（https://github.com/394839026/Shadowverse-Gacha-Simulator）以纯静态
 * HTML/CSS/JS 实现，含 6351 张卡池数据、抽卡/图鉴/成就/商店/记录五个页面。
 * 这里用 iframe 直接承载，保留其完整功能与本地存档；卡图统一由 app.js 改写
 * 为 /api/image-proxy 走系统后端代理加载。
 */
export function SveGachaSimulatorPage() {
  const { setUser } = useAuth()
  const iframeRef = useRef<HTMLIFrameElement>(null)

  // iframe 内抽卡/兑换会扣星币，收到通知后从后端拉取最新账号信息
  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return
      if (event.source !== iframeRef.current?.contentWindow) return
      if (event.data?.source !== 'sve-gacha' || event.data?.type !== 'coins-changed') return
      try {
        const profile = await authService.getProfile()
        if (profile.success) setUser(profile.data)
      } catch (error) {
        console.warn('同步账号星币失败:', error)
      }
    }
    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [setUser])

  return (
    <div className="flex flex-col gap-3" style={{ height: 'calc(100vh - 132px)', minHeight: 620 }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">抽卡模拟器</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            影之诗 Evolve · 6351 张卡 · 抽卡 / 图鉴 / 成就 / 商店 / 记录 · 进度按账号保存到数据库
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              const iframe = document.getElementById('sve-gacha-frame') as HTMLIFrameElement | null
              iframe?.contentWindow?.location.reload()
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />刷新模块
          </Button>
        </div>
      </div>
      <iframe
        ref={iframeRef}
        id="sve-gacha-frame"
        src="/sve-gacha/index.html"
        title="影之诗模拟抽卡"
        className="w-full flex-1 rounded-lg border bg-background"
        style={{ minHeight: 560 }}
      />
    </div>
  )
}
