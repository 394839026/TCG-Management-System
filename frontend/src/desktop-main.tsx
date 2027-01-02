/**
 * 桌面端（Tauri）专用入口：只加载星图 · StarAtlas。
 *
 * 与网页版 main.tsx 完全隔离：不引入 App.tsx 的星轨/后台路由表、
 * DashboardPage（签到）与卡图库初始化，确保 EXE 内不含星轨功能代码。
 * 星图的登录、离线 SQLite 与云端同步由 staratlas/AuthGate 自行承载。
 */
import React from 'react'
import ReactDOM from 'react-dom/client'
import './index.css'
import StarAtlasApp from './staratlas/App'
import { AuthGate } from './staratlas/components/AuthGate'
import { installDesktopContextMenu } from './staratlas/platform/contextMenu'
import { installFontPreference } from './staratlas/platform/fonts'
import { installOverlayScrollbar } from './staratlas/platform/overlayScrollbar'
import './staratlas/index.css'

// 桌面端只认星图入口：若外部链接带入了星轨/后台路径，统一收敛回根路径
if (window.location.pathname !== '/' && window.location.pathname !== '/staratlas') {
  window.history.replaceState(null, '', '/')
}

installDesktopContextMenu()
installOverlayScrollbar()
void installFontPreference()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <div id="staratlas-root" data-theme="dark" data-motif="starAtlas">
      <AuthGate>
        <StarAtlasApp />
      </AuthGate>
    </div>
  </React.StrictMode>,
)
