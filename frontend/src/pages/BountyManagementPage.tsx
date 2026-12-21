import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { 
  Plus, 
  Edit, 
  Trash2, 
  Trophy, 
  Target, 
  Zap, 
  Users, 
  BookOpen, 
  ShoppingCart, 
  Star,
  CheckCircle2,
  Clock,
  RefreshCw,
  AlertCircle,
  Coins,
  Sword,
  ScrollText,
  Search
} from 'lucide-react'
import { bountyService, type Bounty } from '@/services/api'
import { toast } from 'sonner'

// 难度配置
const DIFFICULTY_CONFIG: Record<string, { label: string; color: string }> = {
  easy: { label: '简单', color: 'bg-green-100 text-green-700' },
  medium: { label: '普通', color: 'bg-blue-100 text-blue-700' },
  hard: { label: '困难', color: 'bg-orange-100 text-orange-700' },
  expert: { label: '专家', color: 'bg-red-100 text-red-700' },
}

// 分类配置
const CATEGORY_CONFIG: Record<string, { label: string; icon: any; color: string }> = {
  inventory: { label: '库存', icon: Target, color: 'text-blue-600' },
  trade: { label: '交易', icon: Zap, color: 'text-purple-600' },
  deck: { label: '卡组', icon: BookOpen, color: 'text-yellow-600' },
  shop: { label: '商店', icon: ShoppingCart, color: 'text-green-600' },
  social: { label: '社交', icon: Users, color: 'text-pink-600' },
  achievement: { label: '成就', icon: Trophy, color: 'text-amber-600' },
  other: { label: '其他', icon: ScrollText, color: 'text-gray-600' },
}

// 动作选项
const ACTION_OPTIONS = [
  { value: 'check_in', label: '签到' },
  { value: 'add_inventory', label: '添加物品到库存' },
  { value: 'create_deck', label: '创建/编辑卡组' },
  { value: 'make_trade', label: '完成交易' },
  { value: 'add_friend', label: '添加好友' },
  { value: 'unique_items', label: '拥有独特物品' },
]

// 默认表单数据
const defaultFormData = {
  title: '',
  description: '',
  category: 'other' as const,
  difficulty: 'medium' as const,
  eligibility: {
    minLevel: 0,
    maxLevel: 999,
    requiredRoles: [] as string[],
    requiredTeams: [] as string[],
    excludeUsers: [] as string[],
    maxParticipants: 0,
    onePerUser: false,
  },
  target: {
    action: 'check_in',
    value: 1,
  },
  rewards: {
    exp: 10,
    points: 20,
    coins: 0,
    customRewards: [] as any[],
  },
  isActive: true,
  isFeatured: false,
  sortOrder: 0,
}

export function BountyManagementPage() {
  const queryClient = useQueryClient()
  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [editingBounty, setEditingBounty] = useState<Bounty | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Bounty | null>(null)
  const [createForm, setCreateForm] = useState<Partial<Bounty>>(defaultFormData)
  const [searchTerm, setSearchTerm] = useState('')

  const { data: bountiesData, isLoading, error, refetch } = useQuery({
    queryKey: ['adminBounties'],
    queryFn: () => {
      console.log('🔍 开始获取管理员悬赏令列表...')
      return bountyService.getAllBountiesAdmin()
    },
  })

  useEffect(() => {
    if (error) {
      console.error('❌ 获取悬赏令列表失败:', error)
      console.error('错误详情:', (error as any)?.response)
    }
  }, [error])

  useEffect(() => {
    if (bountiesData) {
      console.log('✅ 获取悬赏令列表成功:', bountiesData)
    }
  }, [bountiesData])

  const allBounties = (bountiesData?.data || []) as Bounty[]
  const keyword = searchTerm.trim().toLowerCase()
  const bounties = keyword
    ? allBounties.filter((bounty) =>
        bounty.title?.toLowerCase().includes(keyword) ||
        bounty.description?.toLowerCase().includes(keyword)
      )
    : allBounties

  const createMutation = useMutation({
    mutationFn: (data: Partial<Bounty>) => {
      console.log('创建悬赏令数据:', data)
      return bountyService.createBounty(data)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminBounties'] })
      toast.success('悬赏令创建成功')
      setCreateDialogOpen(false)
      resetCreateForm()
    },
    onError: (error: any) => {
      console.error('创建悬赏令失败:', error)
      const errorMsg = error?.response?.data?.message || 
                      error?.response?.data?.errors?.[0] || 
                      '创建悬赏令失败'
      toast.error(errorMsg)
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Bounty> }) => {
      console.log('更新悬赏令数据:', data)
      return bountyService.updateBounty(id, data)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminBounties'] })
      toast.success('悬赏令更新成功')
      setEditDialogOpen(false)
      setEditingBounty(null)
    },
    onError: (error: any) => {
      console.error('更新悬赏令失败:', error)
      const errorMsg = error?.response?.data?.message || 
                      error?.response?.data?.errors?.[0] || 
                      '更新悬赏令失败'
      toast.error(errorMsg)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => bountyService.deleteBounty(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['adminBounties'] })
      toast.success('悬赏令删除成功')
      setDeleteTarget(null)
    },
    onError: (error: any) => {
      console.error('删除悬赏令失败:', error)
      const errorMsg = error?.response?.data?.message || '删除悬赏令失败'
      toast.error(errorMsg)
    },
  })

  const resetCreateForm = () => {
    setCreateForm(defaultFormData)
  }

  const handleEdit = (bounty: Bounty) => {
    setEditingBounty(bounty)
    setCreateForm({
      ...bounty,
      eligibility: {
        minLevel: bounty.eligibility?.minLevel ?? 0,
        maxLevel: bounty.eligibility?.maxLevel ?? 999,
        requiredRoles: bounty.eligibility?.requiredRoles ?? [],
        requiredTeams: bounty.eligibility?.requiredTeams ?? [],
        excludeUsers: bounty.eligibility?.excludeUsers ?? [],
        maxParticipants: bounty.eligibility?.maxParticipants ?? 0,
        onePerUser: bounty.eligibility?.onePerUser ?? false,
      },
      rewards: {
        exp: (bounty.rewards && bounty.rewards.exp) || 0,
        points: (bounty.rewards && bounty.rewards.points) || 0,
        coins: (bounty.rewards && bounty.rewards.coins) || 0,
        customRewards: bounty.rewards?.customRewards ?? [],
      }
    })
    setEditDialogOpen(true)
  }

  const handleDelete = (bounty: Bounty) => {
    // 使用应用内确认弹窗，避免浏览器原生 confirm 在 iframe 预览环境中被拦截
    setDeleteTarget(bounty)
  }

  const handleCreateSubmit = () => {
    if (!createForm.title) {
      toast.error('请输入悬赏令标题')
      return
    }
    if (!createForm.target?.value || createForm.target.value <= 0) {
      toast.error('请输入有效的目标数量')
      return
    }
    createMutation.mutate(createForm)
  }

  const handleEditSubmit = () => {
    if (!editingBounty) return
    if (!createForm.title) {
      toast.error('请输入悬赏令标题')
      return
    }
    updateMutation.mutate({ id: editingBounty._id, data: createForm })
  }

  const getStatusBadge = (isActive: boolean) => {
    return isActive ? (
      <Badge className="bg-green-100 text-green-700">启用</Badge>
    ) : (
      <Badge className="bg-gray-100 text-gray-700">禁用</Badge>
    )
  }

  const renderBountyTable = (bountyList: Bounty[]) => (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="min-w-[180px]">悬赏令标题</TableHead>
          <TableHead className="hidden md:table-cell whitespace-nowrap">难度</TableHead>
          <TableHead className="hidden xl:table-cell whitespace-nowrap">分类</TableHead>
          <TableHead className="hidden 2xl:table-cell whitespace-nowrap">目标</TableHead>
          <TableHead className="hidden sm:table-cell whitespace-nowrap">奖励</TableHead>
          <TableHead className="whitespace-nowrap">状态</TableHead>
          <TableHead className="hidden lg:table-cell whitespace-nowrap">参与/完成</TableHead>
          <TableHead className="text-right whitespace-nowrap w-[1%]">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {bountyList.map((bounty) => {
          const CategoryIcon = CATEGORY_CONFIG[bounty.category]?.icon || ScrollText
          return (
            <TableRow key={bounty._id}>
              <TableCell>
                <div className="flex items-center gap-2">
                  <div className="font-medium">{bounty.title}</div>
                  {bounty.isFeatured && <Badge className="bg-yellow-100 text-yellow-700">热门</Badge>}
                </div>
                {bounty.description && (
                  <div className="text-sm text-muted-foreground">{bounty.description}</div>
                )}
              </TableCell>
              <TableCell className="hidden md:table-cell">
                <Badge className={DIFFICULTY_CONFIG[bounty.difficulty]?.color}>
                  {DIFFICULTY_CONFIG[bounty.difficulty]?.label}
                </Badge>
              </TableCell>
              <TableCell className="hidden xl:table-cell">
                <div className="flex items-center gap-1">
                  <CategoryIcon className="w-4 h-4" style={{ color: CATEGORY_CONFIG[bounty.category]?.color }} />
                  <span>{CATEGORY_CONFIG[bounty.category]?.label}</span>
                </div>
              </TableCell>
              <TableCell className="hidden 2xl:table-cell">
                <div>
                  <div className="text-sm">{bounty.target.action}</div>
                  <div className="font-medium">x {bounty.target.value}</div>
                </div>
              </TableCell>
              <TableCell className="hidden sm:table-cell">
                <div className="space-y-1">
                  {(bounty.rewards.exp || 0) > 0 && (
                    <div className="flex items-center gap-1 text-yellow-600">
                      <Zap className="w-3 h-3" />
                      <span className="text-sm">{bounty.rewards.exp} 经验</span>
                    </div>
                  )}
                  {(bounty.rewards.points || 0) > 0 && (
                    <div className="flex items-center gap-1 text-green-600">
                      <Star className="w-3 h-3" />
                      <span className="text-sm">{bounty.rewards.points} 积分</span>
                    </div>
                  )}
                  {(bounty.rewards.coins || 0) > 0 && (
                    <div className="flex items-center gap-1 text-amber-600">
                      <Coins className="w-3 h-3" />
                      <span className="text-sm">{bounty.rewards.coins} 星币</span>
                    </div>
                  )}
                </div>
              </TableCell>
              <TableCell>{getStatusBadge(bounty.isActive)}</TableCell>
              <TableCell className="hidden lg:table-cell">
                <div className="text-sm">
                  <div>{bounty.totalParticipants} 人参与</div>
                  <div>{bounty.totalCompleted} 人完成</div>
                </div>
              </TableCell>
              <TableCell className="text-right">
                <div className="flex justify-end gap-1">
                  <Button variant="outline" size="sm" onClick={() => handleEdit(bounty)} title="编辑悬赏令">
                    <Edit className="w-4 h-4 mr-1" />
                    编辑
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-red-600 border-red-200 hover:bg-red-50"
                    onClick={() => handleDelete(bounty)}
                    title="删除悬赏令"
                  >
                    <Trash2 className="w-4 h-4 mr-1" />
                    删除
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )

  return (
    <div className="space-y-6">
      {error && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <AlertCircle className="w-5 h-5 text-red-600" />
              <div className="flex-1">
                <h3 className="font-medium text-red-800">加载悬赏令失败</h3>
                <p className="text-sm text-red-600">
                  {(error as any)?.response?.data?.message || error?.message || '未知错误'}
                </p>
                {(error as any)?.response?.status && (
                  <p className="text-xs text-red-500 mt-1">
                    状态码: {(error as any).response.status}
                  </p>
                )}
              </div>
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                重试
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-2">
            <Sword className="w-8 h-8 text-purple-600" />
            悬赏令管理
          </h1>
          <p className="text-muted-foreground">创建和管理系统悬赏令</p>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => setCreateDialogOpen(true)}>
            <Plus className="w-4 h-4 mr-2" />
            创建悬赏令
          </Button>
        </div>
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="搜索悬赏令标题或描述"
          className="pl-9"
        />
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
        </div>
      ) : (
        <Card>
          <CardContent className="p-0">
            {bounties.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground">
                <ScrollText className="w-12 h-12 mx-auto mb-4 opacity-50" />
                <p>{keyword ? '没有匹配的悬赏令' : '暂无悬赏令'}</p>
              </div>
            ) : (
              renderBountyTable(bounties)
            )}
          </CardContent>
        </Card>
      )}

      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>创建新悬赏令</DialogTitle>
            <DialogDescription>设置悬赏令的详细信息和奖励</DialogDescription>
          </DialogHeader>

          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2 space-y-2">
                <Label>悬赏令标题 *</Label>
                <Input
                  placeholder="请输入悬赏令标题"
                  value={createForm.title}
                  onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })}
                />
              </div>
              <div className="col-span-2 space-y-2">
                <Label>悬赏令描述</Label>
                <Textarea
                  placeholder="请输入悬赏令描述"
                  value={createForm.description || ''}
                  onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                  rows={3}
                />
              </div>
              <div className="space-y-2">
                <Label>难度</Label>
                <Select
                  value={createForm.difficulty}
                  onValueChange={(value: any) => setCreateForm({ ...createForm, difficulty: value })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="easy">简单</SelectItem>
                    <SelectItem value="medium">普通</SelectItem>
                    <SelectItem value="hard">困难</SelectItem>
                    <SelectItem value="expert">专家</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>分类</Label>
                <Select
                  value={createForm.category}
                  onValueChange={(value: any) => setCreateForm({ ...createForm, category: value })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="inventory">库存</SelectItem>
                    <SelectItem value="trade">交易</SelectItem>
                    <SelectItem value="deck">卡组</SelectItem>
                    <SelectItem value="social">社交</SelectItem>
                    <SelectItem value="achievement">成就</SelectItem>
                    <SelectItem value="other">其他</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="border-t pt-4">
              <h3 className="text-lg font-medium mb-4">任务目标</h3>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>目标动作</Label>
                  <Select
                    value={createForm.target?.action}
                    onValueChange={(value) => 
                      setCreateForm({
                        ...createForm,
                        target: { ...createForm.target!, action: value }
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ACTION_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>目标数量 *</Label>
                  <Input
                    type="number"
                    min="1"
                    value={createForm.target?.value || ''}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        target: { ...createForm.target!, value: parseInt(e.target.value) || 1 }
                      })
                    }
                  />
                </div>
              </div>
            </div>

            <div className="border-t pt-4">
              <h3 className="text-lg font-medium mb-4">奖励设置</h3>
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label>经验奖励</Label>
                  <Input
                    type="number"
                    min="0"
                    value={createForm.rewards?.exp || 0}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        rewards: { ...createForm.rewards!, exp: parseInt(e.target.value) || 0 }
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>积分奖励</Label>
                  <Input
                    type="number"
                    min="0"
                    value={createForm.rewards?.points || 0}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        rewards: { ...createForm.rewards!, points: parseInt(e.target.value) || 0 }
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>星币奖励</Label>
                  <Input
                    type="number"
                    min="0"
                    value={createForm.rewards?.coins || 0}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        rewards: { ...createForm.rewards!, coins: parseInt(e.target.value) || 0 }
                      })
                    }
                  />
                </div>
              </div>
            </div>

            <div className="border-t pt-4">
              <h3 className="text-lg font-medium mb-4">接取限制</h3>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>最低等级</Label>
                  <Input
                    type="number"
                    min="0"
                    value={createForm.eligibility?.minLevel || 0}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        eligibility: { ...createForm.eligibility!, minLevel: parseInt(e.target.value) || 0 }
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>最高等级</Label>
                  <Input
                    type="number"
                    min="0"
                    value={createForm.eligibility?.maxLevel || 999}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        eligibility: { ...createForm.eligibility!, maxLevel: parseInt(e.target.value) || 999 }
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>最大参与人数 (0为无限制)</Label>
                  <Input
                    type="number"
                    min="0"
                    value={createForm.eligibility?.maxParticipants || 0}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        eligibility: { ...createForm.eligibility!, maxParticipants: parseInt(e.target.value) || 0 }
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>排序</Label>
                  <Input
                    type="number"
                    min="0"
                    value={createForm.sortOrder || 0}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        sortOrder: parseInt(e.target.value) || 0
                      })
                    }
                  />
                </div>
              </div>
              <div className="flex items-center gap-6 mt-4">
                <div className="flex items-center gap-2">
                  <Switch
                    id="create-active"
                    checked={createForm.isActive ?? true}
                    onCheckedChange={(checked) => setCreateForm({ ...createForm, isActive: checked })}
                  />
                  <Label htmlFor="create-active">启用悬赏令</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="create-featured"
                    checked={createForm.isFeatured ?? false}
                    onCheckedChange={(checked) => setCreateForm({ ...createForm, isFeatured: checked })}
                  />
                  <Label htmlFor="create-featured">设为热门</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="create-one-per-user"
                    checked={createForm.eligibility?.onePerUser ?? false}
                    onCheckedChange={(checked) => 
                      setCreateForm({
                        ...createForm,
                        eligibility: { ...createForm.eligibility!, onePerUser: checked }
                      })
                    }
                  />
                  <Label htmlFor="create-one-per-user">每人限接一次</Label>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setCreateDialogOpen(false)
                resetCreateForm()
              }}
            >
              取消
            </Button>
            <Button onClick={handleCreateSubmit} disabled={createMutation.isPending}>
              {createMutation.isPending ? '创建中...' : '创建悬赏令'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>编辑悬赏令</DialogTitle>
            <DialogDescription>修改悬赏令的详细信息和奖励</DialogDescription>
          </DialogHeader>

          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2 space-y-2">
                <Label>悬赏令标题 *</Label>
                <Input
                  placeholder="请输入悬赏令标题"
                  value={createForm.title}
                  onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })}
                />
              </div>
              <div className="col-span-2 space-y-2">
                <Label>悬赏令描述</Label>
                <Textarea
                  placeholder="请输入悬赏令描述"
                  value={createForm.description || ''}
                  onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                  rows={3}
                />
              </div>
              <div className="space-y-2">
                <Label>难度</Label>
                <Select
                  value={createForm.difficulty}
                  onValueChange={(value: any) => setCreateForm({ ...createForm, difficulty: value })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="easy">简单</SelectItem>
                    <SelectItem value="medium">普通</SelectItem>
                    <SelectItem value="hard">困难</SelectItem>
                    <SelectItem value="expert">专家</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>分类</Label>
                <Select
                  value={createForm.category}
                  onValueChange={(value: any) => setCreateForm({ ...createForm, category: value })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="inventory">库存</SelectItem>
                    <SelectItem value="trade">交易</SelectItem>
                    <SelectItem value="deck">卡组</SelectItem>
                    <SelectItem value="social">社交</SelectItem>
                    <SelectItem value="achievement">成就</SelectItem>
                    <SelectItem value="other">其他</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="border-t pt-4">
              <h3 className="text-lg font-medium mb-4">任务目标</h3>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>目标动作</Label>
                  <Select
                    value={createForm.target?.action}
                    onValueChange={(value) => 
                      setCreateForm({
                        ...createForm,
                        target: { ...createForm.target!, action: value }
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ACTION_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>目标数量 *</Label>
                  <Input
                    type="number"
                    min="1"
                    value={createForm.target?.value || ''}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        target: { ...createForm.target!, value: parseInt(e.target.value) || 1 }
                      })
                    }
                  />
                </div>
              </div>
            </div>

            <div className="border-t pt-4">
              <h3 className="text-lg font-medium mb-4">奖励设置</h3>
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label>经验奖励</Label>
                  <Input
                    type="number"
                    min="0"
                    value={createForm.rewards?.exp || 0}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        rewards: { ...createForm.rewards!, exp: parseInt(e.target.value) || 0 }
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>积分奖励</Label>
                  <Input
                    type="number"
                    min="0"
                    value={createForm.rewards?.points || 0}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        rewards: { ...createForm.rewards!, points: parseInt(e.target.value) || 0 }
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>星币奖励</Label>
                  <Input
                    type="number"
                    min="0"
                    value={createForm.rewards?.coins || 0}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        rewards: { ...createForm.rewards!, coins: parseInt(e.target.value) || 0 }
                      })
                    }
                  />
                </div>
              </div>
            </div>

            <div className="border-t pt-4">
              <h3 className="text-lg font-medium mb-4">接取限制</h3>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>最低等级</Label>
                  <Input
                    type="number"
                    min="0"
                    value={createForm.eligibility?.minLevel || 0}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        eligibility: { ...createForm.eligibility!, minLevel: parseInt(e.target.value) || 0 }
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>最高等级</Label>
                  <Input
                    type="number"
                    min="0"
                    value={createForm.eligibility?.maxLevel || 999}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        eligibility: { ...createForm.eligibility!, maxLevel: parseInt(e.target.value) || 999 }
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>最大参与人数 (0为无限制)</Label>
                  <Input
                    type="number"
                    min="0"
                    value={createForm.eligibility?.maxParticipants || 0}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        eligibility: { ...createForm.eligibility!, maxParticipants: parseInt(e.target.value) || 0 }
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>排序</Label>
                  <Input
                    type="number"
                    min="0"
                    value={createForm.sortOrder || 0}
                    onChange={(e) => 
                      setCreateForm({
                        ...createForm,
                        sortOrder: parseInt(e.target.value) || 0
                      })
                    }
                  />
                </div>
              </div>
              <div className="flex items-center gap-6 mt-4">
                <div className="flex items-center gap-2">
                  <Switch
                    id="edit-active"
                    checked={createForm.isActive ?? true}
                    onCheckedChange={(checked) => setCreateForm({ ...createForm, isActive: checked })}
                  />
                  <Label htmlFor="edit-active">启用悬赏令</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="edit-featured"
                    checked={createForm.isFeatured ?? false}
                    onCheckedChange={(checked) => setCreateForm({ ...createForm, isFeatured: checked })}
                  />
                  <Label htmlFor="edit-featured">设为热门</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="edit-one-per-user"
                    checked={createForm.eligibility?.onePerUser ?? false}
                    onCheckedChange={(checked) => 
                      setCreateForm({
                        ...createForm,
                        eligibility: { ...createForm.eligibility!, onePerUser: checked }
                      })
                    }
                  />
                  <Label htmlFor="edit-one-per-user">每人限接一次</Label>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setEditDialogOpen(false)
                setEditingBounty(null)
              }}
            >
              取消
            </Button>
            <Button onClick={handleEditSubmit} disabled={updateMutation.isPending}>
              {updateMutation.isPending ? '保存中...' : '保存修改'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 删除确认弹窗 */}
      <Dialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <AlertCircle className="w-5 h-5" />
              删除悬赏令
            </DialogTitle>
            <DialogDescription>
              确定要删除「{deleteTarget?.title}」吗？该操作不可撤销，相关的用户参与记录也会一并清除。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleteMutation.isPending}>
              取消
            </Button>
            <Button
              className="bg-red-600 hover:bg-red-700 text-white"
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget._id)}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? '删除中...' : '确认删除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default BountyManagementPage
