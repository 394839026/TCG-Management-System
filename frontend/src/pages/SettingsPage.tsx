import { useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { User, Palette, Bell, Copy, Check, Lock, LayoutGrid, Sparkles, Star } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { authService } from '@/services/auth'
import { useTheme, setTheme } from '@/lib/theme'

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
  const [isSaving, setIsSaving] = useState(false)
  const theme = useTheme()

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
