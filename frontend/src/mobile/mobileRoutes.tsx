import { lazy } from 'react'
import { Route } from 'react-router-dom'
import { ProtectedRoute } from '@/components/ProtectedRoute'

/**
 * /m 路由子树（方案 C：独立壳 + 按 A/B/C 分级复用）。
 * 由 App.tsx 以 {MOBILE_UI_ENABLED && mobileRouteElements} 挂到 <Routes> 里；
 * 桌面 44 条路由一行不动。
 *
 * 注意：现有 PickupPage 在桌面 ProtectedRoute 内、取件接口需要登录，
 * 所以 /m/pickup/:code? 也放在受保护分组里：未登录先到 /m/login?next=/m/pickup/CODE，
 * 登录后由 LoginPage 读 next 回跳，code 不丢。
 */
const MobileApp = lazy(() => import('./MobileApp'))
const MobileLogin = lazy(() => import('./pages/MobileLogin'))
const MobileHome = lazy(() => import('./pages/MobileHome'))
const MobileAlbum = lazy(() => import('./pages/MobileAlbum'))
const MobileDeckDetail = lazy(() => import('./pages/MobileDeckDetail'))
const MobileMarket = lazy(() => import('./pages/MobileMarket'))
const MobileMessages = lazy(() => import('./pages/MobileMessages'))
const MobileChat = lazy(() => import('./pages/MobileChat'))
const MobileGroupChat = lazy(() => import('./pages/MobileGroupChat'))
const MobileMe = lazy(() => import('./pages/MobileMe'))
const MobileSettings = lazy(() => import('./pages/MobileSettings'))
const MobilePickup = lazy(() => import('./pages/MobilePickup'))
const MobileDesktopOnly = lazy(() => import('./pages/MobileDesktopOnly'))
const MobileNotFound = lazy(() => import('./pages/MobileNotFound'))
const MobileConsignments = lazy(() => import('./pages/MobileConsignments'))
const MobileTradeHistory = lazy(() => import('./pages/MobileTradeHistory'))
const MobileOrders = lazy(() => import('./pages/MobileOrders'))
const MobileFriends = lazy(() => import('./pages/MobileFriends'))
const MobileTeams = lazy(() => import('./pages/MobileTeams'))
const MobileTeamInvites = lazy(() => import('./pages/MobileTeamInvites'))
const MobileUserInventory = lazy(() => import('./pages/MobileUserInventory'))
const MobileDeckBuilding = lazy(() => import('./pages/MobileDeckBuilding'))
const MobileAnnouncements = lazy(() => import('./pages/MobileAnnouncements'))
const MobileBounties = lazy(() => import('./pages/MobileBounties'))
const MobileTasks = lazy(() => import('./pages/MobileTasks'))
const MobileBattleTools = lazy(() => import('./pages/MobileBattleTools'))
const MobileRuneBattle = lazy(() => import('./pages/MobileRuneBattle'))
const MobileShadowverse = lazy(() => import('./pages/MobileShadowverse'))
const MobileGacha = lazy(() => import('./pages/MobileGacha'))
const MobilePlatformStore = lazy(() => import('./pages/MobilePlatformStore'))
const MobileProductReleases = lazy(() => import('./pages/MobileProductReleases'))
const MobileShops = lazy(() => import('./pages/MobileShops'))
const MobileShopDashboard = lazy(() => import('./pages/MobileShopDashboard'))
const MobileShopDecks = lazy(() => import('./pages/MobileShopDecks'))
const MobileTeamDetail = lazy(() => import('./pages/MobileTeamDetail'))
const MobileTeamInventory = lazy(() => import('./pages/MobileTeamInventory'))
const MobileTeamDecks = lazy(() => import('./pages/MobileTeamDecks'))
const MobileAnalytics = lazy(() => import('./pages/MobileAnalytics'))
const MobilePermissions = lazy(() => import('./pages/MobilePermissions'))
const MobileInventoryData = lazy(() => import('./pages/MobileInventoryData'))
const MobileCardTypes = lazy(() => import('./pages/MobileCardTypes'))
const MobileBountyManagement = lazy(() => import('./pages/MobileBountyManagement'))
const MobileTaskManagement = lazy(() => import('./pages/MobileTaskManagement'))
const MobileStoreManagement = lazy(() => import('./pages/MobileStoreManagement'))
const MobileGachaProbability = lazy(() => import('./pages/MobileGachaProbability'))
const MobileMusicManagement = lazy(() => import('./pages/MobileMusicManagement'))
const MobileGroupChats = lazy(() => import('./pages/MobileGroupChats'))
const MobileShopManagement = lazy(() => import('./pages/MobileShopManagement'))
const MobileTransport = lazy(() => import('./pages/MobileTransport'))

export const mobileRouteElements = [
  <Route key="m-login" path="/m/login" element={<MobileLogin />} />,
  <Route
    key="m"
    path="/m"
    element={
      <ProtectedRoute loginPath="/m/login">
        <MobileApp />
      </ProtectedRoute>
    }
  >
    <Route index element={<MobileHome />} />
    <Route path="album" element={<MobileAlbum />} />
    <Route path="decks/:id" element={<MobileDeckDetail />} />
    <Route path="market" element={<MobileMarket />} />
    <Route path="messages" element={<MobileMessages />} />
    <Route path="messages/:id" element={<MobileChat />} />
    <Route path="group-chats/:id" element={<MobileGroupChat />} />
    <Route path="me" element={<MobileMe />} />
    <Route path="settings" element={<MobileSettings />} />
    <Route path="pickup/:code?" element={<MobilePickup />} />
    <Route path="consignments" element={<MobileConsignments />} />
    <Route path="transport" element={<MobileTransport />} />
    <Route path="market/history" element={<MobileTradeHistory />} />
    <Route path="orders" element={<MobileOrders />} />
    <Route path="favorites" element={<MobileOrders />} />
    <Route path="friends" element={<MobileFriends />} />
    <Route path="teams" element={<MobileTeams />} />
    <Route path="team-invites" element={<MobileTeamInvites />} />
    <Route path="user-inventory/:userId" element={<MobileUserInventory />} />
    <Route path="deck-building" element={<MobileDeckBuilding />} />
    <Route path="announcements" element={<MobileAnnouncements />} />
    <Route path="bounties" element={<MobileBounties />} />
    <Route path="tasks" element={<MobileTasks />} />
    <Route path="battle-tools" element={<MobileBattleTools />} />
    <Route path="battle-tools/rune" element={<MobileRuneBattle />} />
    <Route path="battle-tools/shadowverse" element={<MobileShadowverse />} />
    <Route path="gacha" element={<MobileGacha />} />
    <Route path="platform-store" element={<MobilePlatformStore />} />
    <Route path="product-releases" element={<MobileProductReleases />} />
    <Route path="shops" element={<MobileShops />} />
    <Route path="shops/:id/dashboard" element={<MobileShopDashboard />} />
    <Route path="shops/:id/decks" element={<MobileShopDecks />} />
    <Route path="shops/:id/management" element={<MobileShopManagement />} />
    <Route path="teams/:id" element={<MobileTeamDetail />} />
    <Route path="teams/:id/inventory" element={<MobileTeamInventory />} />
    <Route path="teams/:id/decks" element={<MobileTeamDecks />} />
    <Route path="analytics" element={<MobileAnalytics />} />
    <Route path="permissions" element={<MobilePermissions />} />
    <Route path="inventory-data-management" element={<MobileInventoryData />} />
    <Route path="card-type-management" element={<MobileCardTypes />} />
    <Route path="bounty-management" element={<MobileBountyManagement />} />
    <Route path="task-management" element={<MobileTaskManagement />} />
    <Route path="platform-store-management" element={<MobileStoreManagement />} />
    <Route path="gacha-probability" element={<MobileGachaProbability />} />
    <Route path="music-management" element={<MobileMusicManagement />} />
    <Route path="group-chats" element={<MobileGroupChats />} />
    <Route path="desktop-only" element={<MobileDesktopOnly />} />
    <Route path="*" element={<MobileNotFound />} />
  </Route>,
]
