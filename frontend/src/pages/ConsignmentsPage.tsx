import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { proxiedImageUrl } from '@/lib/image'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  PackagePlus, Search, ClipboardList, ArrowRightLeft, Eye, Ban, Plus, Trash2, Package, Layers, Clock, Phone, RefreshCw, PackageCheck, Link2, Truck
} from 'lucide-react'
import { toast } from 'sonner'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { PickupQrCode } from '@/components/common/PickupQrCode'
import { TransportAttachDialog } from '@/components/transport/TransportAttachDialog'
import { inventoryService, type InventoryItem } from '@/services/inventory'
import {
  consignmentService,
  deckService,
  type Deck,
  type Consignment,
  type ConsignmentItem,
  type ConsignmentTransfer,
} from '@/services/api'

const STATUS_LABELS: Record<string, string> = {
  pending: '待转交',
  partial: '部分转交',
  completed: '已转交',
  cancelled: '已取消',
  expired: '已过期',
}

const STATUS_VARIANTS: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  pending: 'default',
  partial: 'secondary',
  completed: 'outline',
  cancelled: 'destructive',
  expired: 'destructive',
}

// 倒计时：返回剩余天数、小时数与是否已过期（基于后端 expiresAt）
function countdown(expiresAt?: string | null): { expired: boolean; days: number; hours: number; text: string } {
  if (!expiresAt) return { expired: false, days: 0, hours: 0, text: '-' }
  const diff = new Date(expiresAt).getTime() - Date.now()
  if (diff <= 0) return { expired: true, days: 0, hours: 0, text: '已过期' }
  const days = Math.floor(diff / 86400000)
  const hours = Math.floor((diff % 86400000) / 3600000)
  return { expired: false, days, hours, text: `剩余 ${days} 天 ${hours} 小时` }
}

const isOpenStatus = (status?: string) => status === 'pending' || status === 'partial'

type DraftItem = {
  key: string
  source: 'manual' | 'inventory' | 'deck'
  inventoryItemId?: string
  deckId?: string
  name: string
  itemNo?: string
  rarity?: string
  gameType?: string[]
  images?: string[]
  quantity: number
  available?: number
}

const sourceLabel = (source?: string) =>
  source === 'inventory' ? '卡册' : source === 'deck' ? '卡组' : '手动'

const gameLabel = (gameType?: string[]) => {
  if (!gameType || gameType.length === 0) return '-'
  const map: Record<string, string> = {
    rune: '符文战场', 'shadowverse-evolve': '影之诗', digimon: '数码宝贝', pokemon: '宝可梦'
  }
  return gameType.map(g => map[g] || g).join('、')
}

function ItemImages({ images }: { images?: string[] }) {
  if (!images || images.length === 0) return null
  const src = images[0]
  if (!src) return null
  return <img src={src} alt="" className="w-10 h-10 object-cover rounded border" />
}

// 每分钟刷新一次倒计时；已转交/已取消/已过期的清单不再显示倒计时
function CountdownCell({ entity }: { entity: Consignment }) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!isOpenStatus(entity.status)) return
    const id = setInterval(() => setTick(t => t + 1), 60000)
    return () => clearInterval(id)
  }, [entity.status])
  if (!isOpenStatus(entity.status)) return <span className="text-muted-foreground">-</span>
  const c = countdown(entity.expiresAt)
  if (c.expired) {
    return (
      <span className="inline-flex items-center gap-1 text-destructive font-medium">
        <Clock className="w-3.5 h-3.5" />已过期，待处理
      </span>
    )
  }
  const urgent = c.days <= 3
  return (
    <span className={`inline-flex items-center gap-1 ${urgent ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
      <Clock className="w-3.5 h-3.5" />{c.text}
    </span>
  )
}

// 系统内用户选择器：搜索 + 点选，头像/用户名展示。value 为选中的用户ID。
function RecipientSelect({
  value, valueName, onChange, allowManual = false, manualName = '', onManualNameChange,
}: {
  value: string
  valueName?: string
  onChange: (id: string, name: string) => void
  allowManual?: boolean
  manualName?: string
  onManualNameChange?: (name: string) => void
}) {
  const [query, setQuery] = useState('')
  const { data } = useQuery({
    queryKey: ['consignmentRecipients', query],
    queryFn: () => consignmentService.getRecipients(query || undefined),
  })
  const users = data?.data || []
  const selected = users.find((u) => u._id === value)

  return (
    <div className="space-y-2">
      <Input
        placeholder="搜索系统内用户（用户名）"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {value && (
        <div className="flex items-center gap-2 p-2 rounded-md bg-primary/10 border border-primary/30 text-sm">
          {selected?.avatar
            ? <img src={selected.avatar} alt="" className="w-7 h-7 rounded-full object-cover" />
            : <div className="w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center text-xs">{(selected?.username || valueName || '?').slice(0, 1)}</div>}
          <span className="flex-1 font-medium">{selected?.username || valueName || '已选择用户'}</span>
          <Button variant="ghost" size="sm" onClick={() => onChange('', '')}>清除</Button>
        </div>
      )}
      <div className="max-h-48 overflow-y-auto space-y-1 border rounded-md p-1">
        {users.length === 0 && <p className="text-sm text-muted-foreground text-center py-3">未找到用户</p>}
        {users.map((u) => (
          <button
            key={u._id}
            type="button"
            className={`w-full flex items-center gap-3 p-2 rounded-md text-left hover:bg-muted/50 ${value === u._id ? 'bg-muted' : ''}`}
            onClick={() => onChange(u._id, u.username)}
          >
            {u.avatar
              ? <img src={u.avatar} alt="" className="w-8 h-8 rounded-full object-cover" />
              : <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center text-sm">{u.username.slice(0, 1)}</div>}
            <span className="flex-1 text-sm truncate">{u.username}</span>
            {value === u._id && <Badge variant="outline">已选</Badge>}
          </button>
        ))}
      </div>
      {allowManual && (
        <Input
          placeholder="或手动填写接收人名称（非系统用户）"
          value={manualName}
          onChange={(e) => onManualNameChange?.(e.target.value)}
        />
      )}
    </div>
  )
}

export function ConsignmentsPage() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin'

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [viewing, setViewing] = useState<Consignment | null>(null)
  const [creating, setCreating] = useState(false)
  const [transferring, setTransferring] = useState<Consignment | null>(null)
  const [attaching, setAttaching] = useState<Consignment | null>(null)
  const [justCreated, setJustCreated] = useState<Consignment | null>(null)

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['consignments'] })
  }

  const runExpireMutation = useMutation({
    mutationFn: () => consignmentService.runExpire(),
    onSuccess: (result) => {
      toast.success(`过期处理完成：${result.data.expired} 条已过期`)
      invalidate()
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || '过期处理失败'),
  })

  const { data: listData, isLoading } = useQuery({
    queryKey: ['consignments', search, statusFilter],
    queryFn: () => consignmentService.list({
      q: search || undefined,
      status: statusFilter || undefined,
      limit: 100,
    }),
  })

  const consignments: Consignment[] = listData?.data || []

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold">玩家寄存转交</h1>
          <p className="text-muted-foreground mt-1">
            创建寄存清单并获取编号，管理员按编号转交，全过程可查询
          </p>
        </div>
        <div className="flex gap-2">
          {isAdmin && (
            <Button variant="outline" onClick={() => runExpireMutation.mutate()} disabled={runExpireMutation.isPending}>
              <RefreshCw className={`w-4 h-4 mr-2 ${runExpireMutation.isPending ? 'animate-spin' : ''}`} />
              处理过期清单
            </Button>
          )}
          <Button variant="premium" onClick={() => setCreating(true)}>
            <PackagePlus className="w-4 h-4 mr-2" />
            新建寄存清单
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="flex flex-wrap gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                className="pl-10"
                placeholder="搜索编号 / 寄存人 / 物品名称"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="w-40">
              <select
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">全部状态</option>
                {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            {isAdmin && (
              <NumberLookup onFound={(c) => setViewing(c)} />
            )}
            <Button variant="outline" onClick={() => navigate('/pickup')}>
              <PackageCheck className="w-4 h-4 mr-2" />凭码领取
            </Button>
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
        </div>
      ) : consignments.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <ClipboardList className="w-10 h-10 mx-auto text-muted-foreground mb-3" />
            <p className="text-muted-foreground">
              {search || statusFilter ? '没有匹配的寄存清单' : '暂无寄存清单'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="text-left p-4 font-medium">清单编号</th>
                    <th className="text-left p-4 font-medium">寄存码</th>
                    <th className="text-left p-4 font-medium">寄存人</th>
                    <th className="text-left p-4 font-medium">物品</th>
                    <th className="text-left p-4 font-medium">状态</th>
                    <th className="text-left p-4 font-medium">转交期限</th>
                    <th className="text-left p-4 font-medium">创建时间</th>
                    <th className="text-right p-4 font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {consignments.map((c) => (
                    <tr key={c._id} className="border-t hover:bg-muted/30 transition-colors">
                      <td className="p-4 font-mono text-sm font-medium">{c.consignmentNumber}</td>
                      <td className="p-4">
                        {c.pickupCode ? (
                          <button
                            className="font-mono font-bold tracking-wider text-primary hover:underline"
                            title="点击查看二维码"
                            onClick={() => setViewing(c)}
                          >{c.pickupCode}</button>
                        ) : <span className="text-muted-foreground">-</span>}
                      </td>
                      <td className="p-4">{c.depositorName || '-'}</td>
                      <td className="p-4 text-sm text-muted-foreground">
                        {c.items.length} 种 / {c.items.reduce((s, i) => s + i.quantity, 0)} 件
                      </td>
                      <td className="p-4">
                        <Badge variant={STATUS_VARIANTS[c.status] || 'default'}>
                          {STATUS_LABELS[c.status] || c.status}
                        </Badge>
                      </td>
                      <td className="p-4 text-sm">
                        <CountdownCell entity={c} />
                      </td>
                      <td className="p-4 text-sm text-muted-foreground">
                        {new Date(c.createdAt).toLocaleString()}
                      </td>
                      <td className="p-4 text-right whitespace-nowrap">
                        <Button variant="ghost" size="sm" onClick={() => setViewing(c)}>
                          <Eye className="w-4 h-4 mr-1" />详情
                        </Button>
                        {isAdmin && isOpenStatus(c.status) && !countdown(c.expiresAt).expired && (
                          <Button variant="ghost" size="sm" onClick={() => setTransferring(c)}>
                            <ArrowRightLeft className="w-4 h-4 mr-1" />转交
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {creating && (
        <CreateConsignmentDialog
          onClose={() => setCreating(false)}
          onCreated={(c) => { setCreating(false); invalidate(); setJustCreated(c) }}
        />
      )}
      {viewing && (
        <ConsignmentDetailDialog
          consignment={viewing}
          isAdmin={!!isAdmin}
          onClose={() => setViewing(null)}
          onChanged={() => { invalidate(); setViewing(null) }}
          onTransfer={(c) => { setViewing(null); setTransferring(c) }}
          onAttach={(c) => { setViewing(null); setAttaching(c) }}
        />
      )}
      <TransportAttachDialog
        open={Boolean(attaching)}
        onOpenChange={v => { if (!v) setAttaching(null) }}
        initialConsignmentId={attaching?._id}
        onAttached={invalidate}
      />
      {transferring && (
        <TransferDialog
          consignment={transferring}
          onClose={() => setTransferring(null)}
          onDone={() => { setTransferring(null); invalidate() }}
        />
      )}
      {justCreated && justCreated.pickupCode && (
        <Dialog open onOpenChange={(v) => { if (!v) setJustCreated(null) }}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>寄存清单已创建</DialogTitle>
              <DialogDescription>请将二维码或寄存码转交给收件方，凭码领取</DialogDescription>
            </DialogHeader>
            <PickupQrCode code={justCreated.pickupCode} />
            <DialogFooter>
              <Button variant="outline" onClick={() => setJustCreated(null)}>稍后处理</Button>
              <Button onClick={() => { setJustCreated(null); navigate(`/pickup/${justCreated.pickupCode}`) }}>
                前往领取页
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

function NumberLookup({ onFound }: { onFound: (c: Consignment) => void }) {
  const [number, setNumber] = useState('')
  const lookup = async () => {
    if (!number.trim()) { toast.error('请输入清单编号'); return }
    try {
      const result = await consignmentService.getByNumber(number.trim())
      onFound(result.data)
    } catch (err: any) {
      toast.error(err?.response?.data?.message || '未找到该编号的清单')
    }
  }
  return (
    <div className="flex gap-2">
      <Input
        className="w-56"
        placeholder="输入清单编号精确查询"
        value={number}
        onChange={(e) => setNumber(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') lookup() }}
      />
      <Button variant="outline" onClick={lookup}>编号查询</Button>
    </div>
  )
}

function CreateConsignmentDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (c: Consignment) => void }) {
  const [drafts, setDrafts] = useState<DraftItem[]>([])
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [mode, setMode] = useState<'manual' | 'inventory' | 'deck'>('manual')
  const [recipient, setRecipient] = useState('')
  const [recipientName, setRecipientName] = useState('')
  const [deadlineDays, setDeadlineDays] = useState(30)
  const [contact, setContact] = useState('')
  const [inventorySearch, setInventorySearch] = useState('')
  const [showPicker, setShowPicker] = useState(false)
  const [showDeckPicker, setShowDeckPicker] = useState(false)

  const { data: inventoryData } = useQuery({
    queryKey: ['consignmentInventory', inventorySearch],
    queryFn: () => inventoryService.getAll({ search: inventorySearch || undefined, limit: 50, showZeroQuantity: false }),
    enabled: showPicker,
  })
  const inventoryItems: InventoryItem[] = inventoryData?.data || inventoryData?.items || []

  const { data: decksData } = useQuery({
    queryKey: ['consignmentDecks'],
    queryFn: () => deckService.getAll({ limit: 100 }),
    enabled: showDeckPicker,
  })
  const decks: Deck[] = decksData?.data || []

  const createMutation = useMutation({
    mutationFn: consignmentService.create,
    onSuccess: (result) => {
      toast.success(`寄存清单已创建：${result.data.consignmentNumber}`)
      onCreated(result.data)
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || err?.response?.data?.errors?.[0]?.msg || '创建失败'),
  })

  const addManual = () => {
    setDrafts(prev => [...prev, {
      key: String(Date.now()), source: 'manual', name: '', quantity: 1
    }])
  }

  const addInventoryItem = (item: InventoryItem) => {
    const id = String(item._id || item.id)
    if (drafts.some(d => d.inventoryItemId === id)) { toast.error('该物品已在清单中'); return }
    setDrafts(prev => [...prev, {
      key: String(Date.now()) + Math.random(),
      source: 'inventory',
      inventoryItemId: id,
      name: item.itemName,
      itemNo: item.itemNo,
      rarity: item.originalRarity || item.rarity,
      gameType: Array.isArray(item.gameType) ? item.gameType : item.gameType ? [item.gameType] : [],
      images: item.images,
      quantity: 1,
      available: item.userQuantity ?? item.quantity ?? 0,
    }])
    setShowPicker(false)
  }

  const addDeck = (deck: Deck) => {
    if (drafts.some(d => d.source === 'deck' && d.deckId === deck._id)) { toast.error('该卡组已在清单中'); return }
    setDrafts(prev => [...prev, {
      key: String(Date.now()) + Math.random(),
      source: 'deck',
      deckId: deck._id,
      name: deck.name,
      gameType: deck.game ? [deck.game] : [],
      quantity: 1,
    }])
    setShowDeckPicker(false)
  }

  const submit = () => {
    if (drafts.length === 0) { toast.error('请至少添加一件寄存物品'); return }
    const invalid = drafts.find(d => d.quantity < 1 || (d.source === 'manual' && !d.name.trim()))
    if (invalid) { toast.error('请填写物品名称与正确数量'); return }
    if (!Number.isInteger(deadlineDays) || deadlineDays < 1 || deadlineDays > 365) {
      toast.error('转交期限须为 1-365 天'); return
    }
    createMutation.mutate({
      items: drafts.map(d => {
        if (d.source === 'inventory') return { source: d.source, quantity: d.quantity, inventoryItemId: d.inventoryItemId }
        if (d.source === 'deck') return { source: d.source, quantity: 1, deckId: d.deckId }
        return { source: d.source, quantity: d.quantity, name: d.name.trim(), itemNo: d.itemNo, rarity: d.rarity, gameType: d.gameType }
      }),
      note: note.trim(),
      recipient: recipient || undefined,
      deadlineDays,
      contact: contact.trim() || undefined,
    })
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>新建寄存清单</DialogTitle>
          <DialogDescription>添加要寄存的物品，创建后会生成唯一清单编号</DialogDescription>
        </DialogHeader>

        <Tabs value={mode} onValueChange={(v) => setMode(v as 'manual' | 'inventory' | 'deck')}>
          <TabsList>
            <TabsTrigger value="manual">手动填写</TabsTrigger>
            <TabsTrigger value="inventory">从卡册选卡</TabsTrigger>
            <TabsTrigger value="deck">从卡组寄存</TabsTrigger>
          </TabsList>
          <TabsContent value="manual" className="pt-3">
            <Button variant="outline" onClick={addManual}><Plus className="w-4 h-4 mr-1" />添加物品</Button>
          </TabsContent>
          <TabsContent value="inventory" className="pt-3 space-y-3">
            <Button variant="outline" onClick={() => setShowPicker(true)}><Package className="w-4 h-4 mr-1" />选择卡册物品</Button>
            <p className="text-xs text-muted-foreground">卡册来源的物品会在创建时从您的卡册扣减，取消寄存时退回。</p>
          </TabsContent>
          <TabsContent value="deck" className="pt-3 space-y-3">
            <Button variant="outline" onClick={() => setShowDeckPicker(true)}><Layers className="w-4 h-4 mr-1" />选择我的卡组</Button>
            <p className="text-xs text-muted-foreground">卡组寄存的是构筑方案快照；转交后接收人会在「我的卡组」获得一份相同卡组，不涉及实体卡库存。</p>
          </TabsContent>
        </Tabs>

        <div className="space-y-2 mt-4">
          {drafts.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">尚未添加物品</p>}
          {drafts.map((d) => (
            <div key={d.key} className="flex items-center gap-2 p-2 border rounded-md">
              {d.images && d.images[0] && <img src={proxiedImageUrl(d.images[0], 'micro')} alt="" className="w-10 h-10 object-cover rounded" />}
              <div className="flex-1 min-w-0">
                {d.source === 'manual' ? (
                  <Input
                    className="h-8"
                    placeholder="物品名称"
                    value={d.name}
                    onChange={(e) => setDrafts(prev => prev.map(x => x.key === d.key ? { ...x, name: e.target.value } : x))}
                  />
                ) : (
                  <div className="text-sm font-medium truncate">{d.name}
                    <Badge variant="outline" className="ml-2 text-xs">{sourceLabel(d.source)}</Badge>
                    {d.source === 'inventory' && <span className="text-xs text-muted-foreground ml-2">可用 {d.available}</span>}
                    {d.source === 'deck' && <span className="text-xs text-muted-foreground ml-2">1 份方案</span>}
                  </div>
                )}
              </div>
              <Input
                type="number"
                min={1}
                max={d.source === 'inventory' ? d.available : d.source === 'deck' ? 1 : undefined}
                disabled={d.source === 'deck'}
                className="w-20"
                value={d.quantity}
                onChange={(e) => setDrafts(prev => prev.map(x => x.key === d.key ? { ...x, quantity: Number(e.target.value) } : x))}
              />
              <Button variant="ghost" size="sm" onClick={() => setDrafts(prev => prev.filter(x => x.key !== d.key))}>
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
          ))}
        </div>

        <div className="grid gap-2">
          <Label htmlFor="deadlineDays">转交期限（天）</Label>
          <p className="text-xs text-muted-foreground">默认 30 天，从创建时开始倒计时；到期仍未转交完成的清单将自动过期并把未转交的卡册物品退回。</p>
          <Input
            id="deadlineDays"
            type="number"
            min={1}
            max={365}
            className="w-32"
            value={deadlineDays}
            onChange={(e) => setDeadlineDays(Number(e.target.value))}
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="consignmentContact">联系方式（可选）</Label>
          <Input
            id="consignmentContact"
            placeholder="例如：微信号 / 手机号，便于接收人或管理员联系"
            value={contact}
            onChange={(e) => setContact(e.target.value)}
          />
        </div>

        <div className="grid gap-2">
          <Label>指定接收人（可选）</Label>
          <p className="text-xs text-muted-foreground">选择系统内用户作为接收人；管理员转交时会自动带出，也可更改。不选择则由管理员转交时指定。</p>
          <RecipientSelect
            value={recipient}
            valueName={recipientName}
            onChange={(id, name) => { setRecipient(id); setRecipientName(name) }}
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="consignmentNote">备注（可选）</Label>
          <Textarea id="consignmentNote" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如：请转交给某位玩家" />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button onClick={submit} disabled={createMutation.isPending}>
            {createMutation.isPending ? '创建中…' : '创建清单'}
          </Button>
        </DialogFooter>
      </DialogContent>

      <Dialog open={showPicker} onOpenChange={setShowPicker}>
        <DialogContent className="max-w-2xl max-h-[75vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>选择卡册物品</DialogTitle>
            <DialogDescription>仅显示您拥有且数量大于 0 的物品</DialogDescription>
          </DialogHeader>
          <Input placeholder="搜索卡册物品" value={inventorySearch} onChange={(e) => setInventorySearch(e.target.value)} />
          <div className="space-y-1 mt-2">
            {inventoryItems.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">没有找到物品</p>}
            {inventoryItems.map((item) => {
              const id = String(item._id || item.id)
              const owned = item.userQuantity ?? item.quantity ?? 0
              return (
                <button
                  key={id}
                  className="w-full flex items-center gap-3 p-2 border rounded-md text-left hover:bg-muted/50"
                  onClick={() => addInventoryItem(item)}
                  disabled={owned <= 0}
                >
                  <ItemImages images={item.images} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{item.itemName}</div>
                    <div className="text-xs text-muted-foreground">{gameLabel(Array.isArray(item.gameType) ? item.gameType : item.gameType ? [item.gameType] : [])} · {item.itemNo || '-'}</div>
                  </div>
                  <Badge variant="outline">×{owned}</Badge>
                </button>
              )
            })}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showDeckPicker} onOpenChange={setShowDeckPicker}>
        <DialogContent className="max-w-2xl max-h-[75vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>选择我的卡组</DialogTitle>
            <DialogDescription>寄存时保存卡组构筑快照，转交后接收人获得一份相同卡组</DialogDescription>
          </DialogHeader>
          <div className="space-y-1 mt-2">
            {decks.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">你还没有卡组，请先到「我的卡组」创建</p>}
            {decks.map((deck) => (
              <button
                key={deck._id}
                className="w-full flex items-center gap-3 p-2 border rounded-md text-left hover:bg-muted/50"
                onClick={() => addDeck(deck)}
              >
                <div className="w-10 h-10 rounded bg-primary/10 flex items-center justify-center">
                  <Layers className="w-5 h-5 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{deck.name}</div>
                  <div className="text-xs text-muted-foreground">{gameLabel(deck.game ? [deck.game] : [])} · {deck.type === 'building' ? '构筑' : '卡组'}</div>
                </div>
                <Badge variant="outline">寄存</Badge>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </Dialog>
  )
}

function ConsignmentDetailDialog({
  consignment, isAdmin, onClose, onChanged, onTransfer, onAttach
}: {
  consignment: Consignment
  isAdmin: boolean
  onClose: () => void
  onChanged: () => void
  onTransfer: (c: Consignment) => void
  onAttach: (c: Consignment) => void
}) {
  const cancelMutation = useMutation({
    mutationFn: () => consignmentService.cancel(consignment._id),
    onSuccess: () => { toast.success('清单已取消'); onChanged() },
    onError: (err: any) => toast.error(err?.response?.data?.message || '取消失败'),
  })

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 flex-wrap">
            清单 {consignment.consignmentNumber}
            <Badge variant={STATUS_VARIANTS[consignment.status] || 'default'}>{STATUS_LABELS[consignment.status]}</Badge>
          </DialogTitle>
          <DialogDescription>
            寄存人：{consignment.depositorName || '-'} · 创建于 {new Date(consignment.createdAt).toLocaleString()}
          </DialogDescription>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground pt-1">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              期限 {consignment.deadlineDays ?? 30} 天 · {consignment.expiresAt ? `到期 ${new Date(consignment.expiresAt).toLocaleString()}` : '-'}
            </span>
            {isOpenStatus(consignment.status) && (
              <span className={countdown(consignment.expiresAt).expired ? 'text-destructive font-medium' : ''}>
                {countdown(consignment.expiresAt).text}
              </span>
            )}
            {consignment.contact && (
              <span className="inline-flex items-center gap-1"><Phone className="w-3.5 h-3.5" />联系方式：{consignment.contact}</span>
            )}
            {consignment.preferredRecipientName && <span>指定接收人：{consignment.preferredRecipientName}</span>}
          </div>
        </DialogHeader>

        {consignment.note && (
          <div className="p-3 rounded-md bg-muted text-sm">备注：{consignment.note}</div>
        )}

        {consignment.pickupCode && (
          <div className="p-4 rounded-md border bg-card flex flex-col items-center">
            <h3 className="font-medium text-sm mb-3">领取凭证（转交收件方）</h3>
            <PickupQrCode code={consignment.pickupCode} compact />
          </div>
        )}

        <div className="space-y-2">
          <h3 className="font-medium">物品明细</h3>
          {consignment.items.map((item, idx) => (
            <div key={item._id || idx} className="flex items-center gap-3 p-2 border rounded-md">
              <ItemImages images={item.images} />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium truncate">{item.name}</div>
                <div className="text-xs text-muted-foreground">
                  {gameLabel(item.gameType)} · {sourceLabel(item.source)}{item.source === 'deck' ? '方案' : item.source === 'inventory' ? '来源' : '填写'}
                  {item.itemNo ? ` · ${item.itemNo}` : ''}
                  {item.source === 'deck' && item.deckTotalCards ? ` · ${item.deckTotalCards} 张` : ''}
                </div>
                {item.source === 'deck' && item.deckCode && (
                  <div className="text-xs text-muted-foreground truncate mt-0.5" title={item.deckCode}>卡组码：{item.deckCode.slice(0, 40)}…</div>
                )}
              </div>
              <div className="text-sm">
                {item.transferredQuantity}/{item.quantity} 已转交
              </div>
            </div>
          ))}
        </div>

        {consignment.transfers.length > 0 && (
          <div className="space-y-2">
            <h3 className="font-medium">转交记录</h3>
            {consignment.transfers.map((t: ConsignmentTransfer, idx) => (
              <div key={t._id || idx} className="p-3 border rounded-md text-sm space-y-1">
                <div className="font-medium">
                  {t.recipientName || '未指定接收人'} · {t.transferredByName || '管理员'}
                </div>
                <div className="text-muted-foreground">
                  {new Date(t.transferredAt).toLocaleString()}
                  {t.note ? ` · ${t.note}` : ''}
                </div>
                {t.contact && (
                  <div className="text-muted-foreground inline-flex items-center gap-1"><Phone className="w-3 h-3" />联系方式：{t.contact}</div>
                )}
                <div className="text-xs">
                  {t.items.map(i => `${i.name} ×${i.quantity}`).join('、')}
                </div>
              </div>
            ))}
          </div>
        )}

        {Array.isArray(consignment.transportLinks) && consignment.transportLinks.filter(l => l.status !== 'cancelled').length > 0 && (
          <div className="space-y-2">
            <h3 className="font-medium flex items-center gap-1.5"><Truck className="w-4 h-4" />运输通道挂接</h3>
            {consignment.transportLinks.filter(l => l.status !== 'cancelled').map(l => (
              <div key={l._id} className="p-3 border rounded-md text-sm space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{l.status === 'attached' ? '待发车' : l.status === 'in_transit' ? '运输中' : '已签收'}</Badge>
                  <span className="font-medium">{l.lineName || '运输通道'}</span>
                  <span className="text-xs text-muted-foreground">{l.tripNo} · 取件码 {l.trackingCode || '-'}</span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {l.items.map(i => `${i.name} ×${i.quantity}`).join('、')}
                  {l.attachedByName ? ` · 挂接人 ${l.attachedByName}` : ''}
                </div>
              </div>
            ))}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>关闭</Button>
          {isOpenStatus(consignment.status) && !countdown(consignment.expiresAt).expired && (
            <Button variant="outline" onClick={() => onAttach(consignment)}>
              <Link2 className="w-4 h-4 mr-1" />挂到运输通道
            </Button>
          )}
          {isAdmin && isOpenStatus(consignment.status) && !countdown(consignment.expiresAt).expired && (
            <Button onClick={() => onTransfer(consignment)}>
              <ArrowRightLeft className="w-4 h-4 mr-1" />转交
            </Button>
          )}
          {isOpenStatus(consignment.status) && !countdown(consignment.expiresAt).expired && (
            <Button variant="destructive" disabled={cancelMutation.isPending} onClick={() => cancelMutation.mutate()}>
              <Ban className="w-4 h-4 mr-1" />取消清单
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function TransferDialog({ consignment, onClose, onDone }: {
  consignment: Consignment
  onClose: () => void
  onDone: () => void
}) {
  // 默认带出创建时指定的接收人
  const [recipient, setRecipient] = useState(consignment.preferredRecipient || '')
  const [recipientName, setRecipientName] = useState(consignment.preferredRecipientName || '')
  const [manualName, setManualName] = useState('')
  const [note, setNote] = useState('')
  const [contact, setContact] = useState(consignment.contact || '')
  const [lines, setLines] = useState<Record<string, number>>({})
  const [submitting, setSubmitting] = useState(false)

  const initLines = () => {
    const initial: Record<string, number> = {}
    consignment.items.forEach(i => {
      const remaining = i.quantity - i.transferredQuantity
      if (remaining > 0) initial[i._id || ''] = remaining
    })
    return initial
  }
  const quantities = Object.keys(lines).length ? lines : initLines()
  const selected = Object.entries(quantities).filter(([, q]) => q > 0)

  const submit = async () => {
    if (selected.length === 0) { toast.error('请选择要转交的物品'); return }
    setSubmitting(true)
    try {
      await consignmentService.transfer(consignment._id, {
        items: selected.map(([itemId, quantity]) => ({ itemId, quantity })),
        recipient: recipient || undefined,
        recipientName: (recipient ? recipientName : manualName).trim() || undefined,
        note: note.trim() || undefined,
        contact: contact.trim() || undefined,
      })
      toast.success('转交成功')
      onDone()
    } catch (err: any) {
      toast.error(err?.response?.data?.message || '转交失败')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>转交清单</DialogTitle>
          <DialogDescription>清单 {consignment.consignmentNumber}，可部分转交</DialogDescription>
          <div className={`flex items-center gap-1 text-sm ${countdown(consignment.expiresAt).expired ? 'text-destructive' : countdown(consignment.expiresAt).days <= 3 ? 'text-destructive' : 'text-muted-foreground'}`}>
            <Clock className="w-3.5 h-3.5" />
            {countdown(consignment.expiresAt).expired ? '清单已过期，无法转交' : `转交期限：${countdown(consignment.expiresAt).text}`}
          </div>
          {consignment.contact && (
            <div className="flex items-center gap-1 text-sm text-muted-foreground">
              <Phone className="w-3.5 h-3.5" />寄存人联系方式：{consignment.contact}
            </div>
          )}
        </DialogHeader>

        <div className="grid gap-2">
          <Label>接收人</Label>
          {consignment.preferredRecipientName && (
            <p className="text-xs text-muted-foreground">创建人指定：{consignment.preferredRecipientName}（可更改或清除）</p>
          )}
          <RecipientSelect
            value={recipient}
            valueName={recipientName}
            onChange={(id, name) => { setRecipient(id); setRecipientName(name) }}
            allowManual
            manualName={manualName}
            onManualNameChange={setManualName}
          />
          <p className="text-xs text-muted-foreground">转交卡册物品或卡组时必须选择系统中的接收人；手动填写名称仅用于手动物品的转交记录。卡组会在接收人名下还原为一份新卡组。</p>
        </div>

        <div className="space-y-2">
          <h3 className="font-medium">选择转交数量</h3>
          {consignment.items.map((item) => {
            const remaining = item.quantity - item.transferredQuantity
            if (remaining <= 0) return null
            return (
              <div key={item._id} className="flex items-center gap-3 p-2 border rounded-md">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{item.name}</div>
                  <div className="text-xs text-muted-foreground">
                    可转交 {remaining} / {item.quantity} · {sourceLabel(item.source)}{item.source === 'deck' ? '方案' : item.source === 'inventory' ? '来源' : '填写'}
                  </div>
                </div>
                <Input
                  type="number"
                  min={0}
                  max={remaining}
                  className="w-20"
                  value={quantities[item._id || ''] ?? 0}
                  onChange={(e) => setLines(prev => ({ ...prev, [item._id || '']: Number(e.target.value) }))}
                />
              </div>
            )
          })}
        </div>

        <div className="grid gap-2">
          <Label htmlFor="transferContact">联系方式（可选）</Label>
          <Input
            id="transferContact"
            placeholder="例如：接收人微信号 / 手机号，记录本次转交的联系方式"
            value={contact}
            onChange={(e) => setContact(e.target.value)}
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="transferNote">转交备注（可选）</Label>
          <Textarea id="transferNote" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button onClick={submit} disabled={submitting || countdown(consignment.expiresAt).expired}>
            {submitting ? '转交中…' : '确认转交'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default ConsignmentsPage
