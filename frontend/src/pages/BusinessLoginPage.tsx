import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  FolderKanban,
  Gamepad2,
  Handshake,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Mic2,
  Monitor,
  Orbit,
  ShieldCheck,
  Smartphone,
  Sparkles,
  User,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { authService } from '@/services/auth'
import { DEFAULT_LOGIN_RETURN_PATH, sanitizeNextPath, useUnifiedEntry } from '@/lib/unifiedEntry'

const COMPANY_NAME = '星沉文化科技有限公司'
const PRODUCT_NAME = '星轨 · 智能管理中枢'

const BUSINESS_TAGS = [
  { icon: Layers, label: '集换式卡牌' },
  { icon: Handshake, label: '合作游戏项目' },
  { icon: Gamepad2, label: '独立游戏' },
  { icon: Mic2, label: '虚拟主播' },
  { icon: FolderKanban, label: '项目管理' },
] as const

/**
 * 官网通用业务登录页：面向星沉文化官网各业务线的统一账号登录 / 注册。
 * 与星轨赛博登录页（/login）分离：本页登录后回到来源页（默认官网 /），
 * 登录态可被官网及后续其他业务复用；「进入星轨」仍是独立动作，需已激活邀请码。
 */
export function BusinessLoginPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { login, register, logout, isAuthenticated, isLoading: authLoading, user } = useAuth()
  const { entryDestination } = useUnifiedEntry('/dashboard', DEFAULT_LOGIN_RETURN_PATH)

  const rawNext = sanitizeNextPath(searchParams.get('next'))
  const returnTo = rawNext.split('?')[0] === '/business-login' ? DEFAULT_LOGIN_RETURN_PATH : rawNext

  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [formError, setFormError] = useState('')
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    username: '',
    inviteCode: '',
  })
  const [inviteCheck, setInviteCheck] = useState<{
    status: 'idle' | 'checking' | 'valid' | 'invalid'
    message: string
  }>({ status: 'idle', message: '' })

  // 注册输入邀请码时实时校验可用性（不消耗）
  useEffect(() => {
    const code = formData.inviteCode.trim()
    if (mode !== 'register' || code.length < 8) {
      setInviteCheck({ status: 'idle', message: '' })
      return
    }
    let cancelled = false
    setInviteCheck({ status: 'checking', message: '正在校验邀请码...' })
    const timer = setTimeout(async () => {
      try {
        const result = await authService.checkInviteCode(code)
        if (cancelled) return
        setInviteCheck({
          status: result.valid ? 'valid' : 'invalid',
          message: result.message,
        })
      } catch {
        if (!cancelled) setInviteCheck({ status: 'idle', message: '' })
      }
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [formData.inviteCode, mode])

  const switchMode = (nextMode: 'login' | 'register') => {
    if (nextMode === mode) return
    setMode(nextMode)
    setFormError('')
    setInviteCheck({ status: 'idle', message: '' })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return
    setFormError('')
    setIsSubmitting(true)
    try {
      if (mode === 'login') {
        await login(formData.email.trim(), formData.password)
        toast.success('登录成功，欢迎回来')
      } else {
        await register(formData.username.trim(), formData.email.trim(), formData.password, formData.inviteCode.trim())
        toast.success('注册成功，统一账号已创建')
      }
      navigate(returnTo, { replace: true })
    } catch (error: any) {
      const message =
        error?.response?.data?.message ||
        error?.message ||
        (mode === 'login' ? '登录失败，请检查邮箱和密码' : '注册失败，请稍后重试')
      setFormError(message)
      toast.error(message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleLogout = () => {
    logout()
    setFormData({ email: '', password: '', username: '', inviteCode: '' })
    setFormError('')
    toast.success('已退出登录')
  }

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
      <div className="pointer-events-none absolute -top-48 left-1/2 h-[36rem] w-[36rem] -translate-x-1/2 rounded-full border border-cyan-400/10" />

      <header className="relative z-10 border-b border-white/10 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link to="/" className="flex items-center gap-3 group">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-400/30 bg-gradient-to-br from-cyan-500/20 to-purple-500/20 shadow-lg shadow-cyan-500/10">
              <Orbit className="h-5 w-5 text-cyan-300 transition-transform group-hover:rotate-12" />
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
              统一入口
            </Link>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-200 sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4" />
              返回官网
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto grid max-w-6xl gap-12 px-5 pb-20 pt-12 sm:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-16 lg:pt-20">
        {/* 左侧：统一账号与业务说明 */}
        <section>
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-500/10 px-4 py-1.5 font-mono text-xs tracking-wider text-cyan-300">
            <Sparkles className="h-3.5 w-3.5" />
            通用业务登录 · Unified Account
          </div>
          <h1 className="mt-7 text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl">
            <span className="bg-gradient-to-r from-cyan-300 via-sky-200 to-purple-300 bg-clip-text text-transparent">
              一个账号，畅行星沉文化业务
            </span>
          </h1>
          <p className="mt-5 max-w-xl text-sm leading-relaxed text-slate-400 sm:text-base">
            使用星沉文化统一账号登录官网与旗下各项业务，无需重复注册。登录与进入「{PRODUCT_NAME}」相互独立，登录态可在各业务板块间复用。
          </p>

          <div className="mt-9">
            <div className="mb-4 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-slate-500">
              <span className="h-px w-8 bg-cyan-400/40" />
              适用业务板块
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {BUSINESS_TAGS.map(({ icon: Icon, label }) => (
                <div
                  key={label}
                  className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-sm text-slate-300"
                >
                  <Icon className="h-4 w-4 shrink-0 text-cyan-400/80" />
                  <span>{label}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-8 rounded-2xl border border-sky-400/20 bg-slate-900/60 p-5 backdrop-blur-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-sky-400/30 bg-sky-500/15">
                <ShieldCheck className="h-4 w-4 text-sky-300" />
              </div>
              <div className="text-sm leading-relaxed text-slate-400">
                <p className="font-medium text-slate-200">官网注册 / 登录无需邀请码</p>
                <p className="mt-1">
                  填写邀请码可解锁星轨；也可稍后在激活页补填。已进入星轨的账号可直接共享本页登录态。
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 右侧：登录 / 注册表单或已登录态 */}
        <section className="relative">
          <div className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-cyan-500/10 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-16 -left-16 h-48 w-48 rounded-full bg-purple-500/10 blur-3xl" />

          <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-slate-900/80 p-6 shadow-2xl shadow-cyan-950/40 backdrop-blur-2xl sm:p-9">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/60 to-transparent" />

            {authLoading ? (
              <div className="flex min-h-[380px] items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                正在校验登录状态...
              </div>
            ) : isAuthenticated ? (
              <div className="space-y-6">
                <div>
                  <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-1 font-mono text-[11px] text-emerald-300">
                    <BadgeCheck className="h-3.5 w-3.5" />
                    已登录统一账号
                  </div>
                  <h2 className="mt-5 text-2xl font-bold text-white">{user?.username || '星沉用户'}</h2>
                  <p className="mt-1 text-sm text-slate-400">{user?.email}</p>
                  <div className="mt-4 inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-slate-300">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        user?.starOrbitAccess === false ? 'bg-amber-400' : 'bg-emerald-400'
                      }`}
                    />
                    {user?.starOrbitAccess === false ? '星轨权限待激活（需填写邀请码）' : '星轨权限已开通'}
                  </div>
                </div>

                <div className="space-y-3">
                  <Link
                    to={entryDestination}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-purple-500 px-5 py-3.5 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110"
                  >
                    <Monitor className="h-4 w-4" />
                    {user?.starOrbitAccess === false ? '激活并进入星轨' : '进入星轨'}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <div className="grid grid-cols-2 gap-3">
                    <Link
                      to="/settings"
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-sm font-medium text-slate-200 transition hover:border-cyan-400/40 hover:text-cyan-200"
                    >
                      账号中心
                    </Link>
                    <Link
                      to={returnTo}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-sm font-medium text-slate-200 transition hover:border-cyan-400/40 hover:text-cyan-200"
                    >
                      返回来源页
                    </Link>
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 px-4 py-2.5 text-xs text-slate-400 transition hover:border-rose-400/30 hover:text-rose-300"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    退出登录
                  </button>
                </div>

                <p className="border-t border-white/10 pt-5 text-center font-mono text-[11px] text-slate-500">
                  登录态已共享 · 进入星轨与业务登录为独立操作
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-1">
                  <h2 className="text-2xl font-bold text-white">登录统一账号</h2>
                  <p className="text-sm text-slate-400">登录后留在官网，不自动进入星轨</p>
                </div>

                <div className="mt-6 grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-slate-950/60 p-1">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className={`rounded-lg py-2.5 text-sm font-medium transition ${
                      mode === 'login'
                        ? 'bg-gradient-to-r from-cyan-500/20 to-sky-500/20 text-cyan-200 shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    账号登录
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className={`rounded-lg py-2.5 text-sm font-medium transition ${
                      mode === 'register'
                        ? 'bg-gradient-to-r from-cyan-500/20 to-sky-500/20 text-cyan-200 shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    注册账号
                  </button>
                </div>

                <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                  {mode === 'register' && (
                    <div className="space-y-1.5">
                      <label htmlFor="business-register-username" className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                        <User className="h-3.5 w-3.5 text-cyan-400/80" />
                        用户名
                      </label>
                      <input
                        id="business-register-username"
                        type="text"
                        placeholder="请输入用户名"
                        value={formData.username}
                        onChange={e => setFormData({ ...formData, username: e.target.value })}
                        required={mode === 'register'}
                        minLength={2}
                        autoComplete="username"
                        className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/60 px-3.5 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition focus:border-cyan-400/60 focus:ring-2 focus:ring-cyan-400/15"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="business-login-email" className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                      <Mail className="h-3.5 w-3.5 text-cyan-400/80" />
                      邮箱地址
                    </label>
                    <input
                      id="business-login-email"
                      type="email"
                      placeholder="user@example.com"
                      value={formData.email}
                      onChange={e => setFormData({ ...formData, email: e.target.value })}
                      required
                      autoComplete="email"
                      className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/60 px-3.5 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition focus:border-cyan-400/60 focus:ring-2 focus:ring-cyan-400/15"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="business-login-password" className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                      <Lock className="h-3.5 w-3.5 text-cyan-400/80" />
                      访问密码
                    </label>
                    <div className="relative">
                      <input
                        id="business-login-password"
                        type={showPassword ? 'text' : 'password'}
                        placeholder="至少 6 位字符"
                        value={formData.password}
                        onChange={e => setFormData({ ...formData, password: e.target.value })}
                        required
                        minLength={6}
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/60 pl-3.5 pr-11 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition focus:border-cyan-400/60 focus:ring-2 focus:ring-cyan-400/15"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(v => !v)}
                        aria-label={showPassword ? '隐藏密码' : '显示密码'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 transition hover:text-slate-300"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {mode === 'register' && (
                    <div className="space-y-1.5">
                      <label htmlFor="business-register-invite" className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                        <KeyRound className="h-3.5 w-3.5 text-cyan-400/80" />
                        邀请码（选填，用于访问星轨）
                      </label>
                      <input
                        id="business-register-invite"
                        type="text"
                        placeholder="INV-XXXX-XXXX-XXXX（可留空）"
                        value={formData.inviteCode}
                        onChange={e => setFormData({ ...formData, inviteCode: e.target.value.toUpperCase() })}
                        autoComplete="off"
                        className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/60 px-3.5 font-mono text-sm tracking-wider text-slate-100 placeholder:tracking-normal placeholder:text-slate-500 outline-none transition focus:border-cyan-400/60 focus:ring-2 focus:ring-cyan-400/15"
                      />
                      <div
                        className={`flex min-h-[18px] items-center gap-1 text-[11px] ${
                          inviteCheck.status === 'valid'
                            ? 'text-emerald-400'
                            : inviteCheck.status === 'invalid'
                              ? 'text-rose-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {inviteCheck.status === 'idle' && '不填也可完成官网注册；后续可在激活页补填邀请码进入星轨'}
                        {inviteCheck.status === 'checking' && <><Loader2 className="h-3 w-3 animate-spin" />{inviteCheck.message}</>}
                        {inviteCheck.status === 'valid' && <><CheckCircle2 className="h-3 w-3" />{inviteCheck.message}</>}
                        {inviteCheck.status === 'invalid' && <><AlertCircle className="h-3 w-3" />{inviteCheck.message}</>}
                      </div>
                    </div>
                  )}

                  {formError && (
                    <div className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-purple-500 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        处理中...
                      </>
                    ) : (
                      <>
                        {mode === 'login' ? '登录统一账号' : '创建统一账号'}
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </form>

                <div className="mt-6 border-t border-white/10 pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                    <span>{mode === 'login' ? '还没有统一账号？' : '已有统一账号？'}</span>
                    <button
                      type="button"
                      onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
                      className="font-medium text-cyan-300 transition hover:text-cyan-200"
                    >
                      {mode === 'login' ? '立即注册' : '返回登录'}
                    </button>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                    <Link to="/portal" className="inline-flex items-center gap-1 transition hover:text-cyan-300">
                      统一入口 <ArrowUpRight className="h-3 w-3" />
                    </Link>
                    <Link to="/login" className="inline-flex items-center gap-1 transition hover:text-cyan-300">
                      星轨登录 <ArrowUpRight className="h-3 w-3" />
                    </Link>
                    <Link to="/app-download" className="inline-flex items-center gap-1 transition hover:text-cyan-300">
                      <Smartphone className="h-3 w-3" /> APP 下载
                    </Link>
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-white/10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-5 py-6 text-xs text-slate-500 sm:flex-row sm:px-8">
          <p>© {new Date().getFullYear()} {COMPANY_NAME}</p>
          <div className="flex items-center gap-1.5 font-mono text-[11px]">
            <ShieldCheck className="h-3.5 w-3.5 text-cyan-400/60" />
            官网注册无需邀请码 · 进入星轨需填写邀请码 · 共享同一账号体系
          </div>
        </div>
      </footer>
    </div>
  )
}
