const express = require('express');
const dotenv = require('dotenv');
const cors = require('cors');
const compression = require('compression');
const path = require('path');
const fs = require('fs');
const connectDB = require('./config/db');
const { requireFeature } = require('./config/features');
const { rateLimit, gachaLimiter } = require('./middleware/concurrencyControl');
const { noSqlInject } = require('./middleware/noSqlInject');
const { operationLogMiddleware } = require('./middleware/operationLog');
const { tryWithLock } = require('./services/sharedState');
const { closeAllClients } = require('./utils/eventBus');

// 加载环境变量
dotenv.config();

// JWT 密钥安全检查：默认所有环境都拒绝弱口令/占位符。
// 旧逻辑仅在生产拒绝，存在“生产误配 NODE_ENV=development 即放行弱密钥”的风险；
// 现在开发/测试环境也默认拒绝，只有显式设置 ALLOW_WEAK_JWT_SECRET=true 才放行（便于本地临时调试）。
const WEAK_JWT_SECRETS = [
  'local-dev-secret-for-testing-only', 'change-this', 'changeme',
  'random-secret', 'secret', 'test', 'dev'
];
const activeJwtSecret = process.env.JWT_SECRET || '';
// 用 includes 而非全等：像 <weak-key>-123456 这种“弱口令+后缀”同样必须拒绝
const usesWeakSecret = !activeJwtSecret ||
  activeJwtSecret.length < 32 ||
  WEAK_JWT_SECRETS.some(weak => activeJwtSecret.toLowerCase().includes(weak));
if (usesWeakSecret) {
  const isProduction = process.env.NODE_ENV === 'production';
  const explicitlyAllowed = String(process.env.ALLOW_WEAK_JWT_SECRET || '').toLowerCase() === 'true';
  const warning = '⚠️  JWT_SECRET 未设置或为弱口令，请设置为 32 字节以上随机值（openssl rand -hex 32）';
  if (isProduction || !explicitlyAllowed) {
    console.error(warning + '；拒绝启动（如需本地临时调试，请显式设置 ALLOW_WEAK_JWT_SECRET=true，生产环境不可用）。');
    process.exit(1);
  }
  console.warn(warning + '；已通过 ALLOW_WEAK_JWT_SECRET=true 显式放行，仅限本地开发，切勿用于任何对外环境。');
}

// 预加载所有模型（防止 Schema hasn't been registered 错误）
require('./models/Inventory');
require('./models/ShopInventoryItem');
require('./models/Shop');
require('./models/Order');
require('./models/ShopConversation');
// 旧群聊模型仅用于存量数据迁移（scripts/migrate-groupchats.js）；新业务统一用 Conversation
require('./models/GroupChat');
require('./models/UserStatsHistory');
require('./models/Announcement');
require('./models/Task');
require('./models/UserTask');
require('./models/PlatformStoreItem');
require('./models/PlatformStoreRedemption');
require('./models/GachaProbability');
require('./models/GachaSimulationRecord');
require('./models/SveGachaCard');
require('./models/SveGachaSave');
require('./models/UserCollectionProgress');
require('./models/InventoryViewRequest');
require('./models/OperationLog');
require('./models/Music');
require('./models/Snapshot');
const { Conversation: ConversationModel } = require('./models/Conversation');
const chatService = require('./services/chatService');

const app = express();

// 部署在 Nginx 之后时信任一级代理，使 req.ip / 限流取到真实客户端 IP
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.set('query parser', 'simple');

// 中间件
// 同源请求（Origin 与 Host 一致）不应被当作跨域：现代浏览器对同源 POST 也会带 Origin，
// 若部署 IP/域名未同步进 CORS_ORIGIN 会导致登录等接口 500。这里统一归一化后放行。
app.use((req, res, next) => {
  const origin = req.get('origin');
  const host = req.get('host');
  if (origin && host) {
    try {
      if (new URL(origin).host === host) delete req.headers.origin;
    } catch {
      // 非法 Origin 保留给 cors 中间件按白名单拒绝
    }
  }
  next();
});

// CORS 白名单：前端通过 Vite/Nginx 同源代理访问 API，生产环境仅放行显式配置的来源
const allowedOrigins = new Set([
  'http://localhost:3001', 'http://localhost:5173',
  'http://127.0.0.1:3001', 'http://127.0.0.1:5173',
  // Tauri 2 Windows WebView2 桌面端来源
  'http://tauri.localhost', 'https://tauri.localhost', 'tauri://localhost', 'http://localhost:1420',
  ...(process.env.CORS_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean),
]);
app.use(cors({
  origin: (origin, callback) => {
    // 无 Origin 头（同源请求、curl、服务端调用）放行
    if (!origin) return callback(null, true);
    if (allowedOrigins.has(origin)) return callback(null, true);
    if (process.env.NODE_ENV !== 'production') return callback(null, true); // 开发环境宽松
    return callback(new Error('CORS origin not allowed'));
  },
  credentials: true,
}));
// 基础安全响应头（不启用 CSP：项目大量使用内联样式与 SVG data URI，强 CSP 会破坏页面）
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // camera 必须放行同源（self），否则摄像头快速识别入库会被浏览器策略直接拒绝
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  next();
});
// SSE 实时事件流：放在 compression 之前，避免流式响应被 gzip 缓冲而失去实时性
app.use('/api/events', require('./routes/events'));
// 对 JSON 等文本响应启用 gzip，显著降低卡牌库等大数据接口的传输体积
app.use(compression());
// 流沙工作台快照为整库 JSON，单独放宽请求体上限（其余接口仍保持 2mb）
app.use('/api/snapshot', express.json({ limit: '20mb' }));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
// 兜底：无请求体（尤其 DELETE 未带 Content-Type）时 req.body 可能为 undefined，
// 统一补成空对象，避免各路由 `const { x } = req.body` 解构抛错。
app.use((req, res, next) => {
  if (req.body === undefined || req.body === null) req.body = {};
  next();
});
// 统一拒绝 MongoDB 操作符键与原型污染键，防止 NoSQL 注入进入业务路由
app.use(noSqlInject);
// 用户操作日志自动采集：在响应完成后异步落库，不阻塞业务响应
app.use(operationLogMiddleware);

// 健康检查：探活 + 依赖连通性。DB 断开时返回 503，避免负载均衡把失能实例判为健康。
app.get('/api/health', (req, res) => {
  const mongoose = require('mongoose');
  const dbState = mongoose.connection.readyState; // 1 = connected
  const ok = dbState === 1;
  res.status(ok ? 200 : 503).json({
    ok,
    uptime: process.uptime(),
    db: ok ? 'connected' : 'disconnected',
  });
});

// 静态文件服务 - 放在路由前面，确保文件可以正常访问
app.use(express.static(path.join(__dirname, 'public')));

// 逐请求日志仅在显式开启 DEBUG=true 时启用；正常路径不再劫持 res.send
if (String(process.env.DEBUG || '').toLowerCase() === 'true') {
  app.use((req, res, next) => {
    console.log(`[REQUEST] ${req.method} ${req.path}`);
    res.on('finish', () => {
      console.log(`[RESPONSE] ${req.method} ${req.path} - Status: ${res.statusCode}`);
    });
    next();
  });
}

// 路由
app.use('/api/auth', require('./routes/auth'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/inventory', require('./routes/inventory'));
app.use('/api/user-inventory', require('./routes/userInventory'));
app.use('/api/teams', require('./routes/team'));
app.use('/api/team-inventory', require('./routes/teamInventory'));
app.use('/api/team-decks', require('./routes/teamDeck'));
app.use('/api/shop-decks', require('./routes/shopDeck'));
app.use('/api/shops', require('./routes/shop'));
app.use('/api/shops', require('./routes/shopInventory'));
app.use('/api/orders', require('./routes/order'));
app.use('/api/shops/:shopId/orders', require('./routes/order'));
app.use('/api/decks', require('./routes/deck'));
app.use('/api/trade', require('./routes/trade'));
app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/friends', require('./routes/friends'));
app.use('/api/activity', require('./routes/activity'));
app.use('/api/favorites', require('./routes/favorites'));
app.use('/api/level-system', require('./routes/levelSystem'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/card-types', require('./routes/cardTypes'));
app.use('/api/shop-messages', require('./routes/shopMessages'));
app.use('/api/group-chats', require('./routes/groupChats'));
app.use('/api/announcements', require('./routes/announcements'));
app.use('/api/product-releases', require('./routes/productReleases'));
app.use('/api/preorders', require('./routes/preorders'));
app.use('/api/tournaments', require('./routes/tournaments'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/bounties', require('./routes/bounties'));
app.use('/api/platform-store', require('./routes/platformStore'));
// 抽卡模拟器与概率管理：可通过 FEATURE_GACHA_ENABLED=false 暂时禁用
const gachaGuard = requireFeature('gacha');
const gachaRateLimit = rateLimit(gachaLimiter);
app.use('/api/gacha', gachaGuard, gachaRateLimit, require('./routes/gacha'));
app.use('/api/gacha-probability', gachaGuard, gachaRateLimit, require('./routes/gachaProbability'));
app.use('/api/gacha-user', gachaGuard, gachaRateLimit, require('./routes/gachaUser'));
// M11 模拟抽卡（并入的影之诗模拟器）：卡池与用户存档均入库，不受旧 gacha 开关限制
app.use('/api/sve-gacha', require('./routes/sveGacha'));
app.use('/api/inventory-view-requests', require('./routes/inventoryViewRequests'));
app.use('/api/music', require('./routes/music'));
app.use('/api/backpack', require('./routes/backpack').router);
app.use('/api/consignments', require('./routes/consignments'));
app.use('/api/image-proxy', require('./routes/imageProxy'));
app.use('/api/recognition', require('./routes/recognition'));
app.use('/api/avatars', require('./routes/avatar'));
app.use('/api/feedback', require('./routes/feedback'));
app.use('/api/operation-logs', require('./routes/operationLogs'));
// 沉星工作台（官网业务模块：复用官网账号，仅登录即可用，不受星轨邀请码门禁限制）
app.use('/api/transport', require('./routes/transport'));
app.use('/api/workspace-teams', require('./routes/workspaceTeams'));
app.use('/api/snapshot', require('./routes/staratlasSnapshot'));
app.use('/api/files', require('./routes/staratlasFiles'));

// 根路由：前端由 Vite/Nginx 独立托管，后端只提供 API（public/index.html 不存在）
app.get('/', (req, res) => {
  res.json({ success: true, message: 'TCG API 服务运行中', docs: '/api' });
});

// 错误处理中间件
app.use((err, req, res, next) => {
  console.error(err.stack);
  // 非法 ObjectId / 类型转换失败属于客户端错误，返回 400 而非 500
  if (err && err.name === 'CastError') {
    return res.status(400).json({ message: '请求参数格式不正确' });
  }
  if (err && err.name === 'ValidationError') {
    return res.status(400).json({ message: err.message || '数据校验失败' });
  }
  res.status(500).json({ message: '服务器内部错误' });
});

const PORT = process.env.PORT || 8000;

// 启动顺序：先建立共享层（Redis 可选）与数据库连接，全部就绪后再监听端口。
// 这样 health 在进程监听时已能正确反映依赖状态，也不会因 bufferCommands=false 丢失早期请求。
let server;
async function bootstrap() {
  // 共享层：配置 REDIS_URL 时启用 Redis，否则内存降级（不阻塞启动）
  require('./config/redis').initRedis();

  try {
    await connectDB();
  } catch (error) {
    console.error('❌ 数据库连接失败，服务未启动:', error.message);
    process.exit(1);
  }

  // 依赖就绪后再监听：默认只绑定本机回环，由 Nginx 反向代理对外；
  // 如需容器/局域网直连，显式设置 HOST=0.0.0.0。
  const HOST = process.env.HOST || '127.0.0.1';
  server = app.listen(PORT, HOST, () => {
    console.log(`✅ 服务器成功运行在 ${HOST}:${PORT}`);
  });

  // 启动定时任务：每小时清理一次过期群聊
  startGroupChatCleanup();
  // 定期发车调度：每分钟扫描启用中的运输线路，生成待装车班次
  startTransportDispatcher();

  // 生产环境 autoIndex=false，这里显式同步一次 schema 索引（只执行一次）
  console.log('🔧 正在确保数据库索引...');
  try {
    await ensureIndexes();
    console.log('✅ 数据库索引检查完成');
  } catch (error) {
    console.error('❌ 索引创建失败:', error);
  }

  // 图片识别特征库：首次部署或索引缺失时自动后台补齐，避免识别功能因空特征库完全不可用。
  // 已构建过的条目按 sourceHash 跳过，不会重复下载；只在差额较大时触发。
  const autoPrewarm = !['false', '0', 'off', 'no'].includes(String(process.env.RECOGNITION_AUTO_PREWARM ?? 'true').toLowerCase());
  if (autoPrewarm) {
    setTimeout(async () => {
      try {
        const CardFeature = require('./models/CardFeature');
        const recognition = require('./services/cardRecognition');
        const catalog = await recognition.getCatalog();
        const count = await CardFeature.countDocuments();
        if (catalog.length > 0 && count < catalog.length) {
          console.log(`[图片识别] 特征库 ${count}/${catalog.length}，后台开始补齐...`);
          const result = await recognition.prewarmFeatures();
          if (result?.started) console.log('[图片识别] 后台预处理已启动');
        }
      } catch (error) {
        console.error('[图片识别] 自动预处理启动失败:', error.message);
      }
    }, 3000).unref();
  }
}
bootstrap();

// 优雅关闭：先停止接收新请求、等待在途请求完成，再断开数据库（PM2 reload 不中断在途请求）
let shuttingDown = false;
async function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[SHUTDOWN] 收到 ${signal}，开始优雅关闭`);
  if (!server) {
    await require('./config/redis').closeRedis().catch(() => {});
    process.exit(0);
  }
  // 先结束 SSE 长连接，避免 server.close() 被挂起至 30s 兜底超时
  closeAllClients();
  server.close(async () => {
    try {
      const mongoose = require('mongoose');
      await mongoose.connection.close();
      console.log('[SHUTDOWN] 数据库连接已关闭');
      await require('./config/redis').closeRedis();
      console.log('[SHUTDOWN] Redis 连接已关闭');
    } catch (e) {
      console.error('[SHUTDOWN] 关闭数据库失败:', e.message);
    }
    process.exit(0);
  });
  // 兜底：30s 内未关闭则强制退出，避免悬挂
  setTimeout(() => {
    console.error('[SHUTDOWN] 超时，强制退出');
    process.exit(1);
  }, 30000).unref();
}
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// 确保所有关键索引存在（逐项容错，单个失败不影响其余）
async function ensureIndexes() {
  // 补充 schema 中未显式声明、但查询依赖的复合索引
  const specs = [
    ['PlatformStoreItem', [{ isActive: 1, validFrom: 1, validUntil: 1 }, { sortOrder: 1, createdAt: -1 }]],
    ['PlatformStoreRedemption', [{ userId: 1, storeItem: 1 }, { createdAt: -1 }]],
    ['GachaSimulationRecord', [{ userId: 1, createdAt: -1 }, { configId: 1 }]],
    ['GachaProbability', [{ isActive: 1 }]],
    ['UserCollectionProgress', [{ userId: 1, 'gachaStats.totalDraws': -1 }]],
    ['User', [{ role: 1 }, { lastGiftDate: 1 }]]
  ];

  for (const [modelName, indexes] of specs) {
    const model = require(`./models/${modelName}`);
    if (!model?.schema) continue;
    const existing = model.schema.indexes().map(([keys]) => JSON.stringify(keys));
    for (const keys of indexes) {
      if (!existing.includes(JSON.stringify(keys))) model.schema.index(keys, {});
    }
  }

  const files = fs.readdirSync(path.join(__dirname, 'models')).filter(file => file.endsWith('.js'));
  for (const file of files) {
    const model = require(path.join(__dirname, 'models', file));
    if (!model?.schema) continue;
    try {
      // Mongoose 9 的 createIndexes(options) 只识别 options.toCreate，不能直接传数组
      await model.createIndexes();
      console.log(`  ✓ ${model.modelName || file} 索引就绪`);
    } catch (error) {
      if (error.code === 85 || error.code === 86 || error.codeName === 'IndexKeySpecsConflict') {
        console.log(`  · ${model.modelName || file} 索引已存在，跳过`);
      } else {
        console.error(`  ✗ ${model.modelName || file} 索引创建失败: ${error.message}`);
      }
    }
  }
}

// 定期清理过期群聊的函数
async function cleanupExpiredGroupChats() {
  try {
    const now = new Date();
    console.log(`[定时任务] 开始清理过期群聊 (${now.toLocaleString()})`);
    
    // 查找并删除所有已过期的群聊（新范式：Conversation + 级联清理消息/状态）
    const expiredGroupChats = await ConversationModel.find({
      type: 'group',
      expiresAt: { $exists: true, $lte: now }
    }).select('name');

    if (expiredGroupChats.length > 0) {
      console.log(`[定时任务] 找到 ${expiredGroupChats.length} 个已过期的群聊`);

      for (const groupChat of expiredGroupChats) {
        try {
          await chatService.deleteConversation(groupChat._id);
          console.log(`[定时任务] 已删除过期群聊: ${groupChat.name} (${groupChat._id})`);
        } catch (deleteError) {
          console.error(`[定时任务] 删除群聊 ${groupChat._id} 失败:`, deleteError);
        }
      }
    } else {
      console.log(`[定时任务] 没有需要清理的过期群聊`);
    }

  } catch (error) {
    console.error('[定时任务] 清理过期群聊失败:', error);
  }
}

// 定时任务清单：每个任务通过分布式锁去重，多实例部署时同一时刻只有一个实例真正执行。
// 锁 TTL 15 分钟（远大于任务间隔 1 小时），避免长任务跨周期重入；抢不到锁的实例直接跳过。
const SCHEDULED_TASKS = [
  { key: 'cron:group-chats', name: '过期群聊清理', run: cleanupExpiredGroupChats },
  { key: 'cron:trade-listings', name: '过期挂单清理', run: cleanupExpiredTradeListings },
  { key: 'cron:consignments', name: '寄存过期处理', run: expireConsignmentsTask },
  { key: 'cron:signatures', name: '解除签约到期处理', run: processTerminatingSignaturesTask },
  { key: 'cron:release-reminders', name: '发售提醒', run: sendProductReleaseReminders },
];

async function runScheduledTask(task) {
  try {
    const executed = await tryWithLock(task.key, task.run, 15 * 60 * 1000);
    if (executed === undefined) {
      // 未抢到锁（其它实例正在执行），跳过，避免重复通知/重复退回库存
    }
  } catch (error) {
    console.error(`[定时任务] ${task.name}执行失败:`, error);
  }
}

// 启动定时任务
function startGroupChatCleanup() {
  console.log('[定时任务] 启动定时任务调度器（每小时执行一次，多实例通过分布式锁去重）');

  // 立即执行一次
  SCHEDULED_TASKS.forEach(runScheduledTask);

  // 每小时执行一次 (3600000 毫秒 = 1 小时)
  setInterval(() => {
    SCHEDULED_TASKS.forEach(runScheduledTask);
  }, 3600000);
}

// 快捷运输定期发车：每分钟扫描一次，通过分布式锁保证多实例只生成一班
function startTransportDispatcher() {
  const tick = async () => {
    try {
      const { generateScheduledTrips } = require('./services/transportScheduler');
      const result = await tryWithLock('cron:transport-dispatch', () => generateScheduledTrips(), 5 * 60 * 1000);
      if (result && result.created > 0) {
        console.log(`[快捷运输] 自动生成 ${result.created} 个定期班次（扫描 ${result.scanned} 个发车点）`);
      }
    } catch (error) {
      console.error('[快捷运输] 定期发车调度失败:', error.message);
    }
  };
  console.log('[快捷运输] 启动定期发车调度器（每分钟执行一次）');
  void tick();
  setInterval(() => { void tick(); }, 60 * 1000);
}

// 处理 7 天倒计时结束的解除签约，使其正式生效
async function processTerminatingSignaturesTask() {
  try {
    const shopRoutes = require('./routes/shop');
    if (typeof shopRoutes.processTerminatingSignatures === 'function') {
      const result = await shopRoutes.processTerminatingSignatures();
      if (result.expired > 0) {
        console.log(`[定时任务] 解除签约倒计时到期处理：扫描 ${result.scanned} 条，已解除 ${result.expired} 条`);
      }
    }
  } catch (error) {
    console.error('[定时任务] 解除签约到期处理失败:', error);
  }
}

// 产品发售提醒：关注者在发售前3天内/当天各收到一次站内通知（remindersSent 去重）
async function sendProductReleaseReminders() {
  try {
    const { sendReleaseReminders } = require('./services/productReleaseReminder');
    const result = await sendReleaseReminders();
    if (result.sent > 0) console.log(`[定时任务] 发售提醒已发送 ${result.sent} 条（扫描 ${result.scanned} 条关注）`);
  } catch (error) {
    console.error('[定时任务] 发售提醒失败:', error);
  }
}

// 处理到期未转交完成的寄存清单（退回卡册库存并标记过期）
async function expireConsignmentsTask() {
  try {
    const consignmentRoutes = require('./routes/consignments');
    if (typeof consignmentRoutes.expireConsignments === 'function') {
      const result = await consignmentRoutes.expireConsignments();
      if (result.expired > 0) {
        console.log(`[定时任务] 寄存清单过期处理：扫描 ${result.scanned} 条，已过期 ${result.expired} 条，退回卡册 ${result.returned} 件`);
      }
    }
  } catch (error) {
    console.error('[定时任务] 寄存清单过期处理失败:', error);
  }
}

// 清理过期星网挂单并退回占用的卡牌
async function cleanupExpiredTradeListings() {
  try {
    const tradeRoutes = require('./routes/trade');
    if (typeof tradeRoutes.cleanupExpiredListings === 'function') {
      await tradeRoutes.cleanupExpiredListings();
    }
  } catch (error) {
    console.error('[定时任务] 清理过期挂单失败:', error);
  }
}
