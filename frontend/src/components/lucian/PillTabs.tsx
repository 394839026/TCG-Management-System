// Lucian UX/UI Prompt #039 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#039
// Sliding pill tabs —— 保留 .u039-tabs / .u039-pill / .u039-tab 原始 CSS 与动效参数，
// 把示例数据面板替换为业务传入的 value/onChange，按 porting.md 适配 React 与自适应宽度。
import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'

export interface PillTabItem {
  value: string
  label: ReactNode
}

interface PillTabsProps {
  tabs: PillTabItem[]
  value: string
  onChange: (value: string) => void
  ariaLabel?: string
  className?: string
}

const PILL_TABS_CSS = `
.u039-tabs{position:relative;display:flex;align-items:center;padding:5px;border-radius:999px;background:var(--ux-surface);box-shadow:0 0 0 1px var(--ux-line);width:100%;overflow-x:auto;scrollbar-width:none}
.u039-tabs::-webkit-scrollbar{display:none}
.u039-pill{position:absolute;left:0;top:5px;bottom:5px;width:var(--w,80px);border-radius:999px;background:var(--ux-ink);transform:translateX(var(--x,5px));box-shadow:0 8px 16px -10px var(--ux-shadow-strong);transition:transform .5s var(--ux-spring),width .5s var(--ux-spring);pointer-events:none}
.u039-tab{position:relative;flex:1 0 auto;height:38px;padding:0 16px;border:0;border-radius:999px;background:none;font-size:14px;font-weight:680;color:var(--ux-ink-2);white-space:nowrap;transition:color .35s var(--ux-ease)}
.u039-tab[aria-selected="true"]{color:var(--ux-page)}
.u039-tab:focus-visible{outline:2px solid var(--ux-accent);outline-offset:2px}
@media (prefers-reduced-motion: reduce){.u039-pill,.u039-tab{transition:none!important}}
`

let cssInjected = false
function ensureCss() {
  if (cssInjected || typeof document === 'undefined') return
  const el = document.createElement('style')
  el.dataset.lucian = 'u039'
  el.textContent = PILL_TABS_CSS
  document.head.appendChild(el)
  cssInjected = true
}

export function PillTabs({ tabs, value, onChange, ariaLabel, className }: PillTabsProps) {
  ensureCss()
  const listRef = useRef<HTMLDivElement>(null)
  const pillRef = useRef<HTMLSpanElement>(null)
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([])

  const movePill = useCallback((animate: boolean) => {
    const pill = pillRef.current
    const index = tabs.findIndex(t => t.value === value)
    const btn = btnRefs.current[index]
    if (!pill || !btn) return
    if (!animate) pill.style.transition = 'none'
    pill.style.setProperty('--x', `${btn.offsetLeft}px`)
    pill.style.setProperty('--w', `${btn.offsetWidth}px`)
    if (!animate) {
      void pill.offsetWidth
      pill.style.transition = ''
    }
  }, [tabs, value])

  useLayoutEffect(() => {
    movePill(false)
    const ro = new ResizeObserver(() => movePill(false))
    if (listRef.current) ro.observe(listRef.current)
    return () => ro.disconnect()
  }, [movePill])

  useEffect(() => {
    const t = setTimeout(() => movePill(true), 0)
    return () => clearTimeout(t)
  }, [movePill])

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!dir) return
    e.preventDefault()
    const next = (index + dir + tabs.length) % tabs.length
    onChange(tabs[next].value)
    btnRefs.current[next]?.focus()
  }

  return (
    <div className={className}>
      <div className="ux u039-tabs" role="tablist" aria-label={ariaLabel} ref={listRef}>
        <span className="u039-pill" aria-hidden="true" ref={pillRef} />
        {tabs.map((tab, index) => (
          <button
            key={tab.value}
            ref={el => { btnRefs.current[index] = el }}
            type="button"
            role="tab"
            aria-selected={tab.value === value}
            tabIndex={tab.value === value ? 0 : -1}
            className="u039-tab"
            onClick={() => onChange(tab.value)}
            onKeyDown={e => handleKeyDown(e, index)}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </div>
  )
}
