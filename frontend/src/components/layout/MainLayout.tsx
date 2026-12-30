// 主布局组件 - 提供应用的整体布局结构

import { Link, Outlet } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { Header } from './Header'
import { buttonVariants } from '@/components/ui/button'
import { ExternalLink } from 'lucide-react'
import { MusicPlayer } from '../MusicPlayer'
import { useResponsive } from '@/hooks/useResponsive'
import { useRealtimeSync } from '@/hooks/useRealtimeSync'

// 主布局组件
export function MainLayout() {
  const { sidebarCollapsed, setSidebarCollapsed, isMobile } = useResponsive()

  // 订阅后端实时事件：后台删除数据后自动失效本端缓存，无需刷新
  useRealtimeSync()

  // 移动端侧栏为抽屉式，内容区不需要左侧留白；
  // 注意不要把 pl-16 与 pl-0 同时写进 className：Tailwind 按 CSS 顺序而非 class 顺序生效，
  // pl-16 会覆盖 pl-0，导致手机端整体右移 64px、右侧内容被裁切。
  const contentPadding = isMobile ? 'pl-0' : sidebarCollapsed ? 'pl-16' : 'pl-64'

  return (
    // 主容器 - 最小高度占满屏幕
    <div className="min-h-screen bg-background">
      {/* 侧边栏导航 - 在移动端自动隐藏 */}
      <Sidebar 
        collapsed={sidebarCollapsed} 
        onToggle={() => setSidebarCollapsed(!sidebarCollapsed)}
      />
      
      {/* 主内容区域 - 根据侧边栏状态调整 */}
      <div className={`transition-all duration-300 ease-in-out ${contentPadding}`}>
        {/* 顶部赞助商标识区域 - 在移动端隐藏 */}
        {!isMobile && (
          <div className="bg-gradient-to-r from-muted/50 to-muted px-6 py-3 border-b border-border">
            <div className="flex items-center justify-between max-w-7xl mx-auto">
              <div className="flex items-center gap-8">
                <span className="text-sm font-medium text-muted-foreground">特别鸣谢:</span>
                {/* 赞助商列表 */}
                <div className="flex items-center gap-6">
                  <span className="font-semibold text-primary">沉星之间</span>
                  <span className="font-semibold text-primary">橙逯卡牌</span>
                  <span className="font-semibold text-primary">潮汐卡牌</span>
                </div>
              </div>
              {/* 了解更多按钮：跳转公司官网首页 */}
              <Link
                to="/"
                className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'gap-1' })}
              >
                了解更多 <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
          </div>
        )}
        
        {/* 顶部导航栏 */}
        <Header onMenuToggle={() => setSidebarCollapsed(!sidebarCollapsed)} />
        
        {/* 页面内容区域 - 使用Outlet渲染子路由 */}
        <main className={`
          lucian-page animate-fade-in pb-6
          ${isMobile ? 'p-4' : 'p-6'}
        `}>
          <Outlet />
        </main>
      </div>
      
      {/* 音乐播放器 */}
      <MusicPlayer />
    </div>
  )
}
