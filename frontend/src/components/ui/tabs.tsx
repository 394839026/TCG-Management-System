// Lucian UX/UI Prompt #039 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#039
// Sliding pill tabs —— 将 .u039-tabs / .u039-pill / .u039-tab 的设计与 .5s var(--ux-spring)
// 滑动动效移植到全站共享 Tabs，保留 Radix 的 roving focus 与键盘导航。
import * as React from "react"
import * as TabsPrimitive from "@radix-ui/react-tabs"
import { cn } from "@/lib/utils"

const Tabs = TabsPrimitive.Root

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, children, ...props }, forwardedRef) => {
  const listRef = React.useRef<HTMLDivElement | null>(null)
  const pillRef = React.useRef<HTMLSpanElement | null>(null)

  const setRefs = React.useCallback((node: HTMLDivElement | null) => {
    listRef.current = node
    if (typeof forwardedRef === 'function') forwardedRef(node)
    else if (forwardedRef) forwardedRef.current = node
  }, [forwardedRef])

  const movePill = React.useCallback(() => {
    const list = listRef.current
    const pill = pillRef.current
    const active = list?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')
    if (!list || !pill || !active) return
    pill.style.setProperty('--x', `${active.offsetLeft}px`)
    pill.style.setProperty('--y', `${active.offsetTop}px`)
    pill.style.setProperty('--w', `${active.offsetWidth}px`)
    pill.style.opacity = '1'
  }, [])

  React.useLayoutEffect(() => {
    movePill()
    const list = listRef.current
    if (!list) return
    const ro = new ResizeObserver(movePill)
    ro.observe(list)
    const mo = new MutationObserver(movePill)
    mo.observe(list, { attributes: true, subtree: true, attributeFilter: ['data-state'] })
    return () => { ro.disconnect(); mo.disconnect() }
  }, [children, movePill])

  return (
    <TabsPrimitive.List
      ref={setRefs}
      className={cn(
        "lucian-tabs-list relative inline-flex max-w-full flex-wrap items-center justify-start rounded-full bg-[var(--ux-surface)] p-[5px] text-[var(--ux-ink-2)] shadow-[0_0_0_1px_var(--ux-line)]",
        className
      )}
      {...props}
    >
      <span className="lucian-tabs-pill" aria-hidden="true" ref={pillRef} />
      {children}
    </TabsPrimitive.List>
  )
})
TabsList.displayName = TabsPrimitive.List.displayName

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "lucian-tabs-trigger relative z-10 inline-flex items-center justify-center whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-semibold ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ux-accent)] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 text-[var(--ux-ink-2)] data-[state=active]:text-[var(--ux-page)]",
      className
    )}
    {...props}
  />
))
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ux-accent)] focus-visible:ring-offset-2",
      className
    )}
    {...props}
  />
))
TabsContent.displayName = TabsPrimitive.Content.displayName

export { Tabs, TabsList, TabsTrigger, TabsContent }
