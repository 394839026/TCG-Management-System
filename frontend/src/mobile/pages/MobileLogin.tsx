import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck, User } from 'lucide-react'
import { toast } from 'sonner'
import { MButton, FieldError } from '@/components/mobile'
import { useAuth } from '@/contexts/AuthContext'
import { authService } from '@/services/auth'
import { safeNext } from '@/lib/redirect'
import { useMobileTheme } from '@/mobile/theme'

type Mode = 'login' | 'register'
type FieldErrors = { username?: string; email?: string; password?: string; inviteCode?: string }

/** 密码强度 0–3（纯提示，不阻止 ≥6 位提交） */
function passwordStrength(pwd: string): number {
  if (!pwd) return 0
  let score = 0
  if (pwd.length >= 6) score++
  if (pwd.length >= 10) score++
  if (/[a-z]/.test(pwd) && /[A-Z]/.test(pwd)) score++
  if (/\d/.test(pwd)) score++
  if (/[^A-Za-z0-9]/.test(pwd)) score++
  return Math.min(3, Math.max(1, score))
}

const STRENGTH_LABEL = ['', '弱', '中', '强']
const STRENGTH_COLOR = ['bg-m-surface3', 'bg-m-danger', 'bg-m-gold', 'bg-m-success']

export default function MobileLogin() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { login, register, isAuthenticated, isLoading: authLoading } = useAuth()
  const theme = useMobileTheme()

  const next = safeNext(searchParams.get('next'), '/m')
  const [mode, setMode] = useState<Mode>('login')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [inviteCheck, setInviteCheck] = useState<{ status: 'idle' | 'checking' | 'valid' | 'invalid'; message: string }>({
    status: 'idle',
    message: '',
  })
  const [showPassword, setShowPassword] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!authLoading && isAuthenticated) navigate(next, { replace: true })
  }, [authLoading, isAuthenticated, navigate, next])

  // 输入邀请码时实时校验可用性（不消耗），与桌面注册页保持一致
  useEffect(() => {
    const code = inviteCode.trim()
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
        setInviteCheck({ status: result.valid ? 'valid' : 'invalid', message: result.message })
      } catch {
        if (!cancelled) setInviteCheck({ status: 'idle', message: '' })
      }
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [inviteCode, mode])

  const validate = (): boolean => {
    const e: FieldErrors = {}
    if (mode === 'register' && username.trim().length < 2) e.username = '用户名至少 2 个字符'
    if (!email.trim() || !email.includes('@')) e.email = '请输入有效的邮箱地址'
    if (password.length < 6) e.password = '密码至少需要 6 位'
    if (mode === 'register' && inviteCode.trim() && inviteCode.trim().length < 8) e.inviteCode = '邀请码格式不正确'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (submitting || !validate()) return
    setSubmitting(true)
    setErrors({})
    try {
      if (mode === 'login') {
        await login(email.trim(), password)
      } else {
        await register(username.trim(), email.trim(), password, inviteCode.trim())
      }
      toast.success(mode === 'login' ? '欢迎回来' : '账户创建成功')
      navigate(next, { replace: true })
    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      toast.error(message || (mode === 'login' ? '登录失败，请检查邮箱和密码' : '注册失败，请稍后重试'))
    } finally {
      setSubmitting(false)
    }
  }

  const switchMode = (m: Mode) => {
    setMode(m)
    setErrors({})
    setShowPassword(false)
  }

  const strength = mode === 'register' ? passwordStrength(password) : 0
  const isRegister = mode === 'register'

  return (
    <div
      data-theme={theme}
      className="m-app min-h-[100dvh] bg-m-bg px-5 pb-[calc(24px+var(--m-safe-bottom))] pt-[calc(26px+env(safe-area-inset-top))] text-m-text"
    >
      <div className="mx-auto flex min-h-full w-full max-w-[480px] flex-col">
        {/* 品牌区 */}
        <div className="mb-6 flex items-center gap-3">
          <div className="grid h-[52px] w-[52px] flex-none place-items-center rounded-[16px] bg-gradient-to-br from-[#7DE2FF] via-[#A78BFA] via-45% to-[#FFD27D] text-[25px] font-black text-[#070A12] shadow-m-glow">
            ✦
          </div>
          <div className="min-w-0">
            <div className="text-[19px] font-extrabold leading-tight tracking-tight">星轨 · Starlane</div>
            <div className="mt-0.5 text-m-xs text-m-text3">星轨 · 移动端</div>
          </div>
        </div>

        <h1 className="text-m-2xl font-extrabold tracking-tight">
          {isRegister ? '创建账户' : '系统登录'}
        </h1>
        <p className="mb-5 mt-1.5 text-m-sm leading-relaxed text-m-text2">
          {isRegister ? '填写信息建立连接' : '请输入您的认证信息'}
        </p>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          {isRegister ? (
            <div>
              <label htmlFor="m-reg-invite" className="mb-1.5 flex items-center justify-between text-m-sm font-semibold">
                <span>邀请码（选填，用于访问星轨）</span>
                <span className="text-m-xs font-normal text-m-text3">可留空</span>
              </label>
              <div
                className={`flex h-[48px] items-center gap-2.5 rounded-[14px] border bg-m-surface2 px-3.5 focus-within:border-m-brand/70 ${
                  inviteCheck.status === 'invalid' ? 'border-m-danger' : inviteCheck.status === 'valid' ? 'border-m-success' : 'border-m-line'
                }`}
              >
                <KeyRound className="h-[18px] w-[18px] flex-none text-m-text3" aria-hidden="true" />
                <input
                  id="m-reg-invite"
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  autoCapitalize="characters"
                  autoComplete="off"
                  placeholder="INV-XXXX-XXXX-XXXX（可留空）"
                  className="min-w-0 flex-1 bg-transparent text-m-base text-m-text outline-none placeholder:text-m-text3"
                />
              </div>
              <FieldError>
                {errors.inviteCode || (inviteCheck.status === 'invalid' ? inviteCheck.message : '')}
              </FieldError>
              {inviteCheck.status === 'checking' ? (
                <p className="mt-1.5 text-m-xs text-m-text3">正在校验邀请码...</p>
              ) : inviteCheck.status === 'valid' ? (
                <p className="mt-1.5 text-m-xs text-m-success">邀请码有效，注册时自动核销</p>
              ) : inviteCheck.status === 'idle' ? (
                <p className="mt-1.5 text-m-xs text-m-text3">官网注册无需邀请码；填写可直达星轨，或登录后单独激活</p>
              ) : null}
            </div>
          ) : null}

          {isRegister ? (
            <div>
              <label htmlFor="m-reg-username" className="mb-1.5 flex items-center justify-between text-m-sm font-semibold">
                <span>用户名</span>
                <span className="text-m-xs font-normal text-m-text3">2–16 个字符</span>
              </label>
              <div className="flex h-[48px] items-center gap-2.5 rounded-[14px] border border-m-line bg-m-surface2 px-3.5 focus-within:border-m-brand/70">
                <User className="h-[18px] w-[18px] flex-none text-m-text3" aria-hidden="true" />
                <input
                  id="m-reg-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  placeholder="输入用户名"
                  className="min-w-0 flex-1 bg-transparent text-m-base text-m-text outline-none placeholder:text-m-text3"
                />
              </div>
              <FieldError>{errors.username}</FieldError>
            </div>
          ) : null}

          <div>
            <label htmlFor="m-login-email" className="mb-1.5 block text-m-sm font-semibold">邮箱</label>
            <div className="flex h-[48px] items-center gap-2.5 rounded-[14px] border border-m-line bg-m-surface2 px-3.5 focus-within:border-m-brand/70">
              <Mail className="h-[18px] w-[18px] flex-none text-m-text3" aria-hidden="true" />
              <input
                id="m-login-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="user@stardatabase.com"
                className="min-w-0 flex-1 bg-transparent text-m-base text-m-text outline-none placeholder:text-m-text3"
              />
            </div>
            <FieldError>{errors.email}</FieldError>
          </div>

          <div>
            <label htmlFor="m-login-password" className="mb-1.5 flex items-center justify-between text-m-sm font-semibold">
              <span>密码</span>
              <span className="text-m-xs font-normal text-m-text3">至少 6 位</span>
            </label>
            <div className="flex h-[48px] items-center gap-2.5 rounded-[14px] border border-m-line bg-m-surface2 px-3.5 focus-within:border-m-brand/70">
              <Lock className="h-[18px] w-[18px] flex-none text-m-text3" aria-hidden="true" />
              <input
                id="m-login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="请输入密码"
                className="min-w-0 flex-1 bg-transparent text-m-base text-m-text outline-none placeholder:text-m-text3"
              />
              <button
                type="button"
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                onClick={() => setShowPassword((v) => !v)}
                className="grid h-11 w-11 flex-none place-items-center text-m-text3"
              >
                {showPassword ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
              </button>
            </div>
            <FieldError>{errors.password}</FieldError>

            {isRegister ? (
              <div className="mt-2.5">
                <div className="flex gap-1.5" aria-hidden="true">
                  {[1, 2, 3].map((i) => (
                    <span key={i} className={`h-1 flex-1 rounded-full ${i <= strength ? STRENGTH_COLOR[strength] : 'bg-m-surface3'}`} />
                  ))}
                </div>
                <p className="mt-1.5 flex items-center gap-1.5 text-m-xs text-m-text3">
                  <ShieldCheck className="h-3.5 w-3.5 flex-none" aria-hidden="true" />
                  强度：{STRENGTH_LABEL[strength] || '弱'} · {strength >= 3 ? '密码足够安全' : '再加 1 个数字或符号会更安全'}
                </p>
              </div>
            ) : null}
          </div>

          <MButton type="submit" block disabled={submitting || authLoading} className="mt-1">
            {submitting ? (isRegister ? '创建中…' : '登录中…') : isRegister ? '建立连接' : '登录系统'}
          </MButton>
        </form>

        <div className="mt-4 text-center text-m-sm text-m-text2">
          {isRegister ? '已有账户？' : '还没有账户？'}
          <button
            type="button"
            onClick={() => switchMode(isRegister ? 'login' : 'register')}
            className="ml-1 font-bold text-m-brand underline-offset-4 hover:underline"
          >
            {isRegister ? '立即登录' : '立即注册'}
          </button>
        </div>

        <div className="mt-auto pt-8 text-center text-m-xs leading-relaxed text-m-text3">
          {isRegister ? '注册即表示同意《用户协议》与《隐私政策》' : '登录即表示同意《用户协议》与《隐私政策》'}
        </div>
      </div>
    </div>
  )
}
