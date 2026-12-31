import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Camera,
  Check,
  Copy,
  Download,
  KeyRound,
  Loader2,
  LogOut,
  Monitor,
  Orbit,
  ShieldCheck,
  Sparkles,
  Trash2,
  User as UserIcon,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { authService } from '@/services/auth'
import { avatarService } from '@/services/api'
import { getBusinessLoginUrl, useUnifiedEntry, WORKSPACE_PATH } from '@/lib/unifiedEntry'

import { OfficialWhisper } from './OfficialWhisper'

const COMPANY_NAME = '星沉'

const ACCEPT_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
const MAX_SIZE = 5 * 1024 * 1024

function formatDate(value?: string) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
}

function roleLabel(role?: string) {
  if (role === 'superadmin') return '超级管理员'
  if (role === 'admin') return '管理员'
  return '普通用户'
}

/**
 * 官网通用业务用户中心：管理星沉文化统一账号的资料与安全，
 * 与星轨应用内的设置页（/settings，含星轨业务偏好与官方账号绑定）区分。
 */
export function AccountCenterPage() {
  const navigate = useNavigate()
  const { user, isLoading, setUser, logout, changePassword } = useAuth()
  const { entryDestination } = useUnifiedEntry('/dashboard')

  const [profileName, setProfileName] = useState('')
  const [profileBio, setProfileBio] = useState('')
  const [profileAvatar, setProfileAvatar] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [avatarBroken, setAvatarBroken] = useState(false)
  const [copied, setCopied] = useState(false)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [changingPassword, setChangingPassword] = useState(false)
  const avatarInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setProfileName(user?.username || '')
    setProfileBio(user?.bio || '')
    setProfileAvatar(user?.avatar || '')
    setAvatarBroken(false)
  }, [user?._id, user?.username, user?.bio, user?.avatar])

  useEffect(() => {
    if (!isLoading && !user) {
      navigate(getBusinessLoginUrl('/account'), { replace: true })
    }
  }, [isLoading, user, navigate])

  if (isLoading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#050914] text-slate-400">
        <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
        <span className="ml-3 text-sm">正在校验登录状态...</span>
      </div>
    )
  }

  const handleAvatarSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || uploadingAvatar) return
    if (!ACCEPT_TYPES.includes(file.type)) return toast.error('只支持 JPG、PNG、GIF、WebP 格式图片')
    if (file.size > MAX_SIZE) return toast.error('头像图片不能超过 5MB')

    setUploadingAvatar(true)
    try {
      const res = await avatarService.upload(file, 'user')
      if (res.success && res.data?.url) {
        setProfileAvatar(res.data.url)
        setAvatarBroken(false)
        toast.success('头像已上传，点击保存资料后生效')
      } else {
        toast.error(res.message || '头像上传失败')
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || '头像上传失败，请重试')
    } finally {
      setUploadingAvatar(false)
    }
  }

  const handleSaveProfile = async () => {
    if (saving) return
    if (!profileName.trim() || profileName.trim().length < 3) {
      return toast.error('用户名至少需要 3 个字符')
    }
    setSaving(true)
    try {
      const res = await authService.updateProfile({
        username: profileName.trim(),
        bio: profileBio.trim(),
        avatar: profileAvatar,
      })
      if (res.success && res.data) {
        setUser({ ...user, ...res.data })
        toast.success('账号资料已保存')
      } else {
        toast.error(res.message || '保存失败')
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.response?.data?.errors?.[0]?.msg || err?.message || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleChangePassword = async () => {
    if (changingPassword) return
    if (!currentPassword) return toast.error('请输入当前密码')
    if (!newPassword) return toast.error('请输入新密码')
    if (newPassword.length < 6) return toast.error('新密码长度至少为 6 个字符')
    if (newPassword !== confirmPassword) return toast.error('两次输入的密码不一致')

    setChangingPassword(true)
    try {
      await changePassword(currentPassword, newPassword)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      toast.success('密码修改成功')
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || '密码修改失败')
    } finally {
      setChangingPassword(false)
    }
  }

  const handleCopyUid = async () => {
    if (!user.uid) return
    try {
      await navigator.clipboard.writeText(user.uid)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
      toast.success('UID 已复制')
    } catch {
      toast.error('复制失败，请手动复制')
    }
  }

  const handleLogout = () => {
    logout()
    navigate('/')
  }

  const showAvatar = !!profileAvatar && !avatarBroken
  const needsActivation = user.starOrbitAccess === false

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
          <div className="flex items-center gap-2">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-200 sm:text-sm"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              官网首页
            </Link>
            <Link
              to={entryDestination}
              className="hidden items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-medium text-cyan-200 transition hover:border-cyan-300 hover:bg-cyan-500/20 sm:inline-flex sm:text-sm"
            >
              <Monitor className="h-3.5 w-3.5" />
              进入星轨
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-5 pb-20 pt-12 sm:px-8 sm:pt-16">
        <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-500/10 px-4 py-1.5 font-mono text-xs tracking-wider text-cyan-300">
          <Sparkles className="h-3.5 w-3.5" />
          用户中心 · Account Center
        </div>
        <h1 className="mt-6 text-3xl font-bold tracking-tight sm:text-4xl">
          <span className="bg-gradient-to-r from-cyan-300 via-sky-200 to-purple-300 bg-clip-text text-transparent">
            星沉文化统一账号
          </span>
        </h1>
        <p className="mt-3 text-sm text-slate-400">管理账号资料、安全设置与业务入口</p>

        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          {/* 左侧：账号概览与快捷入口 */}
          <div className="space-y-6">
            <section className="rounded-2xl border border-white/10 bg-slate-900/70 p-6 backdrop-blur-xl">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-cyan-400/30 bg-cyan-500/10">
                  {showAvatar ? (
                    <img
                      src={profileAvatar}
                      alt="个人头像"
                      className="h-full w-full object-cover"
                      onError={() => setAvatarBroken(true)}
                    />
                  ) : (
                    <UserIcon className="h-7 w-7 text-cyan-300" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-lg font-bold text-white">{user.username}</div>
                  <div className="mt-1 truncate text-xs text-slate-400">{user.email}</div>
                  <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[11px] text-slate-300">
                    <BadgeCheck className="h-3 w-3 text-cyan-400" />
                    {roleLabel(user.role)}
                  </div>
                </div>
              </div>

              <div className="mt-6 space-y-3 border-t border-white/10 pt-5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">账号 UID</span>
                  <button
                    type="button"
                    onClick={handleCopyUid}
                    className="inline-flex items-center gap-1 font-mono text-slate-300 transition hover:text-cyan-300"
                  >
                    <span className="max-w-[150px] truncate">{user.uid || '—'}</span>
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">注册日期</span>
                  <span className="text-slate-300">{formatDate(user.createdAt)}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">邮箱状态</span>
                  <span className="flex items-center gap-1 text-emerald-300/90"><ShieldCheck className="h-3.5 w-3.5" />已绑定</span>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-cyan-400/20 bg-gradient-to-br from-slate-900/90 to-cyan-950/25 p-6 backdrop-blur-xl">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">星轨访问状态</h2>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] ${
                    needsActivation
                      ? 'border-amber-400/30 bg-amber-500/10 text-amber-300'
                      : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${needsActivation ? 'bg-amber-400' : 'bg-emerald-400'}`} />
                  {needsActivation ? '待激活' : '已开通'}
                </span>
              </div>
              <Link
                to={entryDestination}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-purple-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:brightness-110"
              >
                <Monitor className="h-4 w-4" />
                {needsActivation ? '前往激活' : '进入星轨'}
                <ArrowRight className="h-4 w-4" />
              </Link>
            </section>

            {/* 星图工作台默认对所有登录用户开放，无需星轨邀请码或单独开通 */}
            <section className="rounded-2xl border border-purple-400/20 bg-gradient-to-br from-slate-900/90 to-purple-950/25 p-6 backdrop-blur-xl">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">星图访问状态</h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  已开通
                </span>
              </div>
              <Link
                to={WORKSPACE_PATH}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-purple-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:brightness-110"
              >
                <Sparkles className="h-4 w-4" />
                进入星图工作台
                <ArrowRight className="h-4 w-4" />
              </Link>
            </section>

            <section className="rounded-2xl border border-white/10 bg-slate-900/70 p-6 backdrop-blur-xl">
              <h2 className="text-sm font-semibold text-white">官网快捷入口</h2>
              <div className="mt-4 space-y-2">
                <Link
                  to="/portal"
                  className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-200"
                >
                  <span>统一入口</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  to="/app-download"
                  className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-200"
                >
                  <span className="inline-flex items-center gap-1.5"><Download className="h-3.5 w-3.5" />APP 下载</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </section>
          </div>

          {/* 右侧：账号资料与安全设置 */}
          <div className="space-y-6 lg:col-span-2">
            <section className="rounded-2xl border border-white/10 bg-slate-900/70 p-6 backdrop-blur-xl sm:p-8">
              <div className="flex items-center gap-2">
                <UserIcon className="h-4 w-4 text-cyan-400" />
                <h2 className="text-lg font-bold text-white">账号资料</h2>
              </div>
              <p className="mt-1 text-xs text-slate-500">头像、用户名与个人简介</p>

              <div className="mt-6 flex items-center gap-4 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-slate-800">
                  {showAvatar ? (
                    <img src={profileAvatar} alt="个人头像" className="h-full w-full object-cover" onError={() => setAvatarBroken(true)} />
                  ) : (
                    <UserIcon className="h-7 w-7 text-slate-500" />
                  )}
                  {uploadingAvatar && (
                    <div className="absolute flex h-16 w-16 items-center justify-center bg-slate-950/70">
                      <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept={ACCEPT_TYPES.join(',')}
                    onChange={handleAvatarSelect}
                    className="hidden"
                    disabled={uploadingAvatar}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={uploadingAvatar}
                      onClick={() => avatarInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/20 disabled:opacity-50"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      {uploadingAvatar ? '上传中...' : profileAvatar ? '更换头像' : '上传头像'}
                    </button>
                    {profileAvatar && (
                      <button
                        type="button"
                        disabled={uploadingAvatar}
                        onClick={() => { setProfileAvatar(''); setAvatarBroken(false) }}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-slate-500 transition hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        移除
                      </button>
                    )}
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500">支持 JPG / PNG / GIF / WebP，不超过 5MB</p>
                </div>
              </div>

              <div className="mt-6 grid gap-5 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-xs font-medium text-slate-300">用户名</label>
                  <input
                    value={profileName}
                    onChange={e => setProfileName(e.target.value)}
                    placeholder="至少 3 个字符"
                    className="w-full rounded-lg border border-white/15 bg-slate-950/60 px-3.5 py-2.5 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-cyan-400/60"
                  />
                </div>
                <div>
                  <label className="mb-2 block text-xs font-medium text-slate-500">登录邮箱（不可修改）</label>
                  <input
                    value={user.email}
                    readOnly
                    disabled
                    className="w-full cursor-not-allowed rounded-lg border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-sm text-slate-400 outline-none"
                  />
                </div>
              </div>

              <div className="mt-5">
                <label className="mb-2 block text-xs font-medium text-slate-300">个人简介</label>
                <textarea
                  rows={3}
                  value={profileBio}
                  onChange={e => setProfileBio(e.target.value)}
                  placeholder="介绍一下自己（选填）"
                  className="w-full resize-none rounded-lg border border-white/15 bg-slate-950/60 px-3.5 py-2.5 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-cyan-400/60"
                />
              </div>

              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  disabled={saving || uploadingAvatar}
                  onClick={handleSaveProfile}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-purple-500 px-6 py-2.5 text-sm font-semibold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  保存资料
                </button>
              </div>
            </section>

            <section className="rounded-2xl border border-white/10 bg-slate-900/70 p-6 backdrop-blur-xl sm:p-8">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-cyan-400" />
                <h2 className="text-lg font-bold text-white">安全设置</h2>
              </div>
              <p className="mt-1 text-xs text-slate-500">修改统一账号登录密码</p>

              <div className="mt-6 max-w-md space-y-4">
                <div>
                  <label className="mb-2 block text-xs font-medium text-slate-300">当前密码</label>
                  <input
                    type="password"
                    value={currentPassword}
                    onChange={e => setCurrentPassword(e.target.value)}
                    autoComplete="current-password"
                    placeholder="请输入当前密码"
                    className="w-full rounded-lg border border-white/15 bg-slate-950/60 px-3.5 py-2.5 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-cyan-400/60"
                  />
                </div>
                <div>
                  <label className="mb-2 block text-xs font-medium text-slate-300">新密码</label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="至少 6 个字符"
                    className="w-full rounded-lg border border-white/15 bg-slate-950/60 px-3.5 py-2.5 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-cyan-400/60"
                  />
                </div>
                <div>
                  <label className="mb-2 block text-xs font-medium text-slate-300">确认新密码</label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="再次输入新密码"
                    className="w-full rounded-lg border border-white/15 bg-slate-950/60 px-3.5 py-2.5 text-sm text-white outline-none transition placeholder:text-slate-600 focus:border-cyan-400/60"
                  />
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/25 px-4 py-2 text-xs text-rose-300 transition hover:border-rose-400/50 hover:bg-rose-500/10"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  退出登录
                </button>
                <button
                  type="button"
                  disabled={changingPassword}
                  onClick={handleChangePassword}
                  className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-500/10 px-5 py-2.5 text-sm font-medium text-cyan-200 transition hover:bg-cyan-500/20 disabled:opacity-50"
                >
                  {changingPassword && <Loader2 className="h-4 w-4 animate-spin" />}
                  更新密码
                </button>
              </div>
            </section>
          </div>
        </div>
      </main>

      <footer className="relative z-10 border-t border-white/10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-5 py-6 text-xs text-slate-500 sm:flex-row sm:px-8">
          <p>© {new Date().getFullYear()} {COMPANY_NAME}</p>
          <div className="flex items-center gap-4">
            <Link to="/" className="transition hover:text-cyan-300">返回官网</Link>
            <Link to={getBusinessLoginUrl('/account')} className="transition hover:text-cyan-300">切换账号</Link>
          </div>
        </div>
        <OfficialWhisper />
      </footer>
    </div>
  )
}
