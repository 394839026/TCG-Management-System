const mongoose = require('mongoose');

// 连接池配置：所有数值均可通过环境变量覆盖，未配置时使用默认值
// 非法（非数字/小于下限）的值回退到默认值，避免误配置导致连接失败
function envInt(name, fallback, min) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < min) {
    console.warn(`⚠️ ${name}=${raw} 非法（需为 >= ${min} 的整数），使用默认值 ${fallback}`);
    return fallback;
  }
  return value;
}

const poolConfig = {
  maxPoolSize: envInt('MONGO_MAX_POOL_SIZE', 20, 1), // 最大连接数
  minPoolSize: envInt('MONGO_MIN_POOL_SIZE', 5, 0), // 最小连接数
  socketTimeoutMS: envInt('MONGO_SOCKET_TIMEOUT_MS', 45000, 1), // Socket超时时间
  connectTimeoutMS: envInt('MONGO_CONNECT_TIMEOUT_MS', 30000, 1), // 连接超时时间
  serverSelectionTimeoutMS: envInt('MONGO_SERVER_SELECTION_TIMEOUT_MS', 30000, 1), // 服务器选择超时
  heartbeatFrequencyMS: envInt('MONGO_HEARTBEAT_FREQUENCY_MS', 10000, 1), // 心跳频率
  maxIdleTimeMS: envInt('MONGO_MAX_IDLE_TIME_MS', 30000, 0), // 连接最大空闲时间
};
// minPoolSize 不得大于 maxPoolSize
if (poolConfig.minPoolSize > poolConfig.maxPoolSize) {
  console.warn(`⚠️ MONGO_MIN_POOL_SIZE(${poolConfig.minPoolSize}) > MONGO_MAX_POOL_SIZE(${poolConfig.maxPoolSize})，已将 minPoolSize 收敛到 ${poolConfig.maxPoolSize}`);
  poolConfig.minPoolSize = poolConfig.maxPoolSize;
}

// 连接选项
const mongooseOptions = {
  ...poolConfig,
  autoIndex: process.env.NODE_ENV === 'development', // 开发环境自动创建索引
  bufferCommands: false, // 禁用命令缓冲
  retryWrites: true, // 重试写入操作
  retryReads: true, // 重试读取操作
  readConcern: { level: 'majority' }, // 读取关注级别
  writeConcern: { w: 'majority', j: true, wtimeout: 5000 }, // 写入关注级别
  readPreference: 'primary', // 读取首选策略 - 必须是primary以支持事务
};

// 连接状态监控
mongoose.connection.on('connected', () => {
  console.log('✅ MongoDB 连接成功');
});

mongoose.connection.on('error', (err) => {
  console.error('❌ MongoDB 连接错误:', err.message);
});

mongoose.connection.on('disconnected', () => {
  console.warn('⚠️ MongoDB 连接断开');
});

mongoose.connection.on('reconnected', () => {
  console.log('🔄 MongoDB 重新连接成功');
});

mongoose.connection.on('poolCreated', () => {
  console.log('🌊 MongoDB 连接池已创建');
});

mongoose.connection.on('connectionReady', () => {
  console.log('✅ MongoDB 连接已就绪');
});

// 注意：SIGINT / SIGTERM 的统一优雅关闭由 server.js 处理（先 server.close() 等待在途请求完成，
// 再关闭数据库连接并退出）。此处不再注册进程信号监听，避免双重处理提前切断在途请求。

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI, mongooseOptions);
    console.log(`✅ MongoDB 连接成功: ${conn.connection.host}:${conn.connection.port}`);
    console.log(`👥 连接池大小: ${poolConfig.minPoolSize} - ${poolConfig.maxPoolSize}`);
    return conn;
  } catch (error) {
    console.error('❌ MongoDB 连接失败:', error.message);
    if (process.env.NODE_ENV !== 'test') {
      process.exit(1);
    }
    throw error;
  }
};

module.exports = connectDB;
