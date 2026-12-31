import { Link } from 'react-router-dom'
import { Apple, ArrowLeft, Download, Monitor, Orbit, Smartphone, Sparkles } from 'lucide-react'

const COMPANY_NAME = '星沉'
const PRODUCT_NAME = '星轨 · Starlane'

// 桌面端 EXE 已发布；移动端安装包发布后填入对应地址即可自动启用
const DESKTOP_EXE_URL = '/downloads/StarAtlas-Setup.exe'
const DESKTOP_VERSION = '3.29.0'
const APK_DOWNLOAD_URL = ''
const IOS_DOWNLOAD_URL = ''

/**
 * APP 下载页：预留 Android APK 与 iOS 安装包下载位。
 */
export function AppDownloadPage() {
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
              <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-cyan-400/70">XINGCHEN</p>
            </div>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              to="/portal"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-200 sm:text-sm"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              统一入口
            </Link>
            <Link
              to="/"
              className="hidden rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-200 sm:inline-block sm:text-sm"
            >
              官网
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-5xl px-5 pb-20 pt-16 sm:px-8 sm:pt-24">
        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-500/10 px-4 py-1.5 font-mono text-xs tracking-wider text-cyan-300">
            <Sparkles className="h-3.5 w-3.5" />
            APP 下载 · Desktop & Mobile
          </div>
          <h1 className="mt-7 text-3xl font-bold sm:text-4xl lg:text-5xl">
            <span className="bg-gradient-to-r from-cyan-300 via-sky-200 to-purple-300 bg-clip-text text-transparent">
              下载桌面端与 APP
            </span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-sm leading-relaxed text-slate-400 sm:text-base">
            「星沉」旗下桌面端与移动端同属官网统一账号体系：Windows 原生桌面端（星图 · StarAtlas）已开放下载，不登录可离线使用，数据默认保存在本机；登录官网账号后可与网页端同步。移动端 APP 正在准备中，将同步覆盖卡册、店铺、战队与赛事等星轨核心能力。
          </p>
        </div>

        {/* 安装包下载位 */}
        <section className="mt-12">
          <div className="mb-6 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-xl font-bold text-white sm:text-2xl">安装包下载</h2>
              <p className="mt-1 text-sm text-slate-400">桌面端已开放，移动端发布后自动开放下载</p>
            </div>
            <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-emerald-400/80">Windows Available</span>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            {/* Windows 桌面端 */}
            <div className="relative overflow-hidden rounded-2xl border border-cyan-400/30 bg-gradient-to-br from-slate-900/90 via-slate-900/70 to-purple-950/35 p-6 backdrop-blur-xl sm:p-7 md:col-span-2">
              <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/60 to-transparent" />
              <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
                <div className="max-w-2xl">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/15">
                      <Monitor className="h-5 w-5 text-cyan-300" />
                    </div>
                    <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                      已开放 · v{DESKTOP_VERSION}
                    </span>
                  </div>
                  <h3 className="mt-5 text-lg font-bold text-white">星图 · StarAtlas Windows 桌面端</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">
                    面向个人与团队的原生桌面工作台：专注计时、阶段与交付、任务与甘特时间轴、复盘笔记、星穹文件地图与团队共享工作区；内置托盘常驻、提醒通知、全局快捷键与截图、自动更新等桌面能力。
                    未登录即可离线使用，数据默认保存在本机客户端；登录官网账号后，可与网页端同步。
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {['Windows 10 / 11 (64 位)', '原生托盘与通知', '全局快捷键 / 截图', '星穹文件地图', '离线本地保存', '官网账号登录', '与网页端同步'].map((tag) => (
                      <span key={tag} className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-300">
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-stretch gap-2 lg:items-end">
                  <a
                    href={DESKTOP_EXE_URL}
                    download
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-purple-500 px-7 py-3.5 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110"
                  >
                    <Download className="h-4 w-4" />
                    下载 Windows 安装包 (.exe)
                  </a>
                  <span className="text-center text-[11px] text-slate-500 lg:text-right">默认所有官网用户均可使用</span>
                </div>
              </div>
            </div>
            {/* Android */}
            <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-slate-900/70 p-6 backdrop-blur-xl sm:p-7">
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/15">
                  <Smartphone className="h-5 w-5 text-cyan-300" />
                </div>
                <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300">
                  待发布
                </span>
              </div>
              <h3 className="mt-5 text-lg font-bold text-white">Android 版 · 星轨移动端</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                APK 安装包即将开放下载，支持 Android 8.0 及以上版本。使用「星沉」官网统一账号登录，与网页端数据同步，覆盖电子卡册、店铺经营、战队协作与赛事管理；并联动「沉星之间」「橙逯卡牌」线下牌店及展会合作活动。
              </p>
              <div className="mt-6">
                {APK_DOWNLOAD_URL ? (
                  <a
                    href={APK_DOWNLOAD_URL}
                    download
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-purple-500 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:brightness-110"
                  >
                    <Download className="h-4 w-4" />
                    下载 Android 安装包
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="inline-flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-5 py-3 text-sm font-medium text-slate-500"
                  >
                    <Download className="h-4 w-4" />
                    安装包待发布
                  </button>
                )}
              </div>
            </div>

            {/* iOS */}
            <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-slate-900/70 p-6 backdrop-blur-xl sm:p-7">
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-purple-400/30 bg-purple-500/15">
                  <Apple className="h-5 w-5 text-purple-300" />
                </div>
                <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300">
                  待上架
                </span>
              </div>
              <h3 className="mt-5 text-lg font-bold text-white">iOS 版 · 星轨移动端</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                App Store 版本正在准备上架，开放后可从此处直接跳转安装。与 Android 版共用官网统一账号与云端数据，支持卡册、店铺、战队、赛事等核心功能，以及线下门店与展会合作联动。
              </p>
              <div className="mt-6">
                {IOS_DOWNLOAD_URL ? (
                  <a
                    href={IOS_DOWNLOAD_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-purple-500 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:brightness-110"
                  >
                    <Download className="h-4 w-4" />
                    前往 App Store 下载
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="inline-flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-5 py-3 text-sm font-medium text-slate-500"
                  >
                    <Download className="h-4 w-4" />
                    等待上架
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-white/10">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-5 py-6 text-xs text-slate-500 sm:flex-row sm:px-8">
          <p>© {new Date().getFullYear()} {COMPANY_NAME}</p>
          <div className="flex items-center gap-4">
            <Link to="/portal" className="transition hover:text-cyan-300">统一登录入口</Link>
            <Link to="/" className="transition hover:text-cyan-300">返回官网</Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
