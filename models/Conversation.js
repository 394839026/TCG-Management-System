const mongoose = require('mongoose');

// 群聊等级配置（从 GroupChat 迁移，业务语义不变）
const GROUP_LEVEL_CONFIG = {
  1: { name: '初级群', maxMembers: 50, icon: '🌱', description: '适合小型团队和朋友群' },
  2: { name: '中级群', maxMembers: 200, icon: '🌿', description: '适合中型团队和社区' },
  3: { name: '高级群', maxMembers: 500, icon: '🌳', description: '适合大型社区和组织' },
  4: { name: '超级群', maxMembers: 2000, icon: '🏰', description: '适合大型社群和官方组织' },
  5: { name: '顶级群', maxMembers: 10000, icon: '👑', description: '适合超大社群和平台级应用' }
};

const getLevelConfig = level => GROUP_LEVEL_CONFIG[level] || GROUP_LEVEL_CONFIG[1];

// 会话参与者子文档：私聊为 2 人，群聊为全体成员（含角色/禁言）
const participantSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  role: { type: String, enum: ['owner', 'admin', 'member'], default: 'member' },
  joinedAt: { type: Date, default: Date.now },
  muted: { type: Boolean, default: false }
}, { _id: true });

// 最后一条消息摘要（冗余，供会话列表展示，避免拉取全部消息）
const lastMessageSchema = new mongoose.Schema({
  seq: { type: Number, required: true },
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  content: { type: String, maxlength: [1000, '消息内容不能超过1000个字符'], trim: true },
  type: { type: String, enum: ['text', 'image', 'system'], default: 'text' },
  createdAt: { type: Date, default: Date.now }
}, { _id: false });

const conversationSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ['private', 'group', 'shop'],
    required: true,
    default: 'group'
  },
  participants: [participantSchema],

  // —— 群聊专属字段（system / team / custom 三类群聊） ——
  name: { type: String, trim: true, minlength: [2, '群聊名称至少需要2个字符'], maxlength: [50, '群聊名称不能超过50个字符'] },
  description: { type: String, maxlength: [500, '群聊描述不能超过500个字符'], default: '' },
  icon: { type: String, default: '' },
  creator: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  groupType: { type: String, enum: ['system', 'team', 'custom'], default: 'custom' },
  level: { type: Number, enum: [1, 2, 3, 4, 5], default: 1 },
  settings: {
    allowInvite: { type: Boolean, default: true },
    allowImages: { type: Boolean, default: true },
    allowAnonymous: { type: Boolean, default: false },
    allowNicknameChange: { type: Boolean, default: true }
  },
  isPublic: { type: Boolean, default: false },
  maxMembers: { type: Number, default: 100, min: 2, max: 10000 },
  // 订单群聊自动删除（ORD 开头，与现有 cleanup 脚本一致）
  expiresAt: { type: Date },
  // 战队群聊绑定
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team' },

  // —— 店铺会话专属字段 ——
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop' },

  // —— 私信专属字段（交易上下文） ——
  listing: { type: mongoose.Schema.Types.ObjectId, ref: 'TradeListing', default: null },
  // 私聊稳定键：两个用户 ID 排序拼接，保证任意两人只有一条会话
  // 不设 default —— sparse 唯一索引只跳过「字段不存在」的文档；显式 null 会触发重复键错误
  pairKey: { type: String },

  // —— 通用消息机制 ——
  lastSeq: { type: Number, default: 0 },
  lastMessage: { type: lastMessageSchema, default: null }
}, { timestamps: true });

// 索引
conversationSchema.index({ type: 1, updatedAt: -1 });
conversationSchema.index({ 'participants.user': 1, updatedAt: -1 });
conversationSchema.index({ 'participants.user': 1, type: 1 });
conversationSchema.index({ creator: 1 });
conversationSchema.index({ groupType: 1, isPublic: 1 });
conversationSchema.index({ expiresAt: 1 });
conversationSchema.index({ team: 1 });
conversationSchema.index({ shop: 1 });
// 店铺会话：一个顾客在一个店铺只有一条会话
conversationSchema.index({ shop: 1, 'participants.user': 1 });
// 私聊稳定键唯一索引
conversationSchema.index({ pairKey: 1 }, { unique: true, sparse: true });

// 参与者用户 ID 归一化：populate('participants.user') 后 m.user 是文档对象，需取 _id 再比较
function participantUserId(member) {
  const u = member.user;
  if (u == null) return '';
  if (u._id) return u._id.toString(); // populated 文档（含 Mongoose Document）
  if (typeof u.toString === 'function') return u.toString(); // ObjectId / string
  return String(u);
}

// 静态方法：与 GroupChat 保持一致的业务判断
conversationSchema.statics.isAdmin = function (conv, userId) {
  const member = conv.participants.find(m => participantUserId(m) === userId.toString());
  return member && (member.role === 'owner' || member.role === 'admin');
};
conversationSchema.statics.isMember = function (conv, userId) {
  return conv.participants.some(m => participantUserId(m) === userId.toString());
};
conversationSchema.statics.isMuted = function (conv, userId) {
  const member = conv.participants.find(m => participantUserId(m) === userId.toString());
  return member && member.muted;
};

const Conversation = mongoose.model('Conversation', conversationSchema);

module.exports = { Conversation, GROUP_LEVEL_CONFIG, getLevelConfig };
