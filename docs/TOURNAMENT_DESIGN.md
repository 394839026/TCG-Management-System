# 赛事奖励发放功能设计

> 日期：2026-12-26
> 状态：已确认并实施

## 1. 需求确认

| 项 | 确认结果 |
| --- | --- |
| 入口形态 | 独立模块「赛事激励」（`/tournament-rewards`），Sidebar 系统组入口，带未读提示；不影响现有任务/悬赏/发售日历 |
| 赛事管理 | 独立 `Tournament` 实体：名称、项目、说明、赛事时间、状态；仅 `superadmin` 可创建/编辑/关闭/删除 |
| 一键发奖 | 同时支持「选人 + 名次模板」与「用户名/UID 名单粘贴」两种模式，批量提交一次发放 |
| 奖励内容 | 积分 / 星币 / 经验即时入账（经验自动升级并写通知）；「其他奖励」以文本备注记录（道具、卡包、称号、实物等） |
| 玩家查看 | 独立「我的赛事激励」页，展示赛事、名次/档位、奖励、备注、发放时间，未读高亮与红点 |

## 2. 数据模型

### Tournament
`{ title, game, description, eventDate, status: 'active'|'closed', createdBy, timestamps }`

### TournamentReward
`{ tournament, user, batchId, dedupeKey(unique), tierLabel, rank, points, coins, exp, otherReward, note, grantedBy, grantedAt, timestamps }`

- `dedupeKey = batchId + ':' + userId` 唯一索引，配合活动级锁与事务防重复发放；
- 同一赛事允许多次补发（不同 `batchId`），但同一批次重复提交返回 409。

### 其他改动
- `Notification.type` 新增 `tournament_reward`；
- `User.lastTournamentRewardViewAt` 记录玩家最近查看时间，用于未读计数。

## 3. 接口设计（`/api/tournaments`）

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/` | 登录 | 赛事列表 + 发放统计 |
| POST | `/` | superadmin | 创建赛事 |
| PUT | `/:id` | superadmin | 编辑赛事 |
| DELETE | `/:id` | superadmin | 删除赛事（仅无发放记录时允许） |
| GET | `/candidates?q=` | superadmin | 搜索候选玩家（用户名/UID，≥1 字符） |
| POST | `/:id/grant` | superadmin | 一键批量发奖（body: `batchId`, `items[]`） |
| GET | `/:id/rewards` | superadmin | 该赛事发放记录 |
| GET | `/my-rewards` | 登录 | 我的赛事激励 + 统计 + 未读数 |
| POST | `/my-rewards/read` | 登录 | 标记我的赛事激励已读 |

## 4. 风险与防线
- 批量发奖在 `withLock` + `executeTransaction` 内完成，任一用户无效或参数非法则整批回滚；
- 单次最多 200 人，数值奖励非负整数且单项 ≤ 100000，必须至少包含一项奖励内容；
- 经验入账沿用 `User.addExp` 自动升级逻辑；
- 前端仍走 `safe-build.cjs`，保留移动端路由与旧 chunk 24h，发布后核对基线与守卫。

## 5. 迭代二：赛事清单与报名（2026-12-26 确认）

| 项 | 确认结果 |
| --- | --- |
| 界面 | 默认「赛事清单」，卡片展示报名状态/名额/条件；保留「我的赛事激励」页签与超管管理/发放/记录页签 |
| 报名条件 | 超管配置 `registrationDeadline`（为空跟随赛事时间）、`capacity`（0 不限）、`minLevel`（默认 1） |
| 取消 | 报名截止前可自助取消并释放名额；截止后不可取消，已发奖不可取消 |
| 发奖名单 | 以报名名单为主：一键导入已报名玩家到待发列表并套用名次模板；同时保留手动搜索加人与粘贴名单，可给未报名者补发 |

### 新增模型 `TournamentRegistration`
`{ tournament, user, status: 'active'|'cancelled', note, registeredAt, timestamps }`，唯一索引 `{ tournament: 1, user: 1 }`，取消后可重新报名复用原记录。

### 新增/调整接口
- `POST /api/tournaments/:id/register`：校验赛事状态、截止时间、名额、等级，活动级锁 + 事务防超卖；重复报名 409；
- `POST /api/tournaments/:id/unregister`：截止前取消释放名额；
- `GET /api/tournaments/:id/registrations`：超管看完整报名名单（附是否已发奖），普通用户仅看本人；
- `GET /api/tournaments`：附 `registration`（开放状态、截止时间、名额、已报人数、等级门槛）与 `myRegistration`；
- `DELETE /api/tournaments/:id`：存在报名记录时同样禁止删除。

## 6. 迭代三：人数达标解锁奖励的分级激励（2026-12-30 确认）

| 项 | 确认结果 |
| --- | --- |
| 口径 | 按有效报名人数（去重 active 报名）分级解锁；达到门槛的档位全部生效且奖励**累进叠加**，在发奖时叠加到每位获奖者 |
| 配置 | 超管在新建/编辑赛事中配置最多 8 档：达标人数（1～10000，升序不重复）、档位名、额外积分/星币/经验/其他奖励、说明；提供 8/16/32 人推荐档位；空数组表示不启用，存量赛事不受影响 |
| 展示 | 赛事清单卡片展示已解锁档位、当前累进加成与下一档差额进度；发奖弹窗展示解锁状态与每位玩家实发预览；我的激励与发放记录展示解锁档位及加成明细 |
| 权威计算 | `utils/tournamentMilestones.js` 提供 `parseMilestoneTiers`、`computeMilestoneUnlock`；`/grant` 在事务内按当前报名人数重新计算并叠加到 `points/coins/exp/otherReward`，同时写入 `milestoneLabels`、`milestoneBonus` 与通知文案，避免前端预览与实发不一致 |
| 兼容与风险 | 修改档位不追溯已发放记录；取消报名导致人数回落仅影响后续发放；单次数值上限与 `dedupeKey` 幂等不变 |

### 字段与响应
- `Tournament.milestoneTiers[]`：`{ minParticipants, label, description, points, coins, exp, otherReward }`；
- `TournamentReward`：`milestoneLabels: string[]`、`milestoneBonus: { points, coins, exp, otherReward }`；`points/coins/exp` 为含加成后的实发总额；
- `GET /api/tournaments` 每项附 `milestones`：`{ participantCount, tiers[{...,unlocked,remaining}], unlockedLabels, unlockedCount, nextTier, bonus }`；
- `POST /api/tournaments/:id/grant` 响应附 `participantCount`、`milestoneLabels`、`milestoneBonus`。
