// TCG卡牌综合管理系统 - 前端入口文件
// 负责初始化React应用、配置React Query和Toast组件

import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import App from './App'
import './index.css'
import { initTheme } from './lib/theme'
import { initCardLibrary } from './lib/image'

// 在渲染前同步恢复主题，避免刷新时先闪一帧标准风格
initTheme()

// 卡图映射表在模块加载阶段就开始拉取，但不 await：
// 加载完成会广播 card-library-ready 通知展示组件；失败则静默走后端代理。
// 首屏不再被这次静态资源请求阻塞。
void initCardLibrary()

// React Query 客户端：缓存 10 分钟 GC，窗口聚焦不强制刷新，
// 4xx 属于确定性错误不做重试，structuralSharing 保持默认开启以减少无谓重渲染。
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 10 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error: any) => {
        const status = error?.response?.status
        if (typeof status === 'number' && status >= 400 && status < 500) return false
        return failureCount < 1
      },
      structuralSharing: true,
    },
  },
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
      <Toaster position="top-right" richColors className="lucian-toaster" toastOptions={{ classNames: { toast: 'lucian-toast' } }} />
    </QueryClientProvider>
  </React.StrictMode>,
)
