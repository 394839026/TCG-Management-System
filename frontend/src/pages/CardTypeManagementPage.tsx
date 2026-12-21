import { useConfirm } from '@/components/common/ConfirmProvider'
import { useState, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Plus, Trash2, Edit2, Search, Upload, Download, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CardType, cardTypeService } from '@/services/api'

// 管理端展示数据库全部卡牌类型，覆盖所有游戏（含前台暂时隐藏的 IP）
const GAME_TYPES = [
  { id: 'rune', name: '符文战场' },
  { id: 'shadowverse-evolve', name: '影之诗进化对决' },
  { id: 'digimon', name: '数码宝贝' },
  { id: 'pokemon', name: '宝可梦' },
]

// 卡牌属性：符文战场属性 + 其他游戏的类型名（与后端 ALL_CARD_TYPE_PROPERTIES 对应）
const CARD_PROPERTIES = [
  '传奇', '英雄', '专属', '单位', '装备', '法术', '战场', '指示物', '符文',
  '随从', '护符', '随从·进化', '随从·代币', '法术·代币', '主战者', '其他',
  '护符·代币', '随从·上级', '进化点', '法术·上级', '护符·进化',
  '数码蛋', '成长期', '完全体', '基础宝可梦', '训练家卡',
].map(name => ({ id: name, name }))

// 按所属游戏给出可选属性，添加/编辑时与游戏联动
const getPropertiesForGame = (gameType: string) => {
  const all = CARD_PROPERTIES.map(p => p.id)
  switch (gameType) {
    case 'rune':
      return ['传奇', '英雄', '专属', '单位', '装备', '法术', '战场', '指示物', '符文']
    case 'shadowverse-evolve':
      return ['随从', '法术', '护符', '随从·进化', '随从·代币', '法术·代币', '主战者', '其他', '护符·代币', '随从·上级', '进化点', '法术·上级', '护符·进化']
    case 'digimon':
      return ['数码蛋', '成长期', '完全体']
    case 'pokemon':
      return ['基础宝可梦', '训练家卡']
    default:
      return all
  }
}

export function CardTypeManagementPage() {
  const confirm = useConfirm()
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [searchTerm, setSearchTerm] = useState('')
  const [gameTypeFilter, setGameTypeFilter] = useState('')
  const [cardPropertyFilter, setCardPropertyFilter] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editingType, setEditingType] = useState<CardType | null>(null)
  const [formData, setFormData] = useState({
    name: '',
    gameType: '',
    cardProperty: '无',
    description: '',
  })
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<{
    created: number
    updated: number
    unchanged: number
    failed: number
    errors: { row: number; error: string }[]
  } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const isSuperAdmin = user?.role === 'superadmin'

  const { data: typesData, isLoading } = useQuery({
    queryKey: ['cardTypes', searchTerm, gameTypeFilter, cardPropertyFilter],
    queryFn: () => cardTypeService.getAll({ search: searchTerm, gameType: gameTypeFilter, cardProperty: cardPropertyFilter }),
  })

  const createMutation = useMutation({
    mutationFn: cardTypeService.create,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cardTypes'] })
      toast.success('卡牌类型创建成功')
      setFormOpen(false)
      setFormData({ name: '', gameType: '', cardProperty: '无', description: '' })
    },
    onError: () => {
      toast.error('创建失败')
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => cardTypeService.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cardTypes'] })
      toast.success('卡牌类型更新成功')
      setFormOpen(false)
      setEditingType(null)
    },
    onError: () => {
      toast.error('更新失败')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: cardTypeService.delete,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cardTypes'] })
      toast.success('卡牌类型已删除')
    },
    onError: () => {
      toast.error('删除失败')
    },
  })

  const importMutation = useMutation({
    mutationFn: cardTypeService.importExcel,
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['cardTypes'] })
      setImportResult(result.data)
      toast.success(result.message)
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '导入失败')
    },
  })

  const syncMutation = useMutation({
    mutationFn: cardTypeService.syncSystemTypes,
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['cardTypes'] })
      toast.success(result.message)
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '同步失败')
    },
  })

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const handleDownloadTemplate = async () => {
    try {
      const blob = await cardTypeService.downloadTemplate()
      triggerDownload(blob, 'card_type_template.xlsx')
    } catch {
      toast.error('下载模板失败')
    }
  }

  const handleExport = async () => {
    try {
      const blob = await cardTypeService.exportExcel(gameTypeFilter || undefined)
      triggerDownload(blob, `card_types_${gameTypeFilter || 'all'}.xlsx`)
    } catch {
      toast.error('导出失败')
    }
  }

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImporting(true)
    importMutation.mutate(file, {
      onSettled: () => {
        setImporting(false)
        e.target.value = ''
      }
    })
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    // 各游戏类型均可带对应卡牌属性；未选择时传 undefined 由后端存 null
    const cardProperty = formData.cardProperty && formData.cardProperty !== '无'
      ? formData.cardProperty
      : undefined
    const submitData: { name: string; gameType: string; description: string; cardProperty?: string } = {
      name: formData.name,
      gameType: formData.gameType,
      description: formData.description,
    }
    if (cardProperty !== undefined) submitData.cardProperty = cardProperty
    if (editingType) {
      updateMutation.mutate({ id: editingType._id, data: submitData })
    } else {
      createMutation.mutate(submitData)
    }
  }

  const handleEdit = (type: CardType) => {
    setEditingType(type)
    setFormData({
      name: type.name,
      gameType: type.gameType,
      cardProperty: type.cardProperty || '无',
      description: type.description || '',
    })
    setFormOpen(true)
  }

  const handleDelete = async (id: string) => {
    if (await confirm('确定要删除此卡牌类型吗？')) {
      deleteMutation.mutate(id)
    }
  }

  const types: CardType[] = typesData?.data || []

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">卡牌类型管理</h1>
          <p className="text-muted-foreground mt-1">管理数据库中的所有卡牌类型</p>
        </div>
        <div className="flex gap-3 flex-wrap">
          <Button variant="outline" onClick={handleExport}>
            <Download className="w-4 h-4 mr-2" />
            导出 Excel
          </Button>
          {isSuperAdmin && (
            <>
              <Button variant="outline" onClick={handleDownloadTemplate}>
                <Download className="w-4 h-4 mr-2" />
                下载模板
              </Button>
              <Button variant="outline" disabled={importing} onClick={() => fileInputRef.current?.click()}>
                <Upload className="w-4 h-4 mr-2" />
                {importing ? '导入中…' : '导入 Excel'}
              </Button>
              <Button variant="outline" disabled={syncMutation.isPending} onClick={() => syncMutation.mutate()}>
                <RefreshCw className={`w-4 h-4 mr-2 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
                {syncMutation.isPending ? '同步中…' : '同步现有类型'}
              </Button>
              <Button variant="premium" onClick={() => { setEditingType(null); setFormData({ name: '', gameType: '', cardProperty: '无', description: '' }); setFormOpen(true) }}>
                <Plus className="w-4 h-4 mr-2" />
                添加卡牌类型
              </Button>
            </>
          )}
        </div>
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="flex flex-wrap gap-4 items-end">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="搜索卡牌类型..."
                className="pl-10"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <div className="min-w-[150px]">
              <Label htmlFor="gameTypeFilter">所属游戏</Label>
              <select
                id="gameTypeFilter"
                value={gameTypeFilter}
                onChange={(e) => setGameTypeFilter(e.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="">全部</option>
                {GAME_TYPES.map((game) => (
                  <option key={game.id} value={game.id}>{game.name}</option>
                ))}
              </select>
            </div>
            <div className="min-w-[150px]">
              <Label htmlFor="cardPropertyFilter">卡牌属性</Label>
              <select
                id="cardPropertyFilter"
                value={cardPropertyFilter}
                onChange={(e) => setCardPropertyFilter(e.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="">全部</option>
                {CARD_PROPERTIES.map((property) => (
                  <option key={property.id} value={property.id}>{property.name}</option>
                ))}
              </select>
            </div>
            <Button
              variant="outline"
              onClick={() => {
                setSearchTerm('')
                setGameTypeFilter('')
                setCardPropertyFilter('')
              }}
            >
              重置
            </Button>
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
        </div>
      ) : types.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-muted-foreground">暂无卡牌类型</p>
            {isSuperAdmin && (
              <Button variant="outline" className="mt-4" onClick={() => { setEditingType(null); setFormData({ name: '', gameType: '', cardProperty: '', description: '' }); setFormOpen(true) }}>
                <Plus className="w-4 h-4 mr-2" />
                添加第一个卡牌类型
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <table className="w-full">
              <thead className="bg-muted/50">
                <tr>
                  <th className="text-left p-4 font-medium">类型名称</th>
                  <th className="text-left p-4 font-medium">所属游戏</th>
                  <th className="text-left p-4 font-medium">卡牌属性</th>
                  <th className="text-left p-4 font-medium">描述</th>
                  <th className="text-left p-4 font-medium">创建时间</th>
                  {isSuperAdmin && <th className="text-right p-4 font-medium">操作</th>}
                </tr>
              </thead>
              <tbody>
                {types.map((type) => (
                  <tr key={type._id} className="border-t hover:bg-muted/30 transition-colors">
                    <td className="p-4 font-medium">{type.name}</td>
                    <td className="p-4">
                      <Badge variant="outline">
                        {GAME_TYPES.find((g) => g.id === type.gameType)?.name || type.gameType}
                      </Badge>
                    </td>
                    <td className="p-4">
                      {type.cardProperty ? (
                        <Badge>{type.cardProperty}</Badge>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </td>
                    <td className="p-4 text-muted-foreground">{type.description || '-'}</td>
                    <td className="p-4 text-muted-foreground text-sm">
                      {new Date(type.createdAt).toLocaleDateString()}
                    </td>
                    {isSuperAdmin && (
                      <td className="p-4 text-right">
                        <Button variant="ghost" size="sm" onClick={() => handleEdit(type)}>
                          <Edit2 className="w-4 h-4" />
                        </Button>
                        <Button variant="ghost" size="sm" className="text-red-500" onClick={() => handleDelete(type._id)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>{editingType ? '编辑卡牌类型' : '添加卡牌类型'}</DialogTitle>
              <DialogDescription>
                {editingType ? '修改卡牌类型信息' : '添加新的卡牌类型'}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="name">类型名称</Label>
                <Input
                  id="name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="输入类型名称"
                  required
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="gameType">所属游戏</Label>
                <div className="flex flex-wrap gap-2">
                  {GAME_TYPES.map((game) => (
                    <Button
                      key={game.id}
                      type="button"
                      variant={formData.gameType === game.id ? 'default' : 'outline'}
                      onClick={() => setFormData({ ...formData, gameType: game.id, cardProperty: '无' })}
                    >
                      {game.name}
                    </Button>
                  ))}
                </div>
              </div>
              {formData.gameType ? (
                <div className="grid gap-2">
                  <Label htmlFor="cardProperty">卡牌属性</Label>
                  <select
                    id="cardProperty"
                    value={formData.cardProperty}
                    onChange={(e) => setFormData({ ...formData, cardProperty: e.target.value })}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background"
                  >
                    <option value="无">无</option>
                    {getPropertiesForGame(formData.gameType).map((name) => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-md text-sm text-blue-700">
                  请先选择所属游戏类型，选择后会自动列出该游戏的卡牌属性
                </div>
              )}
              <div className="grid gap-2">
                <Label htmlFor="description">描述</Label>
                <textarea
                  id="description"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="输入描述（可选）"
                  className="w-full p-3 border rounded-md"
                  rows={3}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setFormOpen(false)}>取消</Button>
              <Button type="submit">保存</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls"
        className="hidden"
        onChange={handleImportFile}
      />

      <Dialog open={importResult !== null} onOpenChange={(v) => { if (!v) setImportResult(null) }}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>卡牌类型导入结果</DialogTitle>
            <DialogDescription>导入已完成，详细结果如下</DialogDescription>
          </DialogHeader>
          {importResult && (
            <div className="space-y-3 py-2">
              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="rounded-md bg-muted p-2">
                  <div className="text-xl font-semibold text-emerald-600">{importResult.created}</div>
                  <div className="text-xs text-muted-foreground">新增</div>
                </div>
                <div className="rounded-md bg-muted p-2">
                  <div className="text-xl font-semibold text-blue-600">{importResult.updated}</div>
                  <div className="text-xs text-muted-foreground">更新</div>
                </div>
                <div className="rounded-md bg-muted p-2">
                  <div className="text-xl font-semibold">{importResult.unchanged}</div>
                  <div className="text-xs text-muted-foreground">无变化</div>
                </div>
                <div className="rounded-md bg-muted p-2">
                  <div className="text-xl font-semibold text-red-600">{importResult.failed}</div>
                  <div className="text-xs text-muted-foreground">失败</div>
                </div>
              </div>
              {importResult.errors.length > 0 && (
                <div className="max-h-48 overflow-y-auto text-xs space-y-1">
                  {importResult.errors.map((err) => (
                    <div key={err.row} className="text-red-600">第 {err.row} 行：{err.error}</div>
                  ))}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setImportResult(null)}>知道了</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
