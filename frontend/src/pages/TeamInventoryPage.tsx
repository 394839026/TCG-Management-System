import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useParams, useNavigate } from 'react-router-dom'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { teamInventoryService, TeamInventoryItem, DonationRequest } from '@/services/api'
import { teamService, Team } from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'
import { Package, Search, Trash2, ArrowLeft, Boxes, CheckCircle2, Clock, Heart, Check, X, Key } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'
import {
  GAME_TYPE_MAP,
  COLOR_IDENTITY_MAP,
  getGameTypes,
  getRarityDisplay,
  getItemTypeDisplay,
  getBackgroundGradient,
} from '@/lib/inventory-display'
import { AddTeamInventoryDialog } from '@/components/inventory/AddTeamInventoryDialog'
import { isRiftbound, hasMightToken, renderCardDescription } from '@/components/inventory/CardDescription'
import { ConfirmDialog, type ConfirmConfig } from '@/components/common/ConfirmDialog'

// 申请/记录列表复用的卡图缩略图（与卡册 3:4 展示一致）
function ItemThumb({ item, className = '' }: { item: TeamInventoryItem | null; className?: string }) {
  const gameTypes = getGameTypes(item?.gameType)
  const displayGames = gameTypes.map(t => GAME_TYPE_MAP[t]).filter(Boolean)
  const rarityDisplay = item ? getRarityDisplay(item) : ''
  const rarityVariant = item?.rarity === 'UR' ? 'default' : item?.rarity === 'SR' ? 'secondary' : 'outline'
  return (
    <div className={`w-20 h-[106px] rounded-md overflow-hidden flex-shrink-0 bg-gradient-to-br ${getBackgroundGradient(item?.gameType)} relative border border-white/10 ${className}`}>
      {item?.images && item.images.length > 0 ? (
        <ProxiedCardImage src={item.images[0]} alt={item.itemName} className="object-contain" />
      ) : (
        <div className="w-full h-full flex items-center justify-center">
          <span className="text-4xl opacity-25">🎴</span>
        </div>
      )}
      {item?.rarity && (
        <div className="absolute top-1 right-1">
          <Badge variant={rarityVariant} className="text-[10px] px-1 py-0 leading-tight">{rarityDisplay}</Badge>
        </div>
      )}
      {displayGames.length > 0 && (
        <div className="absolute bottom-1 left-1">
          <Badge className={`${displayGames[0].color} text-white text-[10px] px-1 py-0 leading-tight`}>{displayGames[0].name}</Badge>
        </div>
      )}
    </div>
  )
}

// 扩展类型定义
interface InventoryData {
  data: TeamInventoryItem[]
  stats?: {
    totalItems?: number
    availableItems?: number
    borrowedItems?: number
  }
}

interface TeamInventoryItemExt extends TeamInventoryItem {
  borrowRecordId?: string
}

interface UserExt {
  _id?: string | number
  id?: string | number
}

export function TeamInventoryPage() {
  const { id: teamId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [searchTerm, setSearchTerm] = useState('')
  const [addDialogOpen, setAddDialogOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<'inventory' | 'donations' | 'borrowRequests' | 'borrowRecords'>('inventory')
  const [showBorrowDialog, setShowBorrowDialog] = useState(false)
  const [selectedBorrowItem, setSelectedBorrowItem] = useState<TeamInventoryItem | null>(null)
  const [borrowQuantity, setBorrowQuantity] = useState('1')
  const [borrowNote, setBorrowNote] = useState('')
  const [borrowReturnDate, setBorrowReturnDate] = useState('')
  const [detailItem, setDetailItem] = useState<TeamInventoryItem | null>(null)
  const [confirmConfig, setConfirmConfig] = useState<ConfirmConfig | null>(null)
  const [confirmAction, setConfirmAction] = useState<(() => void) | null>(null)
  const queryClient = useQueryClient()

  // 打开自定义确认弹窗
  const openConfirm = (config: ConfirmConfig, action: () => void) => {
    setConfirmConfig(config)
    setConfirmAction(() => action)
  }

  // 确认执行：先关闭弹窗再执行动作
  const handleConfirm = () => {
    const action = confirmAction
    setConfirmConfig(null)
    setConfirmAction(null)
    action?.()
  }

  const { data: teamData } = useQuery({
    queryKey: ['team', teamId],
    queryFn: () => teamService.getById(teamId!),
    enabled: !!teamId
  })

  const { data: inventoryData, isLoading, error } = useQuery<InventoryData>({
    queryKey: ['teamInventory', teamId, searchTerm],
    queryFn: async () => {
      console.log('[TeamInventory] 正在获取库存，teamId:', teamId);
      const result = await teamInventoryService.getTeamInventory(teamId!, { search: searchTerm });
      console.log('[TeamInventory] 获取结果:', result);
      return result;
    },
    enabled: !!teamId
  })

  // 单独处理错误
  useEffect(() => {
    if (error) {
      console.error('[TeamInventory] 获取库存错误:', error);
    }
  }, [error])

  const { data: donationData } = useQuery<{ data: DonationRequest[] }>({
    queryKey: ['donationRequests', teamId],
    queryFn: () => teamInventoryService.getDonationRequests(teamId!),
    enabled: !!teamId
  })

  const { data: borrowRequestsData } = useQuery({
    queryKey: ['borrowRequests', teamId],
    queryFn: () => teamInventoryService.getBorrowRequests(teamId!),
    enabled: !!teamId
  })

  const { data: borrowRecordsData } = useQuery({
    queryKey: ['borrowRecords', teamId],
    queryFn: () => teamInventoryService.getBorrowRecords(teamId!),
    enabled: !!teamId
  })

  const addMutation = useMutation({
    mutationFn: ({ itemId, quantity }: { itemId: string, quantity: number }) => 
      teamInventoryService.addToTeamInventory(teamId!, itemId, quantity),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['teamInventory', teamId] })
      queryClient.invalidateQueries({ queryKey: ['donationRequests', teamId] })
      setAddDialogOpen(false)
      toast.success('捐赠申请已提交，等待队长审批')
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '添加失败')
    },
  })

  const removeMutation = useMutation({
    mutationFn: (itemId: string) => teamInventoryService.removeFromTeamInventory(teamId!, itemId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['teamInventory', teamId] })
      toast.success('物品已从战队库存移除')
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '移除失败')
    },
  })

  const createBorrowRequestMutation = useMutation({
    mutationFn: ({ inventoryItemId, quantity, note, returnDate }: {
      inventoryItemId: string,
      quantity: number,
      note?: string,
      returnDate?: string
    }) => {
      console.log('[TeamInventory] 调用API创建借用申请', { teamId, inventoryItemId, quantity, note, returnDate });
      return teamInventoryService.createBorrowRequest(teamId!, { inventoryItemId, quantity, note, returnDate });
    },
    onSuccess: (data) => {
      console.log('[TeamInventory] 借用申请创建成功', data);
      queryClient.invalidateQueries({ queryKey: ['teamInventory', teamId] })
      setShowBorrowDialog(false)
      setSelectedBorrowItem(null)
      setBorrowQuantity('1')
      setBorrowNote('')
      setBorrowReturnDate('')
      toast.success('借用申请已提交，等待队长审批')
    },
    onError: (error: any) => {
      console.error('[TeamInventory] 借用申请创建失败', error);
      console.error('[TeamInventory] 错误详情:', error?.response?.data);
      const errorMessage = error?.response?.data?.message || error?.message || '申请失败'
      toast.error(errorMessage)
    },
  })

  const handleBorrowRequestSubmit = () => {
    if (!selectedBorrowItem) return
    const quantity = parseInt(borrowQuantity)
    if (!quantity || quantity < 1) {
      toast.error('请输入有效的数量')
      return
    }
    if (quantity > selectedBorrowItem.quantity) {
      toast.error(`数量不能超过当前库存：${selectedBorrowItem.quantity}`)
      return
    }
    console.log('[TeamInventory] 提交借用申请，物品:', selectedBorrowItem)
    createBorrowRequestMutation.mutate({
      inventoryItemId: selectedBorrowItem._id,
      quantity,
      note: borrowNote,
      returnDate: borrowReturnDate || undefined
    })
  }

  const returnItemMutation = useMutation({
    mutationFn: (recordId: string) => teamInventoryService.returnItem(teamId!, recordId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['teamInventory', teamId] })
      queryClient.invalidateQueries({ queryKey: ['team', teamId] })
      queryClient.invalidateQueries({ queryKey: ['borrowRecords', teamId] })
      // 归还后借用数量从卡册扣回，刷新卡册缓存
      queryClient.invalidateQueries({ queryKey: ['inventory'], exact: false })
      queryClient.invalidateQueries({ queryKey: ['inventoryStats'] })
      toast.success('物品已归还，借用数量已从卡册扣回')
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '归还失败')
    },
  })

  const handleDonationMutation = useMutation({
    mutationFn: ({ requestId, action }: { requestId: string, action: 'approve' | 'reject' }) =>
      teamInventoryService.handleDonationRequest(teamId!, requestId, action),
    onSuccess: (_, { action }) => {
      queryClient.invalidateQueries({ queryKey: ['teamInventory', teamId] })
      queryClient.invalidateQueries({ queryKey: ['donationRequests', teamId] })
      toast.success(action === 'approve' ? '捐赠已批准，物品已入库' : '捐赠已拒绝，物品已退回')
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '操作失败')
    },
  })

  const withdrawMutation = useMutation({
    mutationFn: (requestId: string) =>
      teamInventoryService.withdrawDonationRequest(teamId!, requestId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['donationRequests', teamId] })
      queryClient.invalidateQueries({ queryKey: ['userInventory'] }) // 更新用户库存
      toast.success('捐赠申请已撤回，物品已退回')
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '撤回失败')
    },
  })

  const handleBorrowRequestMutation = useMutation({
    mutationFn: ({ requestId, action }: { requestId: string, action: 'approve' | 'reject' }) =>
      teamInventoryService.handleBorrowRequest(teamId!, requestId, action),
    onSuccess: (_, { action }) => {
      queryClient.invalidateQueries({ queryKey: ['teamInventory', teamId] })
      queryClient.invalidateQueries({ queryKey: ['borrowRequests', teamId] })
      queryClient.invalidateQueries({ queryKey: ['borrowRecords', teamId] })
      // 批准后借用的卡会进入借用人卡册，刷新卡册缓存
      if (action === 'approve') {
        queryClient.invalidateQueries({ queryKey: ['inventory'], exact: false })
        queryClient.invalidateQueries({ queryKey: ['inventoryStats'] })
      }
      toast.success(action === 'approve' ? '借用已批准，物品已借出并加入借用人卡册' : '借用已拒绝')
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '操作失败')
    },
  })

  const returnItemFromRecordMutation = useMutation({
    mutationFn: (recordId: string) => teamInventoryService.returnItem(teamId!, recordId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['teamInventory', teamId] })
      queryClient.invalidateQueries({ queryKey: ['borrowRecords', teamId] })
      // 归还后借用数量从卡册扣回，刷新卡册缓存
      queryClient.invalidateQueries({ queryKey: ['inventory'], exact: false })
      queryClient.invalidateQueries({ queryKey: ['inventoryStats'] })
      toast.success('物品已归还，借用数量已从卡册扣回')
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '归还失败')
    },
  })

  const team: Team | undefined = teamData?.data
  const items: TeamInventoryItem[] = inventoryData?.data || []
  const donationRequests: DonationRequest[] = donationData?.data || []
  const borrowRequests: any[] = borrowRequestsData?.data || []
  const borrowRecords: any[] = borrowRecordsData?.data || []
  const stats = inventoryData?.stats

  const isAdmin = (user as any)?.role === 'admin' || (user as any)?.role === 'superadmin'
  
  // 统一获取用户的ID
  const userId = (user as UserExt)?._id?.toString() || (user as UserExt)?.id?.toString()
  
  // 判断是否是队长
  const isLeader = (() => {
    if (!team || !userId) return false
    const teamOwnerId = (team.owner as any)?._id?.toString() || (team.owner as any)?.toString()
    return teamOwnerId === userId
  })()
  
  // 判断是否是管理员
  const isManager = team?.members?.some(m => {
    const memberUserId = (m.user as any)?._id?.toString() || (m.user as any)?.toString()
    return memberUserId === userId && m.role === 'manager'
  })
  
  // 判断是否是成员（包括队长）
  const isMember = (() => {
    if (!team || !userId) return false
    if (isLeader) return true
    return team.members?.some(m => {
      const memberUserId = (m.user as any)?._id?.toString() || (m.user as any)?.toString()
      return memberUserId === userId
    })
  })()
  
  const canManage = isLeader || isManager || isAdmin

  const filteredItems = items.filter(item =>
    item.itemName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    item.itemCode?.toLowerCase().includes(searchTerm.toLowerCase())
  )

  const handleAddItem = (itemId: string, quantity: number) => {
    addMutation.mutate({ itemId, quantity })
  }

  const renderInventory = () => {
    if (error) {
      return (
        <Card>
          <CardContent className="py-16 text-center">
            <p className="text-lg font-medium mb-2 text-destructive">
              {error instanceof Error ? error.message : '未知错误'}
            </p>
            <p className="text-sm text-muted-foreground">
              请检查您是否已登录并属于该战队
            </p>
          </CardContent>
        </Card>
      )
    }
    
    if (isLoading) {
      return (
        <div className="flex justify-center py-16">
          <div className="animate-spin rounded-full h-10 w-10 border-2 border-primary border-t-transparent"></div>
        </div>
      )
    }
    
    if (filteredItems.length === 0) {
      return (
        <Card>
          <CardContent className="py-16 text-center">
            <Package className="w-16 h-16 mx-auto mb-4 text-muted-foreground" />
            <p className="text-lg font-medium mb-2">暂无库存物品</p>
            <p className="text-sm mb-4 text-muted-foreground">
              点击"捐赠物品"将您的库存添加到战队共享
            </p>
            {isMember && (
              <Button onClick={() => setAddDialogOpen(true)} disabled={addMutation.isPending}>
                <Heart className="w-4 h-4 mr-2" />
                {addMutation.isPending ? '添加中...' : '捐赠物品'}
              </Button>
            )}
          </CardContent>
        </Card>
      )
    }
    
    return (
      <div
        className="grid gap-4"
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}
      >
        {filteredItems.map((item) => {
          const gameTypes = getGameTypes(item.gameType)
          const displayGames = gameTypes.map(t => GAME_TYPE_MAP[t]).filter(Boolean)
          const rarityDisplay = getRarityDisplay(item)
          // 与卡册页一致：角标样式按原始稀有度码判定（UR 实心 / SR 次要 / 其余描边）
          const rarityVariant = item.rarity === 'UR' ? 'default' : item.rarity === 'SR' ? 'secondary' : 'outline'

          return (
            <Card key={item._id} className="overflow-hidden card-hover group">
              {/* 卡图区域：与卡册页一致的 3:4 展示，点击可看详情 */}
              <div className={`aspect-[3/4] bg-gradient-to-br ${getBackgroundGradient(item.gameType)} relative overflow-hidden`}>
                {item.images && item.images.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setDetailItem(item)}
                    className="block w-full h-full cursor-pointer"
                    title="查看卡牌详情"
                  >
                    <ProxiedCardImage
                      src={item.images[0]}
                      alt={item.itemName}
                      className="object-contain"
                    />
                  </button>
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-6xl opacity-20">🎴</span>
                  </div>
                )}

                {/* 右上角：稀有度（与卡册一致） */}
                {item.rarity && (
                  <div className="absolute top-2 right-2">
                    <Badge variant={rarityVariant}>{rarityDisplay}</Badge>
                  </div>
                )}

                {/* 左上角：可借用状态（战队特有，保留） */}
                <div className="absolute top-2 left-2">
                  {item.isAvailable ? (
                    <Badge className="bg-green-500/20 text-green-600 text-xs">
                      <CheckCircle2 className="w-3 h-3 mr-1" />
                      可借用
                    </Badge>
                  ) : (
                    <Badge className="bg-yellow-500/20 text-yellow-600 text-xs">
                      <Clock className="w-3 h-3 mr-1" />
                      已借出
                    </Badge>
                  )}
                </div>

                {/* 左下角：IP */}
                {displayGames.length > 0 && (
                  <div className="absolute bottom-2 left-2 flex gap-1 flex-wrap">
                    {displayGames.map((game, idx) => (
                      <Badge key={idx} className={`${game.color} text-white text-xs`}>
                        {game.name}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <CardContent className="p-4 space-y-2">
                <h3 className="font-semibold truncate">{item.itemName}</h3>
                {gameTypes.includes('rune') && item.runeCardInfo?.cardNumber && (
                  <div className="text-xs text-muted-foreground">编号: {item.runeCardInfo.cardNumber}</div>
                )}
                {item.itemCode && (
                  <div className="text-xs text-muted-foreground">{item.itemCode}</div>
                )}
                {gameTypes.includes('rune') && item.cardProperty && item.cardProperty !== '无' && (
                  <div className="text-xs text-muted-foreground">属性: {item.cardProperty}</div>
                )}
                {item.colorIdentity && item.colorIdentity.length > 0 && (
                  <div className="flex gap-1 flex-wrap">
                    {item.colorIdentity.map((colorId, idx) => {
                      const colorInfo = COLOR_IDENTITY_MAP[colorId]
                      return colorInfo ? (
                        <Badge key={idx} className={`${colorInfo.color} text-white text-xs`}>
                          {colorInfo.name}
                        </Badge>
                      ) : null
                    })}
                  </div>
                )}
                {item.profession && (
                  <Badge variant="secondary" className="text-xs">{item.profession}</Badge>
                )}

                <div className="flex items-center justify-between text-sm text-muted-foreground pt-1">
                  <span>{getItemTypeDisplay(item.itemType)}</span>
                  <span>数量 x{item.quantity}</span>
                </div>

                {item.sharedAt && (
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>添加时间</span>
                    <span>{new Date(item.sharedAt).toLocaleDateString()}</span>
                  </div>
                )}

                <div className="flex items-center justify-end">
                  <span className="font-bold text-primary">{formatCurrency(item.value)}</span>
                </div>

                {/* 战队操作按钮：沿用原有设计 */}
                <div className="flex gap-2 pt-2">
                  {item.isAvailable ? (
                    <Button
                      size="sm"
                      className="flex-1"
                      onClick={() => {
                        setSelectedBorrowItem(item)
                        setBorrowQuantity('1')
                        setBorrowNote('')
                        setBorrowReturnDate('')
                        setShowBorrowDialog(true)
                      }}
                      disabled={createBorrowRequestMutation.isPending}
                    >
                      <Key className="w-4 h-4 mr-1" />
                      申请借用
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      onClick={() => {
                        const recordId = (item as TeamInventoryItemExt).borrowRecordId || item._id
                        openConfirm({
                          title: '确认归还物品',
                          description: `确定要归还「${item.itemName}」吗？归还后物品将从您的卡册中扣回。`,
                          confirmText: '确认归还',
                          variant: 'default',
                        }, () => returnItemMutation.mutate(recordId))
                      }}
                      disabled={returnItemMutation.isPending}
                    >
                      <Check className="w-4 h-4 mr-1" />
                      归还
                    </Button>
                  )}
                  {canManage && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      onClick={() => {
                        openConfirm({
                          title: '移除战队库存物品',
                          description: `确定要从战队库存移除「${item.itemName}」吗？此操作不可撤销。`,
                          confirmText: '确认移除',
                          variant: 'danger',
                        }, () => removeMutation.mutate(item._id))
                      }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    )
  }

  const renderDonationRequests = () => {
    if (!donationRequests || donationRequests.length === 0) {
      return (
        <Card>
          <CardContent className="py-16 text-center">
            <Package className="w-16 h-16 mx-auto mb-4 text-muted-foreground" />
            <p className="text-lg font-medium mb-2">暂无捐赠申请</p>
          </CardContent>
        </Card>
      )
    }

    return (
      <div className="space-y-4">
        {donationRequests.map((request) => (
          <Card key={request._id}>
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3 flex-1">
                  <ItemThumb item={request.item} />
                  <div className="flex-1 min-w-0">
                    <h4 className="font-medium">{request.item?.itemName || '未知物品'}</h4>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      {request.item?.rarity && (
                        <Badge variant="outline" className="text-xs">{getRarityDisplay(request.item)}</Badge>
                      )}
                      {getGameTypes(request.item?.gameType).map((t, idx) => {
                        const g = GAME_TYPE_MAP[t]
                        return g ? <Badge key={idx} className={`${g.color} text-white text-xs`}>{g.name}</Badge> : null
                      })}
                    </div>
                    {request.item?.itemCode && (
                      <p className="text-xs text-muted-foreground">{request.item.itemCode}</p>
                    )}
                    <div className="flex items-center gap-2 mt-2">
                      <Badge variant="outline" className="text-xs">
                        数量：{request.quantity}
                      </Badge>
                      <Badge className={`text-xs ${
                        request.status === 'pending' ? 'bg-yellow-500/20 text-yellow-600' :
                        request.status === 'approved' ? 'bg-green-500/20 text-green-600' :
                        'bg-red-500/20 text-red-600'
                      }`}>
                        {request.status === 'pending' ? '待审批' :
                         request.status === 'approved' ? '已批准' : '已拒绝'}
                      </Badge>
                    </div>
                    <div className="mt-2 text-xs text-muted-foreground">
                      捐赠者：{(request.addedBy as any)?.username || '未知用户'}
                    </div>
                    {request.requestDate && (
                      <p className="text-xs mt-1 text-muted-foreground">
                        申请时间：{new Date(request.requestDate).toLocaleString()}
                      </p>
                    )}
                  </div>
                </div>

                {request.status === 'pending' && (
                  <div className="flex gap-2">
                    {/* 撤回按钮（仅捐赠者本人） */}
                    {(() => {
                      const requestAddedBy = (request.addedBy as any)?._id?.toString() || (request.addedBy as any)?.toString()
                      const isOwner = requestAddedBy === userId
                      return isOwner ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            openConfirm({
                              title: '撤回捐赠申请',
                              description: `确定要撤回「${request.item?.itemName || '该物品'}」的捐赠申请吗？物品将退回给您。`,
                              confirmText: '确认撤回',
                              variant: 'warning',
                            }, () => withdrawMutation.mutate(request._id))
                          }}
                          className="text-yellow-600 border-yellow-200 hover:border-yellow-300"
                          disabled={withdrawMutation.isPending}
                        >
                          <ArrowLeft className="w-4 h-4 mr-1" />
                          撤回
                        </Button>
                      ) : null
                    })()}
                    
                    {/* 管理按钮（仅队长/管理员） */}
                    {canManage && (
                      <>
                        <Button
                          size="sm"
                          onClick={() => {
                            openConfirm({
                              title: '批准捐赠申请',
                              description: `确定批准「${request.item?.itemName || '该物品'}」的捐赠吗？批准后物品将入库。`,
                              confirmText: '确认批准',
                              variant: 'success',
                            }, () => handleDonationMutation.mutate({ requestId: request._id, action: 'approve' }))
                          }}
                          className="bg-green-600 hover:bg-green-700"
                        >
                          <Check className="w-4 h-4 mr-1" />
                          批准
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            openConfirm({
                              title: '拒绝捐赠申请',
                              description: `确定拒绝「${request.item?.itemName || '该物品'}」的捐赠吗？物品将退回给申请者。`,
                              confirmText: '确认拒绝',
                              variant: 'danger',
                            }, () => handleDonationMutation.mutate({ requestId: request._id, action: 'reject' }))
                          }}
                          className="text-red-600 border-red-200 hover:border-red-300"
                        >
                          <X className="w-4 h-4 mr-1" />
                          拒绝
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    )
  }

  const renderBorrowRequests = () => {
    if (!borrowRequests || borrowRequests.length === 0) {
      return (
        <Card className="border-0 py-16">
          <CardContent className="text-center">
            <Key className="w-16 h-16 mx-auto mb-4 opacity-30 text-muted-foreground" />
            <p className="text-lg font-medium mb-2 text-muted-foreground">暂无借用申请</p>
          </CardContent>
        </Card>
      )
    }

    return (
      <div className="space-y-4">
        {borrowRequests.map((request) => (
          <Card key={request._id} className="border-0 shadow-sm">
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3 flex-1">
                  <ItemThumb item={request.item} />
                  <div className="flex-1 min-w-0">
                    <h4 className="font-medium">{request.itemName}</h4>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      {request.item?.rarity && (
                        <Badge variant="outline" className="text-xs">{getRarityDisplay(request.item)}</Badge>
                      )}
                      {getGameTypes(request.item?.gameType).map((t, idx) => {
                        const g = GAME_TYPE_MAP[t]
                        return g ? <Badge key={idx} className={`${g.color} text-white text-xs`}>{g.name}</Badge> : null
                      })}
                      {request.item?.itemCode && (
                        <span className="text-xs text-muted-foreground">{request.item.itemCode}</span>
                      )}
                    </div>
                    {request.note && (
                      <p className="text-sm text-muted-foreground mt-1">{request.note}</p>
                    )}
                    <div className="flex items-center gap-2 mt-2 flex-wrap">
                      <Badge variant="outline" className="text-xs">
                        数量：{request.quantity}
                      </Badge>
                      <Badge className={`text-xs ${
                        request.status === 'pending' ? 'bg-yellow-500/20 text-yellow-600' :
                        request.status === 'approved' ? 'bg-green-500/20 text-green-600' :
                        'bg-red-500/20 text-red-600'
                      }`}>
                        {request.status === 'pending' ? '待审批' :
                         request.status === 'approved' ? '已批准' : '已拒绝'}
                      </Badge>
                      {request.requestDate && (
                        <p className="text-xs mt-2 text-muted-foreground">
                          申请时间：{new Date(request.requestDate).toLocaleString()}
                        </p>
                      )}
                    </div>
                    <div className="mt-2 text-xs text-muted-foreground">
                      申请人：{request.requestedBy?.username || '未知用户'}
                    </div>
                    {request.returnDate && (
                      <div className="text-xs mt-1 text-muted-foreground">
                        预计归还：{new Date(request.returnDate).toLocaleDateString()}
                      </div>
                    )}
                  </div>
                </div>

                {request.status === 'pending' && canManage && (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={() => {
                        openConfirm({
                          title: '批准借用申请',
                          description: `确定批准「${request.itemName}」的借用申请吗？批准后物品将借出并加入借用人卡册。`,
                          confirmText: '确认批准',
                          variant: 'success',
                        }, () => handleBorrowRequestMutation.mutate({ requestId: request._id, action: 'approve' }))
                      }}
                      className="bg-green-600 hover:bg-green-700"
                    >
                      <Check className="w-4 h-4 mr-1" />
                      批准
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        openConfirm({
                          title: '拒绝借用申请',
                          description: `确定拒绝「${request.itemName}」的借用申请吗？`,
                          confirmText: '确认拒绝',
                          variant: 'danger',
                        }, () => handleBorrowRequestMutation.mutate({ requestId: request._id, action: 'reject' }))
                      }}
                      className="text-red-500 border-red-500 hover:border-red-600"
                    >
                      <X className="w-4 h-4 mr-1" />
                      拒绝
                    </Button>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    )
  }

  const renderBorrowRecords = () => {
    if (!borrowRecords || borrowRecords.length === 0) {
      return (
        <Card className="border-0 py-16">
          <CardContent className="text-center">
            <Clock className="w-16 h-16 mx-auto mb-4 opacity-30 text-muted-foreground" />
            <p className="text-lg font-medium mb-2 text-muted-foreground">暂无借用记录</p>
          </CardContent>
        </Card>
      )
    }

    return (
      <div className="space-y-4">
        {borrowRecords.map((record) => (
          <Card key={record._id} className="border-0 shadow-sm">
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3 flex-1">
                  <ItemThumb item={record.item} />
                  <div className="flex-1 min-w-0">
                    <h4 className="font-medium">{record.itemName}</h4>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      {record.item?.rarity && (
                        <Badge variant="outline" className="text-xs">{getRarityDisplay(record.item)}</Badge>
                      )}
                      {getGameTypes(record.item?.gameType).map((t, idx) => {
                        const g = GAME_TYPE_MAP[t]
                        return g ? <Badge key={idx} className={`${g.color} text-white text-xs`}>{g.name}</Badge> : null
                      })}
                      {record.item?.itemCode && (
                        <span className="text-xs text-muted-foreground">{record.item.itemCode}</span>
                      )}
                    </div>
                    {record.note && (
                      <p className="text-sm text-muted-foreground mt-1">{record.note}</p>
                    )}
                    <div className="flex items-center gap-2 mt-2 flex-wrap">
                      <Badge variant="outline" className="text-xs">
                        数量：{record.quantity}
                      </Badge>
                      <Badge className={`text-xs ${
                        record.status === 'borrowed' ? 'bg-yellow-500/20 text-yellow-600' :
                        record.status === 'returned' ? 'bg-green-500/20 text-green-600' :
                        'bg-gray-500/20 text-gray-600'
                      }`}>
                        {record.status === 'borrowed' ? '借用中' :
                         record.status === 'returned' ? '已归还' : record.status}
                      </Badge>
                    </div>
                    <div className="mt-2 text-xs text-muted-foreground">
                      借用人：{record.borrowedBy?.username || '未知用户'}
                    </div>
                    <div className="text-xs mt-1 text-muted-foreground">
                      借用时间：{new Date(record.borrowedAt).toLocaleString()}
                    </div>
                    {record.returnDate && (
                      <div className="text-xs mt-1 text-muted-foreground">
                        预计归还：{new Date(record.returnDate).toLocaleDateString()}
                      </div>
                    )}
                    {record.returnedAt && (
                      <div className="text-xs mt-1 text-green-600">
                        实际归还：{new Date(record.returnedAt).toLocaleString()}
                      </div>
                    )}
                  </div>
                </div>

                {record.status === 'borrowed' && (
                  (record.borrowedBy?._id?.toString() === userId?.toString() || canManage) && (
                  <Button
                    size="sm"
                    onClick={() => {
                      openConfirm({
                        title: '确认归还物品',
                        description: `确定要归还「${record.itemName}」吗？归还后物品将从您的卡册中扣回。`,
                        confirmText: '确认归还',
                        variant: 'default',
                      }, () => returnItemFromRecordMutation.mutate(record._id))
                    }}
                    className="bg-blue-600 hover:bg-blue-700"
                  >
                    <Check className="w-4 h-4 mr-1" />
                    归还
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <AddTeamInventoryDialog
        open={addDialogOpen}
        onOpenChange={setAddDialogOpen}
        onAddItem={handleAddItem}
      />

      <div className="flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(`/teams/${teamId}`)}
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            返回战队
          </Button>
          <div>
            <h1 className="text-3xl font-bold">战队库存</h1>
            <p className="text-muted-foreground mt-1">{team?.name || '加载中...'}</p>
          </div>
        </div>
        {isMember && (
          <Button onClick={() => setAddDialogOpen(true)} disabled={addMutation.isPending}>
            <Heart className="w-4 h-4 mr-2" />
            {addMutation.isPending ? '添加中...' : '捐赠物品'}
          </Button>
        )}
      </div>

      {/* 标签页切换 */}
      <div className="flex gap-2 border-b pb-2">
        <Button
          variant={activeTab === 'inventory' ? 'default' : 'ghost'}
          onClick={() => setActiveTab('inventory')}
          className="rounded-b-none"
        >
          <Boxes className="w-4 h-4 mr-2" />
          库存物品
          {stats?.totalItems && <Badge className="ml-2">{stats.totalItems}</Badge>}
        </Button>
        
        <Button
          variant={activeTab === 'donations' ? 'default' : 'ghost'}
          onClick={() => setActiveTab('donations')}
          className="rounded-b-none"
        >
          <Heart className="w-4 h-4 mr-2" />
          捐赠申请
          {donationRequests.filter(r => r.status === 'pending').length > 0 && (
            <Badge className="ml-2 bg-yellow-500">{donationRequests.filter(r => r.status === 'pending').length}</Badge>
          )}
        </Button>

        <Button
          variant={activeTab === 'borrowRequests' ? 'default' : 'ghost'}
          onClick={() => setActiveTab('borrowRequests')}
          className="rounded-b-none"
        >
          <Key className="w-4 h-4 mr-2" />
          借用申请
          {borrowRequests.filter(r => r.status === 'pending').length > 0 && (
            <Badge className="ml-2 bg-yellow-500">{borrowRequests.filter(r => r.status === 'pending').length}</Badge>
          )}
        </Button>

        <Button
          variant={activeTab === 'borrowRecords' ? 'default' : 'ghost'}
          onClick={() => setActiveTab('borrowRecords')}
          className="rounded-b-none"
        >
          <Clock className="w-4 h-4 mr-2" />
          借用记录
        </Button>
      </div>

      {/* 统计卡片 */}
      {activeTab === 'inventory' && (
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">总物品数</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stats?.totalItems || 0}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-green-600">可借用</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stats?.availableItems || 0}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-yellow-600">已借出</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stats?.borrowedItems || 0}</div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* 搜索框 */}
      {activeTab === 'inventory' && (
        <Card>
          <CardContent className="p-4">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="搜索物品..."
                className="pl-10"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* 主要内容区域 */}
      {activeTab === 'inventory' ? renderInventory() :
       activeTab === 'donations' ? renderDonationRequests() :
       activeTab === 'borrowRequests' ? renderBorrowRequests() :
       renderBorrowRecords()}

      {/* 借用申请对话框 */}
      <Dialog open={showBorrowDialog} onOpenChange={setShowBorrowDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>申请借用</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="p-4 bg-muted rounded-lg">
              <p className="font-medium">{selectedBorrowItem?.itemName || '未选择物品'}</p>
              {selectedBorrowItem?.description && (
                <p className="text-sm text-muted-foreground mt-1">
                  {selectedBorrowItem.description}
                </p>
              )}
              <p className="text-sm text-muted-foreground mt-1">
                当前库存：{selectedBorrowItem?.quantity || 0}
              </p>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">数量</label>
              <Input
                type="number"
                min="1"
                max={selectedBorrowItem?.quantity || 1}
                value={borrowQuantity}
                onChange={(e) => setBorrowQuantity(e.target.value)}
                placeholder="请输入借用数量"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">预期归还日期（可选）</label>
              <Input
                type="date"
                value={borrowReturnDate}
                onChange={(e) => setBorrowReturnDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">备注（可选）</label>
              <Textarea
                value={borrowNote}
                onChange={(e) => setBorrowNote(e.target.value)}
                placeholder="请输入备注信息..."
                maxLength={200}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setShowBorrowDialog(false)
                setSelectedBorrowItem(null)
                setBorrowQuantity('1')
                setBorrowNote('')
                setBorrowReturnDate('')
              }}
            >
              取消
            </Button>
            <Button
              onClick={handleBorrowRequestSubmit}
              disabled={createBorrowRequestMutation.isPending}
            >
              {createBorrowRequestMutation.isPending ? '申请中...' : '提交申请'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 卡牌详情：与卡册页一致的展示（去掉卡册专有的上架操作） */}
      {detailItem && (
        <Dialog open onOpenChange={(open) => { if (!open) setDetailItem(null) }}>
          <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 flex-wrap">
                {detailItem.itemName || '未命名卡牌'}
                {detailItem.runeCardInfo?.cardNumber && (
                  <Badge variant="outline">{detailItem.runeCardInfo.cardNumber}</Badge>
                )}
              </DialogTitle>
            </DialogHeader>

            <div className="grid gap-6 md:grid-cols-[260px_1fr]">
              <div className="flex items-start justify-center rounded-lg bg-muted/40 p-3">
                {detailItem.images?.[0] ? (
                  <div className="max-h-[60vh] w-full">
                    <ProxiedCardImage
                      src={detailItem.images[0]}
                      alt={detailItem.itemName}
                      className="object-contain"
                    />
                  </div>
                ) : (
                  <div className="flex h-80 w-full items-center justify-center text-6xl opacity-20">🎴</div>
                )}
              </div>

              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary">{getRarityDisplay(detailItem)}</Badge>
                  <Badge variant="outline">{getItemTypeDisplay(detailItem.itemType)}</Badge>
                  {detailItem.cardProperty && <Badge>{detailItem.cardProperty}</Badge>}
                  {detailItem.profession && <Badge>{detailItem.profession}</Badge>}
                  <Badge variant="outline">费用 {detailItem.manaCost ?? 0}</Badge>
                  {detailItem.colorIdentity?.map(color => (
                    <Badge key={color} className={COLOR_IDENTITY_MAP[color]?.color || ''}>
                      {COLOR_IDENTITY_MAP[color]?.name || color}
                    </Badge>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
                  <div><span className="text-muted-foreground">编号：</span>{detailItem.itemNo || detailItem.itemCode || '-'}</div>
                  <div><span className="text-muted-foreground">所属 IP：</span>{getGameTypes(detailItem.gameType).map(t => GAME_TYPE_MAP[t]?.name || t).join('、') || '-'}</div>
                  <div><span className="text-muted-foreground">系列：</span>{detailItem.setName || '-'}</div>
                  {(isRiftbound(detailItem.gameType) || detailItem.version) && (
                    <div><span className="text-muted-foreground">版本：</span>{detailItem.version || detailItem.runeCardInfo?.version || '-'}</div>
                  )}
                  <div><span className="text-muted-foreground">语言：</span>{detailItem.language || '-'}</div>
                  <div><span className="text-muted-foreground">库存数量：</span>x{detailItem.quantity}</div>
                  <div><span className="text-muted-foreground">价值：</span>{formatCurrency(detailItem.value)}</div>
                  <div><span className="text-muted-foreground">存放位置：</span>{detailItem.storageLocation || '-'}</div>
                  <div><span className="text-muted-foreground">获取来源：</span>{detailItem.acquisitionSource || '-'}</div>
                </div>

                {detailItem.keywords && detailItem.keywords.length > 0 && (
                  <div className="text-sm">
                    <span className="text-muted-foreground">关键词：</span>
                    {detailItem.keywords.join('、')}
                  </div>
                )}

                {detailItem.tags && detailItem.tags.length > 0 && (
                  <div className="text-sm">
                    <span className="text-muted-foreground">标签：</span>
                    {detailItem.tags.join('、')}
                  </div>
                )}

                <div>
                  <h4 className="mb-2 text-sm font-semibold">卡牌效果 / 描述</h4>
                  <div className="whitespace-pre-wrap rounded-lg border bg-muted/30 p-4 text-sm leading-relaxed">
                    {detailItem.description
                      ? renderCardDescription(detailItem.description, detailItem.gameType)
                      : '暂无效果描述'}
                  </div>
                  {isRiftbound(detailItem.gameType) && hasMightToken(detailItem.description) && (
                    <p className="mt-2 text-xs text-muted-foreground">图标 ⚔ 表示战力（Might）</p>
                  )}
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* 通用确认弹窗：替换浏览器原生 confirm */}
      {confirmConfig && (
        <ConfirmDialog
          open={!!confirmConfig}
          onOpenChange={(open) => { if (!open) { setConfirmConfig(null); setConfirmAction(null) } }}
          onConfirm={handleConfirm}
          title={confirmConfig.title}
          description={confirmConfig.description}
          confirmText={confirmConfig.confirmText}
          cancelText={confirmConfig.cancelText}
          variant={confirmConfig.variant}
        />
      )}
    </div>
  )
}
