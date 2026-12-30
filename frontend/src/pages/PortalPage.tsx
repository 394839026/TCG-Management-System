import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, ArrowUpRight, Monitor, Orbit, ShieldCheck, Smartphone, Sparkles } from 'lucide-react'
import { useUnifiedEntry } from '@/lib/unifiedEntry'

const COMPANY_NAME = '星沉文化科技有限公司'
const PRODUCT_NAME = '星轨 · 智能管理中枢'

/**
 * 统一登录入口：官网所有「进入星轨」按钮收敛到此页，
 * 集中提供「网页版登录」与「APP 下载」两个入口，后续扩展其他端只需增加卡片。
 */
export function PortalPage() {
  const [searchParams] = useSearchParams()
  const { isAuthenticated, isLoading, target, destination } = useUnifiedEntry(searchParams.get('next'))

  // 已登录则直达目标功能页（默认星轨），无需二次登录；未登录才显示统一入口
  if (isLoading) return null
  if (isAuthenticated) return <Navigate to={target} replace />

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#050914] text-slate-100">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_15%_10%,rgba(34,211,238,0.14),transparent_45%),radial-gradient(ellipse_at_85%_30%,rgba(168,85,247,0.14),transparent_45%),linear-gradient(180deg,#050914_0%,#070b18_60%,#040711_100%)]" />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(148,163,184,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.35) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />

      <header className="relative z-10 border-b border-white/10 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link to="/" className="flex items-center gap-3 group">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-400/30 bg-gradient-to-br from-cyan-500/20 to-purple-500/20 shadow-lg shadow-cyan-500/10">
              <Orbit className="h-5 w-5 text-cyan-300 group-hover:rotate-12 transition-transform" />
            </div>
            <div className="leading-tight">
              <p className="text-sm font-semibold tracking-wide text-white sm:text-base">{COMPANY_NAME}</p>
              <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-cyan-400/70">XINGCHEN CULTURE</p>
            </div>
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-200 sm:text-sm"
          >
            <ArrowLeft className="h-4 w-4" />
            返回官网
          </Link>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-5xl px-5 pb-20 pt-16 sm:px-8 sm:pt-24">
        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-500/10 px-4 py-1.5 font-mono text-xs tracking-wider text-cyan-300">
            <Sparkles className="h-3.5 w-3.5" />
            统一登录入口 · Unified Access
          </div>
          <h1 className="mt-7 text-3xl font-bold sm:text-4xl lg:text-5xl">
            <span className="bg-gradient-to-r from-cyan-300 via-sky-200 to-purple-300 bg-clip-text text-transparent">
              进入 {PRODUCT_NAME}
            </span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-sm leading-relaxed text-slate-400 sm:text-base">
            选择你的使用方式，登录星轨管理电子卡册、店铺、战队与赛事。
          </p>
        </div>

        <div className="mt-14 grid gap-5 md:grid-cols-2">
          {/* 网页版登录 */}
          <Link
            to={destination}
            className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-cyan-400/30 bg-gradient-to-br from-slate-900/90 via-slate-900/70 to-cyan-950/30 p-7 backdrop-blur-xl transition hover:border-cyan-300/60 hover:shadow-2xl hover:shadow-cyan-500/10 sm:p-8"
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/60 to-transparent" />
            <div>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/15">
                <Monitor className="h-6 w-6 text-cyan-300" />
              </div>
              <h2 className="mt-6 text-xl font-bold text-white sm:text-2xl">网页版登录</h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-400">
                通过浏览器直接登录，完整支持桌面与平板端：卡册库存、店铺经营、战队协作、预定接龙与赛事管理。
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {['全功能支持', '桌面 / 平板适配', '账号密码登录'].map(tag => (
                  <span
                    key={tag}
                    className="rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-300"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-cyan-300">
              前往网页版登录
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </div>
          </Link>

          {/* APP 下载 */}
          <Link
            to="/app-download"
            className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-purple-400/25 bg-gradient-to-br from-slate-900/90 via-slate-900/70 to-purple-950/30 p-7 backdrop-blur-xl transition hover:border-purple-300/60 hover:shadow-2xl hover:shadow-purple-500/10 sm:p-8"
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-purple-400/60 to-transparent" />
            <div>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-purple-400/30 bg-purple-500/15">
                <Smartphone className="h-6 w-6 text-purple-300" />
              </div>
              <h2 className="mt-6 text-xl font-bold text-white sm:text-2xl">APP 下载</h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-400">
                获取星轨移动端 APP，随时随地查看卡册、管理店铺与接收赛事通知；也可先扫码体验移动端网页版。
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {['Android / iOS', '扫码体验', '安装包即将开放'].map(tag => (
                  <span
                    key={tag}
                    className="rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-300"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-purple-300">
              前往 APP 下载页
              <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </div>
          </Link>
        </div>

        <div className="mt-10 flex items-center justify-center gap-1.5 font-mono text-[11px] text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-cyan-400/60" />
          首次注册需邀请码 · 所有入口均指向同一星轨账号体系
        </div>
      </main>

      <footer className="relative z-10 border-t border-white/10">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-5 py-6 text-xs text-slate-500 sm:flex-row sm:px-8">
          <p>© {new Date().getFullYear()} {COMPANY_NAME}</p>
          <div className="flex items-center gap-4">
            <Link to="/" className="transition hover:text-cyan-300">返回官网</Link>
            <Link to={destination} className="transition hover:text-cyan-300">网页版登录</Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
