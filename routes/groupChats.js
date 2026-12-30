const express = require('express');
const { parsePagination } = require('../utils/pagination');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { Conversation, GROUP_LEVEL_CONFIG } = require('../models/Conversation');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { filterSensitiveFields, GROUP_CHAT_ALLOWED } = require('../utils/security');
const { broadcast, broadcastMessage } = require('../utils/eventBus');
const { chatImageUpload, handleChatImageUploadError } = require('../middleware/upload');
const chatService = require('../services/chatService');
const fs = require('fs');
const cardRecognition = require('../services/cardRecognition');

// 检查是否是管理员或超级管理员的中间件
const isAdminUser = (req, res, next) => {
  if (req.user.role !== 'admin' && req.user.role !== 'superadmin') {
    return res.status(403).json({
      success: false,
      message: '只有管理员或超级管理员可以创建群聊'
    });
  }
  next();
};

// 序列化：Conversation → 前端期望的 GroupChat 结构（participants→members, groupType→type）
// 保持对外契约不变，前端无需改动
function serializeGroupChat(conv, currentUserId, unreadCount) {
  const obj = conv.toObject ? conv.toObject() : { ...conv };
  const members = (obj.participants || []).map(p => ({
    ...p,
    user: p.user && p.user._id ? p.user : { _id: p.user }
  }));
  const lastMessage = obj.lastMessage
    ? {
        ...obj.lastMessage,
        sender: obj.lastMessage.sender && obj.lastMessage.sender._id
          ? obj.lastMessage.sender
          : { _id: obj.lastMessage.sender }
      }
    : null;
  return {
    ...obj,
    // 创建者用户被删除时 populate 结果为 null，兜底避免前端读取 username 崩溃
    creator: obj.creator || { _id: null, username: '未知用户' },
    members,
    type: obj.groupType || 'custom',
    lastMessage,
    unreadCount: unreadCount !== undefined ? unreadCount : (obj.unreadCount || 0)
  };
}

// 序列化消息：Message → 前端期望的 GroupMessage（保留 readBy 兼容字段，值为已读者 ID 列表）
function serializeMessage(msg) {
  const m = msg.toObject ? msg.toObject() : { ...msg };
  return {
    ...m,
    // 新模型用位点表示已读，这里保留 readBy 空数组兼容前端类型；已读状态走 unreadCount
    readBy: m.readBy || []
  };
}

// @route   GET /api/group-chats
// @desc    获取当前用户的群聊列表
// @access  Private
router.get('/', protect, async (req, res) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, 20);
    const filter = { type: 'group', 'participants.user': req.user._id };
    const groupChats = await Conversation.find(filter)
      .populate('creator', 'username avatar')
      .populate('participants.user', 'username avatar')
      .populate('team', 'name logo')
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit);
    // 未读数用位点推导（一次汇总查询，不遍历消息）
    const ids = groupChats.map(g => g._id);
    const states = await require('../models/ConversationState').find({
      user: req.user._id, conversation: { $in: ids }
    }).lean();
    const stateMap = new Map(states.map(s => [s.conversation.toString(), s.lastReadSeq]));
    const result = groupChats.map(g => {
      const lastReadSeq = stateMap.get(g._id.toString()) || 0;
      const unread = Math.max(0, (g.lastSeq || 0) - lastReadSeq);
      return serializeGroupChat(g, req.user._id, unread);
    });

    const total = await Conversation.countDocuments(filter);
    res.json({
      success: true,
      data: result,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    console.error('获取群聊列表错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/group-chats/level-config
// @desc    获取群聊等级配置（必须定义在 /:id 之前，避免被动态路由鉴权拦截）
// @access  Public
router.get('/level-config', async (req, res) => {
  res.json({ success: true, data: GROUP_LEVEL_CONFIG });
});

// @route   GET /api/group-chats/all
// @desc    获取所有群聊（管理员）
// @access  Private, Admin only
router.get('/all', protect, isAdminUser, async (req, res) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, 20);
    const groupChats = await Conversation.find({ type: 'group' })
      .populate('creator', 'username avatar')
      .populate('team', 'name logo')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);
    const total = await Conversation.countDocuments({ type: 'group' });
    res.json({
      success: true,
      data: groupChats.map(g => serializeGroupChat(g, req.user._id)),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    console.error('获取所有群聊错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/group-chats
// @desc    创建群聊（只有管理员或超级管理员）
// @access  Private, Admin only
router.post('/', protect, isAdminUser, async (req, res) => {
  try {
    const {
      name, description, icon,
      type = 'custom', isPublic = false, maxMembers = 100, memberIds = []
    } = req.body;

    const participants = [{ user: req.user._id, role: 'owner', joinedAt: new Date() }];
    for (const memberId of memberIds) {
      if (memberId.toString() !== req.user._id.toString()) {
        participants.push({ user: memberId, role: 'member', joinedAt: new Date() });
      }
    }

    const groupChat = await Conversation.create({
      type: 'group',
      groupType: type,
      name, description, icon,
      creator: req.user._id,
      participants,
      isPublic, maxMembers,
      settings: { allowInvite: true, allowImages: true, allowAnonymous: false, allowNicknameChange: true }
    });

    await groupChat.populate('creator', 'username avatar');
    await groupChat.populate('participants.user', 'username avatar');
    res.status(201).json({
      success: true,
      message: '群聊创建成功',
      data: serializeGroupChat(groupChat, req.user._id)
    });
  } catch (error) {
    console.error('创建群聊错误:', error);
    if (error.name === 'ValidationError') {
      return res.status(400).json({
        message: Object.values(error.errors).map(err => err.message).join(', ')
      });
    }
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/group-chats/:id
// @desc    获取群聊详情
// @access  Private
router.get('/:id', protect, async (req, res, next) => {
  if (['level-config', 'read-all', 'all'].includes(req.params.id)) return next();
  try {
    const groupChat = await Conversation.findById(req.params.id)
      .populate('creator', 'username avatar')
      .populate('participants.user', 'username avatar')
      .populate('team', 'name logo');
    if (!groupChat) return res.status(404).json({ message: '群聊不存在' });
    if (!Conversation.isMember(groupChat, req.user._id) &&
        req.user.role !== 'admin' && req.user.role !== 'superadmin') {
      return res.status(403).json({ message: '无权访问此群聊' });
    }
    const unread = await chatService.getUnreadCount(groupChat._id, req.user._id);
    res.json({ success: true, data: serializeGroupChat(groupChat, req.user._id, unread) });
  } catch (error) {
    console.error('获取群聊详情错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/group-chats/read-all
// @desc    标记所有群聊消息为已读（bulkWrite，避免 N+1；必须定义在 /:id 之前）
// @access  Private
router.put('/read-all', protect, async (req, res) => {
  try {
    await chatService.markAllRead(req.user._id);
    res.json({ success: true, message: '所有群聊消息已标记为已读' });
  } catch (error) {
    console.error('标记所有群聊消息已读错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/group-chats/:id
// @desc    更新群聊信息（只有群聊管理员和创建者）
// @access  Private
router.put('/:id', protect, async (req, res, next) => {
  if (['read-all', 'level-config'].includes(req.params.id)) return next();
  try {
    const groupChat = await Conversation.findById(req.params.id);
    if (!groupChat) return res.status(404).json({ message: '群聊不存在' });
    if (!Conversation.isAdmin(groupChat, req.user._id) &&
        req.user.role !== 'admin' && req.user.role !== 'superadmin') {
      return res.status(403).json({ message: '无权修改此群聊' });
    }
    const allowedData = filterSensitiveFields(req.body, GROUP_CHAT_ALLOWED);
    // type 字段映射到 groupType，避免覆盖会话类型
    if (allowedData.type !== undefined) {
      allowedData.groupType = allowedData.type;
      delete allowedData.type;
    }
    // members 字段映射到 participants
    if (allowedData.members !== undefined) {
      allowedData.participants = allowedData.members;
      delete allowedData.members;
    }
    const isOrderGroupChat = groupChat.name && groupChat.name.startsWith('ORD');
    const isTeamGroupChat = groupChat.groupType === 'team';
    if (allowedData.name && (isOrderGroupChat || isTeamGroupChat)) delete allowedData.name;

    Object.assign(groupChat, allowedData);
    await groupChat.save();
    await groupChat.populate('creator', 'username avatar');
    await groupChat.populate('participants.user', 'username avatar');
    res.json({ success: true, message: '群聊信息已更新', data: serializeGroupChat(groupChat, req.user._id) });
  } catch (error) {
    console.error('更新群聊错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   DELETE /api/group-chats/all
// @desc    删除所有群聊（仅超级管理员）
// @access  Private, Superadmin only
router.delete('/all', protect, async (req, res) => {
  try {
    if (req.user.role !== 'superadmin') {
      return res.status(403).json({ success: false, message: '只有超级管理员可以解散所有群聊' });
    }
    const ids = (await Conversation.find({ type: 'group' }).select('_id')).map(g => g._id);
    await Promise.all(ids.map(id => chatService.deleteConversation(id)));
    broadcast({ type: 'delete', resource: 'groupChat', id: '*' });
    res.json({ success: true, message: `已删除 ${ids.length} 个群聊`, deletedCount: ids.length });
  } catch (error) {
    console.error('删除所有群聊错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   DELETE /api/group-chats/:id
// @desc    删除群聊（只有系统管理员可以解散）
// @access  Private
router.delete('/:id', protect, async (req, res) => {
  try {
    const groupChat = await Conversation.findById(req.params.id);
    if (!groupChat) return res.status(404).json({ message: '群聊不存在' });
    if (req.user.role !== 'superadmin') {
      return res.status(403).json({ message: '只有超级管理员可以解散群聊' });
    }
    await chatService.deleteConversation(req.params.id);
    broadcast({ type: 'delete', resource: 'groupChat', id: req.params.id });
    res.json({ success: true, message: '群聊已删除' });
  } catch (error) {
    console.error('删除群聊错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/group-chats/:id/members
// @desc    邀请用户加入群聊
// @access  Private
router.post('/:id/members', protect, async (req, res) => {
  try {
    const groupChat = await Conversation.findById(req.params.id);
    if (!groupChat) return res.status(404).json({ message: '群聊不存在' });
    const { userIds } = req.body;
    if (!Conversation.isAdmin(groupChat, req.user._id)) {
      return res.status(403).json({ message: '只有群主或管理员可以邀请成员' });
    }
    const existingCount = groupChat.participants.length;
    const newCount = userIds.filter(uid =>
      !groupChat.participants.some(m => m.user.toString() === uid.toString())
    ).length;
    if (existingCount + newCount > groupChat.maxMembers) {
      return res.status(400).json({ message: '群聊人数已满' });
    }
    const addedUsers = [];
    for (const userId of userIds) {
      if (!groupChat.participants.find(m => m.user.toString() === userId.toString())) {
        groupChat.participants.push({ user: userId, role: 'member', joinedAt: new Date() });
        addedUsers.push(userId);
      }
    }
    await groupChat.save();
    await groupChat.populate('participants.user', 'username avatar');
    // 批量写入邀请通知，避免逐成员 await 造成的 N+1 往返
    if (addedUsers.length) {
      try {
        await Notification.insertMany(addedUsers.map(userId => ({
          recipient: userId, type: 'group_invite', title: '群聊邀请',
          content: `${req.user.username} 邀请你加入群聊「${groupChat.name}」`,
          data: {
            groupChatId: groupChat._id, groupChatName: groupChat.name,
            inviterId: req.user._id, inviterName: req.user.username
          }
        })));
      } catch (notificationError) {
        console.error('发送群聊邀请通知错误:', notificationError);
      }
    }
    res.json({
      success: true, message: '成员已添加，邀请通知已发送',
      data: serializeGroupChat(groupChat, req.user._id), addedCount: addedUsers.length
    });
  } catch (error) {
    console.error('添加群聊成员错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/group-chats/:id/members/:userId
// @desc    更新成员角色
// @access  Private
router.put('/:id/members/:userId', protect, async (req, res) => {
  try {
    const groupChat = await Conversation.findById(req.params.id);
    if (!groupChat) return res.status(404).json({ message: '群聊不存在' });
    const { role, muted } = req.body;
    if (!Conversation.isAdmin(groupChat, req.user._id) &&
        req.user.role !== 'admin' && req.user.role !== 'superadmin') {
      return res.status(403).json({ message: '无权修改成员权限' });
    }
    const idx = groupChat.participants.findIndex(m => m.user.toString() === req.params.userId.toString());
    if (idx === -1) return res.status(404).json({ message: '成员不存在' });
    if (role !== undefined) groupChat.participants[idx].role = role;
    if (muted !== undefined) groupChat.participants[idx].muted = muted;
    await groupChat.save();
    await groupChat.populate('participants.user', 'username avatar');
    res.json({ success: true, message: '成员权限已更新', data: serializeGroupChat(groupChat, req.user._id) });
  } catch (error) {
    console.error('更新群聊成员权限错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   DELETE /api/group-chats/:id/members/:userId
// @desc    移除成员
// @access  Private
router.delete('/:id/members/:userId', protect, async (req, res) => {
  try {
    const groupChat = await Conversation.findById(req.params.id);
    if (!groupChat) return res.status(404).json({ message: '群聊不存在' });
    if (req.params.userId.toString() !== req.user._id.toString() &&
        !Conversation.isAdmin(groupChat, req.user._id) &&
        req.user.role !== 'admin' && req.user.role !== 'superadmin') {
      return res.status(403).json({ message: '无权移除该成员' });
    }
    const idx = groupChat.participants.findIndex(m => m.user.toString() === req.params.userId.toString());
    if (idx === -1) return res.status(404).json({ message: '成员不存在' });
    if (groupChat.participants[idx].role === 'owner') {
      if (groupChat.groupType === 'team') {
        return res.status(400).json({ success: false, message: '战队群聊群主不可移除，请转让战队队长' });
      }
      const otherAdmin = groupChat.participants.find(m =>
        m.role === 'admin' && m.user.toString() !== req.params.userId.toString());
      if (otherAdmin) {
        const adminIdx = groupChat.participants.findIndex(m => m._id === otherAdmin._id);
        groupChat.participants[adminIdx].role = 'owner';
        groupChat.creator = otherAdmin.user;
      } else {
        await chatService.deleteConversation(req.params.id);
        return res.json({ success: true, message: '群聊已解散' });
      }
    }
    groupChat.participants.splice(idx, 1);
    await groupChat.save();
    await groupChat.populate('participants.user', 'username avatar');
    res.json({ success: true, message: '成员已移除', data: serializeGroupChat(groupChat, req.user._id) });
  } catch (error) {
    console.error('移除群聊成员错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/group-chats/:id/messages
// @desc    发送群聊消息（走 chatService + SSE 广播）
// @access  Private
router.post('/:id/messages', protect, async (req, res) => {
  try {
    const { content, type = 'text' } = req.body;
    const groupChat = await Conversation.findById(req.params.id);
    if (!groupChat) return res.status(404).json({ message: '群聊不存在' });
    if (!Conversation.isMember(groupChat, req.user._id)) {
      return res.status(403).json({ message: '您不是此群聊成员' });
    }
    if (Conversation.isMuted(groupChat, req.user._id)) {
      return res.status(403).json({ message: '您已被禁言' });
    }
    const { message, seq, recipients } = await chatService.sendMessage(req.params.id, req.user._id, content, type);

    // SSE 广播给在线成员（前端按 conversationId 精准失效）
    broadcastMessage(req.params.id, {
      seq, sender: req.user._id.toString(), recipients, resource: 'groupMessage'
    });

    await message.populate('sender', 'username avatar');
    res.status(201).json({ success: true, data: serializeMessage(message) });
  } catch (error) {
    console.error('发送群聊消息错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 图片上传前置校验：在 multer 写盘前确认成员身份与禁言状态
const requireGroupMemberForImage = async (req, res, next) => {
  try {
    const groupChat = await Conversation.findById(req.params.id);
    if (!groupChat) return res.status(404).json({ message: '群聊不存在' });
    if (!Conversation.isMember(groupChat, req.user._id)) {
      return res.status(403).json({ message: '您不是此群聊成员' });
    }
    if (Conversation.isMuted(groupChat, req.user._id)) {
      return res.status(403).json({ message: '您已被禁言' });
    }
    req.groupChat = groupChat;
    next();
  } catch (error) {
    console.error('群聊图片上传权限校验错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
};

// @route   POST /api/group-chats/:id/images
// @desc    发送群聊图片（multipart/form-data，字段名 image）
// @access  Private
router.post('/:id/images', protect, requireGroupMemberForImage, chatImageUpload.single('image'), handleChatImageUploadError, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: '请选择图片' });
    const imageUrl = `/uploads/chat/${req.file.filename}`;
    const { message, seq, recipients } = await chatService.sendMessage(
      req.params.id, req.user._id, imageUrl, 'image'
    );

    broadcastMessage(req.params.id, {
      seq, sender: req.user._id.toString(), recipients, resource: 'groupMessage'
    });

    await message.populate('sender', 'username avatar');
    res.status(201).json({ success: true, data: serializeMessage(message) });

    // 异步识别图片中的卡牌，识别成功后写回消息并广播更新（不阻塞发送响应）
    const messageId = message._id;
    const filePath = req.file.path;
    const conversationId = req.params.id;
    const imageRecipients = (req.groupChat?.participants || [])
      .map((p) => String(p.user?._id || p.user))
      .filter(Boolean);
    setImmediate(async () => {
      try {
        const imgBuffer = fs.readFileSync(filePath);
        const result = await cardRecognition.identify(imgBuffer, { topN: 4 });
        const cards = (result.candidates || [])
          .filter((c) => c.score >= 0.55)
          .slice(0, 4)
          .map((c) => ({
            itemNo: c.itemNo, itemName: c.itemName, imageUrl: c.imageUrl,
            score: c.score, gameType: c.gameType
          }));
        if (!cards.length) return;
        await require('../models/Message').findByIdAndUpdate(messageId, { $set: { recognizedCards: cards } });
        // 识别更新广播不带 seq（否则会被前端 (conversationId,seq) 去重而跳过刷新），
        // 用 resource=groupMessage 触发群消息缓存失效；recipients 限定群成员。
        broadcastMessage(conversationId, {
          sender: req.user._id.toString(), recipients: imageRecipients, resource: 'groupMessage'
        });
      } catch (err) {
        // 识别失败不影响图片消息本身
        console.warn('群聊图片识别失败:', err.message);
      }
    });
  } catch (error) {
    console.error('发送群聊图片错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/group-chats/:id/messages
// @desc    获取群聊消息（seq 游标分页）
// @access  Private
router.get('/:id/messages', protect, async (req, res) => {
  try {
    const { beforeSeq } = req.query;
    const { limit } = parsePagination(req.query, 20, 100);
    const groupChat = await Conversation.findById(req.params.id);
    if (!groupChat) return res.status(404).json({ message: '群聊不存在' });
    if (!Conversation.isMember(groupChat, req.user._id) &&
        req.user.role !== 'admin' && req.user.role !== 'superadmin') {
      return res.status(403).json({ message: '无权访问此群聊' });
    }
    const messages = await chatService.getMessages(req.params.id, { beforeSeq, limit });
    // 位点推进（读取即已读）
    await chatService.markRead(req.params.id, req.user._id);

    const senderIds = [...new Set(messages.map(m => m.sender.toString()))];
    const senders = await User.find({ _id: { $in: senderIds } }).select('username avatar');
    const senderMap = new Map(senders.map(s => [s._id.toString(), s]));
    const data = messages.map(msg => {
      const sender = senderMap.get(msg.sender.toString()) || { username: '未知用户', avatar: '' };
      return {
        _id: msg._id, seq: msg.seq,
        sender: { _id: msg.sender, username: sender.username, avatar: sender.avatar },
        content: msg.content, type: msg.type || 'text',
        readBy: [], createdAt: msg.createdAt
      };
    });
    const hasMore = messages.length === limit;
    res.json({
      success: true, data,
      pagination: { hasMore, nextBeforeSeq: messages.length ? messages[0].seq : null }
    });
  } catch (error) {
    console.error('获取群聊消息错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/group-chats/:id/read
// @desc    标记单个群聊的全部消息为已读
// @access  Private (群成员)
router.put('/:id/read', protect, async (req, res) => {
  try {
    const group = await Conversation.findById(req.params.id);
    if (!group) return res.status(404).json({ message: '群聊不存在' });
    if (!Conversation.isMember(group, req.user._id)) {
      return res.status(403).json({ message: '无权访问此群聊' });
    }
    await chatService.markRead(req.params.id, req.user._id);
    res.json({ success: true, message: '已标记为已读' });
  } catch (error) {
    console.error('标记群聊已读失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

module.exports = router;
module.exports.serializeGroupChat = serializeGroupChat;
