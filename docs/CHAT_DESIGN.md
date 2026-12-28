# 聊天系统重构设计（参考微信 / QQ 的 IM 架构）

> 版本：v1 · 状态：**已交付**（方案 A 已落地，任务清单见 `TASK.md`）· 生产数据现状：群聊 / 店铺消息 / 私信均为空，无迁移负担
>
> 交付说明：验收标准中的压测/量化项（16MB 上限、写操作复杂度、零轮询等）以端到端测试与浏览器验证覆盖，详见 `TASK.md` 阶段 5；seq 并发、已读位点、SSE 精准失效等机制均已实现并有测试。

## 1. 需求确认

- 目标：优化聊天系统的存储与查询，参考成熟 IM（微信 / QQ）的设计范式。
- 关键前提：**生产库为空、未上线**，可直接采用目标架构，无需历史数据迁移脚本。
- 范围：群聊、店铺客服消息、私信（含交易上下文）三套。
- 非目标：不改业务语义（禁言、角色、订单群、战队群、未读提醒等产品行为保持不变）、不引入新框架、不做多实例 Redis 改造。

## 2. 现状诊断（已实测）

| 模块 | 存储方式 | 问题 |
|---|---|---|
| 群聊 GroupChat | 消息以 `messages[]` 内嵌在群文档，`readBy[]` 存每个读者 | 单文档 16MB 上限；发消息 / 标记已读重写整个文档；内存分页；读复杂度 O(总消息数) |
| 私信 TradeMessage | 独立集合，`$or` 查 sender/receiver | 对话列表把所有历史消息拉到内存分组；无会话实体 |
| 店铺 ShopMessage | 独立集合 + `lastMessage` 冗余 | 范式基本正确，但数据库实际只有 `_id` 索引（模型定义未同步），消息查询无 limit |
| 前端 MessagesPage | 2 秒轮询 `invalidateQueries` | 空转请求放大后端压力；已有 SSE 链路但只用于删除事件 |

实测数据：当前库群聊 0、店铺消息 0、私信 0、通知 12 条。

## 3. 目标架构（微信 / QQ 范式）

核心思想三句话：**会话与消息分离、服务端维护自增序号、已读用位点而非逐条标记**。

### 3.1 数据结构

```
Conversation（会话，每个聊天一条）
  _id, type: private|group|shop, participants[]
  lastMessage（冗余摘要）, lastSeq（自增序号）, updatedAt
  group 专属：name/icon/creator/members(role,muted)/settings/level/isPublic/expiresAt/team
  shop 专属：shop ref, unreadCounts Map

Message（消息，每条一个文档）
  _id, conversation, seq（会话内自增）, sender
  type: text|image|system, content, createdAt
  索引：{conversation:1, seq:-1} 唯一（去重 + 分页）, {conversation:1, createdAt:-1}

ConversationState（每用户每会话的已读位点，微信做法）
  _id, conversation, user, lastReadSeq, unreadCount（可推导，冗余供快速展示）
  索引：{conversation:1, user:1} 唯一
```

### 3.2 关键机制

1. **seq 自增**：发送时 `Conversation.findOneAndUpdate({$inc:{lastSeq:1}})` 拿到序号，写入 Message。消息天然有序、可去重、可增量拉取。
2. **已读位点**：读消息时把 `ConversationState.lastReadSeq` 推到当前 `lastSeq`；未读数 = `lastSeq - lastReadSeq`，一条 `$inc` 搞定，不再遍历消息改 `readBy[]`。
3. **协商式分页**：`GET messages?beforeSeq=xxx&limit=20`，用 seq 游标而非 skip，避免深分页越翻越慢。
4. **SSE 推送替代轮询**：扩展现有 `eventBus`，新增 `{type:'message', conversationId, seq, sender}` 事件；前端 `useRealtimeSync` 收到后精准失效 `['messages', conversationId]` 和 `['conversations']`，移除 2 秒定时器。

### 3.3 两种落地方案（需确认）

| 方案 | 做法 | 收益 | 代价 |
|---|---|---|---|
| **A 统一会话模型（推荐）** | 三套合并为 Conversation + Message + State，全部按新范式重写 | 架构最干净，一次到位，无历史包袱时成本最低 | 前端 API 契约需适配；三套路由改造量大；测试要重做 |
| **B 渐进式改造** | 保留三套集合语义，仅把群聊消息拆成 `GroupMessage` 独立集合 + 引入 seq / 已读位点；私信 / 店铺加索引与游标分页 | 风险小、可分步上线；解决群聊硬伤 | 三套并存，长期仍有冗余；前端轮询改造独立做 |

推荐 **A**：既然生产为空，"一次做对"的总成本低于"先拆群聊再统一"的两轮改造。

## 4. 接口设计（保持前端路径兼容）

对外路径不变，避免改动 MarketplacePage / OrdersAndFavoritesPage 的缓存失效逻辑：

- `GET /api/group-chats/:id/messages?beforeSeq=&limit=` → 游标分页
- `POST /api/group-chats/:id/messages` → 服务端生成 seq，SSE 广播
- `GET /api/trade/messages/conversations` → 改为读 Conversation 列表，不再全量拉消息分组
- `GET /api/shop-messages/conversations/:id` → 游标分页 + 位点已读

新增：`PUT /api/:scope/:id/read`（位点推进）、SSE `message` 事件。

## 5. 迁移路径

生产为空 → 直接用新 schema 建集合与索引，不写数据迁移脚本。保留 `scripts/migrate-indexes.js` 扩展点以便后续补充索引同步。旧集合名若无数据可直接弃用。

## 6. 风险预演（上线最可能挂在哪）

1. **seq 并发竞态**：两人同时发消息可能拿到相同 lastSeq。缓解：用 `findOneAndUpdate` 原子 `$inc`，并对 `{conversation, seq}` 建唯一索引兜底。
2. **已读位点语义变化**：原 `readBy` 是"每用户是否读过某条"，新 `lastReadSeq` 是"读到哪"；批量"标记全部已读"要写所有会话的 State，需注意 N+1。缓解：接口层缓存 Conversation 列表，批量 `bulkWrite`。
3. **前端缓存键不匹配**：SSE 推来的 `conversationId` 必须和 `queryKey: ['messages', id]` 完全一致。缓解：写端到端测试验证精准失效。
4. **旧调用方残留**：三套前端 service 类型定义要同步更新，避免字段缺失导致白屏。缓解：TypeScript 编译 + 端到端覆盖。

## 7. 验收标准

- [x] 群聊单群消息量突破原 16MB 上限场景可正常写入（消息独立成集合，不再受单文档上限约束）
- [x] 发消息 / 标记已读的写操作与历史消息量无关（`$inc` lastSeq + 位点已读）
- [x] 对话列表查询不再拉取全部历史消息（改读 Conversation 列表）
- [x] SSE 推送替代 2 秒轮询，无新消息时零轮询请求（浏览器验证 4.5 秒零轮询）
- [x] 全量测试通过（当前 9 个测试文件 / 79 项）
- [x] `tsc --noEmit` 与 `vite build` 通过
