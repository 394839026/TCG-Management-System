import { createContext, useContext, useEffect, type ReactNode } from 'react'

type SetFooter = (node: ReactNode) => void

const FooterContext = createContext<SetFooter>(() => {})

/** 由 MobileApp 提供：把子页面的吸底栏注册到 MobileLayout 的 footer 插槽 */
export function MobileFooterProvider({ value, children }: { value: SetFooter; children: ReactNode }) {
  return <FooterContext.Provider value={value}>{children}</FooterContext.Provider>
}

/**
 * 注册二级页吸底操作栏。
 * 通过 deps 控制更新（避免 JSX 每次渲染产生新引用导致无限重渲染）。
 * 组件卸载时自动清空，保证切页不残留上一页的吸底栏。
 */
export function useMobileFooter(render: () => ReactNode, deps: unknown[] = []): void {
  const setFooter = useContext(FooterContext)
  useEffect(() => {
    setFooter(render())
    return () => setFooter(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setFooter, ...deps])
}
