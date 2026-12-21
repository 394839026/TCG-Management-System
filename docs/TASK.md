# 聊天系统重构任务清单

> 依赖：DESIGN.md 方案 A（统一会话模型）经确认后执行 · 生产库为空，无数据迁移步骤
> 约定：完成一项勾选一项；修复循环最多 3 轮；任何破坏性变更（删集合 / 改接口契约）先确认
>
> **状态更新（2026-12-20）**：本清单对应的聊天重构已全部交付并合入主干，全量测试从基线 35 项增长至 **79 项**。后续新增功能（卡组码、寄存转交、签约审批/解除/续签、卡图识别、物料品类、全局确认弹窗等）见 `README.md` 功能概览；已知风险与待办见 [`RISK-ASSESSMENT.md`](./RISK-ASSESSMENT.md)。

## 阶段 0 · 基线（动手前）

- [x] 0.1 确认当前分支状态，创建 `feat/chat-refactor` 迭代分支（81 个既有改动已保留）
- [x] 0.2 跑基线：`npm test` 35/35 通过；`tsc --noEmit` 通过
- [x] 0.3 备份聊天相关代码现状（git 分支即可，无需额外文件）

## 阶段 1 · 数据模型层

- [x] 1.1 新增 `models/Conversation.js`：`type`(private/group/shop)、`participants[]`、`lastMessage`、`lastSeq`、`updatedAt`，群聊 / 店铺专属字段
- [x] 1.2 新增 `models/Message.js`：`conversation`、`seq`、`sender`、`type`、`content`、`createdAt`；唯一索引 `{conversation, seq}`，游标索引 `{conversation, createdAt}`
- [x] 1.3 新增 `models/ConversationState.js`：`conversation`、`user`、`lastReadSeq`、`unreadCount`；唯一索引 `{conversation, user}`
- [x] 1.4 单元测试：`tests/chat.test.js` 5/5（并发 seq 连续、已读位点、游标分页、索引声明、群聊业务字段）

## 阶段 2 · 服务端会话与消息逻辑

- [x] 2.1 新建 `services/chatService.js`：原子 seq、私聊 pairKey、位点已读、游标分页、批量已读、级联删除
- [x] 2.2 改造 `routes/groupChats.js`：群 CRUD / 成员管理 / 消息读写接入新服务，ORD 过期 / team / 等级 / 禁言角色全部保留；序列化保持前端字段
- [x] 2.3 改造 `routes/trade.js` 私信段：对话列表读 Conversation（O(会话数)），消息游标分页，pairKey 兼容前端「会话 ID = 对方 ID」
- [x] 2.4 改造 `routes/shopMessages.js`：消息游标分页 + 位点已读；路径对齐前端 `/contact/:shopId`
- [ ] 2.5 补索引：扩展 `scripts/migrate-indexes.js` 覆盖三张新集合，执行确保索引落库（阶段4统一做）
- [x] 2.6 单元测试：`tests/chat.test.js` 5/5；全量 40/40 通过

## 阶段 3 · 实时推送

- [x] 3.1 `utils/eventBus.js`：新增 `broadcastMessage(conversationId, payload)`，带 recipients 兼容私聊键
- [x] 3.2 三套发消息路由成功广播 `{type:'message', conversationId, seq, sender, recipients}`
- [x] 3.3 前端 `useRealtimeSync.ts`：扩展 message 事件，精准失效会话消息/列表 + 私聊对方 ID 键
- [x] 3.4 `MessagesPage.tsx`：移除 2 秒 setInterval，改 focus 兜底刷新；浏览器验证 4.5 秒零轮询

## 阶段 4 · 前端适配

- [x] 4.1 `services/api.ts`：Conversation/GroupMessage 增加 `conversationId`/`seq`/`type` 可选字段（兼容旧渲染）
- [x] 4.2 路由层做序列化（participants→members、groupType→type），三套返回结构保持前端契约不变，前端渲染无需改
- [x] 4.3 MarketplacePage / OrdersAndFavoritesPage / Header 的 `['conversations']` 缓存键与新事件一致，无需改动
- [x] 4.4 GroupChatManagementPage 依赖的群管理接口字段通过序列化保持兼容

## 阶段 5 · 验证与交付

- [x] 5.1 `npm test` 40/40（原 35 + 新增聊天 5）
- [x] 5.2 `npx tsc --noEmit` 通过
- [x] 5.3 `vite build` 通过
- [x] 5.4 E2E：私聊+群聊+SSE 15/15、店铺 6/6、浏览器零轮询 3/3
- [x] 5.5 索引迁移执行成功；E2E 测试数据已清理
- [ ] 5.6 git 提交（**按用户既有习惯，改动暂不提交**）

## 修复记录

- E2E 发现 `pairKey_1` 唯一索引对显式 `null` 报重复键：群聊/店铺会话无 pairKey 时因模型 `default:null` 存了 null。已去掉 default 并清理库中残留 null 文档，E2E 复测通过。

## 待确认项

1. git 提交：项目历史改动（当前约 97 个文件）一直未提交，本次聊天重构及后续功能同样**未提交**，待用户决定统一提交策略。
2. 定时任务多实例重复执行：见 `RISK-ASSESSMENT.md` R-05，多实例部署时清理/过期任务需分布式锁或单实例运行。
