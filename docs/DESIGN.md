# 星轨 · Starlane —— 项目总体设计文档

> 版本：v1.0 ｜ 日期：2026-12-29 ｜ 状态：与当前生产实现同步
>
> 本文档是项目的**总体设计入口**，描述系统定位、架构、数据模型、核心业务、接口约定、前后端结构、安全与可靠性设计、部署运行方式与演进方向。各专项设计见文末「关联文档」。

---

## 1. 产品定位与设计原则

### 1.1 定位

面向集换式卡牌（TCG）玩家的**信息发布 + 信用背书 + 社团运营**平台，覆盖：

- 电子卡册与库存管理（含卡图识别入库）
- 卡组构筑与共享、卡组码互导
- 星网交易（挂单 / 求购 / 交换）与线下成交信誉
- 战队、店铺、寄存转交、签约赞助、订单
- 抽卡模拟、任务成长、兑换中心、邀请码
- 即时通讯（私信 / 群聊 / 店铺会话）与站内通知
- 新品预定接龙、赛事清单与激励发放、意见反馈
- 对战辅助工具（符文战场、影之诗、数码宝贝、宝可梦）

**平台边界**：卡牌对应现实实体，交割与资金往来由玩家线下完成。平台不接入现实货币、不托管资金、不承诺物流，重点做好挂单信息透明与交易信誉可追溯（详见 `docs/ECONOMY-EVE-COMPARISON.md`）。

### 1.2 设计原则

| 原则 | 落地方式 |
|---|---|
| 最小权限 | `user / admin / superadmin` 三级角色 + ABAC；高危能力（赛事、预定、发奖、权限、清空库存、以图搜卡）按角色收敛，前后端双重校验 |
| 数据一致 | 资金/积分/名额/库存等写操作使用 `withLock` + MongoDB 事务 + 条件原子更新；关键业务建唯一索引兜底 |
| 低带宽优先 | 卡图三档 WebP（micro/thumb/full）+ 本地化存储 + 长缓存；上传大图前端压缩；接口 gzip |
| 实时而非轮询 | SSE 事件流驱动前端缓存精准失效，聊天系统已去除轮询 |
| 可恢复发布 | 无感原子发布（`safe-build`）+ 发布基线 + 每 5 分钟发布守卫自动恢复，旧 chunk 保留 24h |
| 周期可审计 | 每日自动数据库备份（校验通过才落盘，保留 30 天）、请求日志与错误日志分离、功能开关可回退 |
| 明确契约 | REST + 统一响应 `{success, message, data}`；列表使用分页/游标；ID 契约统一（详见 §6.1） |

---

## 2. 总体架构

### 2.1 运行拓扑

```
浏览器（桌面响应式 SPA；手机/平板访问同一套桌面适配界面；/m 为显式移动入口，不自动跳转）
        │  HTTPS（备案后）/ HTTP（当前）
        ▼
Nginx（静态 dist、/card-library* 三档卡图长缓存、gzip、/api 反向代理、SSE 关闭缓冲、超时 3600s）
        │  http://127.0.0.1:8000
        ▼
Node.js · Express 5（REST API + SSE /api/events + 识别服务 + 定时维护）
        ├── MongoDB 8（单节点副本集 rs0，52+ 集合；事务/锁/索引）
        ├── 本地磁盘：卡图库 / 上传文件 / 前端 dist
        ├── （可选）Redis（ioredis；未配置时内存共享层降级）
        └── （可选）云端视觉识别（未配置时本地 OCR + 图像特征链路）
```

- 生产环境后端仅监听 `127.0.0.1:8000`，由 Nginx 对外提供服务；`trust proxy` 取真实客户端 IP。
- 后端进程由 PM2 托管（单实例 fork，`max_memory_restart` 约 1.8GB，日志分置 out/error）。

### 2.2 代码分层与目录

| 目录 | 职责 |
|---|---|
| `server.js` | 应用入口：中间件链、路由挂载、SSE、静态资源、错误处理、监听与优雅关闭 |
| `routes/` | 39 个业务路由模块（见 §5 与 README 功能清单） |
| `models/` | 44 个 Mongoose 模型（见 §4） |
| `services/` | 领域服务：`chatService`、`cardRecognition`（识别）、`sveGachaEngine`、`productReleaseReminder`、`queryCache`、`sharedState` |
| `middleware/` | `auth`（JWT/角色）、`abac`、`concurrencyControl`（串行锁/限流/事务）、`noSqlInject`、`upload` |
| `utils/` | `eventBus`（SSE 广播）、`imageFeatures`（pHash/直方图）、`officialAccounts`（官方账号多 IP）、`security`（字段白名单）、`taskProgress`、`deckCode`、`cardSearch`、`pagination` 等 |
| `frontend/` | React 18 + TypeScript + Vite 6 单页应用（桌面 + 移动入口 + 组件库 + 服务层） |
| `scripts/` | 数据迁移/回填、卡图库构建、诊断脚本，以及 `tcg-mongo-backup`（备份） |
| `tests/` | Node 内置测试运行器（`node:test`）单测，当前 108 项 |
| `docs/` | 总体设计（本文档）与专项设计文档 |

### 2.3 服务端中间件链（顺序敏感）

1. 同源 Origin 归一化（浏览器同源 POST 携带的 Origin 与 Host 一致时按同源处理，避免误拒）
2. CORS 白名单（`CORS_ORIGIN` + 本地开发地址；生产环境非白名单拒绝）
3. 基础安全响应头：`X-Content-Type-Options: nosniff`、`X-Frame-Options: SAMEORIGIN`、`Referrer-Policy`、`Permissions-Policy: camera=(self), microphone=(), geolocation=()`
4. SSE `/api/events`（**位于 compression 之前**，避免流式响应被 gzip 缓冲）
5. `compression()` 响应压缩
6. `express.json/urlencoded` 限制 2MB；空 body 兜底为 `{}`
7. `noSqlInject`：拒绝 MongoDB 操作符键（`$` 开头）与原型污染键
8. `/api/health`（DB 连通时 200，否则 503）
9. 静态资源 `public/`、业务路由、统一错误处理、端口监听与 `closeAllClients()` 优雅关闭

---

## 3. 技术栈与选型理由

| 层 | 选型 | 说明 / 理由 |
|---|---|---|
| 后端运行时 | Node.js（LTS）+ Express 5（CommonJS） | 生态成熟、与现有代码一致；团队偏好轻量 |
| 数据库 | MongoDB + Mongoose 9（副本集 rs0） | 文档模型适合卡牌/构筑/卡组等嵌套结构；副本集支持事务 |
| 缓存/共享 | ioredis（可选） | 多实例部署时才需要；未配置自动降级为进程内共享层 |
| 认证 | JWT（Bearer）+ bcryptjs + express-validator | `tokenVersion` 实现改密/登出失效；无状态水平扩展 |
| 实时 | SSE（`text/event-stream`）+ `eventBus` | 比 WebSocket 简单、穿透代理友好；配合 React Query 精准失效 |
| 文件 | multer（内存/磁盘）+ sharp + `@e965/xlsx` | 图片压缩转 WebP 三档；Excel 导入导出使用已修补高危漏洞的社区版 |
| 识别 | tesseract.js（OCR）+ sharp + 自研 pHash/直方图 | 无外部依赖可离线运行；内存特征索引 + fast 分流（§5.11） |
| 前端 | React 18 + TypeScript + Vite 6 | 类型安全、构建快；`tsc -p tsconfig.app.json --noEmit` |
| 状态/请求 | @tanstack/react-query 5 + axios | 服务端状态缓存、失效联动；axios 统一鉴权错误处理 |
| 路由 | react-router-dom 7 | 路由级懒加载 + 权限守卫组件 |
| UI | Tailwind CSS 3 + Radix UI（shadcn 模式）+ lucide-react + recharts + sonner | 统一设计语言（Lucian UX/UI）；图表分析；轻量 Toast |
| 部署 | Nginx + PM2 + 运维脚本（发布守卫、备份） | 单机低配优化；无感发布；自动恢复 |

---

## 4. 权限模型与数据设计

### 4.1 角色与权限口径

| 能力 | user | admin | superadmin |
|---|---|---|---|
| 电子卡册、卡组、交易、战队、店铺、聊天、反馈、报名赛事、预定参与 | ✅ | ✅ | ✅ |
| 以图搜卡 / 拍照入库 / 摄像头识别入库 / 清空个人库存 | ❌ | ✅ | ✅ |
| 物料品类（`material`）查看与操作 | ❌ | ✅ | ✅ |
| 反馈管理（列表/处理/回复/删除） | ❌ | ✅ | ✅ |
| 赛事、预定活动、发奖、权限管理、库存模板、官方数据、群聊/任务/悬赏/兑换窗口/卡类/抽卡概率/音乐管理 | ❌ | 仅「数据分析」等部分管理页 | ✅（赛事/预定/发奖/权限等限超管） |
| 管理端页面（`/analytics`、`/feedback-management` 等） | ❌ | ✅ | ✅ |

- 后端：`protect`（JWT 校验）+ `authorize(...roles)`，必要时叠加资源级校验（如仅本人可改、仅店主/员工可操作店铺）。
- 前端：`ProtectedRoute`、`SuperAdminProtectedRoute`、`AnalyticsProtectedRoute` 路由守卫；菜单按角色渲染。
- 高敏功能开关：`RECOGNITION_ADMIN_ONLY=true`（以图搜卡/拍照入库仅管理员，前后端共用口径）；`FEATURE_GACHA_ENABLED=false`（抽卡入口关闭）。

### 4.2 核心数据模型（按领域）

**用户与成长**：`User`（角色、等级/经验、积分/星币、`tokenVersion`、官方账号多组绑定 `officialAccounts:{game,officialId,officialNickname}[]` 与旧单组字段兼容、`uid` 自动生成 `TCG+年份+4 位`）、`InviteCode`（邀请码，兑换中心核销）、`Task / UserTask`、`UserCollectionProgress`、`UserStatsHistory`、`Backpack`、`ActivityLog`、`Announcement`、`Notification`（含 `feedback_reply`、`tournament_reward` 等类型）。

**卡牌与库存**：
- `Inventory`（全局卡牌模板，约 9470 张，字段含 `itemNo/itemName/gameType/itemType/rarity/rarityCode/manaCost/profession/setName/version/cardProperty/colorIdentity/images` 等）
- `UserInventory`（每人每卡数量；唯一索引 `userId+inventoryItemId`；字段 `quantity/borrowedQuantity/value` 等）
- `CardFeature`（图像特征：`itemNo` 唯一、`phash[64]`、`hist[512]`、`sourceHash`）
- `InventoryViewRequest`（库存查看授权）、`CardType`（卡类）、`ProductRelease / ProductReleaseFollow`（发售日历）

**卡组与战队**：`Deck`（6 卡区构筑、公开/点赞/收藏、库存构筑占用）、`Team / TeamInvite / TeamJoinRequest`、战队共享库存与卡组、签约信息。

**交易与订单**：`TradeListing`（挂单/求购/交换；占用库存）、`TradeMessage`、`Review`（信誉评价）、`Order`（店铺订单状态机）、`FavoriteListing`、`Consignment`（寄存转交：二维码 + 8 位取件码、原子过户、30 天期限）、`Shop / ShopConversation / ShopInventoryItem`。

**社交与聊天**：`Conversation`（会话，`type: private|group|shop`，`lastSeq`）、`Message`（独立消息文档，`{conversation,seq}` 唯一）、`ConversationState`（每人每会话 `lastReadSeq`）、`Friendship`、`GroupChat`（群配置/成员）、`ShopMessage`。

**抽卡与运营**：`GachaProbability`、`GachaSimulationRecord`、`SveGachaCard / SveGachaSave`、`PlatformStoreItem / PlatformStoreRedemption`。

**新品预定**：`PreorderCampaign`（`type: normal|special`、`specialRules:{allowCancel,maxTotalPerUser}`、`tiers:[{name,quota,requiredLevel,costPoints,costCoins,maxPerUser,rewards}]`、截止时间）、`PreorderEntry`（`campaign,user,tierIndex,quantity,status,costSnapshot,paid,refunded,serialNo`；多档位唯一索引 `campaign+user+tierIndex`）。

**赛事**：`Tournament`（`title,game,eventDate,registrationDeadline,capacity,minLevel,status,milestoneTiers[]`）、`TournamentRegistration`（`tournament+user` 唯一；`status: active|cancelled`、`note`、`registeredAt`）、`TournamentReward`（`dedupeKey` 唯一幂等、`batchId,tierLabel,rank,points,coins,exp,otherReward,milestoneLabels,milestoneBonus`）。

**反馈与运维**：`Feedback`（`category: report|bug|suggestion|other`、`status: pending|processing|resolved|rejected`、`targetType/targetId/targetName`、`pageUrl/contact`、`adminReply`、`handledBy/handledAt`）、`Music`。

> 索引策略：除各模型唯一约束外，列表类集合按「过滤字段 + createdAt」建复合索引（如 `Feedback: category+status+createdAt`、`PreorderEntry: campaign+status+serialNo`、`TournamentReward: user+grantedAt` 等）。生产库当前 52 个集合、索引齐全。

---

## 5. 核心业务设计

### 5.1 认证、注册与账号

- 登录签发 JWT（Bearer），`tokenVersion` 随改密/强制登出递增使旧令牌失效；前端登出时清理旧 token 与 React Query 缓存，避免串号。
- **注册必须邀请码**：邀请码在兑换中心作为商品上架，注册用户兑换后获得一次性邀请码（`INV-XXXX-XXXX-XXXX`），新用户注册时核销；管理员后台建号不受限制。
- 普通用户**不开放邮箱自助修改**、不开放以图搜卡/拍照入库；用户可维护个人头像与官方游戏账号。

### 5.2 电子卡册与库存

- 卡册展示：按 IP / 稀有度 / 卡类 / 费用 / 颜色 / 职业 / 系列 / 价格区间等筛选与排序；支持网格/列表视图、分页。
- 数量变更走 `PUT /api/user-inventory/:id(/increment)`：`increment` 为原子累加（拍照/识别入库专用，输入为“本次新增数量”）；直接设置数量时以 `borrowedQuantity` 为下限，防止抹掉借用数量。
- 卡牌被「库存构筑卡组」「星网挂单」占用时不可被清空（清空前校验占用并提示）。
- 「清空我的库存」仅管理员可见可用（前端 `isAdmin` + 后端 `authorize('admin','superadmin')`），防止普通用户误触或绕过界面清库。
- 库存查看授权（`InventoryViewRequest`）允许他人按授权查看指定用户卡册。

### 5.3 卡图识别入库（以图搜卡 / 拍照入库 / 摄像头识别）

识别算法与性能见 §5.11。入口（`InventoryPage`）仅管理员，包含三种方式：

1. **以图搜卡**：上传图片识别 → 定位到卡册中对应卡。
2. **拍照入库**：上传图片识别 → 选择候选、填新增数量 → 原子累加入库。
3. **摄像头快速识别入库**：实时取景（支持外接 USB 摄像头枚举/切换、热插拔刷新）→ 快速识别 / 批量入库两模式；支持实时自动识别（免拍照）、批量队列同卡合并数量一键入库；HTTP 非安全上下文或权限受限时自动降级为上传图片。

### 5.4 卡组与构筑

- 6 卡区构筑、费用曲线与统计；公开卡组支持点赞/收藏；战队/店铺共享构筑与借用。
- 卡组码 `TCG1:` 紧凑格式导出/导入。
- 官方卡组截图导入：`POST /api/recognition/identify-batch`（网格切片 + 图像特征匹配，OCR 兜底；`multiSelect` 场景不走 fast 直出）；前端先人工校对再导入。

### 5.5 交易、订单与信誉

- 星网挂单（出售/求购/交换）：上架时校验并占用卡册数量，取消/成交释放；交易私信随挂单建立。
- 订单：店铺订单状态机，下单自动建群、取消归还库存。
- 信誉：线下成交后双向评价（分项星级 + 留言），按均分/好评率/成交数自动重算信誉分；管理员可隐藏违规差评（详见 `docs/REPUTATION-SYSTEM-DESIGN.md`）。

### 5.6 战队、店铺与寄存

- 战队：主动申请加入 + 队长/管理员审批；成员角色与权限；共享库存/卡组；资金池；签约选手与赞助。
- 店铺：CRUD、员工权限、货架、销售看板；签约战队（申请→战队同意→生效、合同 PDF 鉴权下载、解除 7 天倒计时、到期前续签）。
- 寄存转交：寄存清单、领取二维码 + 8 位取件码（可打印）、指定接收人优先、领取时库存原子过户与失败补偿、30 天期限倒计时与过期自动退回。

### 5.7 聊天系统（会话 - 消息 - 已读位点）

核心范式：**会话与消息分离、服务端自增 `seq`、已读用位点**：

- `Conversation.lastSeq` 通过 `findOneAndUpdate($inc)` 原子递增，`Message` 以 `{conversation, seq}` 唯一索引保证有序与去重。
- 已读：`ConversationState.lastReadSeq` 推进，未读数由 `lastSeq - lastReadSeq` 推导。
- 分页：`beforeSeq` 游标，避免深分页。
- 实时：`eventBus` 广播新消息事件，前端 `useRealtimeSync` 精准失效 `['messages', id]` 与 `['conversations']`，无 2 秒轮询。
- 三套（私信、群聊、店铺会话）统一到该模型；详见 `docs/CHAT_DESIGN.md`（原 `DESIGN.md` 归档）。

### 5.8 抽卡、成长与运营

- 抽卡：概率配置、保底与模拟记录；入口受 `FEATURE_GACHA_ENABLED` 开关控制（当前关闭）。
- 成长：等级/经验（100 经验升一级，上限 100）、积分与星币；签到、任务、悬赏令、公告、活动日志、音乐播放器。每日签到与每日经验按北京时间 0:00:00 重置（`utils/beijingDay.js`，兼容历史 `toDateString()` 存储）；`/api/auth/me` 与 `/api/level-system/me` 下发 `checkInResetAt`，桌面/移动签到卡片显示倒计时，且客户端在北京时间 0 点整自动同步 `canCheckIn`，无需刷新页面。
- 兑换中心：平台商品（个人/战队）、券码进背包；邀请码商品化。

### 5.9 新品预定接龙

- **类型**：`normal`（普通预定，有激励、无消耗）与 `special`（特殊预定，需消耗积分/星币并有额外限制）。
- **档位**：一个活动可设多个档位，每个档位有独立名额、等级门槛、消耗（积分/星币）、限购与激励；超管发布/编辑/核销/删除均限 `superadmin`。
- **份数**：1～50 份，可多档位独立参与；截止前可改份数或退出。
- **一致性与资金**：加入/改份数/退出/核销使用 `withLock` + `executeTransaction` + 条件原子更新：按份扣名额、按份扣积分/星币并记录 `costSnapshot`，退差/取消按快照退款；余额不足 400；已有接龙后锁定类型、规则与档位；不可取消策略与活动累计限购生效；超管驳回/删除时退款。
- 详见 `docs/PREORDER_DESIGN.md`。

### 5.10 赛事清单与激励

- **赛事**：`Tournament`（项目限四项：影之诗进化对决 / 宝可梦 / 符文战场 / 数码宝贝；报名截止、名额、最低等级、状态 active/closed）。
- **报名**：玩家自助报名/取消（并发加锁、名额校验、截止时间、最低等级、已发奖不可取消）；**超管手动导入参赛名单**：粘贴每行一个（用户名 / UID / 邮箱 / 官方 ID / 官方昵称 / 用户 ID），精确匹配站内用户，单次 ≤200 人；已报名跳过、取消过恢复、未匹配列出；不受截止/等级/名额限制；导入与玩家报名共用同一把锁与事务，保证不超员不重录。
- **发奖**：超管从报名名单一键导入 + 手动搜索/粘贴补充；名次模板默认「冠军 / 亚军 / 四强 / 参与奖」，可调整奖励与顺序后套用；`dedupeKey` 幂等避免重复发放；即时到账（积分/星币/经验，自动升级）并发送 `tournament_reward` 通知；玩家在「我的赛事激励」查看并标记已读。
- **人数达标解锁分级激励**：超管可为赛事配置最多 8 档 `milestoneTiers`（达标人数、档位名、额外积分/星币/经验/其他奖励、说明），按门槛升序且不可重复；以有效报名人数（去重 active 报名）判定所有已达标档位并累进叠加，在 `/grant` 事务内由服务端权威计算并叠加到每位获奖者（含 `milestoneLabels`/`milestoneBonus` 留痕与通知说明），前端展示解锁进度、下一档差额与实发预览；修改档位不追溯已发奖励。
- 详见 `docs/TOURNAMENT_DESIGN.md`。

### 5.11 图像识别系统设计（性能核心）

**链路**：`POST /api/recognition/identify`（multipart，≤8MB，jpeg/png/webp/gif）→ 管理员专属 → 图像特征 + OCR 融合。

1. **卡库目录缓存**：`getCatalog()` 10 分钟 TTL；按 `itemNo`（或名称+系列）去重。
2. **图像特征内存索引**：`CardFeature` 全量（约 9475 条、约 52MB BSON）一次性加载并压缩为 `pHash: Uint8Array(64)` + `hist: Float32Array(512)`，TTL 10 分钟，`prewarmFeatures()` 完成后失效重建。避免每请求约 0.5s 的数据库传输。
3. **多窗口匹配**：上传图提取 7 个裁剪窗口（全图、中央 80%/60%、左右/上下半），与库特征计算最佳相似度；`featureSimilarity = (1-w)·pHash相似度 + w·颜色直方图余弦`，直方图权重随 pHash 置信度自适应（低 pHash 时压低，避免同色系误命中）。
4. **OCR**：Tesseract（`chi_sim+eng`，本地语言包）；`preprocessForOcr`（灰度 + 对比度拉伸，放大到 ≥1200px 宽）；`cropBottomForOcr`（底部 30% 二值化识别卡号）。**按需两次**：主图 OCR 命中强（≥0.9）则不再跑底部，否则补底部重新合并匹配。
5. **`fast` 三级分流**（摄像头/上传快速识别传 `fast=1`）：
   - `confident`：图像分 ≥0.9 且领先第二名 ≥0.1，或同图多条目（第二名 ≥0.98）→ 直接返回候选（`fast-image`），跳过 OCR；
   - `provisional`：0.85~0.9 或分差不足 → 先立即返回图像候选（`fast-image-provisional`），前端后台再发完整请求做 OCR 精修并更新候选（不覆盖用户已选）；
   - `none`：<0.85 → 完整 OCR 回退（`full`），不牺牲低质量图片准确度。
6. **排序融合**：图像证据（+0.15+0.15×imageScore）、OCR 卡名具体度、卡号命中、IP 线索（OCR 卡号前缀或候选多数 IP）加权，展示分保持原始相似度。
7. **云端兜底**：`CLOUD_VISION_API_URL/KEY` 配置且本地最高分 <0.6 时启用（当前未配置，自动跳过）。
8. **性能实测**（线上）：完整识别 9.1~9.5s（其中 OCR 6.5~8.1s）→ 优化后：原图 fast 直出 **0.28~0.7s**；翻拍图 provisional **0.2~0.7s** 出候选 + 后台精修；仅低质量翻拍回退完整 OCR（约 4~6s）。上传弹窗同样采用 fast + 精修；大图上传前压缩（最长边 1920px / JPEG 0.86）。
9. **权限与资源**：`RECOGNITION_ADMIN_ONLY=true` 时仅 admin/superadmin，普通用户接口 403。识别服务常驻内存约 0.8GB（含 Tesseract worker 与特征缓存），PM2 内存上限 1800MB。

### 5.12 对战工具

- 符文战场计分器、影之诗对战工具（OCR 识别主战者）。
- 数码宝贝：仅记录先后手与**共用** 21 格内存刻度（我方 10→0→对方 10），无单人内存条、无 ± 按钮、无回合开始/结束。
- 宝可梦：**仅投硬币**（正面/反面结果与次数统计、最近记录、Web Audio 合成金属音效与静音开关），不记录猜正反或其他战斗数值。

### 5.13 意见反馈

- 渠道：违规举报 / Bug 反馈 / 功能建议 / 其他；举报含对象类型（用户/店铺/战队/交易商品/订单/聊天消息/其他）与 ID/名称；Bug/建议可附页面路径（仅允许站内相对路径或 http(s)，拒绝 `javascript:`）与联系方式。
- 限流：同一用户 60 秒最多 5 条；标题 2~100 字、内容 5~2000 字。
- 状态流转：待处理 → 处理中 → 已解决 / 已驳回；管理端回复或结案时生成 `feedback_reply` 通知提交人；**仅当状态或回复变化才通知**（避免重复保存轰炸）；接口统一序列化补齐 `id` 字段（前端契约），支持关键词（标题/内容/提交人/被举报对象）与渠道/状态筛选及统计。
- 管理页 `/feedback-management` 仅管理员；意见反馈页 `/feedback` 登录可用。

### 5.14 官方账号绑定（多 IP 多组）

- 仅保留四个游戏 IP：影之诗进化对决、宝可梦、符文战场、数码宝贝；每个 IP 可绑定各自 `officialId / officialNickname`（`officialAccounts[]`），旧单组字段兼容读取；旧非标准 IP 以「（旧）」展示。
- 用于赛事报名与发奖名单按赛事项目优先展示/匹配官方账号（精确匹配官方 ID 或昵称）。

### 5.15 通知与实时同步

- `Notification`：点赞/评论/回复、订单、交易、战队、邀请码、预定激励、赛事激励、反馈回复等类型；未读红点、分页列表、跳转目标。
- SSE `GET /api/events`：`eventBus.broadcast` 发送同步事件（如 `resource: 'feedback'`、消息事件），前端 `useRealtimeSync` 映射到 React Query 缓存失效；连接断开自动重连；进程关闭时先结束所有 SSE 连接避免阻塞重启。

---

## 6. 接口设计约定

### 6.1 基本约定

- 路径前缀 `/api/*`，REST 风格；除注册/登录/健康检查外均需 `Authorization: Bearer <token>`。
- 响应统一 `{ success: boolean, message?: string, data?: ... }`；列表附带 `total/page/limit` 或游标字段；错误使用 400/401/403/404/409/429/500 对应语义。
- 分页：`parsePagination(query, defaultLimit, maxLimit)`；大列表统一上限（如反馈管理 100、名单 500、单次导入 200）。
- 上传：multipart；识别图片 ≤8MB，仅 image/jpeg|png|webp|gif；头像/店铺/战队 logo 由服务端压缩裁切 WebP。
- ID 契约：Mongoose lean 查询仅返回 `_id`，涉及前端 `id` 契约的接口（如反馈）统一由 `serializeFeedback` 补齐 `id`；其余资源前端使用 `_id`。
- 关键路由一览（节选）：

| 领域 | 方法与路径（节选） |
|---|---|
| 认证 | `POST /api/auth/register`、`/login`、`/logout`、`PUT /api/auth/profile` |
| 卡册 | `GET /api/inventory`、`GET /api/user-inventory`、`PUT /api/user-inventory/:id/increment`、`DELETE /api/user-inventory/clear-all`（admin+） |
| 识别 | `POST /api/recognition/identify`（admin+，支持 `fast=1`）、`POST /api/recognition/identify-batch`、`POST /api/recognition/prewarm`（admin+） |
| 反馈 | `POST /api/feedback`、`GET /api/feedback/mine`、`GET /api/feedback/admin`（admin+）、`PATCH/DELETE /api/feedback/admin/:id`（admin+） |
| 预定 | `GET /api/preorders`、`POST /api/preorders/:id/join|quantity|leave`、`POST /api/preorders/entries/:entryId/fulfill`（superadmin） |
| 赛事 | `GET /api/tournaments`、`POST /api/tournaments/:id/register|unregister`、`GET /api/tournaments/:id/registrations`、`POST /api/tournaments/:id/registrations/import`（superadmin）、`POST /api/tournaments/:id/grant`（superadmin） |
| 通知/事件 | `GET /api/notifications`、`GET /api/events`（SSE） |
| 健康 | `GET /api/health`（DB 连通 200，否则 503） |

### 6.2 限流与并发

- 全局限流（`middleware/concurrencyControl.rateLimit`）与登录/IP 限流（`authIpLimiter`/`authLimiter`）；抽卡另有专门限流（`gachaLimiter`）；反馈提交 60s/5 条。
- 关键写操作用 `withLock(key, fn)` 串行化 + `executeTransaction(fn)` 事务；库存增减、预定扣费/退款、赛事报名/导入/发奖均遵循此模式。

---

## 7. 前端架构设计

### 7.1 目录与技术约定

- `src/pages/`：页面级组件（按路由懒加载）；`src/components/`：通用（ui、common、layout）与业务组件（inventory、recognition、decks、shops、teams…）。
- `src/services/`：`api.ts`（领域服务聚合）、`inventory.ts`、`recognition.ts`；统一经 `lib/api.ts` 的 axios 实例（注入 token、401 处理）。
- `src/hooks/useRealtimeSync.ts`：SSE 事件 → React Query 缓存失效映射。
- `src/contexts/AuthContext.tsx`：登录态、用户信息、登出清理（token + 查询缓存）。
- `src/mobile/`：独立 `/m` 移动入口（`VITE_MOBILE_UI=true` 时注册）；**手机/平板浏览器访问桌面 SPA 的响应式界面，不自动跳转 `/m`**（`VITE_MOBILE_AUTO_REDIRECT=false` 固定，构建守卫强制）。
- `PageErrorBoundary`：分包加载失败（chunk 404）自动刷新恢复；同步发布保留旧 chunk 24h 降低触发概率。
- **公司官网与统一入口**：`/` 为「星沉文化科技有限公司」官网首页，展示公司业务矩阵（集换式卡牌、合作游戏项目、独立游戏、虚拟主播、项目管理，以及已上线的星轨 · Starlane）；`/portal` 为统一入口、`/business-login` 为官网通用业务登录页、`/account` 为官网独立用户中心、`/app-download` 为 APP 下载页。登录（`getLoginOnlyUrl` → `/business-login?next=...`，登录后回跳来源页，默认回官网首页）与进入星轨（`entryDestination`，未登录先经 `/login` 登录再回跳 `/dashboard`）是两个独立功能，共享同一 token 与 `sanitizeNextPath` 站内回跳白名单；官网路径由 `lib/officialPaths.ts` 的 `isOfficialPath` 判定，官网已登录入口与 `/business-login` 已登录态主 CTA 统一指向 `ACCOUNT_CENTER_PATH`（`/account`），官网侧 401 回 `/business-login?next=...`、403 `INVITE_REQUIRED` 不强制跳激活页，未激活星轨的用户也可完整使用官网用户中心；`/account` 仅管理统一账号资料、头像、密码与星轨访问入口，与星轨应用内的 `/settings`（星轨业务设置、官方账号绑定、主题通知）区分；官网不提供 `/m` 移动端网页版扫码体验入口，`/app-download` 仅保留 APP 安装包下载位。
- **星轨邀请码门禁**：官网注册与登录均无需邀请码；注册时邀请码选填，填写即原子核销并直接解锁星轨。水位（`2026-12-30T17:30:00+08:00`）之前注册的存量用户及管理员/超管豁免，之后新注册且未填邀请码的用户在 `POST /api/auth/activate` 核销邀请码前无法访问星轨业务接口（`middleware/auth.js` 的 `protect` 返回 `403 INVITE_REQUIRED`，`/api/auth/*`、`/api/avatars/upload` 与 `/api/health` 放行，头像上传仅生成文件 URL、实际绑定仍由业务接口鉴权）；官网路径下 `lib/api.ts` 不因门禁跳转，星轨路径下 `ProtectedRoute` 与 `lib/api.ts` 引导至 `/activate?next=...`，登录/注册/`/auth/me` 响应携带 `starOrbitAccess` 供前端判定。

### 7.2 状态与交互

- React Query 管理服务端状态（`staleTime` 30s~5min 按场景）；写操作后精准 `invalidateQueries`；切换账号时取消并清空缓存避免串号。
- UI 设计语言：Lucian UX/UI 体系（Tailwind 变量主题、弹性 Switch、统一 Dialog/Button 等）；**星轨登录页 `/login` 保留赛博渐变风格**（用户确认），**官网通用业务登录页 `/business-login` 沿用官网深空星轨视觉体系**；移动端有独立适配与底部导航，但手机浏览器默认走桌面响应式页。
- 通知红点、侧边栏路由派生激活态（`activeTab = isAdmin && isOnAdminPage ? 1 : 0`，避免在管理页签切换时回跳用户视角）。
- 管理端权限页签（`/analytics`、`/feedback-management`、`/inventory-data-management` 等）通过守卫组件与侧边栏 `isAdmin` 渲染。

---

## 8. 安全、性能与可靠性设计

### 8.1 安全

- 鉴权：JWT + 强密钥校验（生产弱密钥拒绝启动）；`tokenVersion` 使改密/登出后旧令牌失效；密码 bcrypt 哈希。
- 授权：路由级 `authorize` + 资源级归属/角色校验；高敏管理接口（清空库存、识别入库、反馈管理、赛事/预定/发奖/权限）权限收敛并在前后端双重校验。
- 注入与滥用：`noSqlInject` 拦截操作符键与原型污染；正则查询统一 `escapeRegex`；JSON body ≤2MB；上传 ≤8MB 且限制 MIME；反馈与识别限流。
- 响应头与浏览器策略：`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`、`Permissions-Policy: camera=(self), microphone=(), geolocation=()`（外接摄像头需同源放行）；CORS 明确白名单；`x-powered-by` 关闭。
- **Nginx SPA 回退与 CDN 回源锁**：`tcg-cdn-guard.conf` 只能在 server 级 include；若在 `location /` 内含 `if` 指令，会破坏 `try_files $uri $uri/ /index.html` 的 content handler，使 `/portal`、`/business-login` 等 SPA 深链返回 404。回源锁内对 `/api/` 与 `/.well-known/acme-challenge/` 显式放行。
- 敏感信息：密钥只放 `.env`（不入库、不入日志、不在文档中记录）；错误响应返回通用文案，不泄露堆栈。
- 数据校验：字段白名单（`filterSensitiveFields` + `*_ALLOWED` 常量）、模型 maxlength/enum 约束、参数化查询。

### 8.2 性能

- 卡图三档 WebP 本地化（`card-library-micro` 120px / `card-library-thumb` 220px / `card-library` 原图），Nginx `Cache-Control: immutable`（30 天）与 `open_file_cache`、gzip_static；卡图映射 JSON 禁缓存；代理缓存头修正。
- 接口 gzip + React Query 缓存 + 路由分包；列表接口后端分页/筛选/排序，避免全量下发。
- 识别性能：见 §5.11（内存特征索引 + fast 三级分流 + OCR 减半），详见 `docs/PERFORMANCE.md`。
- 数据库：关键集合复合索引；lean 查询；事务内批量操作；`Conversation/Message` 拆分解决单文档 16MB 上限。

### 8.3 可靠性

- **无感发布**：唯一构建源为当前工作区前端源码；`npm run build` 内嵌 `safe-build.cjs`：
  1. 构建到临时目录并校验产物（50+ 移动端 chunk、源码一致性与移动端开关）；
  2. 新 assets 先就位 → **原子替换 `index.html`** → 保留 24h 旧 chunk → 热重载 Nginx；
  3. 写入 `.release-baseline.json`（入口 hash + 4 个关键源码 md5）。
- **发布守卫**：`tcg-release-guard` 由 crontab 每 5 分钟校验入口/基线/源码；发现 `dist` 被外部旧产物覆盖时自动从服务器权威源码重建恢复；若关键源码被改动但未走 `npm run build`，仅告警不覆盖。
- **数据库备份**：`/usr/local/bin/tcg-mongo-backup` 每日 03:30：`mongodump --archive --gzip` → 临时文件 → 体积检查 → `mongorestore --dryRun` 校验 → 原子改名；保留 30 天且至少 1 份；`flock` 防并发、可用磁盘 <2GB 中止、`nice` 降优先级；当前备份约 7MB。恢复步骤见 `docs/DB_BACKUP.md`。
- **优雅关闭**：进程退出前调用 `eventBus.closeAllClients()` 结束 SSE 长连接，`server.close()` 快速退出；Mongo 断连自动重连（`/api/health` 返回 503 反映状态）。
- **日志**：PM2 out/error 分文件；请求日志仅 `DEBUG=true` 时开启；备份日志 `/var/log/tcg/backup.log`；守卫日志 `frontend/.release-guard.log`。
- **用户操作日志（审计）**：`models/OperationLog.js` 只追加存储于 MongoDB `operationlogs`；`middleware/operationLog.js` 在全局入口固定原始路径，于响应完成后异步落库，自动覆盖全部 `/api` 写操作、登录/注册/登出以及 401/403/5xx 异常访问，记录用户、角色、模块、动作、结果、耗时、IP、User-Agent 与脱敏后的请求摘要（密码/令牌/兑换码/图片数据一律不入库）；写入失败仅告警不影响业务响应。查询接口 `/api/operation-logs`（管理员分页筛选）、`/api/operation-logs/stats`（概览与 7 天趋势）、`/api/operation-logs/mine`（本人日志）均为只读，后台入口为管理页签「操作日志」。

---

## 9. 部署与运行

- 运行拓扑与目录见 §2.1；部署步骤、服务器与 Nginx/PM2 配置参见 `DEPLOYMENT_GUIDE.md` 与 `README.md`。
- 关键环境变量（示例，值为生产口径）：

| 变量 | 口径 |
|---|---|
| `NODE_ENV=production`、`PORT=8000` | 生产模式，后端仅监听 127.0.0.1 |
| `MONGODB_URI` | 本地副本集 `?replicaSet=rs0` |
| `JWT_SECRET` / `JWT_EXPIRE` | 仅存 `.env`，不入库/文档 |
| `CORS_ORIGIN` | 逗号分隔白名单（含当前访问地址与正式域名） |
| `FEATURE_GACHA_ENABLED=false` | 抽卡入口关闭 |
| `RECOGNITION_ADMIN_ONLY=true`、`RECOGNITION_AUTO_PREWARM=true` | 识别仅管理员；启动后自动补齐特征索引 |
| 前端 `VITE_MOBILE_UI=true`、`VITE_MOBILE_AUTO_REDIRECT=false` | 仅注册 `/m`，禁止手机浏览器自动跳转 |
| 前端 `VITE_HIDDEN_GAMES=digimon,pokemon` | 卡册中隐藏的品类（对战工具不受影响） |

- 定时任务：`*/5 * * * * /usr/local/bin/tcg-release-guard`；`30 3 * * * /usr/local/bin/tcg-mongo-backup`。
- 当前网络形态：域名备案通过前使用 IP + HTTP；HTTPS 切换后摄像头可免浏览器启动参数直接使用。

---

## 10. 质量保证

- **单元测试**：`npm test`（`node:test`），覆盖模型约束、权限、并发/锁、去重、反馈、预定、赛事导入、识别特征与 fast 分流等，当前 **108 项通过**（本地无 MongoDB 时少数 chat 集成用例需数据库环境，线上环境全量通过）。
- **静态检查**：后端 `node --check`；前端 `npx tsc -p tsconfig.app.json --noEmit` 0 错误。
- **线上端到端验证**：每次改动后用临时账号对生产 API 做真实 E2E（权限/校验/幂等/事务/清理测试数据），例如反馈 12/12、清空库存权限 5/5、识别优化 6/6、赛事导入 18/18。
- **发布后验证**：`tcg-release-guard --check`、入口 hash 与本次构建一致、`/`、入口 JS、`/api/health` 均 200、移动端 50+ chunk。
- **备份演练**：恢复至临时库比对集合数与关键文档数后删除临时库；过期清理用伪造旧文件验证。

---

## 11. 已知限制与后续演进

| 项 | 现状 | 计划 |
|---|---|---|
| 摄像头在 HTTP 下被浏览器禁用 | 当前 IP+HTTP；可用 Chrome `--unsafely-treat-insecure-origin-as-secure` 临时启用，或上传图片降级 | 域名备案通过后切 HTTPS，摄像头直用 |
| 识别准确率 | 低质翻拍依赖 OCR，个别图 4~6s；同图多条目返回并列候选由用户切换 | 可接入云端视觉模型（预留配置）；持续优化 OCR 区域裁剪 |
| 自动备份 | 已建立每日 mongodump，保留 30 天 | 如需异地容灾可加对象存储同步 |
| 多实例扩展 | 当前单实例 PM2；`sharedState` 支持 Redis 降级 | 高并发时开启 Redis 与负载均衡 |
| 数据量增长 | 当前卡牌模板约 9476、用户规模很小；特征集合约 52MB | 用户与卡组增长后评估索引与冷热分离 |

---

## 12. 关联文档

| 文档 | 内容 |
|---|---|
| [`README.md`](../README.md) | 功能清单、快速开始、环境变量 |
| [`DEPLOYMENT_GUIDE.md`](../DEPLOYMENT_GUIDE.md) | 部署、运维与故障排查 |
| [`CHAT_DESIGN.md`](./CHAT_DESIGN.md) | 聊天系统重构设计（会话/消息/已读位点/SSE） |
| [`PREORDER_DESIGN.md`](./PREORDER_DESIGN.md) | 预定接龙（普通/特殊、多档位、事务与退款） |
| [`TOURNAMENT_DESIGN.md`](./TOURNAMENT_DESIGN.md) | 赛事清单、报名、手动导入名单与激励发放 |
| [`REPUTATION-SYSTEM-DESIGN.md`](./REPUTATION-SYSTEM-DESIGN.md) | 交易信誉体系 |
| [`ECONOMY-EVE-COMPARISON.md`](./ECONOMY-EVE-COMPARISON.md) | 经济系统与 EVE 对标分析（定位取舍） |
| [`LUCIAN_UXUI_DESIGN.md`](./LUCIAN_UXUI_DESIGN.md) | 全站 UI 改版设计（Lucian UX/UI） |
| [`PERFORMANCE.md`](./PERFORMANCE.md) | 性能优化记录与指标 |
| [`DB_BACKUP.md`](./DB_BACKUP.md) | 数据库备份与恢复手册 |
| [`RISK-ASSESSMENT.md`](./RISK-ASSESSMENT.md) | 风险清单与缓解措施 |

---

## 13. 变更记录

| 版本 | 日期 | 说明 |
|---|---|---|
| v1.0 | 2026-12-29 | 初版：整合当前实现的总体设计（含权限口径、数据模型、反馈/识别优化/预定/赛事手动导入/备份/发布守卫等），原聊天系统设计归档为 `CHAT_DESIGN.md` |

---

## 14. 星图 · StarAtlas 工作台并入官网（2026-12-31）

### 14.1 目标与决策
- 将原独立项目「星图 · StarAtlas（网页版，原流沙 Sandglass）」整体并入公司官网，作为官网业务模块之一，入口 `/staratlas`。
- **账号体系统一**：复用官网 `/api/auth/*`、JWT（`id` + `tokenVersion`）、`User` 模型与 `localStorage.token`；不再保留独立登录/注册页与独立 token 键。
- **技术栈统一**：源码级移植至官网 React 18 + Vite 6 + Tailwind v3 工程；`react-pdf` 采用兼容 React 18 的 `10.0.1` + `pdfjs-dist@5.3.31`，补齐 `@tailwindcss/container-queries` 与 `spacing 8.5` 以兼容原 Tailwind v4 语法。
- **访问口径**：登录即可用，不受星轨邀请码门禁限制（与「未激活星轨也可进入官网用户中心」一致）。

### 14.2 后端合并
| 文件 | 说明 |
|---|---|
| `models/Snapshot.js` | 工作台快照模型，`user` 引用现有 `User`，`unique(user, workspaceId)` |
| `routes/staratlasSnapshot.js` | `GET/PUT /api/snapshot`、`GET /api/snapshot/workspaces`，复用 `protect` |
| `routes/staratlasFiles.js` | `POST /api/files/upload`、`GET /api/files/:fileId`，复用官网 JWT，支持 `?token=` 查询参数供 Markdown 图片使用；`path.basename` + 文件名白名单防穿越，非图片强制下载 |
| `middleware/auth.js` | `isStarOrbitAuthExempt` 放行 `/api/snapshot`、`/api/files`（仅登录门禁，不绕过 JWT 校验） |
| `middleware/operationLog.js` | 排除高频快照自动保存与二进制文件流量，避免审计日志膨胀 |
| `server.js` | `/api/snapshot` 单独放宽 JSON 上限至 20mb；挂载新路由并预加载 `Snapshot` |

### 14.3 前端移植与样式隔离
- 源码放在 `frontend/src/staratlas/`，由 `pages/StarAtlasPage.tsx` 懒加载；外层容器 `#staratlas-root`。
- 原 `:root` / `html` / `body` / `[data-motif]` / `[data-theme]` 样式与 CSS 变量全部作用域化到 `#staratlas-root`，`document.documentElement.dataset.*` 改为写在同一容器上；弹窗 portal 与主题读取统一走 `utils/portalHost.ts` 的 `getSgRoot()`，避免污染官网全局样式。
- `api/client.ts` 改写为复用 `localStorage.token`，不再提供独立注册/登录；401 回跳 `/business-login?next=/staratlas`。
- `officialPaths.ts` 增加 `/staratlas`，保证官网侧 401 不回退星轨赛博登录页。

### 14.4 验收口径
- 未激活星轨用户登录后访问 `/api/snapshot` 与 `/api/files` 正常；星轨业务接口仍返回 `403 INVITE_REQUIRED`。
- 官网首页、顶部导航与用户中心均可见工作台入口；入口与登录态共用，不出现二次登录。
- 构建仍需通过 `safe-build.cjs` 的移动端路由守卫与基线校验，发布后守卫 exit=0。

### 14.5 上游同步、优化与安全加固（2026-12-31）
- **上游同步**：源项目 `staratlas` 提交 `a26363e`（主题合并为「星图 + 潮汐」、删除松林与星轨/meridian 主题，重做星图视觉）已源码级同步到 `frontend/src/staratlas/`；保留 40 个官网适配文件与 5 个重叠文件的本地化适配（作用域化 CSS、portal 宿主、统一账号、React 18/TS 兼容），删除已废弃的 `ForestEngine.ts`。旧快照中的 `forest`/`meridian`/`ink` 主题由 `normalizeSnapshot` 自动迁移到默认主题。
- **跨账号数据隔离（关键修复）**：`data/repository.ts` 的 `BROWSER_STORAGE_KEY` 由全局单键改为按官网用户 ID 隔离（`starAtlas.snapshot.v3.<uid>`），启动时主动丢弃旧单键缓存；云端 `revision` 改为按用户 ID 的 Map 管理，避免切换账号后带错版本号或读到上一账号私有快照。
- **文件接口安全**：`routes/staratlasFiles.js` 增加扩展名白名单与图片 MIME 一致性校验（拒绝 `.html`/`.svg`/脚本伪装）、按用户写入 `.owners` 归属并在读取时校验（越权返回 403）、拒绝含路径分隔符/`.` 段的参数、设置 `Cache-Control: private, no-store`、`Referrer-Policy: no-referrer` 与 `X-Content-Type-Options: nosniff`。
- **快照接口安全**：`routes/staratlasSnapshot.js` 校验 `workspaceId`（`[a-zA-Z0-9_-]{1,64}`）、`revision` 非负整数，并限制序列化大小 12MB（低于 MongoDB 16MB 单文档上限，超限返回 413）。
- **官网样式隔离补强**：`hooks/useUpdateCheck.ts` 将 `inert` 作用域限定在 `#staratlas-root`；`styles/tokens.css` 暗色色板选择器同时兼容弹层内部 `[data-motif]`，避免音景弹层脱离主题。
- **构建优化**：`vite.config.ts` 拆分 `vendor-staratlas-{motion,dnd,editor,markdown,date,tauri}` 独立缓存块；将 `repository.ts` 与 `persistence.ts` 中已静态引入的模块改为静态导入，消除 4 处动态/静态混用警告。`StarAtlasPage` 主 chunk 由 1,050 kB（gzip 353 kB）降至 660 kB（gzip 228 kB）。
- **验证**：线上 18 项 API E2E 全部通过（未激活门禁、快照读写与 revision、非法工作区 400、超大快照 413、合法 PNG 上传、危险扩展名/伪造 MIME 400、路径穿越 404、跨账号附件 403、账号间快照隔离），测试账号与附件已清理；发布守卫 exit=0。

### 14.6 品牌与引导页统一（2026-12-31）
- 全站中文品牌由「星轨 · 智能管理中枢」统一为「星轨 · Starlane」，官网首页英文副标题同步为 `STARLANE · TCG PLATFORM`；两张项目入口卡片的图标框、标题、正文、间距与按钮尺寸统一。
- 用户中心新增「星图访问状态」区块（与「星轨访问状态」同规格，固定显示「已开通」并按官网账号登录即可用），从「官网快捷入口」移除重复入口。
- 引导页主题网格由遗留 `grid-cols-4` 改为 `max-w-[400px] grid-cols-2` 居中，主题展示名「星图」改为「沉星」（`motif` key `starAtlas` 与英文标识保留，兼容既有快照与 CSS）。

### 14.7 沉星桌面端 EXE（2026-12-31）
- **目标**：保留并提供 Windows 桌面端 EXE 下载；统一官网账号；未登录可离线使用、数据默认保存在本机客户端；登录后可与网页端同步，首次登录由用户选择同步方向，避免静默覆盖丢数据。
- **桌面壳**：`frontend/src-tauri/` 补齐 Tauri 2 Rust 壳（`Cargo.toml`、`build.rs`、`src/main.rs`、`src/lib.rs`、`capabilities/default.json`、`icons/`），本地 SQLite 落在 `%APPDATA%/com.xingchen.staratlas/staratlas.db`，实现 `execute_transaction`、`read_local_snapshot`、`backup_write`、`open_data_directory`、`open_local_path_cmd`、`show_main_window_cmd` 及桌面专属命令的安全降级。
- **账号与同步**：`vite.config.ts` 注入 `__DESKTOP_API_BASE__`（默认 `http://124.221.208.31`，可经 `VITE_DESKTOP_API_BASE` 覆盖）；`lib/desktopRuntime.ts` 仅在 Tauri 运行时切换为绝对 API 地址，网页版仍走相对 `/api`。`server.js` CORS 白名单加入 `http://tauri.localhost` 等 Tauri 2 来源。`StarAtlasPage.tsx` 桌面端不强制登录；`AuthGate.tsx` 桌面端账号条提供离线状态、官网账号登录弹窗与「上传本地覆盖云端 / 拉取云端覆盖本地 / 暂不同步」选择，`staratlas/api/desktopSync.ts` 负责本地 SQLite 与 `/api/snapshot` 同步。
- **构建与托管**：`npm run build:desktop` 以 `--mode desktop` 构建到 `frontend/dist-desktop`（禁用 `publicDir`，排除星轨 684MB 卡图库与 OCR 语言包）；`npx tauri build` 产出 NSIS 安装包 `StarAtlas_3.25.0_x64-setup.exe`（4.47 MiB），托管于 `/var/www/TCG-Management-System/downloads/StarAtlas-Setup.exe`，Nginx `location /downloads/` 以 `application/octet-stream` 强制下载；官网 `/app-download` 新增 Windows 桌面端下载卡片。
- **验收口径**：EXE 可下载且 SHA256 一致；`Origin: http://tauri.localhost` 可正常登录并读写 `/api/snapshot`；未登录直接进入工作台并使用本地 SQLite；首次登录弹出同步方向选择；发布守卫 exit=0 且网页版关键路由与 chunk 全部 200。

### 14.8 桌面端原生能力补全与文件星图（2026-12-31）
- **完整原生桌面后端**：以 `Zhong0118/sandglass` 的 Rust 实现为基线，移植 17 个原生模块、69 个命令到 `frontend/src-tauri/src/`，适配事件名 `starAtlas:*`、数据库 `staratlas.db` 与「沉星 / StarAtlas」品牌文案及定制图标；前端 59 个 `invoke` 命令全部一一对应，无空实现。覆盖系统托盘常驻、后台提醒与 Windows 通知、全局快捷键与 popover 快捷面板、原生文件/备份、计时器与屏幕统计、官网 `/downloads/latest.json` 版本检查与 SHA256 校验自动更新。3.26.0 已上线。
- **文件地图星穹视图**：参考 `chenkezhen480/dsh-world` 的 `assets/memory-starmap` 视觉与交互（`starmap.html/css/js`），在 `frontend/src/staratlas/views/fileMap/cosmos/` 新增 `cosmosModel.ts`、`CosmosCanvas.tsx`、`CosmosView.tsx`、`cosmos.css`，作为文件地图默认排布模式 `cosmos`（保留向下导图/侧向树/大纲并通过 `Mode` 与 `sg.file-map.cosmos-migrated` 一次性迁移）。
  - **数据映射**：`buildCosmos` 将 `Row[]` 按目录深度、项目关联与变动状态映射到内核（顶层目录骨架）、中层（项目资料）、工具卫星带（已关联/有变动）、外环（其余档案）与星野（散落条目及溢出节点）；生成父子树连线与同层近邻/跨层回链，统计各层数量。
  - **渲染与交互**：Canvas 2D 球壳投影、发光核心与金色双轨道、星云星场与旋臂、切层隔离动画；拖拽旋转、滚轮/键盘 0-3 逐层递进、悬停详情卡、点击选中联动文件详情栏、双击打开或预览、递进导览与复位视角；支持本机上传自定义背景图（仅本地预览，不上传）。样式作用域限定在 `.fm-cosmos` / `.fm-content[data-cosmos]`，不影响官网样式。
  - **自动展开**：星穹模式自动展开前两层目录以形成完整骨架，搜索/筛选结果同步反映到星图节点。
- **版本统一**：`package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 统一为 `3.27.0`，使前端 `__APP_VERSION__` 与客户端自动更新清单一致；`/downloads/latest.json` 同步 3.27.0 版本与 SHA256。
- **验证**：TypeScript 全量类型检查与网页/桌面双构建通过；无头浏览器模拟数据渲染验证球壳、核心、概览面板与工具条布局；发布守卫 exit=0。

### 14.9 工作台协作团队（2026-12-31）
- **定位**：与 TCG 业务「战队」（`Team`）完全独立的沉星工作台协作团队，仅要求官网账号登录，不受星轨邀请码门禁限制（`middleware/auth.js` 放行 `/api/workspace-teams`）。
- **后端模型**：`models/WorkspaceTeam.js`（团队、成员角色 owner/admin/editor/viewer、8 位大写邀请码与允许码加入开关）、`models/WorkspaceInvite.js`（站内定向邀请及状态）、`models/TeamWorkspaceSnapshot.js`（团队共享工作区快照，按团队唯一，结构与个人 `Snapshot` 一致）。
- **接口**：`routes/workspaceTeams.js` 挂载 `/api/workspace-teams`，提供站内用户搜索（昵称/邮箱/UID）、我的团队、收到的邀请、创建/更新/解散、定向邀请（邮箱/用户名/UID 批量）与撤回、接受/拒绝、邀请码加入与重置、成员角色修改/移除、退出与所有权转让；全部接口校验登录态与团队角色，未处理完成的操作幂等返回错误，并写入站内 `Notification`。
- **共享工作区**：`routes/staratlasSnapshot.js` 支持 `workspace=team:<id>`，仅团队成员可读，viewer 只读（写返回 403），editor/admin/owner 可写；团队快照带 revision 乐观锁，过期 revision 返回 409 并提供 `currentRevision`，避免多人静默覆盖；`/api/snapshot/workspaces` 同时列出个人与团队工作区。
- **前端**：侧栏新增「团队」导航（`team` 视图，可持续自定义显隐与排序），`views/TeamView.tsx` 提供工作区切换、创建团队、搜索发现/手动直邀/邀请码与分享链接（`?invite=CODE` 自动识别并直达团队页）、邀请管理、成员角色/转让/移除/退出与远端版本轮询提示；`data/repository.ts` 按用户 + 工作区隔离浏览器缓存、SQLite 键与云端 revision，团队工作区在桌面端同样支持云端协作。
- **桌面端同步**：版本统一升至 `3.28.0`，`/downloads/latest.json` 同步新版本与 SHA256，桌面端 EXE 与网页版均包含团队视图，可自动更新。
- **验证**：19 项线上 API E2E 全部通过（创建、用户搜索、直邀、接受、邀请码加入、共享快照读写、409 冲突、viewer 403、非成员 403、工作区列表、重置邀请码、解散级联清理），测试账号已清理；发布守卫 exit=0。

### 14.10 橙子主题（2027-01-01）
- **定位**：参考「沉星 / 潮汐」两套主题的完整结构新增第三套主题 `orange`（橙子 · Orange），浅色优先、奶油暖橙 + 琥珀夜橙双色板；主题数据仍在 `domain/motifs.ts` 的 `MOTIFS` / `MOTIF_LIST`，设置页、引导页与命令面板自动列出，旧快照经 `normalizeSnapshot` 校验 `MotifKey` 后兼容。
- **设计变量**：`styles/tokens.css` 新增橙子形状/字体/动效（中圆角、圆体、轻快微弹 `--ease-theme: cubic-bezier(0.22, 1.15, 0.36, 1)`）与浅/深色全套色板（含 `--heat-*`、`--mood-1..5`、`--proj-1..6`、阴影与表单变量），深色选择器同时兼容弹层内部 `[data-motif]`；`views/review/feelings.css` 补 `--low-tone`。
- **主视觉与动效**：`components/hero/engines.ts` 新增 `OrangeEngine` 与 `HERO_PALETTES.orange`（八瓣点阵橙子、白瓤、叶片、果香微粒、完成时果香波纹）；`MotifIcon.tsx` 增加橙子切片小图标；`theme/motion.ts` 增加 `orange` 入场动效与 `CLOCK_ROUND`；`CompletionConfetti.tsx` 增加果瓣与小叶粒子及飘落物理。
- **主题化文案与画面**：`motifs.ts` 补齐橙子用词（今日橙时、连续日晒、收果、今日果篮、托盘与导出签名等）；`HyperfocusOverlay`、`MonthLandscape`、`views/screenTime/report.ts`、`utils/artifactExport.ts` 均由 `MotifKey` 分支补齐橙子专属画面；设置页主题网格改为 3 列、引导页第三张卡居中。
- **桌面端**：新增 `icons/tray-icon-orange.png` 黑色模板图，`src-tauri/src/desktop.rs` 的 `tray_icon_bytes` 映射 `orange`；版本统一升至 `3.29.0` 并同步 `/downloads/latest.json`。
- **验证**：`npx tsc -b` 0 错误，网页版发布守卫 exit=0，桌面 NSIS 内嵌资源与 `dist-desktop` 哈希逐一一致且中文引导保留。

### 14.11 快捷运输（2027-01-01）
- **定位**：星轨「交易」分组新增 `/transport`，面向线下牌店之间的定向物流：由某一牌店发车，沿有序中转点接力，将寄存卡牌或店铺货物运至目标牌店；移动端 `/m/transport` 与「我的」入口同步。
- **数据模型**：新增 `models/TransportLine.js`（线路：起点、终点、最多 8 个有序中转点及各段行驶/停留分钟数、承运类别、定期/自定义发车计划、启停状态）与 `models/TransportTrip.js`（班次：发车时刻固化的站点时间轴快照、取件码、货物清单快照、班次状态）；不改动 `Shop` / `Consignment` / `ShopInventoryItem` 数据，货物仅记录快照避免误改库存与寄存状态。
- **发车计划**：定期支持「按星期 + 北京时间 HH:mm」与「每隔 N 小时」两种模式，`services/transportScheduler.js` 由 `server.js` 每分钟经分布式锁扫描自动生成待装车班次，按 `{line, departAt}` 唯一索引去重；自定义模式支持指定单次发车时间，也可随时手动发车与补充货物。
- **接口**：`routes/transport.js` 挂载 `/api/transport`，提供线路 CRUD / 启停 / 未来发车预览、概况统计、班次列表与详情、货物清单装载、发车、中转点到站与离站、终点签收完成、取消；通道与自定义发车权限归超级管理员（见 §14.12），既有班次参与对登录成员开放。
- **前端**：`frontend/src/pages/TransportPage.tsx` 提供线路卡片、路线链、中转点编辑与排序、货物候选（寄存清单 / 起点店铺库存 / 手动登记）、站点时间轴与状态流转；`frontend/src/mobile/pages/MobileTransport.tsx` 提供移动端查看、站点登记与寄存挂接。

### 14.12 运输通道权限与寄存订单主动挂接（2027-01-01）
- **权限模型**：运输通道（线路）的建立、编辑、启停、删除，自定义发车（`POST /api/transport/trips` 手动生成班次）与班次删除仅 `superadmin` 可操作；所有已登录成员可自由查看通道、参与既有班次的发车执行与站点接力、签收班次以及主动挂接/解绑寄存订单（挂接时自动按线路发车计划生成待发车班次，不开放自定义发车时间）。桌面端与移动端同步隐藏超管专属入口。
- **主动挂接**：`models/Consignment.js` 新增 `transportLinks` 关联记录（通道、班次、物品快照、状态与挂接人），`models/TransportTrip.js` 货物条目补 `itemId` / `attachedBy` / `attachedByName`。新增 `GET /api/transport/attachable`（可挂接寄存单、开放通道与待发车班次）、`POST /api/transport/attach`（从本人寄存单勾选条目挂到下一班或指定待发车班次，无班次时自动建班）、`POST /api/transport/detach`（发车前解绑）。
- **数量边界**：可挂数量按「物品数量 − 已转交 − 在途/已挂接」计算，挂接只写关联快照，不改动寄存单原有数量与转交状态；班次发车、签收、取消时同步 `transportLinks.status`。
- **前端入口**：`components/transport/TransportAttachDialog.tsx` 统一挂接弹窗，分别由 `TransportPage.tsx` 与 `ConsignmentsPage.tsx` 详情「挂到运输通道」调用；移动端 `MobileTransport.tsx` 提供同名挂接抽屉与解绑操作；通道管理与自定义发车按钮仅超级管理员可见。
- **自定义发车二次确认**：桌面端 `TransportPage.tsx` 与移动端 `MobileTransport.tsx` 均改为两步流程——先填写线路、发车时间与装载清单，点击「下一步：核对发车信息」后展示线路链、北京时间发车时刻、装载明细与备注，再由超管点「确认生成班次」提交；「返回修改」可回到表单，未确认前不产生任何班次数据。

### 14.13 桌面端独立构建隔离（2027-01-02）
- **边界**：桌面端 EXE 只服务星图 · StarAtlas，不含星轨/后台路由、每日签到、快捷运输等网页功能。
- **实现**：新增 `frontend/src/desktop-main.tsx` 作为桌面端专用入口，只装配 `staratlas/App`、`AuthGate` 与桌面平台能力（右键菜单、滚动条、字体偏好），保留 `index.css` 的 Tailwind 基础样式；`vite.config.ts` 在 `--mode desktop` 下通过 `desktopEntryPlugin` 将 `index.html` 的脚本重定向到该入口，并替换页面标题与描述为「沉星 · StarAtlas」，网页版构建路径不受影响。
- **运行收敛**：桌面端入口将非 `/`、`/staratlas` 的路径以 `history.replaceState` 收敛回根路径，星图不依赖整站 `AuthContext`，登录、离线 SQLite 与云端同步由 `staratlas/components/AuthGate.tsx` 独立承载。
- **验收**：`dist-desktop` 仅含 62 个纯星图资源；EXE 内嵌 62/62 资源，无 `DashboardPage` / `TransportPage` / 「0 点整重置」/「累计签到」等标记，也无旧入口残留。版本升至 `3.29.3` 并同步 `/downloads/latest.json`。
