# TCG 卡牌综合管理系统

面向集换式卡牌（TCG）爱好者的全栈管理与社区系统，覆盖电子卡册、卡组构筑、战队运营、门店经营、星网交易、信誉评价、抽卡模拟、任务成长与即时通讯等业务。

> **产品定位**：实体卡收藏者的**信息发布 + 信用背书平台**。卡牌对应现实实体，钱货交割由玩家线下完成，平台不接入现实货币、不托管资金、不承诺物流。因此系统的重点是把"挂单信息透明"和"交易信誉可追溯"做好，而非撮合与资金结算。设计取舍详见 [`docs/ECONOMY-EVE-COMPARISON.md`](./docs/ECONOMY-EVE-COMPARISON.md)。

## 技术栈

| 层 | 选型 |
|---|---|
| 后端 | Node.js + Express 5（CommonJS） |
| 数据库 | MongoDB + Mongoose 9 |
| 缓存/共享层 | ioredis（可选，未配置时内存降级） |
| 认证 | JWT（Bearer，含 tokenVersion 失效机制）+ bcryptjs + express-validator |
| 实时 | SSE 事件流 + 跨实例事件总线 |
| 文件 | multer（本地磁盘）+ @e965/xlsx（导入导出，已修复上游高危漏洞） |
| 前端 | React 18 + TypeScript + Vite 6 + react-router-dom 7 |
| 状态/请求 | @tanstack/react-query 5 + axios |
| UI | Tailwind CSS 3 + Radix UI（shadcn/ui 模式）+ lucide-react + recharts + sonner |
| 卡图识别 | tesseract.js OCR（文字/主战者）+ 网格切片 + pHash/颜色直方图特征匹配（官方卡组截图） |
| 二维码 | qrcode（寄存领取凭证，支持浏览器打印） |

## 功能概览

- **认证与权限**：注册/登录/修改密码，角色（user / admin / superadmin）+ 资源级 ABAC + 前端路由守卫；改密后旧令牌立即失效
- **卡牌库存**：全局卡牌模板 + 电子卡册，Excel 导入导出，图片上传，库存查看授权，**卡册卡牌一键快速上架**
- **卡组**：6 卡区构筑、公开/点赞/收藏、战队共享卡组借用、影之诗构筑器、**卡组码导出导入**（`TCG1:` 紧凑格式）、**官方卡组截图识别导入**（网格切片 + 图像特征匹配，导入前人工校对）
- **战队**：创建/邀请/申请、成员角色、共享库存、捐赠借用、资金池、签约选手/赞助商、战队群聊
- **门店**：店铺 CRUD、员工权限、货架、销售看板、**签约战队（申请→战队同意→生效）**、合约随申请上传、合同 PDF 鉴权下载、**解除签约 7 天倒计时（可撤销）**、**到期前 30 天一键续签（战队同意后按选定天数续约）**、店铺会话
- **寄存转交**：寄存货品/卡组清单、生成寄存二维码与 8 位取件码（可打印）、收件方凭码或扫码领取、指定接收人优先、领取全程库存原子过户 + 失败补偿、30 天默认期限倒计时、过期自动退回
- **管理员专属品类**：游戏类型「物料」仅管理员可见/可操作，普通玩家查询与统计自动排除
- **星网交易**：挂单/求购/交换、卡图与稀有度等详情展示、交易私信、响应者与确认成交
- **交易信誉**：线下成交后双向评价（分项星级 + 留言）、信誉分自动重算（均分/好评率/成交数）、卖家星级展示、待评价列表、管理员隐藏差评
- **订单**：店铺订单状态机、下单自动建群、取消归还库存
- **抽卡与收集**：概率配置、抽卡模拟、保底统计、收集进度、每日赠礼、**影之诗抽卡模拟器**（可通过 `FEATURE_GACHA_ENABLED` 开关）
- **成长运营**：等级/经验/积分/星币、签到、任务、悬赏令、公告、活动日志
- **兑换中心**：平台商品、个人/战队兑换、背包券码；**注册邀请码**作为商品上架，用户兑换后获得一次性邀请码（`INV-XXXX-XXXX-XXXX`），新用户注册必须填写有效邀请码；管理端「邀请码记录」可查看兑换/使用状态并撤销未使用的邀请码（管理员后台建号不受限制）
- **社交**：好友、私信、群聊（Conversation + Message 新范式）、店铺会话、通知、实时同步
- **工具**：符文对战计分器、影之诗对战工具与 OCR 主战者识别、背景音乐播放器、数据分析看板

## 快速开始

### 前置要求

- Node.js 18+（推荐 20+）
- MongoDB 4.4+（本地或 Atlas；使用事务需副本集，单机 Standalone 会自动降级）
- 多实例部署时可选 Redis（未提供 `REDIS_URL` 时自动降级为内存共享，功能可用但不跨实例同步）

### 1. 配置环境变量

```bash
cp .env.example .env
```

编辑 `.env`，至少配置 `MONGODB_URI` 和 `JWT_SECRET`（生产环境务必使用随机强密钥，例如 `openssl rand -hex 32`）。

主要变量：

| 变量 | 说明 | 默认 |
|---|---|---|
| `PORT` | 后端端口 | `8000` |
| `MONGODB_URI` | MongoDB 连接串 | 本地 `tcg_card_system` |
| `REDIS_URL` | Redis 连接串；多实例必填，留空则内存降级 | 空 |
| `JWT_SECRET` | JWT 签名密钥 | 必填 |
| `JWT_EXPIRE` | 令牌有效期 | `7d` |
| `NODE_ENV` | `development` 自动建索引，`production` 关闭（弱 JWT 密钥会拒绝启动） | `development` |
| `FEATURE_GACHA_ENABLED` | 抽卡相关接口开关 | `false` |
| `RECOGNITION_ADMIN_ONLY` | 以图搜卡/拍照入库仅管理员可用；`false` 恢复全员 | `true` |
| `RECOGNITION_AUTO_PREWARM` | 启动时自动补齐卡图特征索引 | `true` |
| `CORS_ORIGIN` | 生产环境跨域白名单，逗号分隔 | 空 |

### 2. 安装依赖并启动后端

```bash
npm install
npm run dev        # nodemon 热重载，或 npm start
```

后端默认运行在 `http://localhost:8000`，`/api/health` 会返回数据库与运行时状态。

### 3. 启动前端

```bash
cd frontend
npm install
npm run dev        # http://localhost:3001
```

前端通过 Vite 代理将 `/api` 请求转发到后端 8000（见 `frontend/vite.config.ts`）。

### 演示账号

执行种子脚本后可用以下账号登录（邮箱 + 密码）：

```bash
node scripts/seed-demo.js
```

| 邮箱 | 密码 | 角色 |
|---|---|---|
| admin@tcg.dev | `Test@123456` | 超级管理员 |
| player@tcg.dev | `Test@123456` | 普通用户 |
| dealer@tcg.dev | `Test@123456` | 普通用户 |

### 无数据库快速演示

```bash
npm run demo       # 内存版演示服务，端口 3000，数据重启即清空
```

## 常用命令

| 命令 | 说明 |
|---|---|
| `npm start` / `npm run dev` | 启动后端（8000） |
| `npm run demo` | 启动内存演示服务（3000） |
| `npm run quick` | 快速启动器（检测并拉起后端） |
| `npm run migrate-indexes` | 修复历史索引并创建新索引（部署到已有数据库时执行） |
| `npm test` | 运行测试套件（79 项） |
| `node scripts/migrate-groupchats.js --run` | 将旧群聊迁移到 Conversation 新范式（默认 dry-run，`--cleanup` 删除旧数据） |
| `node diagnose.js` | 诊断后端（8000）与前端（3001）状态 |
| `cd frontend && npm run build` | 前端生产构建 |
| `cd frontend && npx tsc --noEmit` | 前端类型检查 |

## API 概览

所有接口以 `/api` 为前缀，主要模块：

`/auth`、`/dashboard`、`/inventory`、`/user-inventory`、`/teams`、`/team-inventory`、`/decks`、`/shops`、`/shop-deck`、`/team-deck`、`/shop-inventory`、`/orders`、`/trade`、`/analytics`、`/friends`、`/activity`、`/favorites`、`/level-system`、`/notifications`、`/card-types`、`/shop-messages`、`/group-chats`、`/events`、`/announcements`、`/tasks`、`/bounties`、`/platform-store`、`/gacha`、`/gacha-probability`、`/gacha-user`、`/sve-gacha`、`/music`、`/backpack`、`/consignments`、`/inventory-view-requests`、`/product-releases`、`/recognition`、`/image-proxy`

寄存转交与签约审批的部分关键接口：

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/consignments` | 创建寄存清单，生成寄存码 |
| GET | `/consignments/code/:code` | 凭寄存码查询（对收件方隐藏敏感字段） |
| POST | `/consignments/pickup` | 凭码/扫码领取（原子过户 + 补偿回滚） |
| POST | `/consignments/expire/run` | 管理员触发过期扫描（定时任务每小时自动执行） |
| POST | `/shops/:id/signing/team` | 店铺发起签约申请（可随附合约 PDF） |
| POST | `/shops/:id/signing/team/:teamId/approve` | 战队同意签约/续签 |
| POST | `/shops/:id/signing/team/:teamId/reject` | 战队拒绝申请 |
| DELETE | `/shops/:id/signing/teams/:teamId` | 发起解除签约（7 天倒计时） |
| GET | `/teams/:id/signing/pending-requests` | 战队待审批的签约/续签申请 |

交易信誉相关接口（均挂在 `/api/trade` 下）：

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/listings/:id/respond` | 响应挂单（表达意向，记为响应者） |
| POST | `/listings/:id/confirm-deal` | 确认成交（卖家指定响应者，或买家认领） |
| POST | `/listings/:id/reviews` | 提交评价（仅成交双方，每人每单限一次） |
| GET | `/reviews/me/pending` | 我的待评价列表 |
| GET | `/reviews/user/:userId` | 某用户的公开评价列表 |
| POST | `/admin/reviews/:id/hide` | 管理员隐藏差评（留痕，不物理删除） |

受保护接口需在请求头携带 `Authorization: Bearer <token>`。详细定义见 `routes/` 目录。

## 目录结构

```
├── config/               # db 连接 / redis 连接
├── middleware/           # auth / abac / concurrencyControl / noSqlInject / upload
├── models/               # 43 个 Mongoose 模型（含 Conversation/Message/Review/Consignment）
├── routes/               # 38 个业务路由模块
├── services/             # chatService / sharedState / queryCache / sveGachaEngine / cardRecognition
├── utils/                # security / pagination / eventBus / cardSearch / deckCode / imageFeatures 等
├── private-uploads/      # 合约 PDF 等私有文件（需鉴权下载，不对外静态暴露）
├── scripts/              # 迁移、索引、卡图库构建与诊断脚本
├── public/               # 后端静态资源
├── frontend/             # React + TypeScript 前端
│   └── src/
│       ├── pages/        # 44 个页面
│       ├── components/   # 57 个组件（含 shadcn/ui 原语与全局确认弹窗）
│       ├── contexts/     # 认证上下文
│       ├── hooks/        # 权限、实时同步等 hooks
│       └── services/     # API 封装
├── docs/                 # 设计、性能、经济对标、信誉系统、风险评估
├── server.js             # 后端入口（:8000）
├── server-memory.js      # 内存演示服务（:3000）
└── DEPLOYMENT_GUIDE.md   # 服务器部署手册
```

## 多实例部署

单机无需额外配置。多实例部署时设置 `REDIS_URL` 后自动启用共享层：分布式锁、全局限流、跨实例事件广播、私聊定向投递、缓存失效同步；未设置时全部降级为进程内实现，功能不受影响，仅不跨实例共享。集群前请确认 MongoDB 已配置为副本集（事务需要）。

## 文档

- [产品设计](./docs/DESIGN.md)
- [性能优化说明](./docs/PERFORMANCE.md)
- [EVE 经济系统对标与定位收敛](./docs/ECONOMY-EVE-COMPARISON.md)
- [交易信誉系统技术方案](./docs/REPUTATION-SYSTEM-DESIGN.md)
- [任务与路线](./docs/TASK.md)
- [项目风险评估](./docs/RISK-ASSESSMENT.md)
- [服务器部署手册](./DEPLOYMENT_GUIDE.md)

## 许可证

ISC
