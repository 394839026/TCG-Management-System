# 性能优化指南

> 适用范围：TCG-Management-System（`feat/chat-refactor`）。
> 本文只引用**公开**的工程实践与本项目源码中已存在的机制，不引用任何未公开的内部指标。
> 配套静态审计脚本：`node scripts/perf-audit.js`（`--json` 输出机器可读结果）。

---

## 1. 对标成熟系统的做法（公开工程实践）

以下均为业界公开文档/工程博客中常见的做法，用于确定优化方向；**不代表任何公司的内部实测数据**。

| 实践 | 公开资料中的通用做法 | 对本项目的启示 |
| --- | --- | --- |
| **Discord / Slack：消息 seq + 游标分页 + 增量同步** | 公开分享中普遍采用「可排序的消息序号（如 Snowflake 类 ID）+ 按会话分区存储」，客户端用 `since_id`/游标做增量拉取，而不是反复 `skip(offset)`。 | 本项目 `services/chatService.js` 已用 `Conversation.lastSeq` 原子自增、`Message.seq` 有序；继续把历史拉取统一为 `seq < cursor` 游标分页，并让 SSE 只推增量。 |
| **Shopify Admin：游标分页 + lean projection** | Shopify Admin GraphQL API 官方推荐使用基于游标（cursor）的连接分页；REST/GraphQL 都强调只请求需要的字段（字段选择/projection）。 | 列表接口统一 `limit + cursor`，并用 Mongoose `.select(...).lean()` 只取所需字段，避免把整篇文档搬进内存。 |
| **Stripe：幂等键（Idempotency-Key）** | Stripe API 公开文档要求写请求携带 `Idempotency-Key`，服务端对同一键缓存结果，防止超时重试造成重复扣款/重复下单。 | 下单、兑换、发消息等写接口可引入幂等键，与客户端重试、SSE 重连配合，避免「用户看到失败但实际已成功」。 |
| **React Query：stale-while-revalidate** | TanStack Query 默认语义：数据先标记为 stale，后台静默重取并更新缓存（`staleTime` / `refetchOnWindowFocus` 等）。 | 本项目前端已依赖 `@tanstack/react-query`，应统一 `staleTime`，让列表/详情优先读缓存、后台刷新，取消高频轮询。 |
| **Nginx：静态资源 immutable 长缓存** | Nginx `expires` 指令官方示例：带内容哈希的静态资源设置 `Cache-Control: public, immutable` 长期缓存；入口 HTML 用 `no-cache`。 | 卡图 WebP 与 Vite hash 资源长缓存；`index.html` 与卡图映射 JSON 短缓存，保证可发布更新。 |
| **Redis pub/sub：多实例广播** | Redis 官方 Pub/Sub 文档提供跨进程的发布/订阅原语，常用于把单机事件广播到多个应用实例。 | 本项目已实现可插拔共享层 `services/sharedState.js`（`config/redis.js` 配置 `REDIS_URL` 即启用），`eventBus`/限流/分布式锁/缓存失效统一走该层，配置 Redis 后跨实例共享，未配置时降级内存。实测见第 6 节。 |
| **数据库复合索引与覆盖查询** | MongoDB 官方文档：复合索引字段顺序遵循 ESR（Equality–Sort–Range）规则；覆盖查询（projection 字段全部在索引中）可免回表。 | 按「过滤字段 → 排序字段 → 范围字段」补齐复合索引，列表 projection 尽量被索引覆盖。 |
| **CDN / 边缘缓存** | 主流 CDN 文档通用做法：静态资源缓存到边缘节点，动态 API 按需配置 `Cache-Control` / `stale-while-revalidate`。 | 卡图库与构建产物交给 Nginx + CDN；API 只在幂等只读场景短期缓存，写操作经 SSE 主动失效。 |

---

## 2. 本项目现状 → 改造 → 收益映射表

| # | 现状（源码位置） | 改造动作 | 预期收益 |
| --- | --- | --- | --- |
| 1 | 热点查询已有 `services/queryCache.js`（TTL + singleflight），但多处列表仍串行多次查询 | 用 `Promise.all` 并发无依赖的聚合查询；对稳定只读结果统一走 `queryCache.getOrSet(key, ttl, fn)`，TTL 取 5–30s | 聚合接口耗时从「各查询之和」降到「最慢一项」；防缓存击穿 |
| 2 | `routes/announcements.js`、`userInventory.js` 等裸 `parseInt(page/limit)`，无上限（perf-audit 报 medium） | 全量改用 `utils/pagination.js` 的 `parsePagination(req.query)`，统一 `maxLimit`（默认 100） | 杜绝负数/超大 `limit` 引发的 500 与大结果集，内存与带宽可控 |
| 3 | `routes/cardTypes.js:36`、`friends.js:270`、`shopInventory.js`、`teamInventory.js` 等 `$regex: search` 未转义（perf-audit 报 high） | 统一 `const safe = escapeRegex(req.query.search)`（`utils/regex.js`）后再 `$regex`；长文本前置长度校验或改全文索引 | 消除正则注入/ReDoS 隐患，高优审计项清零 |
| 4 | 曾有多处 `.find()` 链未 `.limit()` 且未 `.lean()` | 列表链统一 `.select(fields).lean().limit(n)`；真正无过滤条件的 3 处（用户/悬赏/概率配置管理端）已加上硬上限与分页；详情仅 populate 必要字段 | 减少文档序列化与 Mongoose 对象开销，p95 下降。当前审计剩余 71 项均为带索引过滤条件的 `$in` 批量查询或用户维度全量统计，已人工复核，刻意不截断 |
| 5 | `server.js` 逐请求 `console.log` / 曾劫持 `res.send`（当前由 `DEBUG=true` 门控） | 生产移除逐请求同步日志，改结构化日志（pino/morgan）仅记录慢请求与错误；保留 `res.on('finish')` 的按需开关 | 降低事件循环阻塞与磁盘 I/O 抖动 |
| 6 | 首屏存在 40KB+ 组件与大量无 `loading="lazy"` 的 `<img>` | 路由级 `React.lazy` + `Suspense`；非首屏图片加 `loading="lazy"` 与显式宽高；首屏关键图 `fetchpriority="high"` | 首屏 FCP 降低，避免图片争抢带宽 |
| 7 | `frontend/vite.config.ts` 未配置 `manualChunks`，`api.ts`、`ShopManagementPage.tsx` 等超大文件 | 在 `build.rollupOptions.output.manualChunks` 拆 `react-vendor`、`charts`、`tesseract`、`query`，超大页面按路由动态 import | 单 chunk 体积受控，缓存命中率提升 |
| 8 | 卡图默认回源第三方（冷图数秒），前端贴图慢；本地化后小卡仍拉 73KB~412KB 原图 | 按 `DEPLOYMENT_GUIDE.md` 顺序执行 `build-card-library.cjs` 生成本地 WebP + 120px 迷你图 + 220px 缩略图 + map.json；`ProxiedCardImage` 用 ResizeObserver 按容器宽度自动选 120px（约 4.5KB，主图 6%）/ 220px（约 14KB，主图 19%）/ 原图三档，缺失逐级回退；Nginx 配 immutable 长缓存与 `open_file_cache`/`gzip_static` | 卡图零回源；公网 3Mbps 环境下 40px 级小卡由 1.36~1.68s 降至约 0.02~0.03s，传输量下降约 94%，无需升级带宽或接入 CDN |
| 9 | `routes/events.js` 有 `: ping` 心跳；`utils/eventBus.js` 为单机 `Set` 广播 | 心跳与业务事件合并为单一通道、前端按 `Last-Event-ID`/seq 去重；多实例时替换为 Redis pub/sub（见第 4 节） | 重连更快、避免重复渲染，跨实例事件一致 |
| 10 | 聊天已具备 seq 与 `(conversation, seq)` 唯一索引，但仍有按时间混合分页的调用 | 历史消息统一 `seq < cursor` 游标分页；已读状态用位点（`ConversationState`） | 翻页稳定、不受新消息插入影响，支持增量同步 |
| 11 | 索引分散定义，`scripts/migrate-indexes.js` 只覆盖部分集合 | 按高频查询补齐复合索引（聊天、库存、悬赏、订单），删除同 key 重复索引，用 `explain("executionStats")` 验证 | 慢查询清零，写入放大降低 |
| 12 | 卡组截图识别走 OCR 时对官方卡图网格几乎不可用 | `services/cardRecognition.js` 改为网格切片 + pHash/颜色直方图特征匹配，本地卡图库优先、OCR 兜底；`identifyBatch` 网格优先 | 官方 50 张网格截图约 1.9s 完成，低置信度标记供人工校对 |
| 13 | 卡图特征库首次为空导致识别失效 | 启动时 `RECOGNITION_AUTO_PREWARM=true` 后台预热特征索引，预载完成前识别返回状态可读 | 避免冷启动首次识别误判，代价是启动阶段一次性 CPU/IO 开销 |
| 14 | 数据库新增 PR/CP05 等卡图未纳入本地图库，走 `/api/image-proxy` 返回 1.4~1.5MB PNG；且 Nginx `location /api/` 的 `add_header Cache-Control "no-store" always` 覆盖后端 7 天缓存，浏览器每次刷新都重拉，3Mbps 公网被打满 | 用 `build-card-library.cjs --refresh-urls` 增量补齐全部卡图的三档 WebP；Nginx 为 `/api/image-proxy` 单设 location 保留后端 `public, max-age=604800, immutable`，并把 `card-library-map.json` 改为 `no-cache`（ETag 协商）；`routes/imageProxy.js` 对 >200KB 的 PNG/JPEG 可选转 WebP 兜底 | 未本地化卡图从 1.5MB 降至 6.5KB（120px 档，降幅 99.5%）；代理图首次加载后浏览器缓存，HTTPS/HTTP2 未就绪时也能消除卡顿 |

> 审计脚本当前输出见 `node scripts/perf-audit.js`；所有条目均标记 `suspicious`，需人工复核后再动手修改。当前基线：`high=0, medium=71, low=8`，退出码 0；`medium` 全部为已复核的过滤查询，`low` 为超大源文件。

---

## 3. 量化验收指标

| 指标 | 目标 | 测量方式 |
| --- | --- | --- |
| 列表接口 p95 延迟 | **< 200ms** | 压测/网关访问日志统计（库存、消息、悬赏、订单列表） |
| 首屏 FCP | **< 1.5s** | Chrome DevTools / Lighthouse（模拟中端机 + 4G） |
| 本地卡图 LCP | **< 1s** | Lighthouse 或 PerformanceObserver(`largest-contentful-paint`) |
| SSE 断线重连耗时 | **< 3s** | 前端埋点：`EventSource` error → connected 时间 |
| MongoDB 慢查询 | **0 条**（阈值 100ms） | `db.setProfilingLevel(1, { slowms: 100 })` + `system.profile` |
| 构建产物单 chunk | **无 > 500KB** | `vite build` 输出 + `du -h frontend/dist/assets/*` |
| 静态审计 | **perf-audit 无 high** | `node scripts/perf-audit.js --json` 中 `summary.high === 0` |

---

## 4. 部署清单

1. **索引迁移**：确认根目录 `.env` 的 `MONGODB_URI` 可用，先备份再执行
   `node scripts/migrate-indexes.js`（等价于 `npm run migrate-indexes`）；核对输出无 `⚠ 创建失败`，再用 `db.<coll>.getIndexes()` 验收。
2. **卡图库构建顺序**（不可颠倒）：
   1. 数据库就绪、卡图 URL 已入库；
   2. `npm run build-card-library`（生成 `public/card-library/<sha1>.webp`、`public/card-library-thumb/<sha1>.webp`、`public/card-library-micro/<sha1>.webp` 与 `public/card-library-map.json`）；
   3. `cd frontend && npm run build`（把 `public/` 复制进 `dist/`）；
   4. Nginx reload，验证 `/card-library-map.json` 返回 JSON 而非 HTML。
3. **Nginx 缓存头**（与 `DEPLOYMENT_GUIDE.md` 保持一致）：
   - `location = /index.html` → `Cache-Control: no-cache, no-store, must-revalidate`
   - `location /card-library/` → `expires 1y; add_header Cache-Control "public, immutable"`
   - `location = /card-library-map.json` → `expires 1d; default_type application/json`
   - `location /assets/`（带 hash）→ `expires 1y; public, immutable`
   - `/api/events`（SSE）→ `proxy_buffering off;` 且 `Cache-Control: no-cache`
4. **PM2 cluster 与多实例（共享层已内置）**：
   - 示例：`pm2 start server.js -i max --name tcg-system`；SSE 长连接需 sticky session，或改造为轮询/长连接网关。
   - 项目已提供可插拔共享层 `services/sharedState.js`（锁 / 限流 / 发布订阅）+ `config/redis.js`。**只需在 `.env` 配置 `REDIS_URL`**，服务启动时自动启用 Redis 共享实现；未配置时自动降级为进程内内存模式，单机行为与改造前一致。
   - 事件广播：`utils/eventBus.js` 底层委托 `sharedState.publish/subscribe`，配置 Redis 后跨实例走 `tcg:events` 频道广播，无需改调用方；`queryCache.invalidate` 也会广播 `cache-invalidate` 前缀，跨实例同步清除本地缓存。
   - 并发保护：`middleware/concurrencyControl.js` 的锁与限流同样委托共享层，Redis 模式下跨实例互斥 / 全局限流生效；Redis 临时故障时自动降级内存，不阻塞业务。
   - `queryCache` 短 TTL 进程内缓存允许各实例重复计算，由失效广播保证一致性，无需共享缓存存储。
5. **监控指标**：接口 p95/p99 与 5xx 率、慢查询数、`queryCache.metrics` 命中率、SSE 在线数/重连率、事件循环延迟、卡图 404/回源次数、索引命中（`explain("executionStats")`）。

---

## 5. 回归验证步骤

在**不改动现有文件**的前提下，按以下顺序验证（命令均在项目根目录执行，前端命令在 `frontend/` 下执行）：

```bash
# 1) 后端单元/集成测试（node --test tests/*.test.js）
npm test
node --test tests/chat.test.js          # 聊天游标分页 / seq 专项
node --test tests/concurrency.test.js   # 并发与幂等

# 2) 前端类型检查（root tsconfig 为 solution 风格，指向 tsconfig.app.json）
cd frontend && npx tsc --noEmit -p tsconfig.app.json

# 3) 前端构建（等价 vite build），检查单 chunk 是否 >500KB
npm run build
du -h dist/assets/* | sort -h | tail

# 4) 静态性能审计：要求 high=0
cd .. && node scripts/perf-audit.js --json
```

**E2E / 专项脚本路径**（均位于 `tests/`）：

- `tests/chat.test.js` — 聊天会话、seq、游标分页、未读数
- `tests/concurrency.test.js` — 并发安全
- `tests/security.test.js`、`tests/security-fixes.test.js` — 安全回归
- `tests/audit-fixes.test.js` — 历史审计修复回归
- `tests/models.test.js`、`tests/tasks.test.js` — 模型与任务链路
- `tests/deckCode.test.js`、`tests/recognition.test.js` — 卡组码编解码与卡图识别（含网格检测）
- 当前全量：`npm test` 79/79 通过

> 上线前最后一道门禁：`perf-audit` 的 `summary.high === 0`，且慢查询与 >500KB chunk 均为 0。

---

## 6. 多实例共享层实测结论

**实测日期**：2026-12-20　**环境**：Windows 本地，Redis 5.0.14.1 便携版（临时目录，仅监听 127.0.0.1:6379），两个独立 Node 进程模拟两个后端实例，均配置 `REDIS_URL=redis://127.0.0.1:6379`。

| # | 验证项 | 方法 | 结果 |
| --- | --- | --- | --- |
| 1 | 两实例均启用 Redis 共享模式 | 各自读取 `sharedState.isRedisEnabled()` | ✅ 均为 true |
| 2 | 限流跨实例共享 | 同一 key/窗口 `max=2`：实例 A 两次 + 实例 B 一次 | ✅ 第 3 次被拒（全局计数共享） |
| 3 | 分布式锁跨实例互斥 | 实例 A 持锁期间实例 B 直接抢同一锁 | ✅ B 抢锁失败；A 释放后 B 可获取 |
| 4 | 事件广播跨实例可达 | 实例 B 订阅，实例 A 发布 `e2e-test` 事件 | ✅ B 收到（value=hello-from-A） |
| 5 | 缓存失效跨实例同步 | 实例 B 写缓存，实例 A 按前缀失效 | ✅ B 的对应缓存被清除 |

**结论**：可插拔共享层在真实 Redis 下四项跨实例能力全部通过；未配置 `REDIS_URL` 时自动降级内存模式，单机行为不变。生产多实例部署只需提供 Redis 服务并配置 `REDIS_URL`（SSE 长连接仍建议 sticky session）。

**清理**：临时 Redis 与实测脚本位于工作区 `.tmp-redis/`，验证完成后已停止服务并删除，仓库仅保留共享层实现代码与本文档结论。
