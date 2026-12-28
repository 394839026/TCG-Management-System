import { Component, type ErrorInfo, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { isMobilePath } from '../../mobile/routes'

const CHUNK_ERROR =
  /dynamically imported module|Importing a module script failed|Loading chunk|error loading dynamically imported module|Failed to fetch/i

interface ErrorBoundaryProps {
  children: ReactNode
  /** 自定义兜底 UI；不传使用内置的 ErrorFallback */
  fallback?: (error: Error, reset: () => void) => ReactNode
}

interface ErrorBoundaryState {
  error: Error | null
}

/**
 * 错误边界：接住渲染期异常与发版后旧 chunk 404（懒加载失败），避免整页白屏。
 * - 放在 <BrowserRouter> 内、<Suspense> 外，路径变化时由 RouteErrorBoundary 自动重置
 * - 兜底 UI 使用移动端令牌（.m-app），桌面与移动下都是同一套深色错误页
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary]', error, info.componentStack)
  }

  reset = () => this.setState({ error: null })

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    if (this.props.fallback) return this.props.fallback(error, this.reset)
    return <ErrorFallback error={error} onReset={this.reset} />
  }
}

/** 内置兜底页：文案按状态稿 F1 / F2 —— 说人话、给原因、给下一步 */
export function ErrorFallback({ error, onReset }: { error: Error; onReset: () => void }) {
  const isChunk = CHUNK_ERROR.test(error?.message || '')
  const isMobile = typeof window !== 'undefined' && isMobilePath(window.location.pathname)
  const home = isMobile ? '/m' : '/dashboard'

  const reload = () => window.location.reload()
  const goHome = () => {
    onReset()
    window.location.href = home
  }

  return (
    <div className="m-app flex min-h-[100dvh] items-center justify-center bg-m-bg px-5 py-10 text-m-text">
      <div className="w-full max-w-[340px] rounded-m-lg border border-m-line bg-m-surface p-6 text-center">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-m-line2 bg-m-surface2 text-m-text2">
          <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10.3 3.6 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0Z" />
            <path d="M12 9v4" />
            <path d="M12 17h.01" />
          </svg>
        </div>
        <h1 className="mt-4 text-m-xl font-extrabold tracking-tight">
          {isChunk ? '页面没加载出来' : '页面出了点问题'}
        </h1>
        <p className="mt-2 text-m-sm leading-relaxed text-m-text3">
          {isChunk
            ? '多半是系统刚发布了新版本。刷新一下就能恢复，你的数据不会丢。'
            : '可以先重试一次；如果还是不行，刷新页面或回首页，数据不会丢。'}
        </p>
        <div className="mt-5 flex gap-2.5">
          {isChunk ? (
            <button
              type="button"
              onClick={reload}
              className="m-press inline-flex h-[46px] flex-1 items-center justify-center rounded-[15px] bg-m-brand text-[15px] font-bold text-white shadow-m-primary"
            >
              刷新页面
            </button>
          ) : (
            <button
              type="button"
              onClick={onReset}
              className="m-press inline-flex h-[46px] flex-1 items-center justify-center rounded-[15px] bg-m-brand text-[15px] font-bold text-white shadow-m-primary"
            >
              重试
            </button>
          )}
          <button
            type="button"
            onClick={goHome}
            className="m-press inline-flex h-[46px] flex-1 items-center justify-center rounded-[15px] border border-m-line bg-m-surface2 text-[15px] font-bold text-m-text"
          >
            回首页
          </button>
        </div>
        {!isChunk && error?.message ? (
          <p className="mt-4 break-words text-[11px] leading-relaxed text-m-text3/70">{error.message}</p>
        ) : null}
      </div>
    </div>
  )
}

/**
 * 路由级错误边界：路径变化时用 key 重置，避免一次报错后整站卡在错误页。
 * 用法（App.tsx，BrowserRouter 内、Suspense 外）：
 *   <RouteErrorBoundary><Suspense fallback={<RouteFallback />}><Routes>…</Routes></Suspense></RouteErrorBoundary>
 */
export function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const location = useLocation()
  return <ErrorBoundary key={location.pathname}>{children}</ErrorBoundary>
}
