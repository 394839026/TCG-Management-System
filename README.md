# TCG 卡牌综合管理系统

一个面向集换式卡牌（TCG）爱好者的全栈管理系统，覆盖电子卡册、卡组构筑、战队运营、门店经营、交易市场、抽卡模拟、任务成长与社交消息等业务。

## 技术栈

| 层 | 选型 |
|---|---|
| 后端 | Node.js + Express 5（CommonJS） |
| 数据库 | MongoDB + Mongoose 9 |
| 认证 | JWT（Bearer）+ bcryptjs + express-validator |
| 文件 | multer（本地磁盘）+ xlsx（导入导出） |
| 前端 | React 18 + TypeScript + Vite 6 + react-router-dom 7 |
| 状态/请求 | @tanstack/react-query 5 + axios |
| UI | Tailwind CSS 3 + Radix UI（shadcn/ui 模式）+ recharts |

## 功能概览

- **认证与权限**：注册/登录/修改密码、角色（user/admin/superadmin）、资源级 ABAC 权限、前端三级路由守卫
- **卡牌库存**：全局卡牌模板 + 电子卡册、Excel 导入导出、图片上传、库存查看授权
- **卡组**：6 个卡区的构筑、公开/点赞/收藏、战队共享卡组借用
- **战队**：创建/邀请/申请、成员角色、共享库存、捐赠借用、资金池、签约选手/赞助商
- **门店**：店铺 CRUD、员工权限、货架、销售看板、签约战队、合同 PDF 上传
- **交易与订单**：挂单/求购/交换、交易私信、店铺订单状态机
- **抽卡与收集**：概率配置、抽卡模拟、保底统计、收集进度、每日赠礼
- **成长运营**：等级/经验/积分/星币、签到、任务、悬赏令、公告、活动日志
- **兑换中心**：平台商品、个人/战队兑换、背包券码
- **社交**：好友、私信、群聊（5 级配置）、店铺会话、通知
- **工具**：符文对战计分器、背景音乐播放器

## 快速开始

### 前置要求

- Node.js 18+（推荐 20+）
- MongoDB 4.4+（本地或 Atlas；使用事务需副本集，单机 Standalone 会自动降级）

### 1. 配置环境变量

```bash
cp .env.example .env
```

编辑 `.env`，至少配置 `MONGODB_URI` 和 `JWT_SECRET`（生产环境务必使用随机强密钥）。

### 2. 安装依赖并启动后端

```bash
npm install
npm run dev        # nodemon 热重载，或 npm start
```

后端默认运行在 `http://localhost:8000`。

### 3. 启动前端

```bash
cd frontend
npm install
npm run dev        # http://localhost:3001
```

前端通过 Vite 代理将 `/api` 请求转发到后端 8000（见 `frontend/vite.config.ts`）。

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
| `npm test` | 运行自动化测试（14 项，无需 MongoDB） |
| `node diagnose.js` | 诊断后端（8000）与前端（3001）状态 |
| `cd frontend && npm run build` | 前端生产构建 |
| `cd frontend && npx tsc --noEmit -p tsconfig.app.json` | 前端类型检查 |

## API 概览

所有接口以 `/api` 为前缀，主要模块：

`/auth`、`/dashboard`、`/inventory`、`/user-inventory`、`/teams`、`/team-inventory`、`/team-decks`、`/shops`、`/orders`、`/decks`、`/trade`、`/analytics`、`/friends`、`/activity`、`/favorites`、`/level-system`、`/notifications`、`/card-types`、`/shop-messages`、`/group-chats`、`/announcements`、`/tasks`、`/bounties`、`/platform-store`、`/gacha`、`/gacha-probability`、`/gacha-user`、`/inventory-view-requests`、`/music`、`/backpack`

受保护接口需在请求头携带 `Authorization: Bearer <token>`。详细接口定义可参考 `routes/` 目录下各文件。

## 目录结构

```
├── config/db.js          # 数据库连接与连接池配置
├── middleware/           # auth(RBAC) / abac(资源级) / concurrencyControl / upload
├── models/               # 34 个 Mongoose 模型
├── routes/               # 31 个业务路由模块
├── utils/security.js     # 字段白名单过滤
├── scripts/              # 数据初始化与清理脚本
├── public/               # 后端静态资源
├── frontend/             # React + TypeScript 前端
│   └── src/
│       ├── pages/        # 42 个页面
│       ├── components/   # 43 个组件（含 shadcn/ui 原语）
│       ├── contexts/     # 认证上下文
│       ├── hooks/        # 权限、响应式 hooks
│       └── services/     # API 封装
├── server.js             # 后端入口（:8000）
├── server-memory.js      # 内存演示服务（:3000）
└── DEPLOYMENT_GUIDE.md   # 服务器部署手册
```

## 部署

参见 [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md)（Nginx 反代 + 前端构建 + 环境变量配置）。

## 许可证

ISC
