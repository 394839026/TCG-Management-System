// 路由级错误边界：页面渲染或懒加载 chunk 失败时展示可恢复提示，避免整页白屏
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'

interface PageErrorBoundaryProps {
  children: ReactNode
  /** 路径变化时自动重置错误态，保证切换页面即可恢复 */
  resetKey?: string
}

interface PageErrorBoundaryState {
  error: Error | null
}

export class PageErrorBoundary extends Component<PageErrorBoundaryProps, PageErrorBoundaryState> {
  state: PageErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): PageErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[PageErrorBoundary] 页面渲染失败:', error, info.componentStack)

    // 发布后旧会话懒加载已清理的 chunk 会报 404；自动刷新到新入口自愈，1 分钟内最多一次防死循环
    if (/Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk .* failed/i.test(error.message)) {
      const key = 'tcg:autoReloadOnChunkError'
      try {
        const last = Number(sessionStorage.getItem(key) || 0)
        if (Date.now() - last > 60_000) {
          sessionStorage.setItem(key, String(Date.now()))
          window.location.reload()
        }
      } catch {
        // sessionStorage 不可用时跳过自动刷新，避免无限重载
      }
    }
  }

  componentDidUpdate(prevProps: PageErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  render() {
    const { error } = this.state
    if (error) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-background">
          <div className="max-w-md w-full rounded-2xl border border-border bg-card p-8 text-center shadow-lg">
            <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-destructive/10 flex items-center justify-center">
              <AlertTriangle className="w-7 h-7 text-destructive" />
            </div>
            <h1 className="text-xl font-bold text-foreground">页面加载失败</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              该页面出现暂时性错误，可尝试重新加载；其他功能不受影响。
            </p>
            <p className="mt-3 text-xs text-muted-foreground break-all font-mono">
              {error.message}
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <button
                type="button"
                onClick={() => this.setState({ error: null })}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:brightness-110"
              >
                <RotateCcw className="w-4 h-4" />
                重试
              </button>
              <button
                type="button"
                onClick={() => { window.location.href = '/dashboard' }}
                className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-accent"
              >
                返回首页
              </button>
            </div>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
