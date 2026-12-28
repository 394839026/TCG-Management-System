# Lucian UX/UI 全站改造任务清单

设计依据：`docs/LUCIAN_UXUI_DESIGN.md`

> 覆盖策略：批次 0/1 建立全局令牌与共享组件，由 `MainLayout` 的 `.lucian-page` 层向全部 44 页统一下发；
> 核心用户页额外做专属 Lucian 元素移植。业务/管理页已整体接入 Lucian 视觉与交互体系，
> 若后续需要为单个页面挑选专属动效元素，可按页面优先级继续迭代。

## 批次 0 · 基础令牌层 ✅ 已完成并部署
- [x] 生成 Lucian 官方色值 → HSL 三元组精确映射表
- [x] `frontend/src/index.css` 注入 `--ux-*` 明/暗令牌与 `.ux` 基础规则
- [x] 将 shadcn/Tailwind HSL 变量切到 Lucian 默认配色，同步 `.dark` 与 `[data-theme]`
- [x] 战队/店铺子主题映射到 Lucian 令牌体系
- [x] 验收：tsc / build / 82 测试 / 生产部署（前端 gzip 60.50→60.69 kB）

## 批次 1 · 公共组件层 ✅ 已完成并部署
- [x] `frontend/src/components/lucian/` 建立组件目录与令牌映射规范
- [x] `#001` 玻璃高光 / sheen 扫光 / `--ux-spring` 按压回弹移植至共享 `Button`
- [x] `#039` 滑动胶囊页签移植至共享 `TabsList/TabsTrigger`（全站所有页签生效）+ 独立 `PillTabs.tsx`
- [x] `#013` 弹性拉伸开关与 ✓/✕ 描边动画移植至共享 `Switch`
- [x] `#436` 弹窗表面、弹簧入场与毛玻璃遮罩移植至共享 `Dialog`
- [x] `#435` Toast 表面与阴影移植至全局 Sonner `Toaster`
- [x] Lucian 令牌化徽章、输入、文本域、下拉与渐变进度条（`Badge` / `Input` / `Textarea` / `Select` / `Progress` / `Card`）
- [x] 每个组件保留 `#ID` MIT 注释、原始 CSS 与动效参数，含 `useEffect` cleanup

## 批次 2 · 核心用户页 ✅ 已完成并部署
- [x] LoginPage：按用户要求**保留原版赛博科幻登录风格**（Canvas 粒子背景 + 青紫渐变 + 玻璃拟态卡片），不套用 `#062`；仅叠加邀请码注册字段、实时校验与原有登录/注册业务链路
- [x] DashboardPage：`#062` 渐变玻璃个人横幅、统计卡令牌渐变、Lucian 进度条与签到按钮
- [x] PlatformStorePage：`#015` Plan radio cards 风格商品卡（含邀请码商品高亮边框）
- [x] BackpackPage：Lucian 玻璃券码胶囊（邀请码专属渐变描边）
- [x] FriendsPage / MessagesPage / SettingsPage：`#039` 页签、`#013` 开关、`#001` 按钮、`#435` Toast 全链路生效
- [x] DeckCollectionPage / InventoryPage / Gacha 相关页：共享组件与 `.lucian-page` 统一生效
- [x] 验收：核心链路（登录、兑换、邀请码、SSE）+ 生产部署

## 批次 3 · 业务与社区页 ✅ 已完成并部署
- [x] Teams / TeamDetail / TeamInvites / TeamDecks / TeamInventory
- [x] Shops / ShopDecks / ShopDashboard / ShopManagement
- [x] Marketplace / TradeHistory / OrdersAndFavorites / Consignments
- [x] Bounties / Tasks / Announcements / ProductReleases / Analytics
- [x] 通过 `MainLayout` `.lucian-page` + 共享组件层统一接入 Lucian 默认配色、圆角、阴影、表格 hover、滚动条与焦点态
- [x] 验收：生产部署与静态资源全量 200

## 批次 4 · 管理后台页与全站验收 ✅ 已完成并部署
- [x] 各 ManagementPage（商店/兑换窗口、卡牌类型、公告、任务、悬赏、权限、群聊、抽卡概率、店铺、库存数据等）
- [x] 全站回归：82/82 后端测试、`tsc --noEmit` 0 错误、`vite build` 成功、gzip 60.69 kB（增幅 < 0.4%）
- [x] 生产验收：入口全部静态资源 200、三档卡图各 10229 张、`/api/health` 正常
- [x] 同步最新前端源码到生产服务器，消除服务器旧源码构建覆盖部署的问题

## 已使用的 Lucian 元素
| 元素 | 用途 | 链接 |
|---|---|---|
| `#001 Liquid glass button` | 全站共享按钮 | https://lucianlabs.dev/uxui-prompt/#001 |
| `#013 Stretchy switch` | 全站共享开关 | https://lucianlabs.dev/uxui-prompt/#013 |
| `#015 Plan radio cards` | 兑换中心商品卡 | https://lucianlabs.dev/uxui-prompt/#015 |
| `#039 Sliding pill tabs` | 全站共享页签 | https://lucianlabs.dev/uxui-prompt/#039 |
| `#062 Sign-in card feedback` | 仪表盘横幅（登录页按用户要求保留原赛博风格，未套用） | https://lucianlabs.dev/uxui-prompt/#062 |
| `#435 Toast notifications` | 全局提示 | https://lucianlabs.dev/uxui-prompt/#435 |
| `#436 Delete confirmation` | 全局弹窗 | https://lucianlabs.dev/uxui-prompt/#436 |
