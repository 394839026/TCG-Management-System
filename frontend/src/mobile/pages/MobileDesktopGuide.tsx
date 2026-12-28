import type { ReactNode } from 'react'
import { Copy, Monitor } from 'lucide-react'
import { toast } from 'sonner'
import { SubHeader } from '@/components/mobile'

export interface GuideStat {
  label: string
  value: string | number
}

export interface MobileDesktopGuideProps {
  title: string
  description: string
  /** 对应桌面路由，用于复制完整链接 */
  desktopPath: string
  stats?: GuideStat[]
  note?: string
  extra?: ReactNode
}

/** C 级页面统一模板：只读摘要 + 桌面引导 + 复制链接 + 返回路径 */
export default function MobileDesktopGuide({ title, description, desktopPath, stats, note, extra }: MobileDesktopGuideProps) {
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${desktopPath}`)
      toast.success('桌面链接已复制')
    } catch {
      toast.error('复制失败，请手动复制地址')
    }
  }

  return (
    <div className="px-4 pb-8 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title={title} onBack={() => history.back()} />

      {stats?.length ? (
        <section className="grid grid-cols-3 gap-2">
          {stats.map((s) => (
            <div key={s.label} className="rounded-m-md border border-m-line bg-m-surface p-3 text-center">
              <p className="truncate text-m-lg font-extrabold leading-tight text-m-brand tabular-nums">{s.value}</p>
              <p className="mt-1 truncate text-m-2xs text-m-text3">{s.label}</p>
            </div>
          ))}
        </section>
      ) : null}

      {extra ? <div className="mt-3">{extra}</div> : null}

      <section className="mt-3 rounded-m-lg border border-m-line bg-gradient-to-br from-m-surface2 to-m-surface p-4">
        <div className="flex items-start gap-3">
          <div className="grid h-11 w-11 flex-none place-items-center rounded-[14px] bg-m-brand/15 text-m-brand">
            <Monitor className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-m-sm font-extrabold">请在电脑上打开</p>
            <p className="mt-1.5 text-m-xs leading-relaxed text-m-text3">{description}</p>
          </div>
        </div>
        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-m-line pt-3">
          <code className="min-w-0 truncate text-m-2xs text-m-text3">{desktopPath}</code>
          <button type="button" onClick={copyLink} aria-label="复制桌面链接" className="flex flex-none items-center gap-1 rounded-full border border-m-line bg-m-surface2 px-3 py-1.5 text-m-2xs font-semibold text-m-text2">
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />复制链接
          </button>
        </div>
      </section>

      {note ? <p className="mt-3 text-center text-m-2xs leading-relaxed text-m-text3">{note}</p> : null}
    </div>
  )
}
