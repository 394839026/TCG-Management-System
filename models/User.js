const { USER_ROLES } = require('../utils/constants');
// 用户数据模型 - 定义TCG卡牌管理系统的用户结构
// 包含认证信息、个人资料、等级系统、权限控制等

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

// 用户Schema定义
const userSchema = new mongoose.Schema({
  // 用户唯一标识 - 格式: TCG+年份后两位+4位序号
  // 占位默认值（ObjectId 保证唯一，使 validate 阶段通过）；pre-save 会替换为计数器序号。
  // 不使用 4 位随机数，从根本上消除碰撞。
  uid: {
    type: String,
    unique: true,
    required: true,
    immutable: true,
    default: () => `TCG${new Date().getFullYear().toString().slice(-2)}${new mongoose.Types.ObjectId().toString().slice(-12)}`,
  },
  // 用户名
  username: {
    type: String,
    required: [true, '用户名是必填项'],
    unique: true,
    trim: true,
    minlength: [3, '用户名至少需要3个字符'],
    maxlength: [20, '用户名不能超过20个字符']
  },
  // 邮箱
  email: {
    type: String,
    required: [true, '邮箱是必填项'],
    unique: true,
    lowercase: true,
    trim: true,
    match: [/^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/, '请输入有效的邮箱地址']
  },
  // 密码 - 会被bcrypt加密
  password: {
    type: String,
    required: [true, '密码是必填项'],
    minlength: [6, '密码至少需要6个字符']
  },
  // 令牌版本：改密/禁用后递增，使此前签发的 JWT 立即失效
  tokenVersion: {
    type: Number,
    default: 0
  },
  // 注册来源：邀请码与兑换获得该邀请码的用户
  inviteCode: {
    type: String,
    trim: true,
    default: ''
  },
  invitedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  // 用户角色 - 普通用户、管理员、超级管理员
  role: {
    type: String,
    enum: USER_ROLES,
    default: 'user'
  },
  // 用户头像
  avatar: {
    type: String,
    default: ''
  },
  // 个人简介
  bio: {
    type: String,
    maxlength: [500, '个人简介不能超过500个字符'],
    default: ''
  },
  // 官方小程序 / APP 账号绑定（不同游戏 IP 的 ID 与昵称不同，按 IP 分别绑定）
  officialAccounts: {
    type: [{
      game: {
        type: String,
        trim: true,
        default: '',
        maxlength: [40, '游戏 IP 不能超过40个字符']
      },
      officialId: {
        type: String,
        trim: true,
        default: '',
        maxlength: [64, '官方 ID 不能超过64个字符']
      },
      officialNickname: {
        type: String,
        trim: true,
        default: '',
        maxlength: [40, '官方昵称不能超过40个字符']
      },
    }],
    default: [],
    validate: {
      validator: arr => !arr || arr.length <= 20,
      message: '最多绑定20个游戏 IP 账号'
    }
  },
  // 旧版单组官方账号字段（保留兼容，新绑定统一写入 officialAccounts）
  officialId: {
    type: String,
    trim: true,
    default: '',
    maxlength: [64, '官方 ID 不能超过64个字符']
  },
  officialNickname: {
    type: String,
    trim: true,
    default: '',
    maxlength: [40, '官方昵称不能超过40个字符']
  },
  // 用户设置
  settings: {
    theme: {
      type: String,
      enum: ['default', 'dark', 'light', 'ocean', 'forest', 'sunset', 'guild'],
      default: 'default'
    },
    primaryColor: {
      type: String,
      default: '#667eea'
    },
    cardView: {
      type: String,
      enum: ['card', 'list'],
      default: 'card'
    }
  },
  // 用户类型 - 个人用户、战队、店铺
  userType: {
    type: String,
    enum: ['personal', 'team', 'shop'],
    default: 'personal'
  },
  // 关联的战队列表
  teams: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Team'
  }],
  // 关联的店铺列表
  shops: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Shop'
  }],
  // 好友列表
  friends: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  // 愿望单
  wishlist: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'InventoryItem'
  }],
  // 页面访问权限控制
  permissions: {
    teams: { type: Boolean, default: true },
    shops: { type: Boolean, default: true },
    decks: { type: Boolean, default: true },
    inventory: { type: Boolean, default: true },
    marketplace: { type: Boolean, default: true },
    analytics: { type: Boolean, default: true },
    messages: { type: Boolean, default: true },
    friends: { type: Boolean, default: true },
    favorites: { type: Boolean, default: true },
  },
  // 登录历史记录
  lastLogin: Date,
  loginHistory: [{
    ip: String,
    userAgent: String,
    loginAt: { type: Date, default: Date.now }
  }],
  // 等级系统 - 最高100级
  level: {
    type: Number,
    default: 1,
    min: 1,
    max: 100
  },
  // 经验值
  exp: {
    type: Number,
    default: 0,
    min: 0
  },
  // 积分
  points: {
    type: Number,
    default: 0,
    min: 0
  },
  // 星币
  coins: {
    type: Number,
    default: 0,
    min: 0
  },
  // 交易信誉（线下实体卡交易的信用账本，写评价后由 recalcReputation 重算）
  reputation: {
    average: { type: Number, default: 0, min: 0, max: 5 },  // 平均星级，展示用
    count: { type: Number, default: 0, min: 0 },            // 收到的评价数
    dealCount: { type: Number, default: 0, min: 0 },        // 完成的交易数
    positiveRate: { type: Number, default: 0, min: 0, max: 100 } // 好评率%（rating>=4）
  },
  // 每日经验领取记录
  lastDailyExpGrant: String,
  // 赛事激励查看时间（用于红点提示）
  lastTournamentRewardViewAt: {
    type: Date,
    default: null
  },
  // 签到系统
  lastCheckInDate: String,
  totalCheckIns: {
    type: Number,
    default: 0,
    min: 0
  },
  // 每日礼物领取记录
  lastGiftDate: Date,
  // 服务端判定出现的每日礼物，领取时必须校验该标记，防止直接调用领取接口
  giftOfferDate: Date,
  // 任务/悬赏发放的非卡牌类奖励（徽章、称号等）
  customRewards: [{
    type: { type: String, enum: ['badge', 'title', 'other'], default: 'other' },
    name: String,
    description: String,
    quantity: { type: Number, default: 1, min: 1 },
    awardedAt: { type: Date, default: Date.now },
    source: { type: String, default: 'bounty' }
  }],
  createdAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true // 自动添加createdAt和updatedAt字段
});

// 保存前自动生成 UID：使用独立计数集合 + findOneAndUpdate($inc) 原子取号。
// 相比旧的「查最后一条 +1」与随机 default 两套逻辑，此方案并发安全、无碰撞、无死代码。
userSchema.pre('save', async function() {
  // 仅当 uid 是「占位值」（非标准 TCG+年+纯4位数字）时才分配计数器序号；
  // 用户/管理员显式指定的 uid 保持不变。
  const isPlaceholder = !/^TCG\d{2}\d{4}$/.test(this.uid || '');
  if (isPlaceholder) {
    const currentYear = new Date().getFullYear().toString().slice(-2);
    const counter = await mongoose.connection.db.collection('counters').findOneAndUpdate(
      { _id: `uid:${currentYear}` },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' }
    );
    const sequence = counter?.seq || 1;
    this.uid = `TCG${currentYear}${String(sequence).padStart(4, '0')}`;
  }
});

// 保存前设置settings的默认值
userSchema.pre('save', function() {
  if (!this.settings) {
    this.settings = {
      theme: 'default',
      primaryColor: '#667eea',
      cardView: 'card'
    };
  }
});

// 保存前自动加密密码
userSchema.pre('save', async function() {
  if (!this.isModified('password')) {
    return;
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

// 密码验证方法
userSchema.methods.matchPassword = async function(enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

// 计算当前等级升级所需经验值
userSchema.methods.getExpForNextLevel = function() {
  // 每级固定需要100经验值，上限100级
  if (this.level >= 100) return Infinity;
  return 100;
};

// 获取当前等级经验值进度百分比
userSchema.methods.getExpProgress = function() {
  const expNeeded = this.getExpForNextLevel();
  if (expNeeded === Infinity) return 100;
  return Math.min(100, Math.floor((this.exp / expNeeded) * 100));
};

// 添加经验值并自动升级
userSchema.methods.addExp = async function(amount) {
  if (amount <= 0 || this.level >= 100) return { levelUp: false, newLevel: this.level };

  this.exp += amount;
  let levelUp = false;
  let newLevel = this.level;

  // 检查是否升级，上限100级
  while (this.exp >= this.getExpForNextLevel() && this.level < 100) {
    this.exp -= this.getExpForNextLevel();
    this.level += 1;
    levelUp = true;
    newLevel = this.level;
  }

  await this.save();
  return { levelUp, newLevel, exp: this.exp };
};

// 添加积分
userSchema.methods.addPoints = async function(amount) {
  if (amount <= 0) return false;
  this.points += amount;
  await this.save();
  return true;
};

// 添加星币
userSchema.methods.addCoins = async function(amount) {
  if (amount <= 0) return false;
  this.coins += amount;
  await this.save();
  return true;
};

// 扣除积分
userSchema.methods.removePoints = async function(amount) {
  if (amount <= 0 || this.points < amount) return false;
  this.points -= amount;
  await this.save();
  return true;
};

// 静态方法：计算指定等级所需经验
userSchema.statics.getExpForLevel = function(level) {
  if (level >= 100) return Infinity;
  return 100;
};

// 检查是否可以签到
userSchema.methods.canCheckIn = function() {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const todayStr = today.toDateString();
  
  if (!this.lastCheckInDate) return true;
  
  const lastCheckIn = new Date(this.lastCheckInDate);
  lastCheckIn.setHours(12, 0, 0, 0);
  
  return lastCheckIn.toDateString() !== todayStr;
};

// 执行签到
userSchema.methods.checkIn = async function() {
  console.log('📅 checkIn方法被调用，当前状态:', {
    canCheckIn: this.canCheckIn(),
    lastCheckInDate: this.lastCheckInDate,
    totalCheckIns: this.totalCheckIns
  });
  
  if (!this.canCheckIn()) {
    return { success: false, message: '今天已经签到过了' };
  }
  
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  this.lastCheckInDate = today.toDateString();
  this.totalCheckIns = (this.totalCheckIns || 0) + 1;
  
  console.log('📝 准备添加经验值，修改后:', {
    lastCheckInDate: this.lastCheckInDate,
    totalCheckIns: this.totalCheckIns
  });
  
  const result = await this.addExp(1);
  
  console.log('✅ 经验值添加完成，结果:', result);
  
  return {
    success: true,
    message: '签到成功！获得1经验值',
    expGained: 1,
    totalCheckIns: this.totalCheckIns,
    ...result
  };
};

// 导出用户模型
module.exports = mongoose.model('User', userSchema);
