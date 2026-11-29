import { useState, useEffect } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { Trophy, Target, Zap, Coins, CheckCircle2, Clock, Star, Award, Sword, ScrollText } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { Badge } from '@/components/ui/badge'
import { bountyService, type Bounty } from '@/services/api'
import { useAuth } from '@/contexts/AuthContext'
import { authService } from '@/services/auth'
import { toast } from 'sonner'

const getDifficultyColor = (difficulty: string) => {
  switch (difficulty) {
    case 'easy': return 'bg-green-100 text-green-700'
    case 'medium': return 'bg-blue-100 text-blue-700'
    case 'hard': return 'bg-orange-100 text-orange-700'
    case 'expert': return 'bg-red-100 text-red-700'
    default: return 'bg-gray-100 text-gray-700'
  }
}

const getDifficultyLabel = (difficulty: string) => {
  switch (difficulty) {
    case 'easy': return '简单'
    case 'medium': return '普通'
    case 'hard': return '困难'
    case 'expert': return '专家'
    default: return '未知'
  }
}

const getCategoryIcon = (category: string) => {
  switch (category) {
    case 'inventory': return <Target className="w-5 h-5 text-blue-500" />
    case 'trade': return <Zap className="w-5 h-5 text-purple-500" />
    case 'deck': return <Trophy className="w-5 h-5 text-yellow-500" />
    case 'social': return <Star className="w-5 h-5 text-pink-500" />
    case 'achievement': return <Award className="w-5 h-5 text-amber-500" />
    default: return <ScrollText className="w-5 h-5 text-gray-500" />
  }
}

const getCategoryLabel = (category: string) => {
  switch (category) {
    case 'inventory': return '库存'
    case 'trade': return '交易'
    case 'deck': return '卡组'
    case 'social': return '社交'
    case 'achievement': return '成就'
    default: return '其他'
  }
}

const getStatusLabel = (status: string) => {
  switch (status) {
    case 'available': return '可接取'
    case 'accepted': return '已接取'
    case 'in-progress': return '进行中'
    case 'completed': return '已完成'
    case 'claimed': return '已领取'
    case 'expired': return '已过期'
    case 'failed': return '失败'
    default: return '未知'
  }
}

const BountyCard = ({ bounty, onAccept, onClaim }: { bounty: Bounty; onAccept: (bounty: Bounty) => void; onClaim: (bounty: Bounty) => void }) => {
  const progress = bounty.userProgress?.progress || 0
  const target = bounty.target.value
  const percentage = Math.min((progress / target) * 100, 100)
  const userStatus = bounty.userProgress?.status || 'available'
  const isCompleted = userStatus === 'completed'
  const isClaimed = userStatus === 'claimed'
  const isInProgress = ['accepted', 'in-progress'].includes(userStatus)

  return (
    <Card className={`transition-all duration-300 hover:shadow-lg border ${bounty.isFeatured ? 'border-yellow-400 shadow-yellow-100' : 'border-gray-200'}`}>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            {getCategoryIcon(bounty.category)}
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-lg">{bounty.title}</CardTitle>
                {bounty.isFeatured && <Badge className="bg-yellow-100 text-yellow-700">热门</Badge>}
              </div>
              <CardDescription>{bounty.description}</CardDescription>
            </div>
          </div>
          <div className="flex gap-2">
            <Badge className={getDifficultyColor(bounty.difficulty)}>
              {getDifficultyLabel(bounty.difficulty)}
            </Badge>
            <Badge className="bg-gray-100 text-gray-700">
              {getCategoryLabel(bounty.category)}
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {isInProgress && (
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">进度</span>
                <span className="font-medium">{progress} / {target}</span>
              </div>
              <Progress value={percentage} className="h-2" />
            </div>
          )}

          <div className="space-y-3 pt-2">
            <div className="flex items-center gap-4 flex-wrap">
              {(bounty.rewards.exp || 0) > 0 && (
                <div className="flex items-center gap-1 text-yellow-600">
                  <Zap className="w-4 h-4" />
                  <span className="font-medium">+{bounty.rewards.exp} 经验</span>
                </div>
              )}
              {(bounty.rewards.points || 0) > 0 && (
                <div className="flex items-center gap-1 text-green-600">
                  <Star className="w-4 h-4" />
                  <span className="font-medium">+{bounty.rewards.points} 积分</span>
                </div>
              )}
              {(bounty.rewards.coins || 0) > 0 && (
                <div className="flex items-center gap-1 text-amber-600">
                  <Coins className="w-4 h-4" />
                  <span className="font-medium">+{bounty.rewards.coins} 星币</span>
                </div>
              )}
              {bounty.rewards.customRewards?.map((reward, idx) => (
                <div key={idx} className="flex items-center gap-1 text-purple-600">
                  <Trophy className="w-4 h-4" />
                  <span className="font-medium">{reward.name}</span>
                </div>
              ))}
            </div>
            
            <div className="flex items-center justify-between">
              <div className="text-sm text-gray-500">
                {bounty.totalParticipants} 人参与 · {bounty.totalCompleted} 人完成
              </div>
              {isClaimed ? (
                <div className="flex items-center gap-2 text-green-600">
                  <CheckCircle2 className="w-5 h-5" />
                  <span className="font-medium">已领取</span>
                </div>
              ) : isCompleted ? (
                <Button onClick={() => onClaim(bounty)} className="bg-yellow-500 hover:bg-yellow-600">
                  领取奖励
                </Button>
              ) : isInProgress ? (
                <div className="flex items-center gap-2 text-blue-600">
                  <Clock className="w-5 h-5" />
                  <span>{getStatusLabel(userStatus)}</span>
                </div>
              ) : bounty.eligible ? (
                <Button onClick={() => onAccept(bounty)} className="bg-purple-500 hover:bg-purple-600">
                  <Sword className="w-4 h-4 mr-2" />
                  接取悬赏
                </Button>
              ) : (
                <div className="text-sm text-gray-400">
                  {bounty.eligibilityReason}
                </div>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export function BountiesPage() {
  const { user, setUser } = useAuth()
  const queryClient = useQueryClient()
  const [showSuccessModal, setShowSuccessModal] = useState(false)
  const [claimedBounty, setClaimedBounty] = useState<Bounty | null>(null)

  const { data: bountiesData, isLoading } = useQuery({
    queryKey: ['bounties'],
    queryFn: () => bountyService.getBounties(),
    refetchInterval: 30000, // 30秒刷新
  })

  const bounties = (bountiesData?.data || []) as Bounty[]
  const availableBounties = bounties.filter(b => !b.userProgress || ['available'].includes(b.userProgress.status))
  const activeBounties = bounties.filter(b => b.userProgress && ['accepted', 'in-progress', 'completed'].includes(b.userProgress.status))
  const completedBounties = bounties.filter(b => b.userProgress?.status === 'claimed')

  // 接取悬赏令
  const acceptMutation = useMutation({
    mutationFn: (bountyId: string) => bountyService.acceptBounty(bountyId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bounties'] })
      toast.success('悬赏令接取成功！')
    },
    onError: (error: any) => {
      console.error('接取悬赏令失败:', error)
      toast.error(error.response?.data?.message || '接取悬赏令失败')
    }
  })

  // 领取奖励
  const claimMutation = useMutation({
    mutationFn: (bountyId: string) => bountyService.claimReward(bountyId),
    onSuccess: (response, bountyId) => {
      const bounty = bounties.find((b: Bounty) => b._id === bountyId)
      if (bounty) {
        setClaimedBounty(bounty)
        setShowSuccessModal(true)
        
        // 更新用户数据
        if (user && setUser) {
          const updatedUser = {
            ...user,
            exp: (user.exp || 0) + (bounty.rewards.exp || 0),
            points: (user.points || 0) + (bounty.rewards.points || 0),
            coins: (user.coins || 0) + (bounty.rewards.coins || 0),
          }
          setUser(updatedUser)
          authService.setAuth(localStorage.getItem('token'), updatedUser)
        }
      }
      
      queryClient.invalidateQueries({ queryKey: ['bounties'] })
      toast.success('奖励领取成功！')
    },
    onError: (error: any) => {
      console.error('领取奖励失败:', error)
      toast.error(error.response?.data?.message || '领取奖励失败')
    }
  })

  const handleAccept = (bounty: Bounty) => {
    acceptMutation.mutate(bounty._id)
  }

  const handleClaim = (bounty: Bounty) => {
    claimMutation.mutate(bounty._id)
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 flex items-center gap-2">
            <Sword className="w-8 h-8 text-purple-600" />
            悬赏令
          </h1>
          <p className="text-gray-500">接取悬赏任务，获取丰厚奖励</p>
        </div>
        <div className="flex items-center gap-4">
          {user && (
          <div className="flex items-center gap-2 bg-yellow-50 px-4 py-2 rounded-lg">
            <Award className="w-5 h-5 text-yellow-600" />
            <div className="font-medium text-yellow-700">
              Lv.{user.level}
            </div>
          </div>
        )}
        </div>
      </div>

      {isLoading ? (
        <div className="text-center py-12">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-gray-900 mx-auto"></div>
          <p className="mt-4 text-gray-500">加载中...</p>
        </div>
      ) : (
        <Tabs defaultValue="available" className="space-y-6">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="available" className="text-base">
              可接取 ({availableBounties.length})
            </TabsTrigger>
            <TabsTrigger value="active" className="text-base">
              进行中 ({activeBounties.length})
            </TabsTrigger>
            <TabsTrigger value="completed" className="text-base">
              已完成 ({completedBounties.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="available" className="space-y-4">
            {availableBounties.length === 0 ? (
              <Card className="text-center">
                <CardContent className="p-8">
                  <ScrollText className="w-12 h-12 mx-auto mb-4 text-gray-400" />
                  <h3 className="text-lg font-medium text-gray-900 mb-2">暂无可接取的悬赏令</h3>
                  <p className="text-gray-500">请稍后再来查看新的悬赏任务</p>
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {availableBounties.map((bounty: Bounty) => (
                  <BountyCard key={bounty._id} bounty={bounty} onAccept={handleAccept} onClaim={handleClaim} />
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="active" className="space-y-4">
            {activeBounties.length === 0 ? (
              <Card className="text-center">
                <CardContent className="p-8">
                  <Clock className="w-12 h-12 mx-auto mb-4 text-gray-400" />
                  <h3 className="text-lg font-medium text-gray-900 mb-2">暂无进行中的悬赏令</h3>
                  <p className="text-gray-500">去接取一些悬赏任务吧！</p>
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {activeBounties.map((bounty: Bounty) => (
                  <BountyCard key={bounty._id} bounty={bounty} onAccept={handleAccept} onClaim={handleClaim} />
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="completed" className="space-y-4">
            {completedBounties.length === 0 ? (
              <Card className="text-center">
                <CardContent className="p-8">
                  <CheckCircle2 className="w-12 h-12 mx-auto mb-4 text-gray-400" />
                  <h3 className="text-lg font-medium text-gray-900 mb-2">暂无已完成的悬赏令</h3>
                  <p className="text-gray-500">完成悬赏任务后会显示在这里</p>
                </CardContent>
              </Card>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {completedBounties.map((bounty: Bounty) => (
                  <BountyCard key={bounty._id} bounty={bounty} onAccept={handleAccept} onClaim={handleClaim} />
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      )}

      <Dialog open={showSuccessModal} onOpenChange={setShowSuccessModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trophy className="w-6 h-6 text-yellow-500" />
              恭喜！悬赏令完成！
            </DialogTitle>
            <DialogDescription>
              任务完成，奖励已发放到您的账户
            </DialogDescription>
          </DialogHeader>
          {claimedBounty && (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>{claimedBounty.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center gap-6 justify-center text-lg flex-wrap">
                    {(claimedBounty.rewards.exp || 0) > 0 && (
                      <div className="flex items-center gap-2 text-yellow-600">
                        <Zap className="w-5 h-5" />
                        <span className="font-medium">+{claimedBounty.rewards.exp} 经验</span>
                      </div>
                    )}
                    {(claimedBounty.rewards.points || 0) > 0 && (
                      <div className="flex items-center gap-2 text-green-600">
                        <Star className="w-5 h-5" />
                        <span className="font-medium">+{claimedBounty.rewards.points} 积分</span>
                      </div>
                    )}
                    {(claimedBounty.rewards.coins || 0) > 0 && (
                      <div className="flex items-center gap-2 text-amber-600">
                        <Coins className="w-5 h-5" />
                        <span className="font-medium">+{claimedBounty.rewards.coins} 星币</span>
                      </div>
                    )}
                    {claimedBounty.rewards.customRewards?.map((reward, idx) => (
                      <div key={idx} className="flex items-center gap-2 text-purple-600">
                        <Trophy className="w-5 h-5" />
                        <span className="font-medium">{reward.name}</span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
              <Button
                onClick={() => setShowSuccessModal(false)}
                className="w-full"
              >
                继续冒险
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default BountiesPage
