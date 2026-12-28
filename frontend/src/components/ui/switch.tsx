import * as React from "react"
import { cn } from "@/lib/utils"

export interface SwitchProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  onCheckedChange?: (checked: boolean) => void
}

/**
 * Lucian UX/UI Prompt #013 · Stretchy switch · MIT License (c) 2026 Seokwoooo
 * https://lucianlabs.dev/uxui-prompt/#013
 * 保留原 h-6 w-11 尺寸与受控 API，移植弹性拉伸旋钮与 ✓/✕ 描边动画。
 */
const Switch = React.forwardRef<HTMLInputElement, SwitchProps>(
  ({ className, checked, onCheckedChange, onChange, disabled, ...props }, ref) => {
    const [stretch, setStretch] = React.useState(false)
    const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)

    React.useEffect(() => {
      return () => {
        if (timer.current) clearTimeout(timer.current)
      }
    }, [])

    const pulse = () => {
      if (typeof window !== 'undefined' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      setStretch(true)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setStretch(false), 170)
    }

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      pulse()
      onChange?.(e)
      onCheckedChange?.(e.target.checked)
    }

    return (
      <button
        role="switch"
        type="button"
        aria-checked={checked}
        disabled={disabled}
        className={cn(
          "lucian-switch peer inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
          checked ? "bg-primary" : "bg-muted",
          stretch && "is-stretch",
          className
        )}
        onClick={() => {
          if (disabled) return
          pulse()
          onCheckedChange?.(!checked)
        }}
      >
        <input
          type="checkbox"
          ref={ref}
          checked={checked}
          onChange={handleChange}
          disabled={disabled}
          className="sr-only"
          {...props}
        />
        <span className="lucian-switch-knob pointer-events-none block h-4 w-4 rounded-full bg-background shadow-lg ring-0" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path className="lucian-switch-x" d="M7.5 7.5l9 9M16.5 7.5l-9 9" />
            <path className="lucian-switch-v" d="M5.5 12.5l4.5 4.5 8.5-9" />
          </svg>
        </span>
      </button>
    )
  }
)
Switch.displayName = "Switch"

export { Switch }
