import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import QRCode from 'qrcode'
import { Apple, ArrowLeft, Download, Orbit, QrCode, Smartphone, Sparkles } from 'lucide-react'

const COMPANY_NAME = '星沉文化科技有限公司'
const PRODUCT_NAME = '星轨 · 智能管理中枢'

// 安装包发布后填入对应地址即可自动启用下载按钮，无需改动页面结构
const APK_DOWNLOAD_URL = ''
const IOS_DOWNLOAD_URL = ''

/**
 * APP 下载页：预留 Android APK 与 iOS 安装包下载位，
 * 同时提供移动端网页版二维码，便于安装包发布前先扫码体验。
 */
export function AppDownloadPage() {
  const [qrDataUrl, setQrDataUrl] = useState('')

  useEffect(() => {
    const mobileUrl = `${window.location.origin}/m`
    QRCode.toDataURL(mobileUrl, {
      width: 176,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''))
  }, [])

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
            APP 下载 · Mobile App
          </div>
          <h1 className="mt-7 text-3xl font-bold sm:text-4xl lg:text-5xl">
            <span className="bg-gradient-to-r from-cyan-300 via-sky-200 to-purple-300 bg-clip-text text-transparent">
              下载 {PRODUCT_NAME.split(' · ')[0]} APP
            </span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-sm leading-relaxed text-slate-400 sm:text-base">
            移动端安装包正在准备中。你可以先扫码体验移动端网页版，或在下方预留入口获取正式安装包。
          </p>
        </div>

        {/* 扫码体验 */}
        <section className="mt-12 rounded-2xl border border-cyan-400/25 bg-gradient-to-br from-slate-900/90 to-cyan-950/25 p-6 backdrop-blur-xl sm:p-8">
          <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center sm:gap-9">
            <div className="flex h-48 w-48 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white p-2">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="移动端网页版二维码" className="h-full w-full object-contain" />
              ) : (
                <QrCode className="h-12 w-12 text-slate-400" />
              )}
            </div>
            <div className="space-y-3 text-center sm:text-left">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-medium text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                现已可用
              </div>
              <h2 className="text-xl font-bold text-white sm:text-2xl">扫码体验移动端网页版</h2>
              <p className="text-sm leading-relaxed text-slate-400">
                使用手机浏览器扫码即可打开星轨移动端界面，支持登录、卡册查询与店铺管理；无需安装即可使用。
              </p>
              <Link
                to="/m"
                className="inline-flex items-center gap-2 rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-4 py-2 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/20"
              >
                <Smartphone className="h-4 w-4" />
                打开移动端网页版
              </Link>
            </div>
          </div>
        </section>

        {/* 安装包下载位 */}
        <section className="mt-12">
          <div className="mb-6 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-xl font-bold text-white sm:text-2xl">安装包下载</h2>
              <p className="mt-1 text-sm text-slate-400">正式安装包发布后，下载按钮将自动开放</p>
            </div>
            <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-cyan-400/70">Coming Soon</span>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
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
              <h3 className="mt-5 text-lg font-bold text-white">Android 版</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                APK 安装包即将开放下载，支持 Android 8.0 及以上版本。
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
              <h3 className="mt-5 text-lg font-bold text-white">iOS 版</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                App Store 版本正在准备上架，开放后可从此处直接跳转安装。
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
