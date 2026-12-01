const express = require('express');
const dotenv = require('dotenv');
const cors = require('cors');
const compression = require('compression');
const path = require('path');
const connectDB = require('./config/db');
const { requireFeature } = require('./config/features');

// 加载环境变量
dotenv.config();

// 预加载所有模型（防止 Schema hasn't been registered 错误）
require('./models/Inventory');
require('./models/ShopInventoryItem');
require('./models/Shop');
require('./models/Order');
require('./models/ShopConversation');
require('./models/GroupChat');
require('./models/UserStatsHistory');
require('./models/Announcement');
require('./models/Task');
require('./models/UserTask');
require('./models/PlatformStoreItem');
require('./models/PlatformStoreRedemption');
require('./models/GachaProbability');
require('./models/GachaSimulationRecord');
require('./models/UserCollectionProgress');
require('./models/InventoryViewRequest');
require('./models/Music');
const { GroupChat: GroupChatModel } = require('./models/GroupChat');

const app = express();

// 中间件
app.use(cors());
// 对 JSON 等文本响应启用 gzip，显著降低卡牌库等大数据接口的传输体积
app.use(compression());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 静态文件服务 - 放在路由前面，确保文件可以正常访问
app.use(express.static(path.join(__dirname, 'public')));

// 请求日志中间件
app.use((req, res, next) => {
  console.log(`[REQUEST] ${req.method} ${req.path}`);
  
  // 发送后也记录
  const originalSend = res.send;
  res.send = function(data) {
    console.log(`[RESPONSE] ${req.method} ${req.path} - Status: ${res.statusCode}`);
    return originalSend.call(this, data);
  };
  
  next();
});

// 路由
app.use('/api/auth', require('./routes/auth'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/inventory', require('./routes/inventory'));
app.use('/api/user-inventory', require('./routes/userInventory'));
app.use('/api/teams', require('./routes/team'));
app.use('/api/team-inventory', require('./routes/teamInventory'));
app.use('/api/team-decks', require('./routes/teamDeck'));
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
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/bounties', require('./routes/bounties'));
app.use('/api/platform-store', require('./routes/platformStore'));
// 抽卡模拟器与概率管理：可通过 FEATURE_GACHA_ENABLED=false 暂时禁用
const gachaGuard = requireFeature('gacha');
app.use('/api/gacha', gachaGuard, require('./routes/gacha'));
app.use('/api/gacha-probability', gachaGuard, require('./routes/gachaProbability'));
app.use('/api/gacha-user', gachaGuard, require('./routes/gachaUser'));
app.use('/api/inventory-view-requests', require('./routes/inventoryViewRequests'));
app.use('/api/music', require('./routes/music'));
app.use('/api/backpack', require('./routes/backpack').router);
app.use('/api/image-proxy', require('./routes/imageProxy'));

// 首页路由
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// 错误处理中间件
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ message: '服务器内部错误' });
});

const PORT = process.env.PORT || 8000;

app.listen(PORT, '0.0.0.0', async () => {
  console.log(`✅ 服务器成功运行在端口 ${PORT}`);

  // 必须先完成数据库连接，再启动任何数据库操作（bufferCommands=false 下不能缓冲）
  try {
    await connectDB();
  } catch (error) {
    console.error('❌ 数据库连接失败，定时任务与索引创建已跳过:', error.message);
    return;
  }

  // 启动定时任务：每小时清理一次过期群聊
  startGroupChatCleanup();
  
  // 确保数据库索引存在（只在启动时执行一次）
  if (process.env.NODE_ENV === 'development') {
    console.log('🔧 正在确保数据库索引...');
    try {
      await ensureIndexes();
      console.log('✅ 数据库索引检查完成');
    } catch (error) {
      console.error('❌ 索引创建失败:', error);
    }
  }
});

// 确保所有关键索引存在（逐项容错，单个失败不影响其余）
async function ensureIndexes() {
  const specs = [
    ['PlatformStoreItem', [{ isActive: 1, validFrom: 1, validUntil: 1 }, { sortOrder: 1, createdAt: -1 }]],
    ['PlatformStoreRedemption', [{ userId: 1, storeItem: 1 }, { createdAt: -1 }]],
    ['GachaSimulationRecord', [{ userId: 1, createdAt: -1 }, { configId: 1 }]],
    ['GachaProbability', [{ isActive: 1 }]],
    // userId 已有 schema 级 unique 索引，此处只补复合索引，避免重名冲突
    ['UserCollectionProgress', [{ userId: 1, 'gachaStats.totalDraws': -1 }]],
    ['User', [{ role: 1 }, { lastGiftDate: 1 }]]
  ];

  for (const [modelName, indexes] of specs) {
    try {
      await require(`./models/${modelName}`).createIndexes(indexes);
      console.log(`  ✓ ${modelName} 索引就绪`);
    } catch (error) {
      // 索引已存在且定义一致时 MongoDB 会报 IndexKeySpecsConflict，属可忽略情况
      if (error.code === 86 || error.codeName === 'IndexKeySpecsConflict') {
        console.log(`  · ${modelName} 索引已存在，跳过`);
      } else {
        console.error(`  ✗ ${modelName} 索引创建失败: ${error.message}`);
      }
    }
  }
}

// 定期清理过期群聊的函数
async function cleanupExpiredGroupChats() {
  try {
    const now = new Date();
    console.log(`[定时任务] 开始清理过期群聊 (${now.toLocaleString()})`);
    
    // 查找并删除所有已过期的群聊
    const expiredGroupChats = await GroupChatModel.find({
      expiresAt: { $exists: true, $lte: now }
    });

    if (expiredGroupChats.length > 0) {
      console.log(`[定时任务] 找到 ${expiredGroupChats.length} 个已过期的群聊`);

      for (const groupChat of expiredGroupChats) {
        try {
          await GroupChatModel.findByIdAndDelete(groupChat._id);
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

// 启动定时任务
function startGroupChatCleanup() {
  console.log('[定时任务] 启动过期群聊清理任务 (每小时执行一次)');
  
  // 立即执行一次
  cleanupExpiredGroupChats();
  
  // 设置定时器，每小时执行一次 (3600000 毫秒 = 1 小时)
  setInterval(cleanupExpiredGroupChats, 3600000);
}
