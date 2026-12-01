import { useState } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { Trophy, Target, Zap, Coins, CheckCircle2, Clock, Star, Award, Sword, ScrollText, Plus, Send, XCircle } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { bountyService, type Bounty } from '@/services/api'
import { authService } from '@/services/auth'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'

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
  quantity: number
  currency: 'coins' | 'points'
  amount: number
}

const emptyForm: PublishForm = {
  title: '', description: '', cardName: '', cardNo: '', gameType: 'rune',
  condition: '', quantity: 1, currency: 'coins', amount: 0,
}

const BountyCard = ({
  bounty, onAccept, onSubmitProof, onClaim,
}: {
  bounty: Bounty
  onAccept: (bounty: Bounty) => void
  onSubmitProof: (bounty: Bounty) => void
  onClaim: (bounty: Bounty) => void
}) => {
  const progress = bounty.userProgress?.progress || 0
  const target = bounty.target?.value || 1
  const percentage = Math.min((progress / target) * 100, 100)
  const userStatus = bounty.userProgress?.status || 'available'
  const isBuyout = bounty.type === 'buyout'
  const isClaimed = userStatus === 'claimed'
  const isCompleted = userStatus === 'completed'
  const isInProgress = ['accepted', 'in-progress'].includes(userStatus)
  const canSubmit = isBuyout && ['accepted', 'rejected'].includes(userStatus)

  return (
    <Card className="transition-all duration-300 hover:shadow-lg">
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            {isBuyout ? <Target className="w-5 h-5 text-purple-500" /> : <ScrollText className="w-5 h-5 text-gray-500" />}
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <CardTitle className="text-lg">{bounty.title}</CardTitle>
                <Badge variant={isBuyout ? 'default' : 'secondary'}>{isBuyout ? '实体单卡买取' : '任务悬赏'}</Badge>
              </div>
              <CardDescription>{bounty.description}</CardDescription>
            </div>
          </div>
          <div className="flex flex-col items-end gap-1">
            <Badge className="bg-amber-100 text-amber-700">
              {bounty.escrow?.currency === 'points' ? '积分' : '星币'} {bounty.escrow?.amount ?? bounty.rewards?.coins ?? bounty.rewards?.points ?? 0}
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {isBuyout && bounty.buyout && (
            <div className="rounded-lg border border-purple-200 bg-purple-50/60 p-3 text-sm space-y-1">
              <div className="font-medium text-purple-800">求购：{bounty.buyout.cardName || '未指定卡牌'}</div>
              <div className="text-gray-600">
                {bounty.buyout.cardNo && <>编号 {bounty.buyout.cardNo} · </>}
                {bounty.buyout.gameType && <>游戏 {bounty.buyout.gameType} · </>}
                数量 {bounty.buyout.quantity || 1}
              </div>
              {bounty.buyout.note && <div className="text-gray-600">备注：{bounty.buyout.note}</div>}
            </div>
          )}

          {!isBuyout && isInProgress && (
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">进度</span>
                <span className="font-medium">{progress} / {target}</span>
              </div>
              <Progress value={percentage} className="h-2" />
            </div>
          )}

          {bounty.userProgress?.note && (
            <div className="text-sm text-gray-500">我的凭证：{bounty.userProgress.note}</div>
          )}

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
        </div>
      </CardContent>
    </Card>
  )
}

export function BountiesPage() {
  const { user, setUser } = useAuth()
  const queryClient = useQueryClient()
  const [publishOpen, setPublishOpen] = useState(false)
  const [form, setForm] = useState<PublishForm>(emptyForm)
  const [proofBounty, setProofBounty] = useState<Bounty | null>(null)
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

  const bounties = (bountiesData?.data || []) as Bounty[]
  const published = (publishedData?.data || []) as any[]
  const isMine = (b: Bounty) => {
    const creator = b.createdBy as any
    const creatorId = creator && typeof creator === 'object' ? creator._id : creator
    return !!creatorId && !!user && String(creatorId) === String(user._id)
  }
  const availableBounties = bounties.filter(b => {
    if (isMine(b)) return false
    if (b.type === 'buyout' && (b.totalParticipants || 0) > 0 && !b.userProgress) return false
    return !b.userProgress || ['available', 'rejected'].includes(b.userProgress.status)
  })
  const activeBounties = bounties.filter(b => b.userProgress && ['accepted', 'in-progress', 'submitted', 'completed'].includes(b.userProgress.status))
  const completedBounties = bounties.filter(b => ['claimed'].includes(b.userProgress?.status || '') || (b.type === 'buyout' && b.userProgress?.status === 'completed'))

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

  const publishMutation = useMutation({
    mutationFn: () => bountyService.publishBounty({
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
      },
    }),
    onSuccess: async () => {
      setPublishOpen(false)
      setForm(emptyForm)
      await refreshUser()
      invalidate()
      toast.success('悬赏发布成功，赏金已托管')
    },
    onError: (error: any) => toast.error(error.response?.data?.message || '发布失败'),
  })

  const acceptMutation = useMutation({
    mutationFn: (bountyId: string) => bountyService.acceptBounty(bountyId),
    onSuccess: () => { invalidate(); toast.success('接取成功，请联系发布者完成线下交易') },
    onError: (error: any) => toast.error(error.response?.data?.message || '接取失败'),
  })

  const submitMutation = useMutation({
    mutationFn: () => bountyService.submitProof(proofBounty!._id, {
      note: proofNote,
      proofImages: proofImages.split(/[\n,，]/).map(s => s.trim()).filter(Boolean),
    }),
    onSuccess: () => { setProofBounty(null); setProofNote(''); setProofImages(''); invalidate(); toast.success('凭证已提交，等待发布者确认') },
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

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 flex items-center gap-2">
            <Sword className="w-8 h-8 text-purple-600" />悬赏令
          </h1>
          <p className="text-gray-500">发布实体单卡买取悬赏，或接取他人悬赏完成线下交易</p>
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
          <Button variant="premium" onClick={() => setPublishOpen(true)}>
            <Plus className="w-4 h-4 mr-2" />发布悬赏
          </Button>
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

          <TabsContent value="available" className="space-y-4">
            {availableBounties.length === 0 ? (
              <Card><CardContent className="p-8 text-center text-gray-500">暂无可接取的悬赏令</CardContent></Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {availableBounties.map(b => (
                  <BountyCard key={b._id} bounty={b} onAccept={b => acceptMutation.mutate(b._id)} onSubmitProof={setProofBounty} onClaim={b => claimMutation.mutate(b._id)} />
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="active" className="space-y-4">
            {activeBounties.length === 0 ? (
              <Card><CardContent className="p-8 text-center text-gray-500">暂无进行中的悬赏令</CardContent></Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {activeBounties.map(b => (
                  <BountyCard key={b._id} bounty={b} onAccept={b => acceptMutation.mutate(b._id)} onSubmitProof={setProofBounty} onClaim={b => claimMutation.mutate(b._id)} />
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="completed" className="space-y-4">
            {completedBounties.length === 0 ? (
              <Card><CardContent className="p-8 text-center text-gray-500">暂无已完成的悬赏令</CardContent></Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {completedBounties.map(b => (
                  <BountyCard key={b._id} bounty={b} onAccept={() => {}} onSubmitProof={() => {}} onClaim={() => {}} />
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="published" className="space-y-4">
            {published.length === 0 ? (
              <Card><CardContent className="p-8 text-center text-gray-500">你还没有发布过买取悬赏</CardContent></Card>
            ) : published.map((b: any) => (
              <Card key={b._id}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <CardTitle className="flex items-center gap-2 flex-wrap">
                        {b.title}
                        <Badge variant={b.isActive ? 'default' : 'secondary'}>{b.isActive ? '招募中' : '已结束'}</Badge>
                      </CardTitle>
                      <CardDescription>
                        求购 {b.buyout?.cardName || '未指定'} · 托管 {b.escrow?.currency === 'points' ? '积分' : '星币'} {b.escrow?.amount || 0}
                      </CardDescription>
                    </div>
                    {b.isActive && !b.escrow?.refundedAt && (
                      <Button variant="destructive" size="sm" onClick={() => cancelMutation.mutate(b._id)}>取消并退款</Button>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  {(b.participants || []).length === 0 && <p className="text-sm text-gray-500">暂无参与者</p>}
                  {(b.participants || []).map((p: any) => (
                    <div key={p.id} className="flex items-center justify-between gap-3 border rounded-lg px-3 py-2 text-sm">
                      <div>
                        <span className="font-medium">{p.userId?.username || '用户'}</span>
                        <span className="ml-2 text-gray-500">{getStatusLabel(p.status)}</span>
                        {p.note && <div className="text-gray-500">凭证：{p.note}</div>}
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
            ))}
          </TabsContent>
        </Tabs>
      )}

      {/* 发布悬赏 */}
      <Dialog open={publishOpen} onOpenChange={setPublishOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>发布实体单卡买取悬赏</DialogTitle>
            <DialogDescription>赏金将在发布时从你的账号扣除并托管；由你确认完成后发放给接取者。</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
            {field('title', '悬赏标题', '例如：求购闪卡版XX')}
            <div className="space-y-1">
              <label className="text-sm font-medium">说明</label>
              <Input value={form.description} onChange={e => setForm(prev => ({ ...prev, description: e.target.value }))} placeholder="交易方式、地点等" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              {field('cardName', '卡牌名称')}
              {field('cardNo', '卡牌编号')}
              {field('gameType', '游戏', 'rune')}
              {field('condition', '品相要求', '近 mint')}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-sm font-medium">数量</label>
                <Input type="number" min={1} value={form.quantity} onChange={e => setForm(prev => ({ ...prev, quantity: Number(e.target.value) || 1 }))} />
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium">币种</label>
                <select value={form.currency} onChange={e => setForm(prev => ({ ...prev, currency: e.target.value as 'coins' | 'points' }))} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                  <option value="coins">星币</option>
                  <option value="points">积分</option>
                </select>
              </div>
              {field('amount', '赏金数量', '0')}
            </div>
            <div className="text-sm text-gray-500">
              当前余额：星币 {user?.coins ?? 0} · 积分 {user?.points ?? 0}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setPublishOpen(false)}>取消</Button>
            <Button onClick={() => publishMutation.mutate()} disabled={publishMutation.isPending}>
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
            <DialogDescription>{reviewTarget?.action === 'confirm' ? '确认后赏金将立即发放给接取者，不可撤销。' : '驳回后接取者可以重新提交凭证。'}</DialogDescription>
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
