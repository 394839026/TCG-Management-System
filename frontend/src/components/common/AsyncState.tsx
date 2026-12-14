import type { ReactNode } from 'react'
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'

export interface AsyncStateProps {
  loading: boolean
  error?: unknown
  empty?: boolean
  retry?: () => void
  children?: ReactNode
  loadingLabel?: string
  emptyLabel?: string
  skeletonRows?: number
  /** 空态里的操作按钮（如「查看全部」），不影响正常态 children 的渲染 */
  emptyAction?: ReactNode
}

const getErrorMessage = (error: unknown): string => {
  const err = error as { response?: { data?: { message?: string } }; message?: string }
  return err?.response?.data?.message || err?.message || '加载失败，请稍后重试'
}

/**
 * 页面/区块统一的异步状态：加载骨架、错误重试、空态 CTA。
 * 仅使用项目既有 Tailwind token，兼容标准风格与 Q 版糖果风格双主题。
 */
export function AsyncState({
  loading,
  error,
  empty = false,
  retry,
  children,
  loadingLabel = '加载中...',
  emptyLabel = '暂无数据',
  skeletonRows = 3,
  emptyAction,
}: AsyncStateProps) {
  if (loading) {
    return (
      <div
        className="rounded-xl border border-border/60 bg-card/60 p-4"
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        <p className="mb-3 text-sm text-muted-foreground">{loadingLabel}</p>
        <div className="space-y-2">
          {Array.from({ length: Math.max(1, skeletonRows) }).map((_, index) => (
            <div
              key={index}
              className="h-4 animate-pulse rounded bg-muted/60"
              style={{ width: `${100 - (index % 3) * 12}%` }}
            />
          ))}
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div
        className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-xl border border-destructive/20 bg-card/60 p-6 text-center"
        role="alert"
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
          <AlertTriangle className="h-5 w-5 text-destructive" />
        </div>
        <p className="text-sm text-muted-foreground">{getErrorMessage(error)}</p>
        {retry && (
          <Button variant="outline" size="sm" onClick={retry}>
            <RefreshCw className="mr-2 h-4 w-4" />
            重试
          </Button>
        )}
      </div>
    )
  }

  if (empty) {
    return (
      <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-xl border border-border/60 bg-card/60 p-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <Inbox className="h-5 w-5 text-primary" />
        </div>
        <p className="text-sm text-muted-foreground">{emptyLabel}</p>
        {emptyAction}
      </div>
    )
  }

  return <>{children}</>
}

/** 统一的「当前页 / 总页数 / 总数」信息展示；无后端分页时按单页展示。 */
export function PaginationInfo({
  page = 1,
  pages = 1,
  total = 0,
  unit = '条',
}: {
  page?: number
  pages?: number
  total?: number
  unit?: string
}) {
  return (
    <p className="text-sm text-muted-foreground">
      第 {page} / {Math.max(1, pages || 1)} 页，共 {total} {unit}
    </p>
  )
}
