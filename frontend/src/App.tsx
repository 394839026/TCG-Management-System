// TCG卡牌综合管理系统 - 根组件
// 负责整个应用的路由配置、认证上下文和权限控制

import { Suspense, lazy } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './contexts/AuthContext'
import { ProtectedRoute } from './components/ProtectedRoute'
import { SuperAdminProtectedRoute } from './components/SuperAdminProtectedRoute'
import { MainLayout } from './components/layout/MainLayout'
import { ResponsiveProvider } from './components/layout/ResponsiveLayout'
import { featureFlags } from './config/features'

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
const DashboardPage = lazy(() => import('./pages/DashboardPage').then(m => ({ default: m.DashboardPage })))
const InventoryPage = lazy(() => import('./pages/InventoryPage').then(m => ({ default: m.InventoryPage })))
const TeamsPage = lazy(() => import('./pages/TeamsPage').then(m => ({ default: m.TeamsPage })))
const TeamDetailPage = lazy(() => import('./pages/TeamDetailPage').then(m => ({ default: m.TeamDetailPage })))
const TeamInventoryPage = lazy(() => import('./pages/TeamInventoryPage').then(m => ({ default: m.TeamInventoryPage })))
const TeamDecksPage = lazy(() => import('./pages/TeamDecksPage').then(m => ({ default: m.TeamDecksPage })))
const ShopsPage = lazy(() => import('./pages/ShopsPage').then(m => ({ default: m.ShopsPage })))
const ShopDashboardPage = lazy(() => import('./pages/ShopDashboardPage').then(m => ({ default: m.ShopDashboardPage })))
const ShopManagementPage = lazy(() => import('./pages/ShopManagementPage').then(m => ({ default: m.ShopManagementPage })))
const DeckBuildingPage = lazy(() => import('./pages/DeckBuildingPage').then(m => ({ default: m.DeckBuildingPage })))
const DeckCollectionPage = lazy(() => import('./pages/DeckCollectionPage').then(m => ({ default: m.DeckCollectionPage })))
const DeckDetailPage = lazy(() => import('./pages/DeckDetailPage').then(m => ({ default: m.DeckDetailPage })))
const MarketplacePage = lazy(() => import('./pages/MarketplacePage').then(m => ({ default: m.MarketplacePage })))
const TradeHistoryPage = lazy(() => import('./pages/TradeHistoryPage').then(m => ({ default: m.TradeHistoryPage })))
const MessagesPage = lazy(() => import('./pages/MessagesPage').then(m => ({ default: m.MessagesPage })))
const TeamInvitesPage = lazy(() => import('./pages/TeamInvitesPage').then(m => ({ default: m.TeamInvitesPage })))
const FriendsPage = lazy(() => import('./pages/FriendsPage').then(m => ({ default: m.FriendsPage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then(m => ({ default: m.SettingsPage })))
const PermissionManagementPage = lazy(() => import('./pages/PermissionManagementPage').then(m => ({ default: m.PermissionManagementPage })))
const GachaPage = lazy(() => import('./pages/GachaPage').then(m => ({ default: m.GachaPage })))
const InventoryDataManagementPage = lazy(() => import('./pages/InventoryDataManagementPage').then(m => ({ default: m.InventoryDataManagementPage })))
const OrdersAndFavoritesPage = lazy(() => import('./pages/OrdersAndFavoritesPage').then(m => ({ default: m.OrdersAndFavoritesPage })))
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


// 数据分析页面的保护组件 - 仅管理员和超级管理员可访问
function AnalyticsProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, user } = useAuth()

  // 认证加载中显示加载动画
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    )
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

// 根组件 - 配置应用路由和上下文
function App() {
  return (
    // 认证上下文提供者 - 为整个应用提供认证状态
    <AuthProvider>
      {/* 响应式布局提供者 - 为整个应用提供响应式状态 */}
      <ResponsiveProvider>
        {/* 浏览器路由 - 使用HTML5 History API */}
        <BrowserRouter>
          {/* 路由配置 */}
          <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary" /></div>}>
          <Routes>
            {/* 认证路由 - 无需登录即可访问 */}
            <Route path="/login" element={<LoginPage />} />
            
            {/* 受保护路由 - 需要登录才能访问，包含主布局 */}
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <MainLayout />
                </ProtectedRoute>
              }
            >
              {/* 首页重定向到仪表板 */}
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
              {/* 卡组构建页面 */}
              <Route path="deck-building" element={<DeckBuildingPage />} />
              {/* 卡组收藏页面 */}
              <Route path="decks" element={<DeckCollectionPage />} />
              {/* 卡组详情页面 */}
              <Route path="decks/:id" element={<DeckDetailPage />} />
              {/* 抽卡页面（可通过 VITE_FEATURE_GACHA_ENABLED 暂时禁用） */}
              <Route path="/gacha" element={featureFlags.gacha ? <GachaPage /> : <FeatureDisabledPage title="抽卡模拟器" />} />
              {/* 对战工具 */}
              <Route path="/battle-tools" element={<BattleToolsPage />} />
              <Route path="/rune-battle-calculator" element={<Navigate to="/battle-tools" replace />} />
              {/* 交易市场页面 */}
              <Route path="marketplace" element={<MarketplacePage />} />
              {/* 交易历史页面 */}
              <Route path="marketplace/history" element={<TradeHistoryPage />} />
              {/* 消息页面 */}
              <Route path="messages" element={<MessagesPage />} />
              {/* 好友页面 */}
              <Route path="friends" element={<FriendsPage />} />
              {/* 查看他人库存页面 */}
              <Route path="user-inventory/:userId" element={<UserInventoryViewPage />} />
              {/* 团队邀请页面 */}
              <Route path="team-invites" element={<TeamInvitesPage />} />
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
          </Routes>
          </Suspense>
        </BrowserRouter>
      </ResponsiveProvider>
    </AuthProvider>
  )
}

// 导出根组件
export default App
