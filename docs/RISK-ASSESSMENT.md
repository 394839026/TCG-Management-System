# 项目风险评估

> 评估日期：2026-12-20　范围：TCG-Management-System 后端 / 前端 / 部署 / 数据一致性
> 依据：源码静态审查、`npm test`（79/79）、`npm audit --omit=dev`、`tsc --noEmit`、`vite build` 实测结果
> 说明：等级按「发生可能性 × 影响」综合判定；每条给出证据位置与可落地的处置建议。本文是工程风险清单，不等同于完整渗透测试结论。
> 修复进度：2026-12-20 已完成 R-01 / R-03 / R-04 / R-06 / R-07 / R-11；2026-12-22 完成 R-08 / R-14 处置并做全量排查，详见文末「修复记录」。

---

## 1. 风险总览

| 编号 | 风险 | 等级 | 类别 | 现状 |
|---|---|---|---|---|
| R-01 | `xlsx` 存在高危漏洞且无官方修复 | 🔴 高 | 依赖安全 | ✅ 已修复：替换为 `@e965/xlsx@0.20.3` |
| R-02 | 单机 MongoDB 无事务，寄存/转交靠补偿回滚 | 🟠 中高 | 数据一致性 | 已缓解，需压测 |
| R-03 | 定时任务多实例重复执行（5 个每小时任务） | 🟠 中高 | 并发/部署 | ✅ 已修复：分布式锁去重 |
| R-04 | 弱 JWT 密钥仅生产拒绝，开发放行 | 🟠 中 | 认证安全 | ✅ 已修复：全环境默认拒绝 |
| R-05 | 图片识别常驻 OCR worker + 特征预热内存开销 | 🟠 中 | 性能/可用性 | 有开关 |
| R-06 | 上传文件 100MB 上限（音乐），DoS 与存储膨胀 | 🟠 中 | 安全/运维 | ✅ 已修复：按字段限额 + 魔数校验 |
| R-07 | 寄存码暴力枚举（8 位码，领取接口无失败限流） | 🟠 中 | 业务安全 | ✅ 已修复：失败限流 + 审计 |
| R-08 | 近 100 个文件改动长期未提交 Git | 🟠 中 | 工程/交付 | ✅ 已修复：已提交并合并 main |
| R-09 | 生产 CORS 依赖显式配置，开发环境全放行 | 🟡 低中 | 安全配置 | 有门控 |
| R-10 | 卡图库约 680MB 不入 Git，部署顺序强依赖 | 🟡 低中 | 运维 | 文档已说明 |
| R-11 | 前端构建旧 `dist` 删除超时（trash shim） | 🟡 低 | 构建 | ✅ 已修复：prebuild 脚本 rename 移走 |
| R-12 | 未启用 CSP（内联样式/SVG 依赖） | 🟡 低 | 安全响应头 | 有意为之 |
| R-13 | 端到端流程依赖临时脚本，未沉淀进测试套件 | 🟡 低 | 测试覆盖 | 需改进 |
| R-14 | prebuild 归档旧 dist 无限堆积（每次约 710MB） | 🟡 低 | 构建/磁盘 | ✅ 已缓解：仅保留最近 1 份，过期尝试自动清理 |

---

## 2. 逐项说明

### R-01 `xlsx` 高危漏洞且无官方修复 🔴

- **证据**：`npm audit --production` 报告 `xlsx@0.18.5` 存在 **Prototype Pollution**（GHSA-4r6h-8v6p-xvw6）与 **ReDoS**（GHSA-5pgg-2g8v-p4x9），**No fix available**。
- **影响面**：`npm run import-cards` / `import-sve-cards`、库存 Excel 导入导出等读取用户上传表格的功能。
- **建议**：
  1. 短期：对上传的 Excel 文件做大小上限、来源限制（仅管理员），并在服务端沙箱化解析；导入接口务必 `protect` + 管理员授权。
  2. 中期：迁移到 `exceljs` 或 `read-excel-file` 等无已知高危漏洞的库，统一封装 `utils/csv.js` 与导入脚本的读写层。
  3. 若仅作离线构建脚本使用，可将其移入 `devDependencies` 并从线上镜像剔除，降低生产攻击面。

### R-02 单机 MongoDB 无事务，库存过户靠补偿回滚 🟠

- **证据**：`routes/consignments.js` 中 `executeTransfer` 以 `$inc` 扣减 + 条件更新 + 失败逐笔补偿实现「伪事务」（注释明确「MongoDB 单机无事务」）；订单库存同步亦为应用层补偿。
- **影响面**：寄存领取、转交、过期退回等涉及多方库存变更的流程。
- **风险点**：补偿失败（进程崩溃、DB 短暂不可用）会留下「清单已标记完成但库存未过户」的不一致；单机 Standalone 无法用事务兜底。
- **建议**：
  1. 生产改用 **MongoDB 副本集**（事务可用），把关键过户改为 `session.withTransaction`；保留补偿作为降级路径。
  2. 为每笔过户写幂等操作日志（按清单号 + 行号去重），支持对账与人工修复。
  3. 增加定时对账任务：扫描「状态完成但库存差额」的记录并告警。

### R-03 定时任务多实例重复执行 🟠

- **证据**：`server.js` 的 `startGroupChatCleanup()` 注册了 5 个 `setInterval`（过期群聊、过期挂单、寄存过期、解除签约到期、发售提醒），每个实例各自执行，无分布式锁或 leader 选举。
- **影响面**：多实例（PM2 cluster）部署时，同一清理/通知任务被重复执行——重复发通知、重复退回库存、重复删除群聊。
- **建议**：利用已有的 `services/sharedState.js` 分布式锁包裹任务入口，例如 `withLock('cron:consignments', ttl, fn)`，抢不到锁的实例跳过；或指定单一实例运行定时任务（`pm2` 单实例 worker）。

### R-04 弱 JWT 密钥仅生产拒绝，开发放行 🟠

- **证据**：`server.js` 对长度 < 32 或含弱口令的 `JWT_SECRET` 在 `NODE_ENV=production` 时 `process.exit(1)`，非生产仅告警；`.env.example` 默认值为 `change-this-to-...`。
- **风险点**：若生产误配 `NODE_ENV=development`，弱密钥被放行，令牌可伪造。
- **建议**：部署检查清单中强制核对 `NODE_ENV=production` 且 `JWT_SECRET` 为随机强值；CI/启动脚本增加断言。

### R-05 图片识别常驻 OCR worker + 特征预热内存开销 🟠

- **证据**：`services/cardRecognition.js` 维护全局 OCR worker 与卡图特征库，`RECOGNITION_AUTO_PREWARM=true` 启动时预热；`wasm` OCR 与特征数组占用常驻内存。
- **影响面**：低配服务器（1–2GB 内存）多实例部署时内存叠加，可能 OOM。
- **建议**：按实例数据规模评估预热内存；OCR worker 改为按需加载 + 空闲超时释放（`terminateOcrWorker` 已存在，可接入定时释放）；压测单实例 RSS 并记录基线。

### R-06 上传文件 100MB 上限 🟠

- **证据**：`middleware/upload.js` 音乐上传 `fileSize: 100 * 1024 * 1024`，虽有扩展名 + MIME 双白名单，但无总量/配额限制。
- **影响面**：恶意或误操作上传大文件耗尽磁盘；`< 100MB` 的伪造 MIME 文件仍可落盘。
- **建议**：按业务设置更紧的上限（音乐建议 20MB），增加用户/全局存储配额与定期清理；对落盘文件做二次魔数校验，而非仅信 `mimetype`。

### R-07 寄存码暴力枚举 🟠

- **证据**：`routes/consignments.js` 取件码为 8 位（剔除易混淆字符，约 32^8 空间），`GET /code/:code` 与 `POST /pickup` 未发现失败次数限制或 IP 限流；只有全局认证限流覆盖 auth 与 gacha。
- **影响面**：持任意有效令牌的登录用户可枚举码，命中后可查看/领取他人寄存（若未指定接收人）。
- **建议**：对 `/code/:code` 与 `/pickup` 增加基于用户 + IP 的失败次数限流（如 10 次/分钟）与验证码；领取敏感操作记录审计日志；指定接收人模式优先。

### R-08 大量改动长期未提交 Git 🟠

- **证据**：`git status` 约 97 个文件处于未提交状态，跨越多个迭代（聊天重构、签约、寄存、识别等）。
- **影响面**：单点故障（磁盘/误操作）可导致全部工作丢失；难以回滚到稳定基线；协作与部署可追溯性差。
- **建议**：按功能边界拆分为若干语义化提交并打 tag；至少先把当前可运行状态提交为一个基线 commit；建立 `.gitignore` 对临时产物的覆盖。

### R-09 CORS 开发环境全放行 🟡

- **证据**：`server.js` 中 `NODE_ENV !== 'production'` 时对任意 Origin 放行，生产依赖 `CORS_ORIGIN` 显式配置。
- **建议**：保持生产白名单；开发/测试环境也尽量走同源代理，避免把宽松 CORS 带到公网测试环境。

### R-10 卡图库约 680MB 不入 Git 🟡

- **证据**：`.gitignore` 排除 `frontend/public/card-library/` 与 `card-library-map.json`；`DEPLOYMENT_GUIDE.md` / `PERFORMANCE.md` 要求按固定顺序构建。
- **建议**：部署脚本固化「数据库 → 卡图库 → 前端构建 → Nginx reload」顺序，并对 `/card-library-map.json` 可访问性做健康检查；CDN 场景配置 immutable 缓存。

### R-11 构建旧 `dist` 删除超时 🟡

- **证据**：`vite build` 因 trash shim 删除旧 `dist` 超时（历史已知），需先 `mv dist /tmp/...` 再构建。
- **建议**：在构建脚本中改用 `rimraf`/`fs.rm` 清理 `dist`，或配置 `emptyOutDir` 行为，避免依赖交互式 trash。

### R-12 未启用 CSP 🟡

- **证据**：`server.js` 注释说明项目大量内联样式/SVG data URI，强 CSP 会破坏页面，故未启用。
- **建议**：接受此取舍；若后续统一改为外链样式，可分阶段引入 `Content-Security-Policy-Report-Only` 观察违规再收紧。

### R-13 端到端流程依赖临时脚本 🟡

- **证据**：签约审批、解除/续签、寄存领取、物料权限等 E2E 均为一次性临时脚本，验证后删除，未沉淀为 `tests/` 下可重复运行的用例。
- **建议**：将关键 E2E（鉴权、库存过户、审批流）固化为 `node:test` 用例或 supertest 集成测试，纳入 `npm test`，防止回归。

---

## 3. 优先处置顺序

1. ~~**立即**：R-01（评估/替换 `xlsx`）、R-08（提交基线 commit）。~~ → 均已修复。
2. ~~**部署前**：R-03（定时任务分布式锁）、R-04（生产环境断言）。~~ → 均已修复。
3. ~~**下一迭代**：R-02（副本集事务 + 对账）、R-07（领取限流 + 审计）。~~ → R-07 已修复；R-02 待部署决策。
4. **持续优化**：R-05、R-09、R-10、R-12、R-13（R-06、R-11 已修复）。

---

## 4. 现有缓解措施（已具备）

- JWT `tokenVersion` 失效机制、改密后旧令牌立即失效；生产环境弱密钥拒绝启动。
- `noSqlInject` 全局中间件拒绝 MongoDB 操作符键与原型污染键；`express-validator` 参数校验。
- CORS 白名单、基础安全响应头、`trust proxy` 与 `x-powered-by` 关闭。
- `services/sharedState.js` 提供 Redis 分布式锁/限流/发布订阅，未配置时内存降级。
- 寄存/转交/订单库存采用条件更新 + 补偿回滚，防止并发重复处理。
- 管理员专属「物料」品类通过角色过滤 + 查询排除 + 前端隐藏三重限制。
- 前端全部原生 `confirm` 已替换为统一设计的确认弹窗（`ConfirmProvider`），危险操作语义化提示。
- 79 项自动化测试覆盖模型、聊天、并发、安全、任务、卡组码、卡图识别等。

---

## 5. 修复记录（2026-12-20）

### R-01 替换高危 `xlsx` ✅
- 卸载 `xlsx@0.18.5`，安装 API 完全兼容的社区维护版 `@e965/xlsx@0.20.3`。
- `routes/cardTypes.js`、`routes/inventory.js` 的 `require` 同步替换；README 技术栈更新。
- 验证：`npm audit --omit=dev` 从原先 1 项高危降为 **0 vulnerabilities**。

### R-03 定时任务多实例去重 ✅
- `services/sharedState.js` 新增 `tryAcquireLock` / `tryWithLock`（非阻塞抢锁：Redis `SET NX PX` + token 校验，内存模式 locked 标志）。
- `server.js` 将 5 个每小时任务统一登记到 `SCHEDULED_TASKS`，经 `tryWithLock` 包裹，锁 TTL 15 分钟；抢不到锁的实例跳过，避免重复通知/重复退回库存。
- 单机内存模式行为与改造前一致，无需 Redis 即可运行。

### R-04 弱 JWT 密钥全环境拒绝 ✅
- `server.js` 改为默认**所有环境**都拒绝弱口令/占位符/长度<32；仅显式设置 `ALLOW_WEAK_JWT_SECRET=true` 时才放行（生产环境无效）。
- `.env.example` 补充开关说明。当前 `.env` 已是强随机密钥，不受影响。

### R-06 上传文件大小与魔数校验 ✅
- `middleware/upload.js` 按字段拆分限额：音乐 20MB / 合约 10MB / 图片及群聊图片 5MB（原统一 100MB）。
- 落盘后读取文件头复核魔数（PDF/JPEG/PNG/GIF/WEBP/MP3/WAV/OGG/FLAC/M4A/WMA 等），不符即删除文件并拒绝，防止伪造 MIME 落盘。
- 保持 `upload.single(field)`、`chatImageUpload.single(field)` API 不变，调用方无需改动。

### R-07 寄存码失败限流与审计 ✅
- `routes/consignments.js` 引入 `createLimiter`，对 `/code/:code` 与 `/pickup` 的失败尝试按「用户 + IP」限流（60 秒最多 10 次），超限返回 429 + `Retry-After`；Redis 模式下多实例共享计数。
- 失败与成功领取均写审计日志（含 code、user、ip、清单号）。正常查询/领取不受影响。

### R-11 构建旧 dist 清理 ✅
- 新增 `frontend/scripts/clean-dist.cjs`，`package.json` 增加 `prebuild` 钩子。
- 因本环境 `fs.rmSync` 被安全删除层拦截（`genie-trash ETIMEDOUT`），脚本改用 `fs.renameSync` 将旧 `dist` 瞬时移走为 `dist.old-<时间戳>`，让 vite 从空目录构建；旧目录保留供手动清理。

### 回归验证结果
- 后端：`npm test` **79/79 通过**；6 个改动模块 `require` 加载通过；`npm audit --omit=dev` **0 漏洞**。
- 前端：`tsc --noEmit` **0 错误**（顺带修复 7 个文件共 13 处历史遗留类型错误）；`vite build` **构建成功**。
- 运行时：后端冒烟启动正常，定时任务调度器初始化成功，`GET /api/health` 返回 **200**。

### 仍未处置（需部署/产品决策，非代码可单方面修复）
- **R-02**：需 MongoDB 副本集启用事务 + 定时对账任务。
- **R-05**：需按实例数据规模压测 RSS，按需接入 `terminateOcrWorker` 空闲释放。
- **R-09 / R-10 / R-12 / R-13**：部署配置、测试沉淀类，按既有建议持续推进。

---

## 6. 2026-12-22 全量排查与修复

### 排查覆盖
- 代码与构建：`npm test` 79/79、`tsc --noEmit` 0 错误、`vite build` 成功、生产依赖审计 0 漏洞。
- 路由与接口：前端 28 个侧栏入口 + 17 条静态导航路径与 `App.tsx` 全部匹配；343 处 `apiClient` 调用与 374 个后端路由全部匹配，无死链。
- 运行时：后端 30 个只读 GET 接口冒烟（均 200/预期 403 功能开关）；无头浏览器巡检 21 个核心页面，**0 运行时异常 / 0 控制台错误 / 0 4xx-5xx 请求**，`/gacha` iframe 确认为「影之诗 模拟抽卡」。
- 数据一致性：超管账号、签约/赞助、寄存状态、卡图特征库（9472/9476）均正常，无过期未处理清单。

### 已修复
- **R-08 Git 交付**：工作区已提交推送，PR #2 合并 main；抽卡模拟器路由规范化提交补并入主分支。
- **R-14 构建归档堆积**：`frontend/scripts/clean-dist.cjs` 改为最多保留最近 1 份归档，过期尝试自动清理；安全删除层拦截时打印明确路径提示手动释放磁盘。`.gitignore` 同步覆盖 `.dist-archive-*`。
- 清理 `routes/userInventory.js` 遗留的 4 行调试 `console.log`，避免每次库存查询污染日志。
- 修正 `.env.example` 中 `FEATURE_GACHA_ENABLED` 注释：说明该开关仅控制旧抽卡概率管理，不影响 `/gacha` 影之诗 Evolve 模拟器。

### 外部环境限制（非代码缺陷）
- 卡图特征库缺 4 张：`UNL-T06 映像`（本地相对路径无对应卡图文件）与 3 张 CSD02 偶像联动卡（上游官网图片 URL 返回 404）。覆盖率 99.96%，其余识别不受影响；如需 100% 覆盖，需补充有效卡图源后重跑特征预热。
- 本环境安全删除层拦截 `fs.rmSync` 与 `Remove-Item`，历史 `frontend/dist.old-*` 目录需在资源管理器中手动删除以回收磁盘。
