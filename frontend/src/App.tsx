// TCG卡牌综合管理系统 - 根组件
// 负责整个应用的路由配置、认证上下文和权限控制

import { Suspense, lazy, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { AuthProvider } from './contexts/AuthContext'
import { ConfirmProvider } from './components/common/ConfirmProvider'
import { ProtectedRoute } from './components/ProtectedRoute'
import { SuperAdminProtectedRoute } from './components/SuperAdminProtectedRoute'
import { MainLayout } from './components/layout/MainLayout'
import { ResponsiveProvider } from './components/layout/ResponsiveLayout'
import { RouteFallback } from './components/common/RouteFallback'
import { PageErrorBoundary } from './components/common/PageErrorBoundary'
import { featureFlags } from './config/features'
import { WORKSPACE_PATH } from './lib/officialPaths'
import { isDesktopRuntime } from './lib/desktopRuntime'
import { MobileEntry, MOBILE_UI_ENABLED } from './mobile/MobileEntry'
import { mobileRouteElements } from './mobile/mobileRoutes'
import { CompanyHomePage } from './pages/CompanyHomePage'
import { PortalPage } from './pages/PortalPage'
import { AppDownloadPage } from './pages/AppDownloadPage'

import { useAuth } from './contexts/AuthContext'

function FeatureDisabledPage({ title }: { title: string }) {
  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4">
      <div className="max-w-md rounded-xl border border-amber-200 bg-amber-50 p-8 text-center">
        <h1 className="text-2xl font-bold text-amber-800">{title}已暂时禁用</h1>
        <p className="mt-3 text-sm text-amber-700">该功能正在调整，入口与相关接口已暂时关闭，已有数据不会丢失。</p>
      </div>
    </div>
  )
}

const LoginPage = lazy(() => import('./pages/LoginPage').then(m => ({ default: m.LoginPage })))
const BusinessLoginPage = lazy(() => import('./pages/BusinessLoginPage').then(m => ({ default: m.BusinessLoginPage })))
const AccountCenterPage = lazy(() => import('./pages/AccountCenterPage').then(m => ({ default: m.AccountCenterPage })))
const StarAtlasPage = lazy(() => import('./pages/StarAtlasPage').then(m => ({ default: m.StarAtlasPage })))
const ActivatePage = lazy(() => import('./pages/ActivatePage').then(m => ({ default: m.ActivatePage })))

// 高频页面复用同一组 loader：lazy 与登录后空闲预取共享 import，浏览器/模块图会自动去重
const loadDashboardPage = () => import('./pages/DashboardPage').then(m => ({ default: m.DashboardPage }))
const loadInventoryPage = () => import('./pages/InventoryPage').then(m => ({ default: m.InventoryPage }))
const loadDeckCollectionPage = () => import('./pages/DeckCollectionPage').then(m => ({ default: m.DeckCollectionPage }))
const loadMarketplacePage = () => import('./pages/MarketplacePage').then(m => ({ default: m.MarketplacePage }))
const loadMessagesPage = () => import('./pages/MessagesPage').then(m => ({ default: m.MessagesPage }))

const DashboardPage = lazy(loadDashboardPage)
const InventoryPage = lazy(loadInventoryPage)
const TeamsPage = lazy(() => import('./pages/TeamsPage').then(m => ({ default: m.TeamsPage })))
const TeamDetailPage = lazy(() => import('./pages/TeamDetailPage').then(m => ({ default: m.TeamDetailPage })))
const TeamInventoryPage = lazy(() => import('./pages/TeamInventoryPage').then(m => ({ default: m.TeamInventoryPage })))
const TeamDecksPage = lazy(() => import('./pages/TeamDecksPage').then(m => ({ default: m.TeamDecksPage })))
const ShopsPage = lazy(() => import('./pages/ShopsPage').then(m => ({ default: m.ShopsPage })))
const ShopDashboardPage = lazy(() => import('./pages/ShopDashboardPage').then(m => ({ default: m.ShopDashboardPage })))
const ShopManagementPage = lazy(() => import('./pages/ShopManagementPage').then(m => ({ default: m.ShopManagementPage })))
const ShopDecksPage = lazy(() => import('./pages/ShopDecksPage').then(m => ({ default: m.ShopDecksPage })))
const DeckCollectionPage = lazy(loadDeckCollectionPage)
const DeckDetailPage = lazy(() => import('./pages/DeckDetailPage').then(m => ({ default: m.DeckDetailPage })))
const MarketplacePage = lazy(loadMarketplacePage)
const TradeHistoryPage = lazy(() => import('./pages/TradeHistoryPage').then(m => ({ default: m.TradeHistoryPage })))
const MessagesPage = lazy(loadMessagesPage)
const TeamInvitesPage = lazy(() => import('./pages/TeamInvitesPage').then(m => ({ default: m.TeamInvitesPage })))
const FriendsPage = lazy(() => import('./pages/FriendsPage').then(m => ({ default: m.FriendsPage })))
const ConsignmentsPage = lazy(() => import('./pages/ConsignmentsPage').then(m => ({ default: m.ConsignmentsPage })))
const TransportPage = lazy(() => import('./pages/TransportPage').then(m => ({ default: m.TransportPage })))
const PickupPage = lazy(() => import('./pages/PickupPage').then(m => ({ default: m.PickupPage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then(m => ({ default: m.SettingsPage })))
const PermissionManagementPage = lazy(() => import('./pages/PermissionManagementPage').then(m => ({ default: m.PermissionManagementPage })))
const SveGachaSimulatorPage = lazy(() => import('./pages/SveGachaSimulatorPage').then(m => ({ default: m.SveGachaSimulatorPage })))
const InventoryDataManagementPage = lazy(() => import('./pages/InventoryDataManagementPage').then(m => ({ default: m.InventoryDataManagementPage })))
const OrdersAndFavoritesPage = lazy(() => import('./pages/OrdersAndFavoritesPage').then(m => ({ default: m.OrdersAndFavoritesPage })))
const ProductReleasesPage = lazy(() => import('./pages/ProductReleasesPage').then(m => ({ default: m.ProductReleasesPage })))
const PreordersPage = lazy(() => import('./pages/PreordersPage').then(m => ({ default: m.PreordersPage })))
const TournamentRewardsPage = lazy(() => import('./pages/TournamentRewardsPage').then(m => ({ default: m.TournamentRewardsPage })))
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then(m => ({ default: m.AnalyticsPage })))
const GroupChatManagementPage = lazy(() => import('./pages/GroupChatManagementPage').then(m => ({ default: m.GroupChatManagementPage })))
const TasksPage = lazy(() => import('./pages/TasksPage').then(m => ({ default: m.TasksPage })))
const TaskManagementPage = lazy(() => import('./pages/TaskManagementPage').then(m => ({ default: m.TaskManagementPage })))
const BountiesPage = lazy(() => import('./pages/BountiesPage').then(m => ({ default: m.BountiesPage })))
const BountyManagementPage = lazy(() => import('./pages/BountyManagementPage').then(m => ({ default: m.BountyManagementPage })))
const AnnouncementsPage = lazy(() => import('./pages/AnnouncementsPage').then(m => ({ default: m.AnnouncementsPage })))
const PlatformStorePage = lazy(() => import('./pages/PlatformStorePage').then(m => ({ default: m.PlatformStorePage })))
const PlatformStoreManagementPage = lazy(() => import('./pages/PlatformStoreManagementPage').then(m => ({ default: m.PlatformStoreManagementPage })))
const GachaProbabilityManager = lazy(() => import('./pages/GachaProbabilityManager').then(m => ({ default: m.GachaProbabilityManager })))
const CardTypeManagementPage = lazy(() => import('./pages/CardTypeManagementPage').then(m => ({ default: m.CardTypeManagementPage })))
const UserInventoryViewPage = lazy(() => import('./pages/UserInventoryViewPage').then(m => ({ default: m.UserInventoryViewPage })))
const BattleToolsPage = lazy(() => import('./pages/BattleToolsPage').then(m => ({ default: m.BattleToolsPage })))
const MusicManagementPage = lazy(() => import('./pages/MusicManagementPage').then(m => ({ default: m.MusicManagementPage })))
const BackpackPage = lazy(() => import('./pages/BackpackPage').then(m => ({ default: m.BackpackPage })))
const FeedbackPage = lazy(() => import('./pages/FeedbackPage').then(m => ({ default: m.FeedbackPage })))
const FeedbackManagementPage = lazy(() => import('./pages/FeedbackManagementPage').then(m => ({ default: m.FeedbackManagementPage })))
const OperationLogsPage = lazy(() => import('./pages/OperationLogsPage').then(m => ({ default: m.OperationLogsPage })))


// 登录后利用浏览器空闲时间预取高频页面 chunk，缩短首次跳转的白屏时间。
// 不阻塞首屏渲染；未登录 / 认证加载中不预取，避免浪费带宽。
function RoutePrefetcher() {
  const { isAuthenticated, isLoading } = useAuth()

  useEffect(() => {
    if (isLoading || !isAuthenticated) return

    let cancelled = false
    let idleId: number | null = null
    let timeoutId: ReturnType<typeof setTimeout> | null = null

    const prefetch = () => {
      if (cancelled) return
      // 与 lazy 使用同一批 loader，Promise 结果会被浏览器与模块图复用
      void Promise.allSettled([
        loadDashboardPage(),
        loadInventoryPage(),
        loadDeckCollectionPage(),
        loadMarketplacePage(),
        loadMessagesPage(),
      ])
    }

    const ric = (window as any).requestIdleCallback as
      | ((cb: () => void, opts?: { timeout: number }) => number)
      | undefined
    if (typeof ric === 'function') {
      idleId = ric.call(window, prefetch, { timeout: 3000 })
    } else {
      timeoutId = setTimeout(prefetch, 1500)
    }

    return () => {
      cancelled = true
      if (idleId !== null && typeof (window as any).cancelIdleCallback === 'function') {
        ;(window as any).cancelIdleCallback(idleId)
      }
      if (timeoutId !== null) clearTimeout(timeoutId)
    }
  }, [isAuthenticated, isLoading])

  return null
}

// 数据分析页面的保护组件 - 仅管理员和超级管理员可访问
function AnalyticsProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, user } = useAuth()

  // 认证加载中显示加载动画
  if (isLoading) {
    return <RouteFallback size="lg" />
  }

  // 未登录重定向到登录页
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  // 检查用户角色是否为管理员或超级管理员
  const hasAccess = user?.role === 'admin' || user?.role === 'superadmin'

  // 无权限显示访问拒绝页面
  if (!hasAccess) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="text-6xl mb-4">🚫</div>
          <h1 className="text-2xl font-bold text-red-600 mb-2">访问被拒绝</h1>
          <p className="text-gray-500">您没有权限访问此页面</p>
          <p className="text-sm text-gray-400 mt-2">只有管理员和超级管理员可以访问此功能</p>
        </div>
      </div>
    )
  }

  // 有权限渲染子组件
  return <>{children}</>
}

// 按路径重置错误态，避免一页出错后跳转其他页面仍停留错误页
function RoutedErrorBoundary({ children }: { children: React.ReactNode }) {
  const location = useLocation()
  return <PageErrorBoundary resetKey={location.pathname}>{children}</PageErrorBoundary>
}

// 根路径分流：网页版 / 展示公司官网首页；桌面端窗口默认加载 /，直接进入沉星工作台
// React Router 7 中带子路由的 "/" 优先级高于独立 "/"，因此在路由树外层显式分流
function RootPathGate({ children }: { children: React.ReactNode }) {
  const { pathname, search } = useLocation()
  if (pathname === '/') {
    // 桌面端快捷面板以 index.html?window=popover 启动，需保留查询串
    if (isDesktopRuntime()) return <Navigate to={{ pathname: WORKSPACE_PATH, search }} replace />
    return <CompanyHomePage />
  }
  return <>{children}</>
}

// 根组件 - 配置应用路由和上下文
function App() {
  return (
    // 认证上下文提供者 - 为整个应用提供认证状态
    <AuthProvider>
      {/* 全局确认弹窗服务 - 替代浏览器原生 confirm */}
      <ConfirmProvider>
      {/* 空闲预取高频页面，仅登录后进行 */}
      <RoutePrefetcher />
      {/* 响应式布局提供者 - 为整个应用提供响应式状态 */}
      <ResponsiveProvider>
        {/* 浏览器路由 - 使用HTML5 History API */}
        <BrowserRouter>
          <MobileEntry>
          {/* 路由级错误边界：任何页面渲染/懒加载失败均显示可恢复提示，不再白屏 */}
          <RoutedErrorBoundary>
          {/* 路由配置 */}
          <Suspense fallback={<RouteFallback />}>
          <RootPathGate>
          <Routes>
            {/* 公开入口：统一登录门户页、官网通用业务登录页、官网用户中心与 APP 下载页 */}
            <Route path="/portal" element={<PortalPage />} />
            <Route path="/business-login" element={<BusinessLoginPage />} />
            <Route path="/account" element={<AccountCenterPage />} />
            <Route path={WORKSPACE_PATH} element={<StarAtlasPage />} />
            <Route path="/app-download" element={<AppDownloadPage />} />

            {/* 认证路由 - 无需登录即可访问 */}
            <Route path="/login" element={<LoginPage />} />
            {/* 星轨激活页：已登录但未填邀请码的用户在此核销邀请码 */}
            <Route path="/activate" element={<ActivatePage />} />

            {/* 受保护路由 - 需要登录才能访问，包含主布局 */}
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <MainLayout />
                </ProtectedRoute>
              }
            >
              {/* 兼容旧入口：根路径的仪表板重定向（公开根路由优先匹配 /） */}
              <Route index element={<Navigate to="/dashboard" replace />} />
              {/* 仪表板 - 用户概览页面 */}
              <Route path="dashboard" element={<DashboardPage />} />
              {/* 公告页面 */}
              <Route path="announcements" element={<AnnouncementsPage />} />
              {/* 任务页面 */}
              <Route path="tasks" element={<TasksPage />} />
              {/* 悬赏令页面 */}
              <Route path="bounties" element={<BountiesPage />} />
              {/* 智库兑换中心页面 */}
              <Route path="platform-store" element={<PlatformStorePage />} />
              {/* 电子卡册页面 */}
              <Route path="inventory" element={<InventoryPage />} />
              {/* 我的背包页面 */}
              <Route path="backpack" element={<BackpackPage />} />
              {/* 团队列表页面 */}
              <Route path="teams" element={<TeamsPage />} />
              {/* 团队详情页面 */}
              <Route path="teams/:id" element={<TeamDetailPage />} />
              {/* 团队库存页面 */}
              <Route path="teams/:id/inventory" element={<TeamInventoryPage />} />
              {/* 团队构筑页面 */}
              <Route path="teams/:id/decks" element={<TeamDecksPage />} />
              {/* 商店列表页面 */}
              <Route path="shops" element={<ShopsPage />} />
              {/* 商店仪表板 */}
              <Route path="shops/:id/dashboard" element={<ShopDashboardPage />} />
              {/* 商店管理页面 */}
              <Route path="shops/:id/management" element={<ShopManagementPage />} />
              {/* 店铺共享卡组页面（玩家可查看借用） */}
              <Route path="shops/:id/decks" element={<ShopDecksPage />} />
              {/* 旧卡组构筑入口重定向到合并后的卡组页 */}
              <Route path="deck-building" element={<Navigate to="/decks" replace />} />
              {/* 卡组页面：构筑 / 我的卡组 / 公共 / 收藏 */}
              <Route path="decks" element={<DeckCollectionPage />} />
              {/* 卡组详情页面 */}
              <Route path="decks/:id" element={<DeckDetailPage />} />
              {/* M11 抽卡模拟器：已替换为并入的影之诗 Evolve 模拟器，不受旧 gacha 开关影响 */}
              <Route path="gacha" element={<SveGachaSimulatorPage />} />
              {/* 旧地址兼容：/sve-gacha 跳转到 M11 正式路由 */}
              <Route path="sve-gacha" element={<Navigate to="/gacha" replace />} />
              {/* 对战工具 */}
              <Route path="battle-tools" element={<BattleToolsPage />} />
              <Route path="rune-battle-calculator" element={<Navigate to="/battle-tools" replace />} />
              {/* 交易市场页面 */}
              <Route path="marketplace" element={<MarketplacePage />} />
              {/* 交易历史页面 */}
              <Route path="marketplace/history" element={<TradeHistoryPage />} />
              {/* 消息页面 */}
              <Route path="messages" element={<MessagesPage />} />
              {/* 好友页面 */}
              <Route path="friends" element={<FriendsPage />} />
              <Route path="consignments" element={<ConsignmentsPage />} />
              {/* 快捷运输：牌店间定期/自定义发车与中转运送 */}
              <Route path="transport" element={<TransportPage />} />
              {/* 凭寄存码领取（扫码进入，需登录） */}
              <Route path="pickup/:code" element={<PickupPage />} />
              <Route path="pickup" element={<PickupPage />} />
              {/* 查看他人库存页面 */}
              <Route path="user-inventory/:userId" element={<UserInventoryViewPage />} />
              {/* 团队邀请页面 */}
              <Route path="team-invites" element={<TeamInvitesPage />} />
              {/* 产品发售日历 */}
              <Route path="product-releases" element={<ProductReleasesPage />} />
              {/* 新品预定接龙 */}
              <Route path="preorders" element={<PreordersPage />} />
              {/* 赛事激励 */}
              <Route path="tournament-rewards" element={<TournamentRewardsPage />} />
              {/* 意见反馈 / 举报 / Bug / 建议 */}
              <Route path="feedback" element={<FeedbackPage />} />
              {/* 反馈管理页面 - 管理员专属 */}
              <Route
                path="feedback-management"
                element={
                  <AnalyticsProtectedRoute>
                    <FeedbackManagementPage />
                  </AnalyticsProtectedRoute>
                }
              />
              {/* 操作日志页面 - 管理员专属 */}
              <Route
                path="operation-logs"
                element={
                  <AnalyticsProtectedRoute>
                    <OperationLogsPage />
                  </AnalyticsProtectedRoute>
                }
              />
              {/* 收藏页面 */}
              <Route path="favorites" element={<OrdersAndFavoritesPage />} />
              {/* 订单页面 */}
              <Route path="orders" element={<OrdersAndFavoritesPage />} />
              {/* 群聊管理页面 - 管理员专属 */}
              <Route path="group-chats" element={
                <AnalyticsProtectedRoute>
                  <GroupChatManagementPage />
                </AnalyticsProtectedRoute>
              } />
              {/* 设置页面 */}
              <Route path="settings" element={<SettingsPage />} />
              {/* 权限管理页面 - 超级管理员专属 */}
              <Route
                path="permissions"
                element={
                  <SuperAdminProtectedRoute>
                    <PermissionManagementPage />
                  </SuperAdminProtectedRoute>
                }
              />
              {/* 库存数据管理页面 - 超级管理员专属 */}
              <Route
                path="inventory-data-management"
                element={
                  <SuperAdminProtectedRoute>
                    <InventoryDataManagementPage />
                  </SuperAdminProtectedRoute>
                }
              />
              {/* 任务管理页面 - 管理员专属 */}
              <Route
                path="task-management"
                element={
                  <AnalyticsProtectedRoute>
                    <TaskManagementPage />
                  </AnalyticsProtectedRoute>
                }
              />
              {/* 悬赏令管理页面 - 管理员专属 */}
              <Route
                path="bounty-management"
                element={
                  <AnalyticsProtectedRoute>
                    <BountyManagementPage />
                  </AnalyticsProtectedRoute>
                }
              />
              {/* 数据分析页面 - 管理员专属 */}
              <Route
                path="analytics"
                element={
                  <AnalyticsProtectedRoute>
                    <AnalyticsPage />
                  </AnalyticsProtectedRoute>
                }
              />
              {/* 平台商城管理页面 - 管理员专属 */}
              <Route
                path="platform-store-management"
                element={
                  <AnalyticsProtectedRoute>
                    <PlatformStoreManagementPage />
                  </AnalyticsProtectedRoute>
                }
              />
              {/* 抽卡概率管理页面 - 管理员专属 */}
              <Route
                path="gacha-probability"
                element={
                  <AnalyticsProtectedRoute>
                    {featureFlags.gacha ? <GachaProbabilityManager /> : <FeatureDisabledPage title="抽卡概率管理" />}
                  </AnalyticsProtectedRoute>
                }
              />
              {/* 卡片类型管理页面 - 管理员专属 */}
              <Route
                path="card-type-management"
                element={
                  <AnalyticsProtectedRoute>
                    <CardTypeManagementPage />
                  </AnalyticsProtectedRoute>
                }
              />
              {/* 音乐管理页面 - 管理员专属 */}
              <Route
                path="music-management"
                element={
                  <AnalyticsProtectedRoute>
                    <MusicManagementPage />
                  </AnalyticsProtectedRoute>
                }
              />
              {/* 未知路径兜底 */}
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Route>
            {MOBILE_UI_ENABLED && mobileRouteElements}
          </Routes>
          </RootPathGate>
          </Suspense>
          </RoutedErrorBoundary>
          </MobileEntry>
        </BrowserRouter>
      </ResponsiveProvider>
      </ConfirmProvider>
    </AuthProvider>
  )
}

// 导出根组件
export default App
