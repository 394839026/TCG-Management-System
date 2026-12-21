const mongoose = require('mongoose');

// 统一消息模型：每条消息一个文档，seq 为会话内自增序号（微信/QQ 范式）
const messageSchema = new mongoose.Schema({
  conversation: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Conversation',
    required: true
  },
  seq: { type: Number, required: true },
  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  type: {
    type: String,
    enum: ['text', 'image', 'system'],
    default: 'text'
  },
  content: {
    type: String,
    required: [true, '消息内容是必填项'],
    maxlength: [1000, '消息内容不能超过1000个字符'],
    trim: true
  },
  // 图片消息异步识别出的卡牌标注（Top 候选，供前端在图片下方展示）
  recognizedCards: {
    type: [{
      itemNo: String,
      itemName: String,
      imageUrl: String,
      score: Number,
      gameType: [String]
    }],
    default: undefined
  },
  createdAt: { type: Date, default: Date.now }
});

// (conversation, seq) 唯一：既保证有序去重，又支撑游标分页
messageSchema.index({ conversation: 1, seq: -1 }, { unique: true });
// 时间索引：按时间倒序拉取（兼容旧调用方）
messageSchema.index({ conversation: 1, createdAt: -1 });

const Message = mongoose.model('Message', messageSchema);

module.exports = Message;
