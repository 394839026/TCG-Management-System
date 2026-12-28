import { useEffect, useState } from 'react'
import { AvatarUploader } from '@/components/common/AvatarUploader'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { User, Palette, Bell, Copy, Check, Lock, LayoutGrid, Sparkles, Star, Smartphone, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { authService, type OfficialAccount } from '@/services/auth'
import { useTheme, setTheme } from '@/lib/theme'
import { OFFICIAL_GAME_OPTIONS, gameOptionsWithLegacy, isSupportedOfficialGame, normalizeOfficialGame } from '@/lib/officialGames'

function toOfficialAccounts(user?: { officialAccounts?: OfficialAccount[]; officialId?: string; officialNickname?: string } | null): OfficialAccount[] {
  const list = Array.isArray(user?.officialAccounts) ? user.officialAccounts : []
  if (list.length) {
    return list.map(a => ({ game: a?.game || '', officialId: a?.officialId || '', officialNickname: a?.officialNickname || '' }))
  }
  if (user?.officialId || user?.officialNickname) {
    return [{ game: '', officialId: user.officialId || '', officialNickname: user.officialNickname || '' }]
  }
  return [{ game: '', officialId: '', officialNickname: '' }]
}

export function SettingsPage() {
  const { user, changePassword, setUser } = useAuth()
  const [activeTab, setActiveTab] = useState<'profile' | 'appearance' | 'notifications'>('profile')
  const [copied, setCopied] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isChangingPassword, setIsChangingPassword] = useState(false)
  const [profileName, setProfileName] = useState(user?.username || '')
  const [profileBio, setProfileBio] = useState(user?.bio || '')
  const [profileAvatar, setProfileAvatar] = useState(user?.avatar || '')
  const [profileOfficialAccounts, setProfileOfficialAccounts] = useState<OfficialAccount[]>(() => toOfficialAccounts(user))
  const [isSaving, setIsSaving] = useState(false)
  const theme = useTheme()

  const officialAccountsKey = JSON.stringify([user?.officialAccounts || [], user?.officialId || '', user?.officialNickname || ''])
  useEffect(() => {
    setProfileName(user?.username || '')
    setProfileBio(user?.bio || '')
    setProfileAvatar(user?.avatar || '')
    setProfileOfficialAccounts(toOfficialAccounts(user))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?._id, user?.username, user?.bio, user?.avatar, officialAccountsKey])

  const handleAvatarChange = async (url: string) => {
    const previous = profileAvatar
    setProfileAvatar(url)
    try {
      const res = await authService.updateProfile({ avatar: url })
      if (res.success && res.data) {
        const updated = { ...(user || {}), ...res.data } as typeof user
        setUser(updated)
        const stored = authService.getCurrentUser()
        if (stored) localStorage.setItem('user', JSON.stringify({ ...stored, avatar: url }))
      } else {
        throw new Error(res.message || '头像保存失败')
      }
    } catch (e: any) {
      setProfileAvatar(previous)
      toast.error(e?.response?.data?.message || e?.message || '头像保存失败，请重试')
    }
  }

  const handleSave = async () => {
    if (isSaving) return
    if (!profileName.trim() || profileName.trim().length < 3) {
      toast.error('用户名至少需要3个字符')
      return
    }
    setIsSaving(true)
    try {
      const res = await authService.updateProfile({ username: profileName.trim(), bio: profileBio })
      if (res.success && res.data) setUser({ ...(user || {}), ...res.data } as typeof user)
      toast.success('设置已保存')
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.response?.data?.errors?.[0]?.msg || '保存失败，请稍后重试')
    } finally {
      setIsSaving(false)
    }
  }

  const handleSaveOfficial = async () => {
    if (isSaving) return
    const cleaned = profileOfficialAccounts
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
    setIsSaving(true)
    try {
      const res = await authService.updateProfile({ officialAccounts: cleaned })
      if (res.success && res.data) setUser({ ...(user || {}), ...res.data } as typeof user)
      toast.success('官方账号绑定已保存')
    } catch (e: any) {
      toast.error(e?.response?.data?.message || e?.response?.data?.errors?.[0]?.msg || '保存失败，请稍后重试')
    } finally {
      setIsSaving(false)
    }
  }

  const updateOfficialAccount = (index: number, patch: Partial<OfficialAccount>) => {
    setProfileOfficialAccounts(list => list.map((a, i) => (i === index ? { ...a, ...patch } : a)))
  }

  const handleCopyUid = () => {
    if (user?.uid) {
      navigator.clipboard.writeText(user.uid)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
      toast.success('UID已复制到剪贴板')
    }
  }

  const handleChangePassword = async () => {
    if (!currentPassword) {
      toast.error('请输入当前密码')
      return
    }
    if (!newPassword) {
      toast.error('请输入新密码')
      return
    }
    if (newPassword.length < 6) {
      toast.error('新密码长度至少为6个字符')
      return
    }
    if (newPassword !== confirmPassword) {
      toast.error('两次输入的密码不一致')
      return
    }

    setIsChangingPassword(true)
    try {
      await changePassword(currentPassword, newPassword)
      toast.success('密码修改成功')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (error: any) {
      toast.error(error.message || '密码修改失败')
    } finally {
      setIsChangingPassword(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">设置</h1>
        <p className="text-muted-foreground mt-1">管理你的账户和偏好</p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 sm:gap-2 border-b">
        <Button
          variant={activeTab === 'profile' ? 'default' : 'ghost'}
          onClick={() => setActiveTab('profile')}
          className="rounded-b-none px-2.5 sm:px-4 whitespace-nowrap"
        >
          <User className="w-4 h-4 mr-2" />
          个人资料
        </Button>
        <Button
          variant={activeTab === 'appearance' ? 'default' : 'ghost'}
          onClick={() => setActiveTab('appearance')}
          className="rounded-b-none px-2.5 sm:px-4 whitespace-nowrap"
        >
          <Palette className="w-4 h-4 mr-2" />
          外观设置
        </Button>
        <Button
          variant={activeTab === 'notifications' ? 'default' : 'ghost'}
          onClick={() => setActiveTab('notifications')}
          className="rounded-b-none px-2.5 sm:px-4 whitespace-nowrap"
        >
          <Bell className="w-4 h-4 mr-2" />
          通知设置
        </Button>
      </div>

      {/* Profile settings */}
      {activeTab === 'profile' && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>个人资料</CardTitle>
              <CardDescription>更新你的个人信息</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <AvatarUploader
                scope="user"
                label="个人头像"
                value={profileAvatar}
                onChange={handleAvatarChange}
                shape="circle"
              />
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <label className="text-sm font-medium">用户ID (UID)</label>
                  <div className="flex items-center gap-2">
                    <Input 
                      value={user?.uid || '加载中...'} 
                      readOnly 
                      className="bg-muted"
                    />
                    <Button 
                      variant="outline" 
                      size="icon" 
                      onClick={handleCopyUid}
                      disabled={!user?.uid}
                    >
                      {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">这是你的唯一用户标识，无法修改</p>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">角色</label>
                  <Badge variant="outline" className="px-3 py-2">
                    {user?.role === 'superadmin' ? '超级管理员' : user?.role === 'admin' ? '管理员' : '普通用户'}
                  </Badge>
                </div>
              </div>
              <div className="rounded-lg border bg-muted/30 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                  <span className="text-sm font-medium">交易信誉</span>
                </div>
                {user?.reputation?.count ? (
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                    <span>平均 <strong className="text-foreground">{user.reputation.average.toFixed(1)}</strong> 星</span>
                    <span>好评率 <strong className="text-foreground">{user.reputation.positiveRate}%</strong></span>
                    <span>{user.reputation.count} 条评价</span>
                    <span>{user.reputation.dealCount} 笔成交</span>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">暂无信誉记录。完成线下交易并互评后，这里会显示你的信用。</p>
                )}
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <label className="text-sm font-medium">用户名</label>
                  <Input value={profileName} onChange={e => setProfileName(e.target.value)} placeholder="玩家123" />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">邮箱</label>
                  <Input type="email" value={user?.email || ''} readOnly className="opacity-70 cursor-not-allowed" />
                  <p className="text-xs text-muted-foreground">邮箱暂不支持自行修改，如需变更请联系管理员</p>
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">个人简介</label>
                <textarea
                  className="w-full min-h-[100px] rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  placeholder="介绍一下自己..."
                  value={profileBio}
                  onChange={e => setProfileBio(e.target.value)}
                />
              </div>
              <Button onClick={handleSave} disabled={isSaving}>{isSaving ? '保存中...' : '保存更改'}</Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Smartphone className="w-5 h-5" />
                官方小程序 / APP 账号
              </CardTitle>
              <CardDescription>绑定官方账号 ID 与昵称，用于赛事报名与发奖名单的显示匹配（选填）</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-3">
                {profileOfficialAccounts.map((acc, index) => (
                  <div key={index} className="rounded-lg border bg-muted/30 p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-muted-foreground">游戏 IP #{index + 1}</span>
                      {profileOfficialAccounts.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs text-destructive"
                          onClick={() => setProfileOfficialAccounts(list => list.filter((_, i) => i !== index))}
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-1" /> 删除
                        </Button>
                      )}
                    </div>
                    <div className="grid gap-3 md:grid-cols-3">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium">游戏 IP</label>
                        <Select value={acc.game || undefined} onValueChange={v => updateOfficialAccount(index, { game: v })}>
                          <SelectTrigger className="h-10 w-full"><SelectValue placeholder="选择游戏 IP" /></SelectTrigger>
                          <SelectContent>
                            {gameOptionsWithLegacy(acc.game).map(g => (
                              <SelectItem key={g} value={g}>{isSupportedOfficialGame(g) ? g : `${g}（旧）`}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium">官方 ID</label>
                        <Input
                          value={acc.officialId}
                          maxLength={64}
                          onChange={e => updateOfficialAccount(index, { officialId: e.target.value })}
                          placeholder="该游戏 IP 的官方账号 ID"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium">官方昵称</label>
                        <Input
                          value={acc.officialNickname}
                          maxLength={40}
                          onChange={e => updateOfficialAccount(index, { officialNickname: e.target.value })}
                          placeholder="该游戏 IP 的官方昵称"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={profileOfficialAccounts.length >= 20}
                  onClick={() => setProfileOfficialAccounts(list => [...list, { game: '', officialId: '', officialNickname: '' }])}
                >
                  <Plus className="w-4 h-4 mr-1" /> 添加游戏 IP
                </Button>
                <Button onClick={handleSaveOfficial} disabled={isSaving}>{isSaving ? '保存中...' : '保存官方账号'}</Button>
              </div>
              <p className="text-xs text-muted-foreground">
                仅支持「{OFFICIAL_GAME_OPTIONS.join(' / ')}」四项，不同游戏 IP 的官方 ID 与昵称请分别填写；赛事报名与发奖名单会优先显示对应赛事项目的官方账号，供超管按官方 ID 或昵称匹配。仅本人与超管可见，可随时修改或清空。
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Lock className="w-5 h-5" />
                修改密码
              </CardTitle>
              <CardDescription>通过当前密码设置新密码</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">当前密码</label>
                <Input 
                  type="password" 
                  placeholder="请输入当前密码"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">新密码</label>
                <Input 
                  type="password" 
                  placeholder="请输入新密码（至少6个字符）"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">确认新密码</label>
                <Input 
                  type="password" 
                  placeholder="请再次输入新密码"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
              <Button 
                onClick={handleChangePassword} 
                disabled={isChangingPassword}
                className="w-full md:w-auto"
              >
                {isChangingPassword ? '修改中...' : '修改密码'}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Appearance settings */}
      {activeTab === 'appearance' && (
        <Card>
          <CardHeader>
            <CardTitle>外观设置</CardTitle>
            <CardDescription>自定义界面主题和显示</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-3">
              <label className="text-sm font-medium">主题风格</label>
              <p className="text-xs text-muted-foreground">切换后全站生效，并自动记住你的选择。</p>
              <div className="grid grid-cols-2 gap-4">
                <button
                  onClick={() => setTheme('classic')}
                  className={`p-4 rounded-lg border-2 transition-all flex flex-col items-center gap-2 ${
                    theme === 'classic'
                      ? 'border-primary bg-primary/10 shadow-md'
                      : 'border-border bg-card hover:bg-accent'
                  }`}
                >
                  <LayoutGrid className="w-6 h-6 text-primary" />
                  <div className="text-center font-medium">标准风格</div>
                </button>
                <button
                  onClick={() => setTheme('guild')}
                  className={`p-4 rounded-lg border-2 transition-all flex flex-col items-center gap-2 ${
                    theme === 'guild'
                      ? 'border-pink-400 bg-gradient-to-br from-pink-50 to-violet-50 shadow-md'
                      : 'border-border bg-card hover:bg-accent'
                  }`}
                >
                  <Sparkles className="w-6 h-6 text-pink-500" />
                  <div className="text-center font-medium">Q版糖果风格</div>
                </button>
              </div>
            </div>
            <Button onClick={handleSave}>保存更改</Button>
          </CardContent>
        </Card>
      )}

      {/* Notification settings */}
      {activeTab === 'notifications' && (
        <Card>
          <CardHeader>
            <CardTitle>通知设置</CardTitle>
            <CardDescription>管理通知偏好</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {[
              { label: '交易消息通知', desc: '收到新的交易消息时通知' },
              { label: '战队活动通知', desc: '战队成员加入或活动时通知' },
              { label: '价格变动提醒', desc: '收藏的卡牌价格变动时通知' },
              { label: '系统公告', desc: '接收系统更新和公告' },
            ].map((item, index) => (
              <div key={index} className="flex items-center justify-between p-4 rounded-lg border">
                <div>
                  <p className="font-medium">{item.label}</p>
                  <p className="text-sm text-muted-foreground">{item.desc}</p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" defaultChecked className="sr-only peer" />
                  <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-primary/20 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-primary"></div>
                </label>
              </div>
            ))}
            <Button onClick={handleSave} className="mt-4">保存更改</Button>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
