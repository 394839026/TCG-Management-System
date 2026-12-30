import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { getLoginUrl, sanitizeNextPath } from '@/lib/unifiedEntry'
import { SciFiBackground } from '@/components/SciFiBackground'
import { AlertCircle, ArrowLeft, CheckCircle2, KeyRound, Loader2, ShieldCheck, Sparkles, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { authService } from '@/services/auth'

/** 星轨激活页：已登录但尚未填写邀请码的用户在此核销邀请码，解锁星轨访问权限 */
export function ActivatePage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { isAuthenticated, isLoading, user, refreshProfile } = useAuth()
  const next = sanitizeNextPath(searchParams.get('next'))
  const safeNext = next.startsWith('/activate') ? '/dashboard' : next

  const [code, setCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [check, setCheck] = useState<{ status: 'idle' | 'checking' | 'valid' | 'invalid'; message: string }>({
    status: 'idle',
    message: ''
  })

  useEffect(() => {
    const trimmed = code.trim()
    if (trimmed.length < 8) {
      setCheck({ status: 'idle', message: '' })
      return
    }
    let cancelled = false
    setCheck({ status: 'checking', message: '正在校验邀请码...' })
    const timer = setTimeout(async () => {
      try {
        const result = await authService.checkInviteCode(trimmed)
        if (cancelled) return
        setCheck({ status: result.valid ? 'valid' : 'invalid', message: result.message })
      } catch {
        if (!cancelled) setCheck({ status: 'idle', message: '' })
      }
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [code])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!code.trim() || submitting) return
    setSubmitting(true)
    try {
      const result = await authService.activate(code.trim())
      if (result.success) {
        await refreshProfile()
        toast.success(result.message || '邀请码激活成功，已解锁星轨')
        navigate(safeNext, { replace: true })
      }
    } catch (error: any) {
      const message = error?.response?.data?.message || error?.message || '激活失败，请稍后重试'
      toast.error(message)
      setCheck({ status: 'invalid', message })
    } finally {
      setSubmitting(false)
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#050914] text-slate-200">
        <Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
      </div>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to={getLoginUrl(`/activate?next=${encodeURIComponent(safeNext)}`)} replace />
  }

  if (user?.starOrbitAccess !== false) {
    return <Navigate to={safeNext} replace />
  }

  return (
    <div className="min-h-screen relative overflow-hidden">
      <SciFiBackground />

      <div className="relative z-10 min-h-screen flex flex-col lg:flex-row">
        <div className="hidden lg:flex lg:w-1/2 items-center justify-center p-12">
          <div className="relative space-y-8">
            <div className="absolute -top-10 -left-10 w-40 h-40 bg-cyan-500/20 rounded-full blur-3xl animate-pulse" />
            <div className="absolute -bottom-10 -right-10 w-60 h-60 bg-purple-500/20 rounded-full blur-3xl animate-pulse" />
            <div className="relative flex items-center gap-4">
              <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-purple-500/20 backdrop-blur-xl flex items-center justify-center border border-cyan-400/30 shadow-lg shadow-cyan-500/20">
                <KeyRound className="w-10 h-10 text-cyan-400" />
              </div>
              <Sparkles className="w-8 h-8 text-cyan-400" />
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold bg-gradient-to-r from-cyan-400 via-purple-400 to-pink-400 bg-clip-text text-transparent leading-tight">
              解锁星轨 · Starlane
            </h1>
            <div className="space-y-2">
              <p className="text-xl text-cyan-300/80">
                <span className="text-cyan-400">&gt;</span> 账号已就绪，仅差一步邀请码验证
              </p>
              <p className="text-lg text-gray-400 max-w-lg">
                官网注册与登录无需邀请码；进入星轨前填写有效邀请码，即可开启卡册、店铺与赛事管理。
              </p>
            </div>
            <div className="flex items-center gap-2 text-cyan-400/60 font-mono text-sm">
              <span className="animate-pulse">●</span>
              <span>邀请码一次性核销</span>
            </div>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center p-4 sm:p-8 lg:p-12">
          <div className="relative w-full max-w-md">
            <div className="absolute -top-20 -right-20 w-40 h-40 bg-cyan-500/10 rounded-full blur-3xl" />
            <div className="absolute -bottom-20 -left-20 w-40 h-40 bg-purple-500/10 rounded-full blur-3xl" />
            <div className="relative bg-gradient-to-br from-gray-900/80 to-gray-800/80 backdrop-blur-2xl rounded-3xl p-8 border border-cyan-500/20 shadow-2xl shadow-cyan-500/10">
              <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-cyan-400/50 to-transparent" />
              <div className="absolute bottom-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-purple-400/50 to-transparent" />

              <div className="space-y-1 mb-8">
                <h2 className="text-3xl font-bold bg-gradient-to-r from-cyan-400 to-purple-400 bg-clip-text text-transparent">
                  填写邀请码
                </h2>
                <p className="text-gray-400">
                  当前账号：<span className="text-cyan-300">{user?.username || user?.email}</span>
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="space-y-2">
                  <label htmlFor="activate-invite" className="text-sm font-medium text-cyan-300 flex items-center gap-2">
                    <KeyRound className="w-4 h-4" />
                    邀请码
                  </label>
                  <input
                    id="activate-invite"
                    type="text"
                    placeholder="INV-XXXX-XXXX-XXXX"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    required
                    autoComplete="off"
                    className="flex h-12 w-full rounded-xl bg-gray-800/50 border border-cyan-500/30 focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/20 text-white placeholder-gray-500 px-3 py-2 text-sm transition-all outline-none font-mono tracking-wider"
                  />
                  <div className={`text-xs flex items-center gap-1 min-h-[16px] ${
                    check.status === 'valid' ? 'text-emerald-400' :
                    check.status === 'invalid' ? 'text-rose-400' : 'text-gray-400'
                  }`}>
                    {check.status === 'idle' && '在兑换中心兑换邀请码后填写，或向管理员获取'}
                    {check.status === 'checking' && <><Loader2 className="w-3 h-3 animate-spin" />{check.message}</>}
                    {check.status === 'valid' && <><CheckCircle2 className="w-3 h-3" />{check.message}</>}
                    {check.status === 'invalid' && <><AlertCircle className="w-3 h-3" />{check.message}</>}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || check.status === 'invalid'}
                  className="w-full h-14 relative overflow-hidden group bg-gradient-to-r from-cyan-500 to-purple-500 hover:from-cyan-400 hover:to-purple-400 text-white font-semibold text-lg rounded-xl transition-all duration-300 shadow-lg shadow-cyan-500/25 hover:shadow-cyan-500/40 disabled:opacity-60"
                >
                  <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-700" />
                  <span className="relative z-10 flex items-center justify-center gap-2">
                    {submitting ? (
                      <><Loader2 className="w-5 h-5 animate-spin" />激活中...</>
                    ) : (
                      <><Zap className="w-5 h-5" />解锁并进入星轨</>
                    )}
                  </span>
                </button>
              </form>

              <div className="mt-8 pt-6 border-t border-cyan-500/20 flex items-center justify-between text-sm">
                <Link to="/" className="inline-flex items-center gap-1.5 text-gray-400 hover:text-cyan-300 transition">
                  <ArrowLeft className="w-4 h-4" />
                  返回官网
                </Link>
                <span className="inline-flex items-center gap-1.5 text-gray-500 font-mono text-xs">
                  <ShieldCheck className="w-3.5 h-3.5 text-cyan-400/60" />
                  一次核销 · 长期有效
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
