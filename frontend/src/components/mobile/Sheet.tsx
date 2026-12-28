import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from './cn'

export interface SheetProps {
  open: boolean
  onClose: () => void
  title?: ReactNode
  description?: ReactNode
  children: ReactNode
  /** 底部操作区，例如 <MButton block>确认</MButton> */
  footer?: ReactNode
  /**
   * 主题：抽屉通过 portal 渲染到 body，脱离了 .m-app 的作用域，
   * 所以这里要显式带上 data-m-theme，否则令牌变量取不到（背景透明、文字变色）。
   * 传当前主题即可；默认深空。
   */
  theme?: 'dark' | 'light'
  className?: string
}

/**
 * 底部抽屉（Bottom Sheet）
 * - 圆角 26px、顶部拖拽把手、最高 88dvh 可滚动
 * - 点遮罩 / Esc 关闭，打开时锁定 body 滚动
 * - 顶部把手支持下拉关闭（下拉超过 80px 关闭，否则回弹）
 * - 过渡 300ms ease-m-out；通过 translate-y 显隐，关闭动画结束后才可点透（pointer-events 控制）
 */
export function Sheet({ open, onClose, title, description, children, footer, theme = 'dark', className }: SheetProps) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const dragStartY = useRef<number | null>(null)
  const [dragY, setDragY] = useState(0)

  useEffect(() => {
    setDragY(0)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panelRef.current?.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [open, onClose])

  if (typeof document === 'undefined') return null

  const onDragStart = (e: PointerEvent<HTMLDivElement>) => {
    dragStartY.current = e.clientY
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onDragMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) return
    setDragY(Math.max(0, e.clientY - dragStartY.current))
  }
  const onDragEnd = (e: PointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) return
    const delta = Math.max(0, e.clientY - dragStartY.current)
    dragStartY.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (delta > 80) {
      setDragY(0)
      onClose()
    } else {
      setDragY(0)
    }
  }

  return createPortal(
    <div
      data-m-theme={theme}
      className={cn('fixed inset-0 z-50', open ? 'pointer-events-auto' : 'pointer-events-none')}
      aria-hidden={!open}
    >
      {/* 遮罩 */}
      <div
        onClick={onClose}
        className={cn(
          'absolute inset-0 bg-black/65 backdrop-blur-[2px] transition-opacity duration-200',
          open ? 'opacity-100' : 'opacity-0',
        )}
      />
      {/* 面板 */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        className={cn(
          'absolute inset-x-0 bottom-0 mx-auto max-h-[88dvh] w-full max-w-[520px] overflow-y-auto rounded-t-m-sheet border-t border-m-line2 bg-m-surface px-[18px] pb-[calc(28px+var(--m-safe-bottom))] pt-2 text-m-text shadow-m-sheet outline-none',
          dragY > 0 ? 'transition-none' : 'transition-transform duration-300 ease-m-out',
          open ? 'translate-y-0' : 'translate-y-full',
          className,
        )}
        style={dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined}
      >
        {/* 顶部把手：支持下拉关闭（下拉超过 80px 关闭，否则回弹） */}
        <div
          role="presentation"
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
          onPointerCancel={onDragEnd}
          className="mx-auto -mt-2 mb-3 flex h-8 w-full cursor-grab touch-none items-center justify-center active:cursor-grabbing"
        >
          <span className="h-1 w-10 rounded-full bg-m-line2" aria-hidden="true" />
        </div>
        {title ? (
          <h2 id={titleId} className="text-m-xl font-extrabold tracking-tight">
            {title}
          </h2>
        ) : null}
        {description ? <p className="mb-4 mt-1 text-m-sm text-m-text3">{description}</p> : null}
        <div className={cn(!description && Boolean(title) && 'mt-4')}>{children}</div>
        {footer ? <div className="mt-4 flex gap-2.5">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}
