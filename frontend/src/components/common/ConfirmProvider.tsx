// 全局确认弹窗服务：以 Promise 方式提供确认结果，替代浏览器原生 confirm。
// 页面通过 useConfirm() 拿到 confirm 函数，调用后得到 Promise<boolean>。
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { ConfirmDialog, type ConfirmConfig, type ConfirmVariant } from './ConfirmDialog'

/** 支持直接传字符串（自动推断样式与标题），或传完整配置对象精细控制 */
export type ConfirmOptions = string | (Partial<ConfirmConfig> & { description?: string })

interface ConfirmContextValue {
  confirm: (options: ConfirmOptions) => Promise<boolean>
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null)

/** 根据提示文案推断语义样式，让大多数调用点只需传一句提示语 */
function inferVariant(text: string): ConfirmVariant {
  if (/警告|⚠|删除所有|全部删除|无法撤销/.test(text)) return 'warning'
  if (/取消解除|批准|同意|通过|归还|启用|兑换|使用|恢复/.test(text)) return 'success'
  if (/删除|移除|解除|解约|终止|拒绝|清空|永久|退出|撤销|不再显示/.test(text)) return 'danger'
  return 'default'
}

function inferTitle(variant: ConfirmVariant): string {
  switch (variant) {
    case 'danger': return '危险操作'
    case 'warning': return '请注意'
    case 'success': return '操作确认'
    default: return '操作确认'
  }
}

interface ConfirmState extends ConfirmConfig {
  resolve: (value: boolean) => void
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ConfirmState | null>(null)

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      let config: ConfirmConfig
      if (typeof options === 'string') {
        const variant = inferVariant(options)
        config = {
          title: inferTitle(variant),
          description: options,
          variant,
          confirmText: variant === 'warning' ? '继续' : '确认',
        }
      } else {
        const variant = options.variant || inferVariant(options.description || options.title || '')
        config = {
          title: options.title || inferTitle(variant),
          description: options.description,
          variant,
          confirmText: options.confirmText || (variant === 'warning' ? '继续' : '确认'),
          cancelText: options.cancelText,
        }
      }
      setState({ ...config, resolve })
    })
  }, [])

  const settle = (value: boolean) => {
    if (!state) return
    state.resolve(value)
    setState(null)
  }

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      {state && (
        <ConfirmDialog
          open
          onOpenChange={(open) => { if (!open) settle(false) }}
          title={state.title}
          description={state.description}
          confirmText={state.confirmText}
          cancelText={state.cancelText}
          variant={state.variant}
          onConfirm={() => settle(true)}
        />
      )}
    </ConfirmContext.Provider>
  )
}

/** 获取全局 confirm 函数；返回 Promise<boolean>，用法：if (await confirm('确定删除吗？')) { ... } */
export function useConfirm() {
  const ctx = useContext(ConfirmContext)
  if (!ctx) throw new Error('useConfirm 必须在 ConfirmProvider 内使用')
  return ctx.confirm
}
