import type { ReactNode } from 'react'
import { AlertTriangle, Inbox, RefreshCw, ShieldAlert, WifiOff } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { MButton } from './MButton'
import { cn } from './cn'

/* ============================================================
 * 骨架屏
 * ============================================================ */

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('animate-pulse rounded-lg bg-m-surface2', className)} />
}

/** 卡册 3 列卡面骨架（行间距 15 / 列间距 10），数量与真实页一致，避免加载完成后的跳动 */
export function CardGridSkeleton({ count = 9 }: { count?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label="正在加载卡册" className="grid grid-cols-3 gap-x-2.5 gap-y-[15px]">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          <Skeleton className="aspect-card w-full rounded-[9px]" />
          <Skeleton className="h-3 w-4/5" />
          <Skeleton className="h-2.5 w-3/5" />
        </div>
      ))}
    </div>
  )
}

/** 列表骨架：头像 + 两行文字（会话 / 挂单 / 成员通用） */
export function ListSkeleton({ count = 4, withAvatar = true }: { count?: number; withAvatar?: boolean }) {
  return (
    <div role="status" aria-busy="true" aria-label="正在加载列表" className="flex flex-col">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-m-line py-3 last:border-b-0">
          {withAvatar ? <Skeleton className="h-11 w-11 flex-none rounded-full" /> : null}
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3.5 w-1/3" />
            <Skeleton className="h-3 w-4/5" />
          </div>
          <Skeleton className="h-3 w-8 flex-none" />
        </div>
      ))}
    </div>
  )
}

/* ============================================================
 * 空状态 / 错误 / 离线 / 权限
 * ============================================================ */

export interface EmptyStateProps {
  icon?: LucideIcon
  title: string
  description?: string
  /** 一个主操作（MButton）；可再附带一个弱操作 */
  action?: ReactNode
  className?: string
}

/** 空状态：图标 + 一句说明「为什么是空的」 + 一个明确的下一步 */
export function EmptyState({ icon: Icon = Inbox, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-12 text-center', className)}>
      <div className="relative mb-4 grid h-[72px] w-[72px] place-items-center rounded-[24px] border border-m-line bg-m-surface">
        <span className="absolute inset-0 rounded-[24px] bg-m-brand/10 blur-md" aria-hidden="true" />
        <Icon className="relative h-7 w-7 text-m-brand" aria-hidden="true" />
      </div>
      <p className="text-m-md font-bold">{title}</p>
      {description ? <p className="mt-1.5 max-w-[260px] text-m-sm leading-relaxed text-m-text3">{description}</p> : null}
      {action ? <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{action}</div> : null}
    </div>
  )
}

export interface ErrorStateProps {
  title?: string
  message?: string
  onRetry?: () => void
  retryLabel?: string
  className?: string
}

/** 加载失败：说清发生了什么 + 重试；不暴露堆栈与接口细节 */
export function ErrorState({ title = '加载失败', message = '网络开小差了，请稍后重试', onRetry, retryLabel = '重新加载', className }: ErrorStateProps) {
  return (
    <div role="alert" className={cn('flex flex-col items-center px-6 py-12 text-center', className)}>
      <div className="mb-4 grid h-[72px] w-[72px] place-items-center rounded-[24px] border border-m-danger/20 bg-m-danger/10">
        <AlertTriangle className="h-7 w-7 text-m-danger" aria-hidden="true" />
      </div>
      <p className="text-m-md font-bold">{title}</p>
      <p className="mt-1.5 max-w-[260px] text-m-sm leading-relaxed text-m-text3">{message}</p>
      {onRetry ? (
        <MButton variant="ghost" size="sm" className="mt-4" onClick={onRetry}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {retryLabel}
        </MButton>
      ) : null}
    </div>
  )
}

/** 弱网 / 离线提示条：放在页面顶部内容之上，不遮挡操作；恢复后自动消失 */
export function OfflineBanner({ text = '当前离线，正在显示上次同步的内容', className }: { text?: string; className?: string }) {
  return (
    <div
      role="status"
      className={cn('flex items-center gap-2 rounded-[13px] border border-m-warn/25 bg-m-warn/10 px-3 py-2 text-m-xs text-m-text2', className)}
    >
      <WifiOff className="h-3.5 w-3.5 flex-none text-m-warn" aria-hidden="true" />
      <span className="min-w-0 flex-1">{text}</span>
    </div>
  )
}

/** 无权限页：说明原因与下一步，不显示「返回上一页」之外的死路 */
export function PermissionDenied({ title = '暂无访问权限', description = '该功能仅对管理员开放，如需使用请联系超级管理员开通。', className }: { title?: string; description?: string; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-16 text-center', className)}>
      <div className="mb-4 grid h-[72px] w-[72px] place-items-center rounded-[24px] border border-m-line bg-m-surface">
        <ShieldAlert className="h-7 w-7 text-m-text2" aria-hidden="true" />
      </div>
      <p className="text-m-md font-bold">{title}</p>
      <p className="mt-1.5 max-w-[260px] text-m-sm leading-relaxed text-m-text3">{description}</p>
    </div>
  )
}

export interface RoleGateProps {
  /** 当前用户是否具备访问权限（复用现有 usePermissions / 角色判断） */
  allow: boolean
  children: ReactNode
  fallback?: ReactNode
}

/**
 * 角色守卫：无权限时不渲染入口，而不是渲染后再隐藏。
 * 例：管理控制台入口 <RoleGate allow={isAdmin}>…</RoleGate>
 */
export function RoleGate({ allow, children, fallback = null }: RoleGateProps) {
  return <>{allow ? children : fallback}</>
}

/** 表单字段级错误：就近显示在字段下方 */
export function FieldError({ children }: { children?: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="mt-1.5 flex items-start gap-1 text-m-xs text-m-danger">
      <AlertTriangle className="mt-px h-3.5 w-3.5 flex-none" aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}
