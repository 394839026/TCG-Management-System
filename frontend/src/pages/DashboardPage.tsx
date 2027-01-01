import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { CreditCard, Users, Store, BookOpen, TrendingUp, ArrowRight, Trophy, Coins, Sparkles, CalendarCheck, Swords } from 'lucide-react';
import { inventoryService } from '@/services/inventory';
import { activityService, Activity } from '@/services/activity';
import { formatCurrency } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { levelSystemService } from '@/services/levelSystem';
import { authService } from '@/services/auth';
import { toast } from 'sonner';
import { checkInResetTime, formatCountdown } from '@/lib/checkInReset';
import { AsyncState, PaginationInfo } from '@/components/common/AsyncState';

export function DashboardPage() {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // 计算等级信息
  const level = user?.level || 1;
  const exp = user?.exp || 0;
  const expNeeded = level >= 100 ? Infinity : 100;
  const expProgress = level >= 100 ? 100 : Math.min(100, Math.floor((exp / expNeeded) * 100));
  const canCheckIn = user?.canCheckIn !== undefined ? user.canCheckIn : true;
  const totalCheckIns = user?.totalCheckIns || 0;
  const [checkInCountdown, setCheckInCountdown] = useState(() =>
    formatCountdown(checkInResetTime(user?.checkInResetAt) - Date.now())
  );
  useEffect(() => {
    const tick = () => setCheckInCountdown(formatCountdown(checkInResetTime(user?.checkInResetAt) - Date.now()));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [user?.checkInResetAt]);

  // Fetch inventory stats
  const { data: inventoryStats, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['inventoryStats'],
    queryFn: () => inventoryService.getStats(),
    retry: 1,
    refetchInterval: 30000, // 每30秒刷新一次
  });

  // Fetch recent activities
  const {
    data: activitiesData,
    isLoading: activitiesLoading,
    isError: activitiesError,
    error: activitiesErrorValue,
    refetch: refetchActivities,
  } = useQuery({
    queryKey: ['recentActivities'],
    queryFn: () => activityService.getRecent(),
    retry: 1,
    refetchInterval: 30000, // 每30秒刷新一次
  });
  
  // 获取变化数据
  const changes = inventoryStats?.data?.changes || {};
  
  const stats = [
    { 
      title: '总价值', 
      value: formatCurrency(inventoryStats?.data?.totalValue || 0), 
      icon: Store, 
      change: formatChange(changes.totalValuePercent, changes.totalValueChange),
      isPositive: changes.totalValueChange === undefined ? true : changes.totalValueChange >= 0,
      color: 'from-green-500 to-emerald-500' 
    },
    { 
      title: '物品种类', 
      value: inventoryStats?.data?.itemTypes?.toString() || '0', 
      icon: BookOpen, 
      change: formatNumberChange(changes.itemTypesChange),
      isPositive: changes.itemTypesChange === undefined ? true : changes.itemTypesChange >= 0,
      color: 'from-orange-500 to-red-500' 
    },
    { 
      title: '物品总数', 
      value: inventoryStats?.data?.totalItems?.toString() || '0', 
      icon: CreditCard, 
      change: formatNumberChange(changes.totalItemsChange),
      isPositive: changes.totalItemsChange === undefined ? true : changes.totalItemsChange >= 0,
      color: 'from-purple-500 to-pink-500' 
    },
  ];
  
  // 格式化变化显示
  function formatChange(percent: number | undefined, value: number | undefined) {
    if (percent === undefined || value === undefined) return '首日';
    const sign = value >= 0 ? '+' : '';
    return `${sign}${Math.abs(percent)}%`;
  }
  
  function formatNumberChange(change: number | undefined) {
    if (change === undefined) return '首日';
    const sign = change >= 0 ? '+' : '';
    return `${sign}${Math.abs(change)}`;
  }

  const username = user?.username || '玩家';
    const recentActivities: Activity[] = activitiesData?.data || [
      { action: '欢迎' + username + '来到这里！', item: '', time: '刚刚', type: 'inventory', _id: '1', createdAt: new Date().toISOString() },
    ];

  // 签到 mutation
  const checkInMutation = useMutation({
    mutationFn: levelSystemService.checkIn,
    onSuccess: (result) => {
      console.log('✅ 签到成功:', result);
      toast.success(result.message);
      
      if (user) {
        const updatedUser = {
          ...user,
          exp: result.data.newExp,
          level: result.data.newLevel,
          canCheckIn: false,
          totalCheckIns: result.data.totalCheckIns,
          // 假设签到奖励也包含星币，这里我们可以根据实际后端返回的数据来更新
          coins: (user.coins || 0) + 1000,
        };
        setUser(updatedUser);
        authService.setAuth(localStorage.getItem('token'), updatedUser);
      }
      
      queryClient.invalidateQueries({ queryKey: ['inventoryStats'] });
      // 签到会推进「每日签到 / 活跃玩家 / 初来乍到」等任务进度，
      // 必须让任务缓存失效，否则切到任务中心时会读到 staleTime 内的旧数据，
      // 显示成「进行中」而不是「已完成 / 可领取」。
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      // 任务完成通知也会进消息列表，顺带刷新列表与未读数
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['unreadNotificationsCount'] });
    },
    onError: (error: any) => {
      console.error('❌ 签到失败:', error);
      toast.error(error.response?.data?.message || '签到失败，请重试');
    },
  });

  return (
    <div className="space-y-6">
      {/* Profile section · Lucian #062 渐变玻璃横幅 */}
      <Card className="overflow-hidden">
        <div className="lucian-profile-hero p-4 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[var(--ux-grad)] flex items-center justify-center text-2xl sm:text-3xl font-bold text-white shrink-0 shadow-[0_12px_28px_-12px_var(--ux-shadow-strong)]">
              {user?.username?.charAt(0) || '玩'}
            </div>
            <div className="flex-1 min-w-0 space-y-3">
              <h1 className="text-xl sm:text-2xl font-bold break-all">{user?.username || '玩家'}</h1>
              <p className="text-muted-foreground">
                {user?.role === 'superadmin' ? '超级管理员' : user?.role === 'admin' ? '管理员' : '普通玩家'}
              </p>
              
              {/* Level and XP section */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                <div className="flex items-center gap-2 bg-primary/10 px-3 py-1.5 rounded-full">
                  <Trophy className="w-4 h-4 text-primary" />
                  <span className="font-semibold text-primary">Lv.{level}</span>
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between text-sm mb-1">
                    <span className="text-muted-foreground flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5" />
                      经验值
                    </span>
                    <span className="font-medium">{exp} / {level >= 100 ? '已满级' : expNeeded}</span>
                  </div>
                  <Progress value={expProgress} className="h-3" />
                </div>
              </div>
              
              {/* Points and coins section */}
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-2 bg-amber-500/10 px-3 py-1.5 rounded-full">
                  <Coins className="w-4 h-4 text-amber-500" />
                  <span className="font-semibold text-amber-600">{user?.points || 0} 积分</span>
                </div>
                <div className="flex items-center gap-2 bg-yellow-500/10 px-3 py-1.5 rounded-full">
                  <Trophy className="w-4 h-4 text-yellow-500" />
                  <span className="font-semibold text-yellow-600">{user?.coins || 0} 星币</span>
                </div>
                <div className="flex items-center gap-2 bg-blue-500/10 px-3 py-1.5 rounded-full">
                  <CalendarCheck className="w-4 h-4 text-blue-500" />
                  <span className="font-semibold text-blue-600">累计签到 {totalCheckIns} 天</span>
                </div>
                <div className="flex items-center gap-1.5 bg-muted px-3 py-1.5 rounded-full text-xs text-muted-foreground">
                  <span>0 点整重置</span>
                  <span className="font-mono tabular-nums">{checkInCountdown}</span>
                </div>
              </div>
            </div>
            <div className="flex flex-row sm:flex-col gap-2 w-full sm:w-auto shrink-0">
              <Button 
                variant="outline" 
                className="flex-1 sm:flex-none"
                onClick={() => navigate('/settings')}
              >
                编辑资料
              </Button>
              <Button 
                className="flex-1 sm:flex-none bg-[linear-gradient(120deg,#119C72,#1FB89A)] text-white hover:brightness-105"
                onClick={() => checkInMutation.mutate()}
                disabled={!canCheckIn || checkInMutation.isPending}
              >
                {checkInMutation.isPending ? '处理中…' : !canCheckIn ? '今日已签到' : '每日签到'}
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* Stats grid */}
      <div className="mb-2">
        <h3 className="text-sm text-muted-foreground">与昨日相比</h3>
      </div>
      <AsyncState
        loading={isLoading}
        error={isError ? error : undefined}
        retry={() => refetch()}
        loadingLabel="正在加载库存统计..."
        skeletonRows={2}
      >
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {stats.map((stat) => (
            <Card key={stat.title} className="relative overflow-hidden">
              <div className="absolute inset-0 bg-[var(--ux-grad)] opacity-[0.07]" />
              <CardHeader className="relative pb-2">
                <div className="flex items-center justify-between">
                  <CardDescription>{stat.title}</CardDescription>
                  <stat.icon className="w-5 h-5 text-primary" />
                </div>
              </CardHeader>
              <CardContent className="relative">
                <div className="text-2xl font-bold">{stat.value}</div>
                <p className={`text-sm mt-1 flex items-center gap-1 ${stat.isPositive ? 'text-green-600' : 'text-red-600'}`}>
                  <span className="text-muted-foreground">相对昨日：</span>
                  {stat.isPositive ? <TrendingUp className="w-4 h-4" /> : <TrendingUp className="w-4 h-4 rotate-180" />}
                  {stat.change}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      </AsyncState>

      {/* Main content grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Recent activities */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>最近活动</CardTitle>
            <CardDescription>你最近的卡牌管理动态</CardDescription>
          </CardHeader>
          <CardContent>
            <AsyncState
              loading={activitiesLoading}
              error={activitiesError ? activitiesErrorValue : undefined}
              retry={() => refetchActivities()}
              empty={recentActivities.length === 0}
              emptyLabel="暂无最近活动"
              loadingLabel="正在加载最近活动..."
              skeletonRows={4}
            >
              <div className="space-y-4">
                {recentActivities.map((activity, index) => (
                  <div key={index} className="flex items-start gap-4 p-3 rounded-lg hover:bg-muted/50 transition-colors">
                    <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                      {activity.type === 'inventory' && <CreditCard className="w-5 h-5 text-primary" />}
                      {activity.type === 'team' && <Users className="w-5 h-5 text-primary" />}
                      {activity.type === 'trade' && <TrendingUp className="w-5 h-5 text-primary" />}
                      {activity.type === 'deck' && <BookOpen className="w-5 h-5 text-primary" />}
                      {activity.type === 'shop' && <Store className="w-5 h-5 text-primary" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium">{activity.action}</p>
                      <p className="text-sm text-muted-foreground truncate">{activity.item}</p>
                    </div>
                    <span className="text-xs text-muted-foreground whitespace-nowrap">{activity.time}</span>
                  </div>
                ))}
              </div>
              <div className="mt-4 text-center">
                <PaginationInfo page={1} pages={1} total={recentActivities.length} unit="条动态" />
              </div>
            </AsyncState>
          </CardContent>
        </Card>

        {/* Quick actions */}
        <Card>
          <CardHeader>
            <CardTitle>快捷操作</CardTitle>
            <CardDescription>常用功能快速入口</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button variant="outline" className="w-full justify-between h-auto py-3" onClick={() => navigate('/inventory')}>
              <span className="flex items-center gap-2">
                <CreditCard className="w-4 h-4" />
                我的库存
              </span>
              <ArrowRight className="w-4 h-4" />
            </Button>
            <Button variant="outline" className="w-full justify-between h-auto py-3" onClick={() => navigate('/rune-battle-calculator')}>
              <span className="flex items-center gap-2">
                <Swords className="w-4 h-4" />
                对战工具
              </span>
              <ArrowRight className="w-4 h-4" />
            </Button>
            <Button variant="outline" className="w-full justify-between h-auto py-3" onClick={() => navigate('/teams')}>
              <span className="flex items-center gap-2">
                <Users className="w-4 h-4" />
                我的战队
              </span>
              <ArrowRight className="w-4 h-4" />
            </Button>
            <Button variant="outline" className="w-full justify-between h-auto py-3" onClick={() => navigate('/shops')}>
              <span className="flex items-center gap-2">
                <Store className="w-4 h-4" />
                店铺清单
              </span>
              <ArrowRight className="w-4 h-4" />
            </Button>
            <Button variant="outline" className="w-full justify-between h-auto py-3" onClick={() => navigate('/decks')}>
              <span className="flex items-center gap-2">
                <BookOpen className="w-4 h-4" />
                创建卡组
              </span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
