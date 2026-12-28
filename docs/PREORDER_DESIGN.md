# 新品预定 / 预约接龙 · 设计方案

> 状态：已确认，进入开发（2026-12-25 范围调整：预约暂不实现）
> 日期：2026-12-25

## 1. 需求确认（已与用户逐项确认）

| 项 | 确认结果 |
| --- | --- |
| 入口形态 | **独立模块**「预定接龙」，Sidebar 系统组新增入口；可关联现有「产品发售日历」，不修改日历原有行为 |
| 玩法划分 | **仅做预定接龙 + 待领取**：预约玩法暂不实现。用户提交预定后进入「待领取」，超管核销后变为「已领取」 |
| 档位规则 | **可配置数值规则**：每档含截止时间、名额上限、等级门槛、奖励积分/星币 |
| 参与与发放 | **自助接龙 + 超管核销**：用户自主预定与取消；超管后台确认待领取名单并手动发放激励 |
| 发布权限 | 仅 `superadmin` 可发布/编辑/关闭/核销；所有登录用户可参与 |

### 1.1 迭代：支持多份预定（2026-12-25 确认）
| 项 | 确认结果 |
| --- | --- |
| 份数范围 | 每人每次 1～50 份整数，前端弹窗可输入/步进/快捷选择 |
| 名额口径 | 档位 `capacity` 按**份数**扣减；`usedCount = Σ quantity`，`remaining = capacity - usedCount` |
| 激励口径 | `rewardSnapshot.points / coins` 锁定**单份**奖励；核销默认发放 `单份 × quantity`，超管仍可改实发 |
| 份数变更 | 原档位截止前可通过 `POST /api/preorders/:id/quantity` 增减份数，保持原接龙序号与档位奖励快照 |
| 序号口径 | 每人 1 个接龙序号，名单中展示 `×N 份`；`stats` 同时给出人数与总份数 |
| 兼容旧数据 | `PreorderEntry.quantity` 默认 1，已有记录行为不变 |

### 1.2 迭代：支持参与多个档位（2026-12-25 确认）
| 项 | 确认结果 |
| --- | --- |
| 档位时机 | **所有未截止档位随时可订**，可在截止前同时参与多个档位（自选档位，含早鸟档与常规档） |
| 每档次数 | 同一活动同一用户**每档 1 条记录**，份数自由 1～50；不同档位独立成单、独立核销 |
| 序号口径 | 每条记录分配**独立接龙序号**（`serialCounter` 全局自增），名单按档位分组并标注 `×N 份` |
| 索引迁移 | 唯一索引由 `{campaign:1,user:1}` 改为 `{campaign:1,user:1,tierIndex:1}`；存量记录 `tierIndex` 不变，安全迁移 |
| 接口兼容 | `join` 新增 `tierIndex`（缺省命中当前档）；`quantity` / `leave` 新增 `entryId`（缺省时 `leave` 取消该用户在此活动全部待领取记录） |
| 响应兼容 | 活动视图新增 `myEntries`（各档位记录数组），保留 `myEntry` 兼容旧调用 |

## 2. 技术选型与现状复用

- 沿用 Express + Mongoose + React 18 + TypeScript + Tailwind + React Query + Sonner，不引入新框架。
- 复用 `middleware/auth.js` 的 `protect` / `authorize('superadmin')`。
- 复用 `middleware/concurrencyControl.js` 的 `executeWithUserLock` / `addCoinsAtomic` 与 MongoDB 单节点副本集 `rs0` 事务，防止名额超卖与重复发奖。
- 积分/星币复用 `User.addPoints()` / `User.addCoins()`；通知复用 `Notification` 模型（新增 `preorder_reward` 类型）。
- 可选关联 `ProductRelease`（发售日历），不依赖其存在。

## 3. 数据模型

### 3.1 `PreorderCampaign`（活动）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `title` | String, required | 活动标题，如「BP21 限定礼盒预定」 |
| `productName` | String, required | 新品名称 |
| `gameType` | String | 品类（可选，沿用现有品类枚举） |
| `description` | String | 活动说明 |
| `imageUrl` | String | 新品图片 |
| `releaseDate` | Date | 预计发售日 |
| `linkedRelease` | ObjectId → ProductRelease | 可选，关联发售日历 |
| `tiers` | Array\<Tier\> | 按 `deadline` 升序；Tier：`{ label, deadline, capacity(0=不限), minLevel, rewardPoints, rewardCoins, note }` |
| `status` | Enum `draft` / `active` / `closed` / `cancelled` | 默认 `active` |
| `serialCounter` | Number, default 0 | 接龙序号自增计数 |
| `createdBy` | ObjectId → User | 创建者（超管） |

**档位命中规则**：以服务器时间为准，取 `deadline > now` 的**最早一档**为当前生效档位；若所有档位均已过期，则活动自动停止接龙（界面显示「已截止」）。档位按截止时间升序，越早的档位通常为早鸟条件更优/激励更高，由超管自由配置。

### 3.2 `PreorderEntry`（预定接龙 / 待领取记录）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `campaign` | ObjectId → PreorderCampaign | 所属活动 |
| `user` | ObjectId → User | 参与者 |
| `tierIndex` | Number | 命中档位下标 |
| `serialNo` | Number | 预定接龙序号 |
| `rewardSnapshot` | `{ points, coins, minLevel, tierLabel, deadline }` | 接龙时锁定奖励快照，避免后续改档位导致争议 |
| `status` | Enum `pending` / `fulfilled` / `rejected` / `cancelled` | `pending`＝待领取，`fulfilled`＝已领取，`rejected`＝已驳回，`cancelled`＝已取消 |
| `fulfilledBy` / `fulfilledAt` | ObjectId / Date | 核销人及时间 |
| `granted` | `{ points, coins }` | 实际发放数量（核销时可调整） |
| `rejectReason` | String | 驳回原因 |

**唯一约束**：`{ campaign: 1, user: 1 }` unique —— 同一活动每人仅可预定一次。

## 4. 接口设计（`/api/preorders`）

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/` | 登录 | 活动列表（status/keyword 筛选），附当前档位、剩余名额、我的预定状态、参与人数 |
| GET | `/:id` | 登录 | 活动详情（档位表 + 接龙名单预览 + 当前用户记录） |
| POST | `/` | superadmin | 创建活动（含档位校验：截止时间升序、非负数值） |
| PUT | `/:id` | superadmin | 编辑活动；已有接龙时禁止修改 `tiers` 结构，可改说明/状态/关闭 |
| DELETE | `/:id` | superadmin | 删除活动并级联清理记录（仅无已发放记录时允许） |
| POST | `/:id/join` | 登录 | 校验时间/等级/名额/重复，事务内锁定名额并分配接龙序号，状态为 `pending`（待领取） |
| POST | `/:id/leave` | 登录 | 取消预定，释放名额；已核销发放不可取消 |
| GET | `/:id/entries` | 登录（超管看全部） | 完整接龙名单 |
| GET | `/my-pending` | 登录 | 我的待领取激励列表 |
| POST | `/entries/:entryId/fulfill` | superadmin | body `{ action: 'approve' \| 'reject', points?, coins?, reason? }`；幂等发放积分/星币 + 写通知 |

**并发与幂等**：`join` 在 MongoDB 事务中按活动加锁，重算该档位已占用名额后写入；`fulfill` 使用 `status: 'pending'` 条件更新做 CAS，防止重复核销发奖。

## 5. 前端交互

- **新页面** `frontend/src/pages/PreordersPage.tsx`：
  - 活动列表（进行中 / 已截止 / 我参与的）；
  - 活动卡片：新品图、截止倒计时、当前档位条件与激励、名额进度、接龙人数；
  - 活动详情：完整档位阶梯表、接龙名单（序号 + 头像 + 用户名 + 档位 + 时间）、「预定接龙」按钮、我的待领取/已领取状态与取消入口；
  - 「我的待领取」汇总：展示待核销的预定激励及领取状态；
  - 超管区：发布/编辑活动弹窗（动态增删档位）、待领取名单与「批准发放 / 驳回」操作。
- **接入点**：`App.tsx` 新增 `/preorders` 懒加载路由；`Sidebar.tsx` 系统组新增「预定接龙」（复用已导入的 `PackageCheck` 图标）；`services/api.ts` 新增 `preorderService`；`Notification.js` 新增 `preorder_reward` 类型。

## 6. 最大风险与防线

| 风险 | 防线 |
| --- | --- |
| 多人同时接龙导致名额超卖 | 事务 + 活动级锁 + 唯一索引 + 写入前重算名额 |
| 超管重复点击核销导致重复发奖 | `status: 'pending'` CAS 更新 + 发放前校验 + 通知记录 |
| 改档位引发已接龙用户激励争议 | `rewardSnapshot` 快照 + 有接龙时禁止改档位结构 |
| 新旧构建覆盖导致功能丢失 | 严格走 `npm run build`（safe-build.cjs + 服务器 `tcg-release-guard` 基线守卫） |
| 截止时间跨时区不一致 | 全链路使用 ISO UTC 时间戳，前端展示本地时间，后端以服务器时间判定 |

## 7. 验收标准

1. 超管可发布含多档截止时间/名额/等级门槛/积分星币激励的活动，并可编辑、关闭。
2. 普通用户可预约（不占名额）或预定（锁名额并生成接龙序号）；条件不符（等级不足、名额已满、已截止、重复参与）有明确报错。
3. 接龙名单按序号展示；用户截止前可取消并释放名额。
4. 超管核销后积分/星币准确入账、通知到达；重复核销被拒绝。
5. 前端 `tsc -p tsconfig.app.json --noEmit` 0 错误、后端测试全通过、线上发布守卫通过。

## 8. 普通预定 / 特殊预定（2026-12-27 增补）

| 维度 | 普通预定 `normal`（默认，兼容旧数据） | 特殊预定 `special` |
| --- | --- | --- |
| 激励 | 每档必须设置积分或星币激励（>0） | 可选额外激励（默认 0） |
| 消耗 | 无 | 每档必须设置积分或星币消耗（>0），接龙时在事务内原子扣除 |
| 额外限制 | 等级门槛、名额上限、截止时间 | 在上述基础上增加：每人本档限购 `maxPerUser`、每人本活动累计限购 `specialRules.maxTotalPerUser`、是否允许取消/改份数 `specialRules.allowCancel`；创建时至少配置一项额外限制 |
| 取消 / 改份数 | 释放名额，无退款 | 允许时释放名额并退还差额/全款；`allowCancel=false` 时禁止取消与改份数 |
| 核销驳回 | 释放名额 | 释放名额并原子退还已扣消耗 |
| 删除活动 | 无已发放记录可删 | 无已发放记录可删；删除前原子退还所有待领取记录的未退消耗 |

**数据字段**：
- `PreorderCampaign.type`: `normal | special`，默认 `normal`；`specialRules`: `{ maxTotalPerUser, allowCancel }`。
- `tier`: 新增 `costPoints`、`costCoins`、`maxPerUser`。
- `PreorderEntry`: 新增 `costSnapshot`（单份消耗快照）、`paid`（已扣总额）、`refunded`（已退总额），退款按 `paid - refunded` 计算，避免重复退款。

**接口增补**：`GET /api/preorders?type=normal|special` 支持类型筛选（未传 `type` 时返回全部，历史无 `type` 字段计入 `normal`）。创建/编辑在已有接龙时锁定 `type`、`specialRules` 与 `tiers`。

**原子性**：`join`、`quantity`、`leave`、`fulfill(reject)`、`delete` 均在 `withLock` + `executeTransaction` 中执行，余额不足通过条件更新 `{ points/coins: { $gte: cost } }` 拦截并返回 400，绝不产生负余额或部分扣费。
