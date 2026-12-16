import { useState } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { Trophy, Target, Zap, Coins, CheckCircle2, Clock, Star, Award, Sword, ScrollText, Plus, Send, XCircle, Layers, Trash2, PackageOpen } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { bountyService, teamService, type Bounty } from '@/services/api'
import { authService } from '@/services/auth'
import { useTheme } from '@/lib/theme'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'
import { CardNameAutocomplete, type CardMatch } from '@/components/common/CardNameAutocomplete'

const getStatusLabel = (status: string) => {
  switch (status) {
    case 'available': return '可接取'
    case 'accepted': return '已接取'
    case 'in-progress': return '进行中'
    case 'submitted': return '待发布者确认'
    case 'completed': return '已完成'
    case 'claimed': return '已领取'
    case 'rejected': return '已驳回，可重新提交'
    case 'cancelled': return '已取消'
    case 'expired': return '已过期'
    default: return status
  }
}

interface PublishForm {
  title: string
  description: string
  cardName: string
  cardNo: string
  gameType: string
  condition: string
  image: string
  quantity: number | ''
  currency: 'coins' | 'points'
  amount: number | ''
}

interface BatchItem {
  cardName: string
  cardNo: string
  gameType: string
  condition: string
  image: string
  quantity: number | ''
  unitReward: number | ''
}

interface ConsignForm {
  itemName: string
  itemType: 'card' | 'box' | 'other'
  quantity: number | ''
  note: string
  image: string
  allowedUsers: string[]
  requiredTeams: string[]
}

const emptyConsignForm: ConsignForm = {
  itemName: '', itemType: 'card', quantity: 1, note: '', image: '', allowedUsers: [], requiredTeams: [],
}

// 游戏选项：value 存内部代号（供卡牌自动匹配过滤），显示中文
const BOUNTY_GAME_OPTIONS = [
  { value: 'rune', label: '符文战场' },
  { value: 'shadowverse-evolve', label: '影之诗进化对决' },
  { value: 'digimon', label: '数码宝贝' },
  { value: 'pokemon', label: '宝可梦' },
  { value: 'other', label: '其他' },
]

// 「其他」在游戏库中无对应 gameType，自动匹配时转为空值以查全部卡池
const matchGameType = (g: string) => (g === 'other' ? '' : g)

// 除「币种」「游戏」下拉框外，所有输入框初始为空、只显示提示词（placeholder）
const emptyBatchItem: BatchItem = { cardName: '', cardNo: '', gameType: '', condition: '', image: '', quantity: '', unitReward: '' }

const emptyForm: PublishForm = {
  title: '', description: '', cardName: '', cardNo: '', gameType: '',
  condition: '', image: '', quantity: '', currency: 'coins', amount: '',
}

const formatReward = (currency?: string, amount?: number) =>
  `${currency === 'points' ? '积分' : '星币'} ${amount ?? 0}`

// 求购卡名：加粗 + 品牌紫，数据库卡牌（带编号）额外显示编号徽章
const WantedCardName = ({ name, cardNo }: { name?: string; cardNo?: string }) => (
  <span className="inline-flex items-center gap-1.5 flex-wrap">
    <span className="font-bold text-violet-700 text-[0.95em]">{name || '未指定卡牌'}</span>
    {cardNo && (
      <Badge variant="outline" className="border-violet-300 bg-violet-50 text-violet-600 text-[11px] font-semibold px-1.5 py-0">
        编号 {cardNo}
      </Badge>
    )}
  </span>
)

// 求购/货品配图：加载失败降级为占位，点击缩略图查看原图
const BountyImage = ({ src, alt, className = 'h-12 w-9' }: { src?: string; alt?: string; className?: string }) => {
  const [failed, setFailed] = useState(false)
  if (!src || failed) {
    return <div className={`${className} flex shrink-0 items-center justify-center rounded border border-dashed border-gray-300 bg-gray-50 text-[9px] text-gray-400`}>无图</div>
  }
  return (
    <a href={src} target="_blank" rel="noreferrer" className="shrink-0">
      <img
        src={src}
        alt={alt || '求购图片'}
        loading="lazy"
        onError={() => setFailed(true)}
        className={`${className} rounded border bg-white object-contain`}
      />
    </a>
  )
}

const BountyCard = ({
  bounty, onAccept, onSubmitProof, onClaim, guild = false,
}: {
  bounty: Bounty
  onAccept: (bounty: Bounty, itemIndex?: number) => void
  onSubmitProof: (bounty: Bounty, submissionId?: string) => void
  onClaim: (bounty: Bounty) => void
  guild?: boolean
}) => {
  const progress = bounty.userProgress?.progress || 0
  const target = bounty.target?.value || 1
  const percentage = Math.min((progress / target) * 100, 100)
  const userStatus = bounty.userProgress?.status || 'available'
  const isBuyout = bounty.type === 'buyout'
  const isBatch = bounty.type === 'batch'
  const isConsign = bounty.type === 'consign'
  const isShareBased = isBatch || isConsign
  const isClaimed = userStatus === 'claimed'
  const isCompleted = userStatus === 'completed'
  const isInProgress = ['accepted', 'in-progress'].includes(userStatus)
  const canSubmit = (isBuyout || isConsign) && ['accepted', 'rejected'].includes(userStatus)
  const userShares = bounty.userShares || []
  const shares = bounty.shareStats || []
  const currency = bounty.escrow?.currency
  const rewardPerPerson = bounty.consign?.rewardPerPerson ?? shares[0]?.unitReward ?? 0
  const consignSlots = bounty.consign?.quantity ?? 0

  return (
    <Card className={`transition-all duration-300 hover:shadow-lg ${guild ? 'guild-scroll' : ''}`}>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            {isConsign ? <PackageOpen className="w-5 h-5 text-emerald-600" /> : isBatch ? <Layers className="w-5 h-5 text-indigo-500" /> : isBuyout ? <Target className="w-5 h-5 text-purple-500" /> : <ScrollText className="w-5 h-5 text-gray-500" />}
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <CardTitle className="text-lg">{bounty.title}</CardTitle>
                <Badge variant={isConsign ? 'default' : isBatch ? 'default' : isBuyout ? 'default' : 'secondary'} className={isConsign ? 'bg-emerald-600' : ''}>
                  {isConsign ? '代售任务' : isBatch ? '批量买取' : isBuyout ? '实体单卡买取' : '任务悬赏'}
                </Badge>
                {isConsign && <Badge variant="outline" className="border-emerald-300 text-emerald-600 text-[11px]">仅指定可见</Badge>}
              </div>
              <CardDescription>{bounty.description}</CardDescription>
            </div>
          </div>
          <div className="flex flex-col items-end gap-1">
            <Badge className="bg-amber-100 text-amber-700">
              {isShareBased ? `${formatReward(currency, rewardPerPerson)}/份` : formatReward(currency, bounty.escrow?.amount ?? bounty.rewards?.coins ?? bounty.rewards?.points ?? 0)}
            </Badge>
            {isBatch && <span className="text-xs text-gray-500">{shares.reduce((s, x) => s + x.remaining, 0)} 份可接取</span>}
            {isConsign && <span className="text-xs text-gray-500">{consignSlots - (shares[0]?.taken || 0)}/{consignSlots} 名额</span>}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {isBatch && (
            <>
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 space-y-2">
                <div className="text-sm font-medium text-indigo-800">求购清单</div>
                {shares.map((item) => (
                  <div key={item.index} className="flex items-center justify-between gap-2 text-sm flex-wrap">
                    <div className="flex items-start gap-2">
                      <BountyImage src={item.image} alt={item.cardName} className="h-10 w-7" />
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <WantedCardName name={item.cardName} cardNo={item.cardNo} />
                        </div>
                        <span className="text-gray-500">
                          {item.quantity} 份 · 每份 {formatReward(currency, item.unitReward)}
                        </span>
                        <div className="text-xs text-gray-500">已接取 {item.taken} · 已完成 {item.completed} · 剩余 {item.remaining}</div>
                      </div>
                    </div>
                    {item.remaining > 0 && bounty.eligible !== false && (
                      <Button size="sm" onClick={() => onAccept(bounty, item.index)} className="bg-purple-500 hover:bg-purple-600">
                        <Sword className="w-4 h-4 mr-1" />接取一份
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              {userShares.length > 0 && (
                <div className="space-y-2">
                  <div className="text-sm font-medium">我的份额</div>
                  {userShares.map((share) => (
                    <div key={share._id} className="flex items-center justify-between gap-2 border rounded-lg px-3 py-2 text-sm">
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <WantedCardName name={shares[share.itemIndex || 0]?.cardName || `条目 ${(share.itemIndex || 0) + 1}`} cardNo={shares[share.itemIndex || 0]?.cardNo} />
                        </div>
                        <span className="text-gray-500">{getStatusLabel(share.status)} · {formatReward(share.currency || currency, share.shareReward)}</span>
                        {share.note && <div className="text-xs text-gray-500">凭证：{share.note}</div>}
                      </div>
                      {['accepted', 'rejected'].includes(share.status) && (
                        <Button size="sm" onClick={() => onSubmitProof(bounty, share._id)}>
                          <Send className="w-3 h-3 mr-1" />提交凭证
                        </Button>
                      )}
                      {share.status === 'submitted' && <span className="text-blue-600 text-xs">待发布者确认</span>}
                    </div>
                  ))}
                </div>
              )}
              {shares.length > 0 && shares.every(x => x.remaining <= 0) && <p className="text-sm text-gray-500">所有份额已被接取</p>}
            </>
          )}

          {isBuyout && bounty.buyout && (
            <div className="rounded-lg border border-purple-200 bg-purple-50/60 p-3 text-sm">
              <div className="flex items-start gap-3">
                <BountyImage src={bounty.buyout.image} alt={bounty.buyout.cardName} className="h-16 w-11" />
                <div className="flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-medium text-purple-800">求购：</span>
                    <WantedCardName name={bounty.buyout.cardName} cardNo={bounty.buyout.cardNo} />
                  </div>
                  <div className="text-gray-600">
                    {bounty.buyout.gameType && <>游戏 {bounty.buyout.gameType} · </>}
                    数量 {bounty.buyout.quantity || 1}
                  </div>
                  {bounty.buyout.note && <div className="text-gray-600">备注：{bounty.buyout.note}</div>}
                </div>
              </div>
            </div>
          )}

          {isConsign && bounty.consign && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-sm">
              <div className="flex items-start gap-3">
                <BountyImage src={bounty.consign.image} alt={bounty.consign.itemName} className="h-16 w-11" />
                <div className="flex-1 space-y-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-medium text-emerald-800">代售货品：</span>
                    <span className="font-bold text-emerald-900">{bounty.consign.itemName || '未命名货品'}</span>
                    <Badge variant="outline" className="border-emerald-300 text-emerald-700 text-[11px]">
                      {bounty.consign.itemType === 'box' ? '盒/整箱' : bounty.consign.itemType === 'other' ? '其他' : '单卡'}
                    </Badge>
                  </div>
                  <div className="text-gray-600">
                    {consignSlots} 个代售名额 · 每份赏金 {formatReward(currency, rewardPerPerson)} · 已接取 {shares[0]?.taken || 0}
                  </div>
                  {bounty.consign.note && <div className="text-gray-600">备注：{bounty.consign.note}</div>}
                </div>
              </div>
            </div>
          )}

          {!isBuyout && !isShareBased && isInProgress && (
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">进度</span>
                <span className="font-medium">{progress} / {target}</span>
              </div>
              <Progress value={percentage} className="h-2" />
            </div>
          )}

          {!isShareBased && bounty.userProgress?.note && (
            <div className="text-sm text-gray-500">我的凭证：{bounty.userProgress.note}</div>
          )}

          {isConsign && (
            <div className="space-y-2">
              {userShares.length > 0 && (
                <div className="space-y-2">
                  <div className="text-sm font-medium">我的代售</div>
                  {userShares.map((share) => (
                    <div key={share._id} className="flex items-center justify-between gap-2 border rounded-lg px-3 py-2 text-sm">
                      <div>
                        <span className="text-gray-500">{getStatusLabel(share.status)} · {formatReward(share.currency || currency, share.shareReward)}</span>
                        {share.note && <div className="text-xs text-gray-500">凭证：{share.note}</div>}
                      </div>
                      {['accepted', 'rejected'].includes(share.status) && (
                        <Button size="sm" onClick={() => onSubmitProof(bounty, share._id)}>
                          <Send className="w-3 h-3 mr-1" />提交凭证
                        </Button>
                      )}
                      {share.status === 'submitted' && <span className="text-blue-600 text-xs">待发布者确认</span>}
                    </div>
                  ))}
                </div>
              )}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-sm text-gray-500">
                  {bounty.totalParticipants || 0} 人接取 · {bounty.totalCompleted || 0} 人完成
                </div>
                {isClaimed || isCompleted ? (
                  <div className="flex items-center gap-2 text-green-600"><CheckCircle2 className="w-5 h-5" /><span className="font-medium">已完成</span></div>
                ) : userStatus === 'submitted' ? (
                  <div className="flex items-center gap-2 text-blue-600"><Clock className="w-5 h-5" />待发布者确认</div>
                ) : isInProgress ? (
                  <div className="flex items-center gap-2 text-blue-600"><Clock className="w-5 h-5" />{getStatusLabel(userStatus)}</div>
                ) : bounty.eligible !== false && (shares[0]?.remaining ?? consignSlots) > 0 ? (
                  <Button onClick={() => onAccept(bounty)} className="bg-emerald-600 hover:bg-emerald-700">
                    <Sword className="w-4 h-4 mr-2" />接取代售
                  </Button>
                ) : (
                  <div className="text-sm text-gray-400">{bounty.eligibilityReason || '不可接取'}</div>
                )}
              </div>
            </div>
          )}

          {!isShareBased && (
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-sm text-gray-500">
                {bounty.totalParticipants || 0} 人参与 · {bounty.totalCompleted || 0} 人完成
              </div>
              {isClaimed || (isBuyout && isCompleted) ? (
                <div className="flex items-center gap-2 text-green-600">
                  <CheckCircle2 className="w-5 h-5" />
                  <span className="font-medium">已完成</span>
                </div>
              ) : !isBuyout && isCompleted ? (
                <Button onClick={() => onClaim(bounty)} className="bg-yellow-500 hover:bg-yellow-600">领取奖励</Button>
              ) : canSubmit ? (
                <Button onClick={() => onSubmitProof(bounty)} className="bg-purple-500 hover:bg-purple-600">
                  <Send className="w-4 h-4 mr-2" />提交凭证
                </Button>
              ) : userStatus === 'submitted' ? (
                <div className="flex items-center gap-2 text-blue-600">
                  <Clock className="w-5 h-5" />待发布者确认
                </div>
              ) : isInProgress ? (
                <div className="flex items-center gap-2 text-blue-600">
                  <Clock className="w-5 h-5" />{getStatusLabel(userStatus)}
                </div>
              ) : bounty.eligible !== false ? (
                <Button onClick={() => onAccept(bounty)} className="bg-purple-500 hover:bg-purple-600">
                  <Sword className="w-4 h-4 mr-2" />接取悬赏
                </Button>
              ) : (
                <div className="text-sm text-gray-400">{bounty.eligibilityReason}</div>
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export function BountiesPage() {
  const { user, setUser } = useAuth()
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin'
  const isSuperadmin = user?.role === 'superadmin'
  const queryClient = useQueryClient()
  const [publishOpen, setPublishOpen] = useState(false)
  const theme = useTheme() // 悬赏令样式并入全站主题（标准风格 / Q版糖果风格）
  const [publishMode, setPublishMode] = useState<'single' | 'batch' | 'consign'>('single')
  const [form, setForm] = useState<PublishForm>(emptyForm)
  const [batchItems, setBatchItems] = useState<BatchItem[]>([{ ...emptyBatchItem }])
  const [consignForm, setConsignForm] = useState<ConsignForm>(emptyConsignForm)
  const [proofBounty, setProofBounty] = useState<Bounty | null>(null)
  const [proofSubmissionId, setProofSubmissionId] = useState<string | undefined>(undefined)
  const [proofNote, setProofNote] = useState('')
  const [proofImages, setProofImages] = useState('')
  const [reviewTarget, setReviewTarget] = useState<{ bountyId: string; submissionId: string; action: 'confirm' | 'reject' } | null>(null)
  const [reviewNote, setReviewNote] = useState('')

  const { data: bountiesData, isLoading } = useQuery({
    queryKey: ['bounties'],
    queryFn: () => bountyService.getBounties(),
    refetchInterval: 30000,
  })
  const { data: publishedData } = useQuery({
    queryKey: ['bounties', 'published'],
    queryFn: () => bountyService.getPublishedBounties(),
  })
  // 代售任务的可见范围选择器（仅超级管理员需要）
  const { data: usersData } = useQuery({
    queryKey: ['bounties', 'eligible-users'],
    queryFn: () => authService.getUsers(),
    enabled: !!isSuperadmin && publishOpen,
  })
  const { data: teamsData } = useQuery({
    queryKey: ['bounties', 'eligible-teams'],
    queryFn: () => teamService.getAll({ limit: 200 }),
    enabled: !!isSuperadmin && publishOpen,
  })

  const bounties = (bountiesData?.data || []) as Bounty[]
  const published = (publishedData?.data || []) as any[]
  const isMine = (b: Bounty) => {
    const creator = b.createdBy as any
    const creatorId = creator && typeof creator === 'object' ? creator._id : creator
    return !!creatorId && !!user && String(creatorId) === String(user._id)
  }
  const hasShareStatus = (b: Bounty, statuses: string[]) =>
    (b.userShares || []).some((share: any) => statuses.includes(share.status)) ||
    (!b.userShares?.length && statuses.includes(b.userProgress?.status || ''))

  const availableBounties = bounties.filter(b => {
    if (isMine(b)) return false
    if (b.type === 'batch') return b.eligible !== false && (b.shareStats || []).some(x => x.remaining > 0)
    if (b.type === 'buyout' && (b.totalParticipants || 0) > 0 && !b.userProgress) return false
    return !b.userProgress || ['available', 'rejected'].includes(b.userProgress.status)
  })
  const activeBounties = bounties.filter(b => hasShareStatus(b, ['accepted', 'in-progress', 'submitted', 'completed']))
  // 已完成页只展示已领取(claimed)的，避免与进行中页的 completed 状态重复
  const completedBounties = bounties.filter(b => hasShareStatus(b, ['claimed']))

  const refreshUser = async () => {
    if (!setUser) return
    try {
      const profile = await authService.getProfile()
      setUser(profile.data)
      authService.setAuth(localStorage.getItem('token'), profile.data)
    } catch { /* 忽略刷新失败 */ }
  }

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['bounties'] })
    queryClient.invalidateQueries({ queryKey: ['bounties', 'published'] })
  }

  const batchTotal = batchItems.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unitReward) || 0), 0)
  const guildBoardClass = theme === 'guild' ? 'guild-board' : ''

  const publishMutation = useMutation({
    mutationFn: () => {
      if (publishMode === 'consign') {
        return bountyService.publishConsignBounty({
          title: form.title,
          description: form.description,
          currency: form.currency,
          amount: form.amount,
          quantity: consignForm.quantity,
          consign: {
            itemName: consignForm.itemName,
            itemType: consignForm.itemType,
            note: consignForm.note,
            image: consignForm.image,
          },
          allowedUsers: consignForm.allowedUsers,
          requiredTeams: consignForm.requiredTeams,
        })
      }
      return publishMode === 'batch'
        ? bountyService.publishBatchBounty({
          title: form.title,
          description: form.description,
          currency: form.currency,
          items: batchItems,
        })
        : bountyService.publishBounty({
          title: form.title,
          description: form.description,
          currency: form.currency,
          amount: form.amount,
          buyout: {
            cardName: form.cardName,
            cardNo: form.cardNo,
            gameType: form.gameType,
            condition: form.condition,
            quantity: form.quantity,
            image: form.image,
          },
        })
    },
    onSuccess: async (response) => {
      setPublishOpen(false)
      setForm(emptyForm)
      setBatchItems([{ ...emptyBatchItem }])
      setConsignForm(emptyConsignForm)
      setPublishMode('single')
      await refreshUser()
      invalidate()
      toast.success(response?.message || '悬赏发布成功，赏金已托管')
    },
    onError: (error: any) => toast.error(error.response?.data?.message || '发布失败'),
  })

  const acceptMutation = useMutation({
    mutationFn: ({ bountyId, itemIndex }: { bountyId: string; itemIndex?: number }) =>
      bountyService.acceptBounty(bountyId, itemIndex),
    onSuccess: () => { invalidate(); toast.success('接取成功，请联系发布者完成线下交易') },
    onError: (error: any) => toast.error(error.response?.data?.message || '接取失败'),
  })

  const submitMutation = useMutation({
    mutationFn: () => bountyService.submitProof(proofBounty!._id, {
      note: proofNote,
      proofImages: proofImages.split(/[\n,，]/).map(s => s.trim()).filter(Boolean),
      submissionId: proofSubmissionId,
    }),
    onSuccess: () => {
      setProofBounty(null); setProofSubmissionId(undefined); setProofNote(''); setProofImages('')
      invalidate(); toast.success('凭证已提交，等待发布者确认')
    },
    onError: (error: any) => toast.error(error.response?.data?.message || '提交失败'),
  })

  const reviewMutation = useMutation({
    mutationFn: () => reviewTarget!.action === 'confirm'
      ? bountyService.confirmBounty(reviewTarget!.bountyId, { submissionId: reviewTarget!.submissionId, reviewNote })
      : bountyService.rejectBounty(reviewTarget!.bountyId, { submissionId: reviewTarget!.submissionId, reviewNote }),
    onSuccess: async (response) => {
      setReviewTarget(null)
      setReviewNote('')
      await refreshUser()
      invalidate()
      toast.success(response?.message || '操作成功')
    },
    onError: (error: any) => toast.error(error.response?.data?.message || '操作失败'),
  })

  const cancelMutation = useMutation({
    mutationFn: (bountyId: string) => bountyService.cancelBounty(bountyId),
    onSuccess: async (response) => { await refreshUser(); invalidate(); toast.success(response?.message || '已取消并退款') },
    onError: (error: any) => toast.error(error.response?.data?.message || '取消失败'),
  })

  const claimMutation = useMutation({
    mutationFn: (bountyId: string) => bountyService.claimReward(bountyId),
    onSuccess: async () => { await refreshUser(); invalidate(); toast.success('奖励领取成功') },
    onError: (error: any) => toast.error(error.response?.data?.message || '领取失败'),
  })

  const openProof = (bounty: Bounty, submissionId?: string) => {
    setProofBounty(bounty)
    setProofSubmissionId(submissionId)
    setProofNote('')
    setProofImages('')
  }

  const field = (key: keyof PublishForm, label: string, placeholder = '') => (
    <div className="space-y-1">
      <label className="text-sm font-medium">{label}</label>
      <Input
        value={String(form[key])}
        placeholder={placeholder}
        onChange={e => setForm(prev => ({ ...prev, [key]: e.target.value }))}
      />
    </div>
  )

  const updateBatchItem = (index: number, key: keyof BatchItem, value: string | number) => {
    setBatchItems(prev => prev.map((item, i) => i === index ? { ...item, [key]: value } : item))
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 flex items-center gap-2">
            <Sword className="w-8 h-8 text-purple-600" />悬赏令
          </h1>
          <p className="text-gray-500">发布实体单卡或批量买取悬赏，接取后线下交易，由发布者确认完成</p>
        </div>
        <div className="flex items-center gap-3">
          {user && (
            <div className="flex items-center gap-3 bg-yellow-50 px-4 py-2 rounded-lg text-sm">
              <Award className="w-5 h-5 text-yellow-600" />
              <span className="text-yellow-700">Lv.{user.level}</span>
              <span className="text-amber-700">星币 {user.coins ?? 0}</span>
              <span className="text-green-700">积分 {user.points ?? 0}</span>
            </div>
          )}
          {isAdmin ? (
            <Button variant="premium" onClick={() => setPublishOpen(true)}>
              <Plus className="w-4 h-4 mr-2" />发布悬赏
            </Button>
          ) : (
            <span className="text-sm text-gray-500">仅管理员可发布悬赏</span>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="text-center py-12">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-gray-900 mx-auto" />
          <p className="mt-4 text-gray-500">加载中...</p>
        </div>
      ) : (
        <Tabs defaultValue="available" className="space-y-6">
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="available">可接取 ({availableBounties.length})</TabsTrigger>
            <TabsTrigger value="active">进行中 ({activeBounties.length})</TabsTrigger>
            <TabsTrigger value="completed">已完成 ({completedBounties.length})</TabsTrigger>
            <TabsTrigger value="published">我发布的 ({published.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="available" className={`space-y-4 ${guildBoardClass}`}>
            {availableBounties.length === 0 ? (
              <Card className={theme === 'guild' ? 'guild-scroll' : ''}><CardContent className="p-8 text-center text-gray-500">暂无可接取的悬赏令</CardContent></Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {availableBounties.map(b => (
                  <BountyCard key={b._id} bounty={b} guild={theme === 'guild'}
                    onAccept={(bounty, itemIndex) => acceptMutation.mutate({ bountyId: bounty._id, itemIndex })}
                    onSubmitProof={openProof} onClaim={b => claimMutation.mutate(b._id)} />
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="active" className={`space-y-4 ${guildBoardClass}`}>
            {activeBounties.length === 0 ? (
              <Card className={theme === 'guild' ? 'guild-scroll' : ''}><CardContent className="p-8 text-center text-gray-500">暂无进行中的悬赏令</CardContent></Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {activeBounties.map(b => (
                  <BountyCard key={b._id} bounty={b} guild={theme === 'guild'}
                    onAccept={(bounty, itemIndex) => acceptMutation.mutate({ bountyId: bounty._id, itemIndex })}
                    onSubmitProof={openProof} onClaim={b => claimMutation.mutate(b._id)} />
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="completed" className={`space-y-4 ${guildBoardClass}`}>
            {completedBounties.length === 0 ? (
              <Card className={theme === 'guild' ? 'guild-scroll' : ''}><CardContent className="p-8 text-center text-gray-500">暂无已完成的悬赏令</CardContent></Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {completedBounties.map(b => (
                  <BountyCard key={b._id} bounty={b} guild={theme === 'guild'} onAccept={(bounty, itemIndex) => acceptMutation.mutate({ bountyId: bounty._id, itemIndex })} onSubmitProof={openProof} onClaim={b => claimMutation.mutate(b._id)} />
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="published" className={`space-y-4 ${guildBoardClass}`}>
            {published.length === 0 ? (
              <Card className={theme === 'guild' ? 'guild-scroll' : ''}><CardContent className="p-8 text-center text-gray-500">你还没有发布过买取悬赏</CardContent></Card>
            ) : published.map((b: any) => {
              const total = b.escrow?.amount || 0
              const refunded = b.escrow?.refundedAmount || 0
              return (
                <Card key={b._id} className={theme === 'guild' ? 'guild-scroll' : ''}>
                  <CardHeader>
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div>
                        <CardTitle className="flex items-center gap-2 flex-wrap">
                          {b.title}
                          <Badge variant={b.isActive ? 'default' : 'secondary'}>{b.isActive ? '招募中' : '已结束'}</Badge>
                          {b.type === 'batch' && <Badge variant="outline">批量买取</Badge>}
                          {b.type === 'consign' && <Badge className="bg-emerald-600">代售任务 · 仅指定可见</Badge>}
                        </CardTitle>
                        <CardDescription className="space-y-1">
                          {b.type === 'consign' ? (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <BountyImage src={b.consign?.image} alt={b.consign?.itemName} className="h-10 w-7" />
                              <span>代售</span>
                              <span className="font-bold text-emerald-700">{b.consign?.itemName || '代售货品'}</span>
                              <span>· {b.consign?.quantity || 1} 个名额 · 每份 {formatReward(b.escrow?.currency, b.consign?.rewardPerPerson || 0)}</span>
                            </div>
                          ) : b.type === 'batch' ? (
                            <div>{(b.shareStats || []).length} 种卡 · 托管 {formatReward(b.escrow?.currency, total)}</div>
                          ) : (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <BountyImage src={b.buyout?.image} alt={b.buyout?.cardName} className="h-10 w-7" />
                              <span>求购</span>
                              <WantedCardName name={b.buyout?.cardName} cardNo={b.buyout?.cardNo} />
                            </div>
                          )}
                          <div>
                            托管 {formatReward(b.escrow?.currency, total)}
                            {refunded > 0 && <> · 已退 {formatReward(b.escrow?.currency, refunded)}</>}
                          </div>
                        </CardDescription>
                      </div>
                      {b.isActive && refunded < total && (
                        <Button variant="destructive" size="sm" onClick={() => cancelMutation.mutate(b._id)}>取消并退款</Button>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {b.type === 'batch' && (b.shareStats || []).map((item: any) => (
                      <div key={item.index} className="flex items-start gap-2 rounded-md bg-muted/50 px-3 py-2 text-sm">
                        <BountyImage src={item.image} alt={item.cardName} className="h-10 w-7" />
                        <div className="space-y-1">
                          <WantedCardName name={item.cardName} cardNo={item.cardNo} />
                          <div className="text-gray-500">
                            每份 {formatReward(b.escrow?.currency, item.unitReward)} ·
                            已接取 {item.taken}/{item.quantity} · 已完成 {item.completed}
                          </div>
                        </div>
                      </div>
                    ))}
                    {(b.participants || []).length === 0 && <p className="text-sm text-gray-500">暂无参与者</p>}
                    {(b.participants || []).map((p: any) => (
                      <div key={p.id} className="flex items-center justify-between gap-3 border rounded-lg px-3 py-2 text-sm">
                        <div>
                          <span className="font-medium">{p.userId?.username || '用户'}</span>
                          <span className="ml-2 text-gray-500">{getStatusLabel(p.status)}</span>
                          {['batch', 'consign'].includes(b.type) && (
                            <span className="ml-2 text-gray-500">
                              {b.type === 'batch' && <WantedCardName name={b.shareStats?.[p.itemIndex || 0]?.cardName || `条目 ${(p.itemIndex || 0) + 1}`} cardNo={b.shareStats?.[p.itemIndex || 0]?.cardNo} />}
                              {' · '}{formatReward(p.currency, p.shareReward)}
                            </span>
                          )}
                          {p.note && <div className="text-gray-500">凭证：{p.note}</div>}
                          {p.reviewNote && <div className="text-gray-500">审核备注：{p.reviewNote}</div>}
                        </div>
                        {p.status === 'submitted' && (
                          <div className="flex gap-2">
                            <Button size="sm" onClick={() => { setReviewTarget({ bountyId: b._id, submissionId: p.id, action: 'confirm' }); setReviewNote('') }}>确认完成</Button>
                            <Button size="sm" variant="outline" onClick={() => { setReviewTarget({ bountyId: b._id, submissionId: p.id, action: 'reject' }); setReviewNote('') }}>驳回</Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )
            })}
          </TabsContent>
        </Tabs>
      )}

      {/* 发布悬赏 */}
      <Dialog open={publishOpen} onOpenChange={setPublishOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{publishMode === 'consign' ? '发布代售任务' : '发布悬赏'}</DialogTitle>
            <DialogDescription>
              {publishMode === 'consign'
                ? '委托指定玩家/战队线下代售货品；赏金按名额托管，由你确认完成后逐份发放。'
                : '赏金将在发布时从你的账号扣除并托管；由你确认完成后发放给接取者。'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
            <div className="flex gap-2 flex-wrap">
              <Button variant={publishMode === 'single' ? 'default' : 'outline'} size="sm" onClick={() => setPublishMode('single')}>单卡买取</Button>
              <Button variant={publishMode === 'batch' ? 'default' : 'outline'} size="sm" onClick={() => setPublishMode('batch')}>
                <Layers className="w-4 h-4 mr-1" />批量买取
              </Button>
              {isSuperadmin && (
                <Button variant={publishMode === 'consign' ? 'default' : 'outline'} size="sm" onClick={() => setPublishMode('consign')}>
                  <PackageOpen className="w-4 h-4 mr-1" />代售任务
                </Button>
              )}
            </div>
            {field('title', '悬赏标题', '例如：求购闪卡版XX')}
            <div className="space-y-1">
              <label className="text-sm font-medium">说明</label>
              <Input value={form.description} onChange={e => setForm(prev => ({ ...prev, description: e.target.value }))} placeholder="交易方式、地点等" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-sm font-medium">币种</label>
                <select value={form.currency} onChange={e => setForm(prev => ({ ...prev, currency: e.target.value as 'coins' | 'points' }))} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                  <option value="coins">星币</option>
                  <option value="points">积分</option>
                </select>
              </div>
              <div className="text-sm text-gray-500 self-end">
                当前余额：星币 {user?.coins ?? 0} · 积分 {user?.points ?? 0}
              </div>
            </div>

            {publishMode === 'single' ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-sm font-medium">卡牌名称</label>
                    <CardNameAutocomplete
                      value={form.cardName}
                      gameType={matchGameType(form.gameType)}
                      onChange={v => setForm(prev => ({ ...prev, cardName: v }))}
                      onSelect={(card: CardMatch) => setForm(prev => ({
                        ...prev, cardName: card.itemName, cardNo: card.itemNo,
                        gameType: card.gameType || prev.gameType,
                        image: card.image || '',
                      }))}
                    />
                  </div>
                  {field('cardNo', '卡牌编号')}
                  <div className="space-y-1">
                    <label className="text-sm font-medium">游戏</label>
                    <select
                      value={form.gameType}
                      onChange={e => setForm(prev => ({ ...prev, gameType: e.target.value }))}
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="">选择游戏</option>
                      {BOUNTY_GAME_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-sm font-medium">数量</label>
                    <Input type="number" min={1} placeholder="需求份数" value={form.quantity} onChange={e => setForm(prev => ({ ...prev, quantity: e.target.value === '' ? '' : Number(e.target.value) }))} />
                  </div>
                  {field('amount', '赏金数量', '每份赏金')}
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium">参考图片地址（可选，选卡自动带出）</label>
                  <Input value={form.image} onChange={e => setForm(prev => ({ ...prev, image: e.target.value }))} placeholder="https://... 或 /uploads/...，可填实体卡实拍" />
                </div>
              </>
            ) : publishMode === 'consign' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-sm font-medium">货品名称</label>
                    <Input value={consignForm.itemName} onChange={e => setConsignForm(prev => ({ ...prev, itemName: e.target.value }))} placeholder="例如：星辉补充包 第3弹" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium">货品类型</label>
                    <select value={consignForm.itemType} onChange={e => setConsignForm(prev => ({ ...prev, itemType: e.target.value as ConsignForm['itemType'] }))} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                      <option value="card">单卡</option>
                      <option value="box">盒 / 整箱</option>
                      <option value="other">其他</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-sm font-medium">代售名额</label>
                    <Input type="number" min={1} max={50} value={consignForm.quantity} onChange={e => setConsignForm(prev => ({ ...prev, quantity: e.target.value === '' ? '' : Number(e.target.value) }))} />
                  </div>
                  {field('amount', '每份赏金', '接取者完成一份的赏金')}
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium">货品备注（可选）</label>
                  <Input value={consignForm.note} onChange={e => setConsignForm(prev => ({ ...prev, note: e.target.value }))} placeholder="交易方式、注意事项等" />
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium">货品图片地址（可选）</label>
                  <Input value={consignForm.image} onChange={e => setConsignForm(prev => ({ ...prev, image: e.target.value }))} placeholder="https://... 或 /uploads/..." />
                </div>

                <div className="rounded-lg border p-3 space-y-3">
                  <div className="text-sm font-medium">指定可见范围 <span className="text-xs text-gray-500">（玩家 / 战队二选一或都选；都不选则所有人可见，但不建议）</span></div>
                  <div className="space-y-1">
                    <label className="text-sm text-gray-600">指定玩家</label>
                    <div className="max-h-28 overflow-y-auto grid grid-cols-2 gap-1 rounded-md border p-2">
                      {(usersData?.data || []).length === 0 && <span className="text-xs text-gray-400 col-span-2">加载中或无玩家</span>}
                      {(usersData?.data || []).map((u: any) => (
                        <label key={u._id} className="flex items-center gap-1.5 text-sm cursor-pointer">
                          <input type="checkbox" checked={consignForm.allowedUsers.includes(u._id)}
                            onChange={e => setConsignForm(prev => ({
                              ...prev,
                              allowedUsers: e.target.checked ? [...prev.allowedUsers, u._id] : prev.allowedUsers.filter(id => id !== u._id)
                            }))} />
                          <span className="truncate">{u.username || u.email}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm text-gray-600">指定战队</label>
                    <div className="max-h-28 overflow-y-auto grid grid-cols-2 gap-1 rounded-md border p-2">
                      {(teamsData?.data || []).length === 0 && <span className="text-xs text-gray-400 col-span-2">加载中或无战队</span>}
                      {(teamsData?.data || []).map((t: any) => (
                        <label key={t._id} className="flex items-center gap-1.5 text-sm cursor-pointer">
                          <input type="checkbox" checked={consignForm.requiredTeams.includes(t._id)}
                            onChange={e => setConsignForm(prev => ({
                              ...prev,
                              requiredTeams: e.target.checked ? [...prev.requiredTeams, t._id] : prev.requiredTeams.filter(id => id !== t._id)
                            }))} />
                          <span className="truncate">{t.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="text-sm font-medium text-emerald-700">
                  合计托管：{formatReward(form.currency, (Number(consignForm.quantity) || 0) * (Number(form.amount) || 0))}（{(Number(consignForm.quantity) || 0)} 份 × {Number(form.amount) || 0}/份）
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">求购清单（不同卡 / 每种多份）</span>
                  <Button size="sm" variant="outline" onClick={() => setBatchItems(prev => [...prev, { ...emptyBatchItem }])}>
                    <Plus className="w-3 h-3 mr-1" />添加卡牌
                  </Button>
                </div>
                {batchItems.map((item, index) => (
                  <div key={index} className="rounded-lg border p-3 space-y-2">
                    <div className="flex justify-between text-sm font-medium">
                      <span>条目 {index + 1}</span>
                      {batchItems.length > 1 && (
                        <Button size="sm" variant="ghost" onClick={() => setBatchItems(prev => prev.filter((_, i) => i !== index))}>
                          <Trash2 className="w-3 h-3" />移除
                        </Button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <CardNameAutocomplete
                        placeholder="卡牌名称（自动匹配）"
                        value={item.cardName}
                        gameType={matchGameType(item.gameType)}
                        onChange={v => updateBatchItem(index, 'cardName', v)}
                        onSelect={(card: CardMatch) => setBatchItems(prev => prev.map((it, i) => i === index ? {
                          ...it, cardName: card.itemName, cardNo: card.itemNo,
                          gameType: card.gameType || it.gameType,
                          image: card.image || '',
                        } : it))}
                      />
                      <Input placeholder="卡牌编号" value={item.cardNo} onChange={e => updateBatchItem(index, 'cardNo', e.target.value)} />
                      <select
                        value={item.gameType}
                        onChange={e => updateBatchItem(index, 'gameType', e.target.value)}
                        className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                      >
                        <option value="">选择游戏</option>
                        {BOUNTY_GAME_OPTIONS.map(opt => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                      <Input type="number" min={1} max={50} placeholder="需求份数" value={item.quantity} onChange={e => updateBatchItem(index, 'quantity', e.target.value === '' ? '' : Number(e.target.value))} />
                      <Input type="number" min={1} placeholder="每份赏金" value={item.unitReward} onChange={e => updateBatchItem(index, 'unitReward', e.target.value === '' ? '' : Number(e.target.value))} />
                      <Input className="col-span-2" placeholder="参考图片地址（可选，选卡自动带出）" value={item.image} onChange={e => updateBatchItem(index, 'image', e.target.value)} />
                    </div>
                  </div>
                ))}
                <div className="text-sm font-medium text-amber-700">
                  合计托管：{formatReward(form.currency, batchTotal)}（每种卡可被多人分次接取）
                </div>
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setPublishOpen(false)}>取消</Button>
            <Button
              onClick={() => publishMutation.mutate()}
              disabled={publishMutation.isPending || (
                publishMode === 'batch'
                  ? (batchTotal <= 0 || batchItems.some(x => !x.cardName.trim()))
                  : publishMode === 'consign'
                    ? (!consignForm.itemName.trim() || !form.amount || !consignForm.quantity ||
                       (consignForm.allowedUsers.length === 0 && consignForm.requiredTeams.length === 0))
                    : (!form.amount || !form.cardName.trim())
              )}
            >
              {publishMutation.isPending ? '发布中...' : '发布并扣除赏金'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 提交凭证 */}
      <Dialog open={!!proofBounty} onOpenChange={open => !open && setProofBounty(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>提交完成凭证</DialogTitle>
            <DialogDescription>悬赏：{proofBounty?.title}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-sm font-medium">交易说明 / 凭证备注</label>
              <Input value={proofNote} onChange={e => setProofNote(e.target.value)} placeholder="例如：已完成线下交易，卡号 XXX" />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">凭证图片地址（每行一个，可选）</label>
              <textarea
                value={proofImages}
                onChange={e => setProofImages(e.target.value)}
                placeholder="https://..."
                className="w-full min-h-20 rounded-md border border-input bg-background p-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3">
            <Button variant="outline" onClick={() => setProofBounty(null)}>取消</Button>
            <Button onClick={() => submitMutation.mutate()} disabled={submitMutation.isPending}>
              {submitMutation.isPending ? '提交中...' : '提交凭证'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 发布者确认 / 驳回 */}
      <Dialog open={!!reviewTarget} onOpenChange={open => !open && setReviewTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{reviewTarget?.action === 'confirm' ? '确认完成并发放赏金' : '驳回凭证'}</DialogTitle>
            <DialogDescription>{reviewTarget?.action === 'confirm' ? '确认后该份额赏金将立即发放给接取者，不可撤销。' : '驳回后接取者可以重新提交凭证。'}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label className="text-sm font-medium">审核备注（可选）</label>
            <Input value={reviewNote} onChange={e => setReviewNote(e.target.value)} placeholder="填写确认或驳回原因" />
          </div>
          <div className="flex justify-end gap-2 pt-3">
            <Button variant="outline" onClick={() => setReviewTarget(null)}>取消</Button>
            <Button variant={reviewTarget?.action === 'confirm' ? 'default' : 'destructive'} onClick={() => reviewMutation.mutate()} disabled={reviewMutation.isPending}>
              {reviewMutation.isPending ? '处理中...' : reviewTarget?.action === 'confirm' ? '确认完成' : '驳回'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default BountiesPage
