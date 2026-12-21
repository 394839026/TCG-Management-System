/**
 * 聊天核心服务 —— 微信/QQ 范式
 * 1) 会话与消息分离；2) 服务端 seq 自增；3) 已读用位点而非逐条标记；4) 游标分页
 * 所有发消息写操作与历史消息量无关，避免重写整个文档。
 */
const mongoose = require('mongoose');
const { Conversation } = require('../models/Conversation');
const Message = require('../models/Message');
const ConversationState = require('../models/ConversationState');

/** 私聊稳定键：两个用户 ID 排序拼接 */
function pairKey(a, b) {
  return [a.toString(), b.toString()].sort().join(':');
}

/**
 * 创建群聊会话（订单群 / 战队群统一入口）
 * 替代旧 GroupChat.create，字段与旧模型一一对应，前端契约不变。
 * @param {object} data { name, description, creator, participants, groupType, level, isPublic, maxMembers, settings, team, expiresAt }
 * @param {string} systemContent 创建时的首条系统消息（可选）
 */
async function createGroupConversation(data, systemContent) {
  const conv = await Conversation.create({
    type: 'group',
    groupType: data.groupType || 'custom',
    name: data.name,
    description: data.description || '',
    icon: data.icon || '',
    creator: data.creator,
    participants: data.participants || [],
    level: data.level || 1,
    isPublic: data.isPublic || false,
    maxMembers: data.maxMembers || 100,
    settings: data.settings || {},
    team: data.team || undefined,
    expiresAt: data.expiresAt || undefined
  });
  if (systemContent) {
    await sendMessage(conv._id, data.creator, systemContent, 'system');
  }
  return conv;
}

/**
 * 群成员变更：新增参与者并写入一条系统消息（订单群/战队群共用）
 * @returns {boolean} 是否实际发生了变更
 */
async function addParticipantWithSystemMessage(conversationId, userId, systemContent, senderId, role = 'member') {
  const conv = await Conversation.findById(conversationId);
  if (!conv) return false;
  if (conv.participants.some(p => p.user.toString() === userId.toString())) return false;
  conv.participants.push({ user: userId, role, joinedAt: new Date() });
  await conv.save();
  await sendMessage(conversationId, senderId, systemContent, 'system');
  return true;
}

/** 从群聊移除参与者并写入系统消息 */
async function removeParticipantWithSystemMessage(conversationId, userId, systemContent, senderId) {
  const conv = await Conversation.findById(conversationId);
  if (!conv) return false;
  const before = conv.participants.length;
  conv.participants = conv.participants.filter(p => p.user.toString() !== userId.toString());
  if (conv.participants.length === before) return false;
  await conv.save();
  await sendMessage(conversationId, senderId, systemContent, 'system');
  return true;
}

/** 聚合管道不会自动 cast 字符串，这里显式转换 ObjectId */
function toObjectId(value) {
  if (value instanceof mongoose.Types.ObjectId) return value;
  try { return new mongoose.Types.ObjectId(String(value)); } catch (_) { return null; }
}

/**
 * 获取或创建与指定用户的私聊会话
 * 前端把「会话 ID」当作对方用户 ID，这里用 pairKey 做稳定映射
 */
async function getOrCreatePrivate(userId, otherId, listingId = null) {
  const key = pairKey(userId, otherId);
  let conv = await Conversation.findOne({ pairKey: key });
  if (!conv) {
    try {
      conv = await Conversation.create({
        type: 'private',
        pairKey: key,
        listing: listingId || null,
        participants: [{ user: userId }, { user: otherId }]
      });
    } catch (e) {
      // 并发创建冲突时回退到已存在会话
      if (e.code === 11000) conv = await Conversation.findOne({ pairKey: key });
      else throw e;
    }
  }
  return conv;
}

/** 由对方用户 ID 找到私聊会话 */
async function findPrivateByOther(userId, otherId) {
  return Conversation.findOne({ pairKey: pairKey(userId, otherId) });
}

/** 原子取下一个序号：findOneAndUpdate $inc 天然并发安全 */
async function nextSeq(conversationId) {
  const doc = await Conversation.findByIdAndUpdate(
    conversationId,
    { $inc: { lastSeq: 1 }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!doc) throw new Error('会话不存在');
  return doc.lastSeq;
}

/** 确保每用户每会话有状态文档（惰性创建） */
async function ensureState(conversationId, userId) {
  return ConversationState.findOneAndUpdate(
    { conversation: conversationId, user: userId },
    { $setOnInsert: { lastReadSeq: 0, unreadCount: 0, joinedAt: new Date() } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  );
}

/**
 * 发送消息：拿 seq → 写 Message → 冗余 lastMessage → 给其他参与者未读数 +1
 * @param {string} conversationId
 * @param {string} senderId
 * @param {string} content
 * @param {string} type text|image|system
 */
async function sendMessage(conversationId, senderId, content, type = 'text') {
  const conv = await Conversation.findById(conversationId);
  if (!conv) throw Object.assign(new Error('会话不存在'), { code: 'NOT_FOUND' });

  const seq = await nextSeq(conversationId);
  const message = await Message.create({
    conversation: conversationId, seq, sender: senderId, content, type
  });

  // 冗余最后一条消息摘要：仅当 seq 更大时写入，避免并发 sendMessage 用旧文档覆盖最新摘要
  // 图片消息的 content 是文件 URL，会话列表摘要展示 [图片] 而不是长路径
  const summaryContent = type === 'image' ? '[图片]' : content;
  const summary = { seq, sender: senderId, content: summaryContent, type, createdAt: message.createdAt };
  await Conversation.updateOne(
    { _id: conversationId, $or: [{ 'lastMessage.seq': { $lt: seq } }, { lastMessage: null }] },
    { $set: { lastMessage: summary } }
  );
  conv.lastMessage = summary;

  // 其他参与者的未读数 +1（只写 N 条轻量状态，不碰历史消息）
  const otherIds = conv.participants
    .map(p => p.user.toString())
    .filter(id => id !== senderId.toString());
  if (otherIds.length) {
    await ConversationState.updateMany(
      { conversation: conversationId, user: { $in: otherIds } },
      { $inc: { unreadCount: 1 }, $set: { updatedAt: new Date() } }
    );
  }

  return { message, seq, conversation: conv, recipients: otherIds };
}

/**
 * 游标分页拉取消息：seq < beforeSeq，倒序取 limit 后正序返回
 * 用 seq 而非 skip，避免深分页越翻越慢
 */
async function getMessages(conversationId, { beforeSeq, limit = 20 } = {}) {
  const cap = Math.min(Math.max(Number(limit) || 20, 1), 100);
  // 查询与排序都落在 { conversation: 1, seq: -1 } 复合索引上
  const query = { conversation: conversationId };
  const before = Number(beforeSeq);
  if (beforeSeq !== undefined && beforeSeq !== null && beforeSeq !== '' &&
      Number.isFinite(before) && before > 0) {
    query.seq = { $lt: before };
  }
  const docs = await Message.find(query).sort({ seq: -1 }).limit(cap).lean();
  return docs.reverse();
}

/** 增量同步：seq > sinceSeq（SSE 断线重连后补齐），同一复合索引 + 游标 + 上限 200 */
async function getMessagesSince(conversationId, sinceSeq = 0, limit = 100) {
  const cap = Math.min(Math.max(Number(limit) || 100, 1), 200);
  const since = Number(sinceSeq);
  return Message.find({
    conversation: conversationId,
    seq: { $gt: Number.isFinite(since) && since > 0 ? since : 0 }
  }).sort({ seq: 1 }).limit(cap).lean();
}

/** 标记已读：位点推进到会话 lastSeq，未读清零（单条原子 upsert） */
async function markRead(conversationId, userId) {
  const conv = await Conversation.findById(conversationId).select('lastSeq').lean();
  if (!conv) throw Object.assign(new Error('会话不存在'), { code: 'NOT_FOUND' });
  const state = await ConversationState.markRead(conversationId, userId, conv.lastSeq || 0);
  return { lastReadSeq: state.lastReadSeq, unreadCount: state.unreadCount };
}

/** 未读数：一次聚合同时拿到会话 lastSeq 与用户状态，避免两次往返 */
async function getUnreadCount(conversationId, userId) {
  const [row] = await Conversation.aggregate([
    { $match: { _id: toObjectId(conversationId) } },
    {
      $lookup: {
        from: 'conversationstates',
        let: { cid: '$_id' },
        pipeline: [
          { $match: { $expr: { $and: [
            { $eq: ['$conversation', '$$cid'] },
            { $eq: ['$user', toObjectId(userId)] }
          ] } } },
          { $project: { lastReadSeq: 1 } }
        ],
        as: 'state'
      }
    },
    {
      $project: {
        unreadCount: {
          $max: [
            0,
            {
              $subtract: [
                { $ifNull: ['$lastSeq', 0] },
                { $ifNull: [{ $arrayElemAt: ['$state.lastReadSeq', 0] }, 0] }
              ]
            }
          ]
        }
      }
    }
  ]);
  return row ? row.unreadCount : 0;
}

/** 用户的会话列表（带未读数），供对话列表页使用，不拉历史消息 */
async function getConversationsForUser(userId, { type } = {}) {
  const filter = { 'participants.user': userId };
  if (type) filter.type = type;
  const userOid = toObjectId(userId);
  // 会话列表与状态聚合并行发起，状态一次性 group 完成（无逐会话查询）
  const [convs, groupedStates] = await Promise.all([
    Conversation.find(filter).sort({ updatedAt: -1 }).lean(),
    userOid
      ? ConversationState.aggregate([
          { $match: { user: userOid } },
          { $group: {
              _id: '$conversation',
              lastReadSeq: { $max: '$lastReadSeq' },
              unreadCount: { $sum: '$unreadCount' }
            } }
        ])
      : Promise.resolve([])
  ]);
  const stateMap = new Map(groupedStates.map(s => [s._id.toString(), s]));
  return convs.map(c => {
    const s = stateMap.get(c._id.toString());
    const lastReadSeq = s ? (s.lastReadSeq || 0) : 0;
    // lastSeq 缺失时（老数据）回退到聚合出的冗余未读数，其余情况按位点推导保持一致
    const unreadCount = (c.lastSeq === undefined || c.lastSeq === null)
      ? (s ? Math.max(0, s.unreadCount || 0) : 0)
      : Math.max(0, c.lastSeq - lastReadSeq);
    return { ...c, unreadCount, lastReadSeq };
  });
}

/** 批量标记已读（read-all）：bulkWrite 避免 N+1 */
async function markAllRead(userId) {
  const convs = await Conversation.find({ 'participants.user': userId }).select('_id lastSeq').lean();
  if (!convs.length) return 0;
  const bulk = convs.map(c => ({
    updateOne: {
      filter: { conversation: c._id, user: userId },
      update: { $set: { lastReadSeq: c.lastSeq, unreadCount: 0, updatedAt: new Date() } },
      upsert: true
    }
  }));
  await ConversationState.bulkWrite(bulk);
  return convs.length;
}

/** 删除会话时级联清理消息与状态（订单群过期删除也走这里） */
async function deleteConversation(conversationId) {
  await Promise.all([
    Message.deleteMany({ conversation: conversationId }),
    ConversationState.deleteMany({ conversation: conversationId }),
    Conversation.findByIdAndDelete(conversationId)
  ]);
}

module.exports = {
  pairKey, getOrCreatePrivate, findPrivateByOther,
  nextSeq, ensureState, sendMessage, getMessages, getMessagesSince,
  markRead, getUnreadCount, getConversationsForUser, markAllRead, deleteConversation,
  createGroupConversation, addParticipantWithSystemMessage, removeParticipantWithSystemMessage
};
