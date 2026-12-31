import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  KeyRound,
  Monitor,
  Orbit,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react'
import { ACCOUNT_CENTER_PATH, useUnifiedEntry } from '@/lib/unifiedEntry'

import { OfficialWhisper } from './OfficialWhisper'

const COMPANY_NAME = '星沉'
const PRODUCT_NAME = '星轨 · Starlane'

/**
 * 统一入口：将「登录」与「进入星轨」拆分为两个独立功能。
 * - 账号登录：登录后回到本页，不自动进入星轨，登录态供后续其他功能/网页复用
 * - 进入星轨：已登录直达星轨，未登录先登录并回跳星轨
 * - APP 下载：移动端安装包入口
 */
export function PortalPage() {
  const [searchParams] = useSearchParams()
  const { isAuthenticated, user, entryDestination, loginDestination } = useUnifiedEntry(
    searchParams.get('next'),
    '/portal'
  )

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
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link to="/" className="flex items-center gap-3 group">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-400/30 bg-gradient-to-br from-cyan-500/20 to-purple-500/20 shadow-lg shadow-cyan-500/10">
              <Orbit className="h-5 w-5 text-cyan-300 group-hover:rotate-12 transition-transform" />
            </div>
            <div className="leading-tight">
              <p className="text-sm font-semibold tracking-wide text-white sm:text-base">{COMPANY_NAME}</p>
              <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-cyan-400/70">XINGCHEN</p>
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

      <main className="relative z-10 mx-auto max-w-6xl px-5 pb-20 pt-16 sm:px-8 sm:pt-24">
        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-500/10 px-4 py-1.5 font-mono text-xs tracking-wider text-cyan-300">
            <Sparkles className="h-3.5 w-3.5" />
            统一入口 · Unified Access
          </div>
          <h1 className="mt-7 text-3xl font-bold sm:text-4xl lg:text-5xl">
            <span className="bg-gradient-to-r from-cyan-300 via-sky-200 to-purple-300 bg-clip-text text-transparent">
              登录与进入 {PRODUCT_NAME}
            </span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-sm leading-relaxed text-slate-400 sm:text-base">
            登录与进入星轨是两个独立功能：可仅登录账号供后续其他功能复用，也可直接进入星轨管理电子卡册、店铺、战队与赛事。
          </p>
          <div
            className={`mx-auto mt-6 inline-flex items-center gap-2 rounded-full border px-4 py-1.5 font-mono text-xs ${
              isAuthenticated
                ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                : 'border-white/10 bg-white/[0.03] text-slate-400'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${isAuthenticated ? 'bg-emerald-400' : 'bg-slate-500'}`} />
            {isAuthenticated
              ? `已登录${user?.username ? `（${user.username}）` : ''}，进入星轨无需二次登录`
              : '尚未登录：可先仅登录（留在本页），或直接进入星轨（先登录再回跳）'}
          </div>
        </div>

        <div className="mt-14 grid gap-5 md:grid-cols-3">
          {/* 账号登录（独立功能：登录后留在本页） */}
          <Link
            to={isAuthenticated ? ACCOUNT_CENTER_PATH : loginDestination}
            className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-sky-400/25 bg-gradient-to-br from-slate-900/90 via-slate-900/70 to-sky-950/30 p-6 backdrop-blur-xl transition hover:border-sky-300/60 hover:shadow-2xl hover:shadow-sky-500/10 sm:p-7"
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-sky-400/60 to-transparent" />
            <div>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/15">
                <KeyRound className="h-6 w-6 text-sky-300" />
              </div>
              <h2 className="mt-6 text-xl font-bold text-white">{isAuthenticated ? '账号中心' : '账号登录'}</h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-400">
                {isAuthenticated
                  ? '当前已登录星沉文化统一账号，可前往账号中心查看资料；登录态可被官网及后续其他功能、网页复用。'
                  : '仅登录星沉文化统一账号，登录成功后留在当前页面，不自动跳转星轨；登录态可供其他功能与网页复用。'}
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {['统一账号', '登录后留在本页', '无需邀请码注册'].map(tag => (
                  <span
                    key={tag}
                    className="rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-300"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-sky-300">
              {isAuthenticated ? '前往账号中心' : '前往账号登录'}
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </div>
          </Link>

          {/* 进入星轨（独立功能：已登录直达，未登录先登录再回跳） */}
          <Link
            to={entryDestination}
            className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-cyan-400/30 bg-gradient-to-br from-slate-900/90 via-slate-900/70 to-cyan-950/30 p-6 backdrop-blur-xl transition hover:border-cyan-300/60 hover:shadow-2xl hover:shadow-cyan-500/10 sm:p-7"
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/60 to-transparent" />
            <div>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/15">
                <Monitor className="h-6 w-6 text-cyan-300" />
              </div>
              <h2 className="mt-6 text-xl font-bold text-white">进入星轨</h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-400">
                进入星轨 · Starlane，完整支持桌面与平板端：卡册库存、店铺经营、战队协作、预定接龙与赛事管理。已登录直接进入，未登录先完成登录再自动回到星轨。
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {['全功能支持', '桌面 / 平板适配', '免二次登录'].map(tag => (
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
              {isAuthenticated ? '直接进入星轨' : '登录后进入星轨'}
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </div>
          </Link>

          {/* APP 下载 */}
          <Link
            to="/app-download"
            className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-purple-400/25 bg-gradient-to-br from-slate-900/90 via-slate-900/70 to-purple-950/30 p-6 backdrop-blur-xl transition hover:border-purple-300/60 hover:shadow-2xl hover:shadow-purple-500/10 sm:p-7"
          >
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-purple-400/60 to-transparent" />
            <div>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-purple-400/30 bg-purple-500/15">
                <Smartphone className="h-6 w-6 text-purple-300" />
              </div>
              <h2 className="mt-6 text-xl font-bold text-white">APP 下载</h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-400">
                获取星轨移动端 APP，随时随地查看卡册、管理店铺与接收赛事通知。
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {['Android / iOS', '安装包即将开放'].map(tag => (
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
          统一账号体系 · 一次登录多业务复用
        </div>
      </main>

      <footer className="relative z-10 border-t border-white/10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-5 py-6 text-xs text-slate-500 sm:flex-row sm:px-8">
          <p>© {new Date().getFullYear()} {COMPANY_NAME}</p>
          <div className="flex items-center gap-4">
            <Link to="/" className="transition hover:text-cyan-300">返回官网</Link>
            <Link to={loginDestination} className="transition hover:text-cyan-300">账号登录</Link>
            <Link to={entryDestination} className="transition hover:text-cyan-300">进入星轨</Link>
          </div>
        </div>
        <OfficialWhisper />
      </footer>
    </div>
  )
}
