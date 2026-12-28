import type { ReactNode } from 'react'
import { MButton } from './MButton'
import { Sheet } from './Sheet'

export interface ConfirmSheetProps {
  open: boolean
  onClose: () => void
  /** 问句标题，例如「删除这个卡组？」 */
  title: ReactNode
  /** 说清后果，例如「…将被永久删除，此操作无法撤销。」 */
  description?: ReactNode
  confirmText?: string
  cancelText?: string
  /** 危险操作：确认按钮用 danger 变体（红底/红字），默认 false */
  danger?: boolean
  /** 提交中：两个按钮都禁用，确认文案换「处理中…」，防重复提交 */
  loading?: boolean
  onConfirm: () => void
  theme?: 'dark' | 'light'
  /** 可选补充内容（例如影响范围、输入确认） */
  children?: ReactNode
}

/**
 * 危险确认抽屉：Sheet 的业务封装，对应设计稿 D-3 与状态稿 T1 / F4。
 * 可复用于删除卡组、删除好友、退出战队、取消订单。
 * 布局：问句标题 + 后果说明 + 等宽「取消 / 确认」双按钮，全部在底部抽屉里，不用居中弹窗。
 */
export function ConfirmSheet({
  open,
  onClose,
  title,
  description,
  confirmText = '确认',
  cancelText = '取消',
  danger = false,
  loading = false,
  onConfirm,
  theme = 'dark',
  children,
}: ConfirmSheetProps) {
  return (
    <Sheet
      open={open}
      onClose={() => {
        if (!loading) onClose()
      }}
      title={title}
      description={description}
      theme={theme}
      footer={
        <>
          <MButton variant="ghost" className="flex-1" onClick={onClose} disabled={loading}>
            {cancelText}
          </MButton>
          <MButton
            variant={danger ? 'danger' : 'primary'}
            className="flex-1"
            onClick={onConfirm}
            disabled={loading}
            aria-busy={loading}
          >
            {loading ? '处理中…' : confirmText}
          </MButton>
        </>
      }
    >
      {children}
    </Sheet>
  )
}
