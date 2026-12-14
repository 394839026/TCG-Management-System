const mongoose = require('mongoose');

// 每用户每会话的已读位点（微信做法）
// 未读数 = Conversation.lastSeq - lastReadSeq，不再逐条改 readBy[]，写操作与历史消息量无关
const conversationStateSchema = new mongoose.Schema({
  conversation: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Conversation',
    required: true
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  lastReadSeq: { type: Number, default: 0 },
  // 冗余供未读总数快速汇总；与 lastSeq - lastReadSeq 保持一致，由 service 维护
  unreadCount: { type: Number, default: 0 },
  muted: { type: Boolean, default: false },
  joinedAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// 每用户每会话唯一
conversationStateSchema.index({ conversation: 1, user: 1 }, { unique: true });
// 未读总数汇总索引
conversationStateSchema.index({ user: 1, unreadCount: -1 });

// 静态方法：把位点推进到会话当前 lastSeq
conversationStateSchema.statics.markRead = function (conversationId, userId, lastSeq) {
  return this.findOneAndUpdate(
    { conversation: conversationId, user: userId },
    { $set: { lastReadSeq: lastSeq, unreadCount: 0, updatedAt: new Date() } },
    { upsert: true, returnDocument: 'after' }
  );
};

const ConversationState = mongoose.model('ConversationState', conversationStateSchema);

module.exports = ConversationState;
