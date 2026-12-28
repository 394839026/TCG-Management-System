import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, Camera, Check, Copy, Eye, EyeOff, HardDriveDownload, Lock, Mail, Palette, Plus, Settings2, Smartphone, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  FieldError,
  MButton,
  Segmented,
  Sheet,
  StickyBar,
  SubHeader,
  Switch,
} from '@/components/mobile'
import { authService, type OfficialAccount } from '@/services/auth'
import { avatarService } from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'
import { setTheme, useTheme, type ThemeMode } from '@/lib/theme'
import { setMobileTheme, useMobileTheme, type MobileTheme } from '@/mobile/theme'
import { useMobileFooter } from '@/mobile/footer'
import { OFFICIAL_GAME_OPTIONS, gameOptionsWithLegacy, isSupportedOfficialGame, normalizeOfficialGame } from '@/lib/officialGames'
import {
  clearCache,
  getCacheProgress,
  isNative,
  pauseCacheDownload,
  startCacheDownload,
  subscribeCacheProgress,
  type CacheProgress,
} from '@/mobile/lib/cardLibraryCache'

type SettingsTab = 'profile' | 'appearance' | 'notifications' | 'offline'
type NotifyPrefs = { trade: boolean; team: boolean; price: boolean }
const PREFS_KEY = 'm-notify-prefs'
const DEFAULT_PREFS: NotifyPrefs = { trade: true, team: true, price: true }
const ROLE_LABEL: Record<string, string> = { user: '玩家', admin: '管理员', superadmin: '超级管理员' }
function toOfficialAccounts(user?: { officialAccounts?: OfficialAccount[]; officialId?: string; officialNickname?: string } | null): OfficialAccount[] {
  const list = Array.isArray(user?.officialAccounts) ? user.officialAccounts : []
  if (list.length) return list.map(a => ({ game: a?.game || '', officialId: a?.officialId || '', officialNickname: a?.officialNickname || '' }))
  if (user?.officialId || user?.officialNickname) return [{ game: '', officialId: user.officialId || '', officialNickname: user.officialNickname || '' }]
  return [{ game: '', officialId: '', officialNickname: '' }]
}

function readPrefs(): NotifyPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return DEFAULT_PREFS
    const parsed = JSON.parse(raw) as Partial<NotifyPrefs>
    return { trade: parsed.trade !== false, team: parsed.team !== false, price: parsed.price !== false }
  } catch {
    return DEFAULT_PREFS
  }
}

function ThemePreview({ kind }: { kind: 'dark' | 'light' | 'classic' | 'candy' }) {
  const dark = kind === 'dark' || kind === 'classic'
  return (
    <div className={`relative h-[78px] overflow-hidden rounded-[11px] border border-m-line p-2 ${dark ? 'bg-[#0B1020]' : kind === 'candy' ? 'bg-[#FFE9F4]' : 'bg-[#EEF2FA]'}`}>
      <div className={`flex gap-1 ${dark ? 'opacity-90' : 'opacity-100'}`}>
        <span className="h-1.5 w-4 rounded-full bg-[#3BA9D9]" />
        <span className="h-1.5 w-7 rounded-full bg-[#5B6CFF]" />
      </div>
      <div className="mt-2 h-[18px] rounded-[5px] bg-[#6C7CFF]/45" />
      <div className="mt-1.5 flex gap-1">
        <span className="h-[14px] w-[22px] rounded-[4px] bg-[#3BA9D9]/70" />
        <span className="h-[14px] w-[22px] rounded-[4px] bg-[#E0A23A]/70" />
        <span className="h-[14px] w-[22px] rounded-[4px] bg-[#B18CFF]/70" />
      </div>
      <div className="absolute bottom-2 left-2 right-2 flex gap-1">
        <span className="h-[3px] flex-1 rounded-full bg-white/30" />
        <span className="h-[3px] flex-1 rounded-full bg-white/30" />
        <span className="h-[3px] flex-1 rounded-full bg-white/30" />
      </div>
    </div>
  )
}

function ThemeCard({ selected, title, sub, preview, onClick }: {
  selected: boolean; title: string; sub: string; preview: 'dark' | 'light' | 'classic' | 'candy'; onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`relative rounded-m-md border p-2 text-left ${selected ? 'border-m-brand bg-m-brand/5' : 'border-m-line bg-m-surface'}`}
    >
      <ThemePreview kind={preview} />
      <div className="mt-2 flex items-center justify-between gap-1">
        <div className="min-w-0">
          <p className="truncate text-m-sm font-bold">{title}</p>
          <p className="truncate text-m-2xs text-m-text3">{sub}</p>
        </div>
        {selected ? <span className="grid h-5 w-5 flex-none place-items-center rounded-full bg-m-brand text-white"><Check className="h-3 w-3" /></span> : null}
      </div>
    </button>
  )
}

export default function MobileSettings() {
  const navigate = useNavigate()
  const { user, setUser, changePassword } = useAuth()
  const [avatarUploading, setAvatarUploading] = useState(false)
  const avatarInputRef = useRef<HTMLInputElement>(null)
  const theme = useMobileTheme()
  const desktopTheme = useTheme()

  const [tab, setTab] = useState<SettingsTab>('profile')
  const [username, setUsername] = useState(user?.username || '')
  const [bio, setBio] = useState(user?.bio || '')
  const [officialAccounts, setOfficialAccounts] = useState<OfficialAccount[]>(() => toOfficialAccounts(user))
  const [saving, setSaving] = useState(false)
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [currentPwd, setCurrentPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const [showPwd, setShowPwd] = useState(false)
  const [pwdError, setPwdError] = useState('')
  const [pwdSaving, setPwdSaving] = useState(false)
  const [prefs, setPrefs] = useState<NotifyPrefs>(readPrefs)
  const [cacheProgress, setCacheProgress] = useState<CacheProgress>(getCacheProgress)

  useEffect(() => subscribeCacheProgress(setCacheProgress), [])

  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate('/m/me', { replace: true }))

  const handleAvatarSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || avatarUploading) return
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) {
      toast.error('只支持 JPG、PNG、GIF、WebP 格式的图片')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('头像图片不能超过 5MB')
      return
    }
    setAvatarUploading(true)
    try {
      const uploaded = await avatarService.upload(file, 'user')
      const url = uploaded.data?.url
      if (!url) throw new Error(uploaded.message || '头像上传失败')
      const res = await authService.updateProfile({ avatar: url })
      if (res?.data) setUser(res.data)
      toast.success('头像已更新')
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || '头像上传失败，请重试')
    } finally {
      setAvatarUploading(false)
    }
  }

  const saveProfile = async () => {
    const name = username.trim()
    if (name.length < 3) {
      toast.error('用户名至少需要 3 个字符')
      return
    }
    const cleaned = officialAccounts
      .map(a => ({
        game: a.game.trim().slice(0, 40),
        officialId: a.officialId.trim().slice(0, 64),
        officialNickname: a.officialNickname.trim().slice(0, 40),
      }))
      .filter(a => a.game || a.officialId || a.officialNickname)
    if (cleaned.length > 20) {
      toast.error('最多绑定 20 个游戏 IP 账号')
      return
    }
    const seen = new Set<string>()
    for (const a of cleaned) {
      if (!isSupportedOfficialGame(a.game)) {
        toast.error(`游戏 IP 仅支持：${OFFICIAL_GAME_OPTIONS.join(' / ')}`)
        return
      }
      const key = normalizeOfficialGame(a.game)
      if (seen.has(key)) {
        toast.error(`游戏 IP「${a.game}」重复绑定，请合并为一组`)
        return
      }
      seen.add(key)
    }
    setSaving(true)
    try {
      const res = await authService.updateProfile({
        username: name,
        bio: bio.slice(0, 200),
        officialAccounts: cleaned,
      })
      if (res?.data) setUser(res.data)
      toast.success('设置已保存')
    } catch (e) {
      const err = e as { response?: { data?: { message?: string; errors?: Array<{ msg: string }> } } }
      toast.error(err?.response?.data?.message || err?.response?.data?.errors?.[0]?.msg || '保存失败，请稍后重试')
    } finally {
      setSaving(false)
    }
  }

  const savePassword = async (e: FormEvent) => {
    e.preventDefault()
    if (newPwd.length < 6) { setPwdError('新密码至少需要 6 位'); return }
    if (newPwd !== confirmPwd) { setPwdError('两次输入的新密码不一致'); return }
    setPwdError('')
    setPwdSaving(true)
    try {
      await changePassword(currentPwd, newPwd)
      toast.success('密码修改成功')
      setPasswordOpen(false)
      setCurrentPwd(''); setNewPwd(''); setConfirmPwd('')
    } catch (e) {
      const err = e as { response?: { data?: { message?: string } }; message?: string }
      toast.error(err?.response?.data?.message || err?.message || '修改失败，请稍后重试')
    } finally {
      setPwdSaving(false)
    }
  }

  const copyUid = async () => {
    try {
      await navigator.clipboard.writeText(user?.uid || '')
      toast.success('UID 已复制')
    } catch {
      toast.error('复制失败，请长按选择')
    }
  }

  const savePrefs = () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
    toast.success('通知偏好已保存')
  }

  const notifyRows: Array<{ key: keyof NotifyPrefs; title: string; desc: string }> = [
    { key: 'trade', title: '交易消息通知', desc: '收到新的交易消息时通知' },
    { key: 'team', title: '战队活动通知', desc: '战队成员加入或活动时通知' },
    { key: 'price', title: '价格变动提醒', desc: '收藏的卡牌价格变动时通知' },
  ]

  useMobileFooter(() => (tab !== 'offline' ? (
    <StickyBar className="!pb-[calc(12px+var(--m-safe-bottom))]">
      <MButton
        block
        disabled={saving || (tab === 'profile' && username.trim().length < 3)}
        onClick={() => (tab === 'notifications' ? savePrefs() : tab === 'profile' ? saveProfile() : toast.success('外观设置已保存'))}
      >
        {saving ? '保存中…' : '保存更改'}
      </MButton>
    </StickyBar>
  ) : null), [tab, saving, username])

  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="设置" onBack={goBack} />
      <Segmented<SettingsTab>
        ariaLabel="设置分类"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'profile', label: '资料' },
          { value: 'appearance', label: '外观' },
          { value: 'notifications', label: '通知' },
          { value: 'offline', label: '离线包' },
        ]}
      />

      {/* S-1 个人资料 */}
      {tab === 'profile' ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="grid h-[58px] w-[58px] flex-none place-items-center overflow-hidden rounded-full border border-m-line2 bg-m-surface3 text-m-xl font-black text-m-brand">
              {user?.avatar ? <img src={user.avatar} alt="" className="h-full w-full object-cover" /> : (user?.username || '玩').slice(0, 1)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="truncate text-m-lg font-extrabold">{user?.username || '玩家'}</p>
                <span className="flex-none rounded-md bg-m-surface3 px-1.5 py-0.5 text-m-2xs text-m-text2">{ROLE_LABEL[user?.role || 'user'] || user?.role}</span>
              </div>
              <p className="mt-1 text-m-xs text-m-text3">Lv.{user?.level || 1} · 星轨收藏家</p>
            </div>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp"
              onChange={handleAvatarSelect}
              className="hidden"
            />
            <button
              type="button"
              disabled={avatarUploading}
              onClick={() => avatarInputRef.current?.click()}
              aria-label="更换头像"
              className="grid h-9 w-9 flex-none place-items-center rounded-lg bg-m-surface3 text-m-brand disabled:opacity-50"
            >
              <Camera className="h-4 w-4" />
            </button>
          </div>

          <div className="overflow-hidden rounded-m-md border border-m-line bg-m-surface">
            <div className="flex min-h-[56px] items-center gap-2.5 border-b border-m-line px-3.5">
              <span className="flex-1 text-m-sm text-m-text2">UID</span>
              <span className="text-m-sm font-bold tabular-nums">{user?.uid || '—'}</span>
              <button type="button" onClick={copyUid} aria-label="复制 UID" className="grid h-9 w-9 place-items-center rounded-lg text-m-brand"><Copy className="h-4 w-4" /></button>
            </div>
            <div className="flex min-h-[56px] items-center gap-2.5 px-3.5">
              <span className="flex-1 text-m-sm text-m-text2">角色</span>
              <span className="text-m-xs text-m-text3">由管理员分配</span>
              <span className="rounded-md bg-m-surface3 px-1.5 py-0.5 text-m-2xs">{ROLE_LABEL[user?.role || 'user'] || user?.role}</span>
            </div>
          </div>

          <div>
            <label htmlFor="set-username" className="mb-1.5 block text-m-sm font-semibold">用户名 <span className="text-m-2xs font-normal text-m-text3">至少 3 个字符</span></label>
            <input
              id="set-username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="玩家123"
              className="h-[48px] w-full rounded-[13px] border border-m-line bg-m-surface2 px-3.5 text-m-sm text-m-text outline-none focus:border-m-brand/70"
            />
            <FieldError>{username.trim().length > 0 && username.trim().length < 3 ? '用户名至少需要 3 个字符' : ''}</FieldError>
          </div>

          <div>
            <label htmlFor="set-email" className="mb-1.5 block text-m-sm font-semibold">邮箱</label>
            <div className="flex h-[48px] items-center gap-2.5 rounded-[13px] border border-m-line bg-m-surface2 px-3.5 text-m-text3">
              <Mail className="h-4 w-4 flex-none" aria-hidden="true" />
              <input id="set-email" value={user?.email || ''} readOnly className="min-w-0 flex-1 bg-transparent text-m-sm text-m-text2 outline-none" />
              <Lock className="h-4 w-4 flex-none" aria-label="邮箱不可修改" />
            </div>
            <p className="mt-1.5 text-m-2xs text-m-text3">邮箱不可自行修改，如需变更请联系管理员</p>
          </div>

          <div>
            <label htmlFor="set-bio" className="mb-1.5 flex items-center justify-between text-m-sm font-semibold">
              <span>个人简介</span>
              <span className="text-m-2xs font-normal text-m-text3 tabular-nums">{bio.length} / 200</span>
            </label>
            <textarea
              id="set-bio"
              value={bio}
              maxLength={200}
              onChange={(e) => setBio(e.target.value)}
              placeholder="介绍一下自己..."
              rows={3}
              className="w-full resize-none rounded-[13px] border border-m-line bg-m-surface2 p-3.5 text-m-sm leading-relaxed text-m-text outline-none focus:border-m-brand/70 placeholder:text-m-text3"
            />
          </div>

          <div className="rounded-m-md border border-m-line bg-m-surface p-3.5 space-y-3">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-m-brand" aria-hidden="true" />
              <span className="text-m-sm font-semibold">官方小程序 / APP 账号</span>
              <span className="text-m-2xs text-m-text3">按游戏 IP 选填</span>
            </div>
            <p className="text-m-2xs text-m-text3">仅支持「{OFFICIAL_GAME_OPTIONS.join(' / ')}」四项，不同 IP 的 ID 与昵称请分别填写；赛事名单按对应 IP 显示与匹配，仅本人与超管可见</p>
            {officialAccounts.map((acc, index) => (
              <div key={index} className="rounded-[12px] border border-m-line bg-m-surface2 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-m-2xs font-semibold text-m-text2">游戏 IP #{index + 1}</span>
                  {officialAccounts.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setOfficialAccounts(list => list.filter((_, i) => i !== index))}
                      className="flex items-center gap-1 text-m-2xs text-m-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> 删除
                    </button>
                  )}
                </div>
                <div>
                  <label htmlFor={`set-official-game-${index}`} className="mb-1 block text-m-xs text-m-text2">游戏 IP</label>
                  <select
                    id={`set-official-game-${index}`}
                    value={acc.game}
                    onChange={e => setOfficialAccounts(list => list.map((a, i) => (i === index ? { ...a, game: e.target.value } : a)))}
                    className="h-[44px] w-full rounded-[12px] border border-m-line bg-m-surface px-3.5 text-m-sm text-m-text outline-none focus:border-m-brand/70"
                  >
                    <option value="">请选择游戏 IP</option>
                    {gameOptionsWithLegacy(acc.game).map(g => (
                      <option key={g} value={g}>{isSupportedOfficialGame(g) ? g : `${g}（旧）`}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor={`set-official-id-${index}`} className="mb-1 block text-m-xs text-m-text2">官方 ID</label>
                  <input
                    id={`set-official-id-${index}`}
                    value={acc.officialId}
                    maxLength={64}
                    onChange={e => setOfficialAccounts(list => list.map((a, i) => (i === index ? { ...a, officialId: e.target.value } : a)))}
                    placeholder="该游戏 IP 的官方账号 ID"
                    className="h-[44px] w-full rounded-[12px] border border-m-line bg-m-surface px-3.5 text-m-sm text-m-text outline-none focus:border-m-brand/70"
                  />
                </div>
                <div>
                  <label htmlFor={`set-official-nickname-${index}`} className="mb-1 block text-m-xs text-m-text2">官方昵称</label>
                  <input
                    id={`set-official-nickname-${index}`}
                    value={acc.officialNickname}
                    maxLength={40}
                    onChange={e => setOfficialAccounts(list => list.map((a, i) => (i === index ? { ...a, officialNickname: e.target.value } : a)))}
                    placeholder="该游戏 IP 的官方昵称"
                    className="h-[44px] w-full rounded-[12px] border border-m-line bg-m-surface px-3.5 text-m-sm text-m-text outline-none focus:border-m-brand/70"
                  />
                </div>
              </div>
            ))}
            <button
              type="button"
              disabled={officialAccounts.length >= 20}
              onClick={() => setOfficialAccounts(list => [...list, { game: '', officialId: '', officialNickname: '' }])}
              className="flex h-[40px] w-full items-center justify-center gap-1.5 rounded-[12px] border border-dashed border-m-brand/50 text-m-xs font-semibold text-m-brand disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> 添加游戏 IP 账号
            </button>
          </div>

          <button
            type="button"
            onClick={() => setPasswordOpen(true)}
            className="flex min-h-[56px] w-full items-center gap-3 rounded-m-md border border-m-line bg-m-surface px-3.5 text-left"
          >
            <Lock className="h-4 w-4 flex-none text-m-text3" aria-hidden="true" />
            <span className="flex-1 text-m-sm font-semibold">修改密码</span>
            <span className="text-m-2xs text-m-text3">至少 6 位</span>
          </button>
        </div>
      ) : null}

      {/* S-2 外观 */}
      {tab === 'appearance' ? (
        <div className="space-y-5">
          <section>
            <div className="mb-1 flex items-center gap-2"><Palette className="h-4 w-4 text-m-brand" aria-hidden="true" /><h2 className="text-m-sm font-extrabold">界面主题</h2></div>
            <p className="mb-2.5 text-m-xs text-m-text3">深空 / 晨光，切换后整个壳层立即生效并记住选择。</p>
            <div className="grid grid-cols-2 gap-2.5">
              <ThemeCard selected={theme === 'dark'} title="深空" sub="默认" preview="dark" onClick={() => setMobileTheme('dark' as MobileTheme)} />
              <ThemeCard selected={theme === 'light'} title="晨光" sub="浅色" preview="light" onClick={() => setMobileTheme('light' as MobileTheme)} />
            </div>
          </section>
          <section>
            <div className="mb-1 flex items-center gap-2"><Settings2 className="h-4 w-4 text-m-brand" aria-hidden="true" /><h2 className="text-m-sm font-extrabold">视觉风格</h2></div>
            <p className="mb-2.5 text-m-xs text-m-text3">沿用现有设置，与深空 / 晨光相互独立。</p>
            <div className="grid grid-cols-2 gap-2.5">
              <ThemeCard selected={desktopTheme === 'classic'} title="标准风格" sub="classic" preview="classic" onClick={() => setTheme('classic' as ThemeMode)} />
              <ThemeCard selected={desktopTheme === 'guild'} title="Q版糖果" sub="guild" preview="candy" onClick={() => setTheme('guild' as ThemeMode)} />
            </div>
          </section>
          <div className="rounded-[13px] border border-m-line bg-m-surface2 p-3 text-m-xs leading-relaxed text-m-text2">
            <b className="text-m-text">可以自由组合</b>「深空 + 标准」「晨光 + 糖果」都会记住；两套主题互不干扰。
          </div>
        </div>
      ) : null}

      {/* S-3 通知 */}
      {tab === 'notifications' ? (
        <div className="space-y-3.5">
          <div className="overflow-hidden rounded-m-md border border-m-line bg-m-surface">
            {notifyRows.map((row, idx) => (
              <div key={row.key} className={`flex min-h-[62px] items-center gap-3 px-3.5 ${idx > 0 ? 'border-t border-m-line' : ''}`}>
                <div className="min-w-0 flex-1">
                  <p className="text-m-sm font-semibold">{row.title}</p>
                  <p className="mt-0.5 text-m-2xs text-m-text3">{row.desc}</p>
                </div>
                <Switch
                  checked={prefs[row.key]}
                  onChange={(v) => setPrefs((p) => ({ ...p, [row.key]: v }))}
                  ariaLabel={row.title}
                />
              </div>
            ))}
          </div>
          <div className="rounded-[13px] border border-m-line bg-m-surface2 p-3 text-m-xs leading-relaxed text-m-text2">
            <b className="text-m-text">关闭后不会丢消息</b>只是不再推送提醒，记录仍保留在「消息 › 通知」里。系统通知属于必达消息，不提供关闭开关。
          </div>
          <button
            type="button"
            onClick={() => navigate('/m/messages')}
            className="flex min-h-[56px] w-full items-center gap-3 rounded-m-md border border-m-line bg-m-surface px-3.5 text-left"
          >
            <Bell className="h-4 w-4 flex-none text-m-text3" aria-hidden="true" />
            <span className="flex-1 text-m-sm font-semibold">查看通知记录</span>
            <span className="text-m-2xs text-m-text3">消息 › 通知</span>
          </button>
          <p className="text-m-2xs text-m-text3">通知偏好目前保存在本机，后端暂无对应字段。</p>
        </div>
      ) : null}

      {/* 卡图缓存 */}
      {tab === 'offline' ? (
        <div className="space-y-3.5">
          <div className="rounded-m-lg border border-m-line bg-gradient-to-br from-m-surface2 to-m-surface p-4">
            <div className="flex items-start gap-3">
              <div className="grid h-11 w-11 flex-none place-items-center rounded-[14px] bg-m-brand/15 text-m-brand">
                <HardDriveDownload className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-m-sm font-extrabold">卡图缓存</p>
                <p className="mt-1.5 text-m-xs leading-relaxed text-m-text3">
                  {!isNative()
                    ? '网页端无需缓存，卡图直接从服务器加载。'
                    : cacheProgress.done > 0
                      ? '看过的卡图已存到本机，下次打开直接读本地。'
                      : '浏览过的卡图会自动缓存，无需手动下载。'}
                </p>
              </div>
            </div>
            {isNative() ? (
              <>
                <div className="mt-3.5 grid grid-cols-2 gap-2 text-center">
                  <div className="rounded-[12px] border border-m-line bg-m-surface2 px-2 py-2.5">
                    <p className="text-m-lg font-extrabold text-m-brand tabular-nums">{cacheProgress.done}</p>
                    <p className="mt-0.5 text-m-2xs text-m-text3">已缓存（张）</p>
                  </div>
                  <div className="rounded-[12px] border border-m-line bg-m-surface2 px-2 py-2.5">
                    <p className="text-m-lg font-extrabold tabular-nums">{cacheProgress.total || '—'}</p>
                    <p className="mt-0.5 text-m-2xs text-m-text3">图库总数</p>
                  </div>
                </div>
                {cacheProgress.phase === 'downloading' || cacheProgress.phase === 'paused' ? (
                  <>
                    <div className="mt-3.5">
                      <div className="mb-1.5 flex justify-between gap-2 text-m-2xs text-m-text3 tabular-nums">
                        <span className="min-w-0 truncate">{cacheProgress.message || '正在下载全部卡图…'}</span>
                        <span className="flex-none">{cacheProgress.done} / {cacheProgress.total || '—'}</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-m-surface3">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-m-brand to-m-cyan transition-[width] duration-300"
                          style={{ width: `${cacheProgress.total ? Math.round((cacheProgress.done / cacheProgress.total) * 100) : 0}%` }}
                        />
                      </div>
                    </div>
                    <div className="mt-3.5 flex gap-2">
                      {cacheProgress.phase === 'paused' ? (
                        <MButton className="flex-1" onClick={() => { void startCacheDownload(); toast.success('继续下载') }}>继续下载</MButton>
                      ) : (
                        <MButton variant="ghost" className="flex-1" onClick={() => pauseCacheDownload()}>暂停下载</MButton>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="mt-3.5 flex gap-2">
                    <MButton variant="ghost" className="flex-1" disabled={cacheProgress.done === 0} onClick={() => { void clearCache().then(() => toast.success('缓存已清理')) }}>清理缓存</MButton>
                    <MButton variant="ghost" className="flex-1" onClick={() => { void startCacheDownload(); toast.success('开始下载全部卡图，可随时暂停') }}>
                      {cacheProgress.phase === 'ready' ? '重新下载全部' : '下载全部（可选）'}
                    </MButton>
                  </div>
                )}
              </>
            ) : null}
          </div>
          <div className="rounded-[13px] border border-m-line bg-m-surface2 p-3 text-m-2xs leading-relaxed text-m-text2">
            <b className="text-m-text">按需缓存</b>：卡图首次联网加载后自动保存到本机，下次直接读本地；清理后再次浏览会重新缓存。手动「下载全部」约 767 MB / 10,229 张，建议 Wi-Fi 与 1 GB 以上空间，下载中可暂停。
          </div>
        </div>
      ) : null}

      {/* 修改密码抽屉 */}
      <Sheet
        open={passwordOpen}
        onClose={() => { if (!pwdSaving) setPasswordOpen(false) }}
        theme={theme}
        title="修改密码"
        description="修改后需要用新密码重新登录"
      >
        <form onSubmit={savePassword} className="space-y-3">
          <div>
            <label htmlFor="pwd-current" className="mb-1.5 block text-m-xs font-semibold">当前密码</label>
            <input id="pwd-current" type={showPwd ? 'text' : 'password'} value={currentPwd} onChange={(e) => setCurrentPwd(e.target.value)} autoComplete="current-password" className="h-[46px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3.5 text-m-sm outline-none" />
          </div>
          <div>
            <label htmlFor="pwd-new" className="mb-1.5 block text-m-xs font-semibold">新密码（至少 6 位）</label>
            <input id="pwd-new" type={showPwd ? 'text' : 'password'} value={newPwd} onChange={(e) => setNewPwd(e.target.value)} autoComplete="new-password" className="h-[46px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3.5 text-m-sm outline-none" />
          </div>
          <div>
            <label htmlFor="pwd-confirm" className="mb-1.5 block text-m-xs font-semibold">确认新密码</label>
            <input id="pwd-confirm" type={showPwd ? 'text' : 'password'} value={confirmPwd} onChange={(e) => setConfirmPwd(e.target.value)} autoComplete="new-password" className="h-[46px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3.5 text-m-sm outline-none" />
          </div>
          <button type="button" onClick={() => setShowPwd((v) => !v)} aria-label={showPwd ? '隐藏密码' : '显示密码'} className="flex min-h-[36px] items-center gap-1.5 text-m-xs text-m-text2">
            {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}{showPwd ? '隐藏密码' : '显示密码'}
          </button>
          <FieldError>{pwdError}</FieldError>
          <div className="flex gap-2.5 pt-1">
            <MButton type="button" variant="ghost" className="flex-1" onClick={() => setPasswordOpen(false)} disabled={pwdSaving}>取消</MButton>
            <MButton type="submit" className="flex-1" disabled={pwdSaving}>{pwdSaving ? '修改中…' : '确认修改'}</MButton>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
