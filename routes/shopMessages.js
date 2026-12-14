const express = require('express');
const router = express.Router();
const { parsePagination } = require('../utils/pagination');
const { protect } = require('../middleware/auth');
const { Conversation, getLevelConfig } = require('../models/Conversation');
const chatService = require('../services/chatService');
const { broadcastMessage } = require('../utils/eventBus');
const Shop = require('../models/Shop');

// 序列化店铺会话（保持对外结构不变）
function serializeShopConversation(conv, userId, unreadCount) {
  const obj = conv.toObject ? conv.toObject() : { ...conv };
  const lm = obj.lastMessage
    ? {
        ...obj.lastMessage,
        sender: obj.lastMessage.sender && obj.lastMessage.sender._id
          ? obj.lastMessage.sender
          : { _id: obj.lastMessage.sender }
      }
    : null;
  return {
    _id: conv._id,
    shop: obj.shop,
    customer: obj.customer,
    lastMessage: lm,
    unreadCount: unreadCount || 0,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
    isShopConversation: true
  };
}

// @route   GET /api/shop-messages/conversations
// @desc    获取用户的店铺对话列表
// @access  Private
router.get('/conversations', protect, async (req, res) => {
  try {
    const conversations = await Conversation.find({ type: 'shop', 'participants.user': req.user._id })
      .populate('shop', 'name logo')
      .populate('participants.user', 'username avatar')
      .sort({ updatedAt: -1 });

    const ids = conversations.map(c => c._id);
    const states = await require('../models/ConversationState').find({
      user: req.user._id, conversation: { $in: ids }
    }).lean();
    const stateMap = new Map(states.map(s => [s.conversation.toString(), s.lastReadSeq]));

    const result = conversations.map(conv => {
      const customerId = conv.participants.find(p => p.user && p.user._id)?.user;
      const lastReadSeq = stateMap.get(conv._id.toString()) || 0;
      const unread = Math.max(0, (conv.lastSeq || 0) - lastReadSeq);
      const out = serializeShopConversation(conv, req.user._id, unread);
      out.customer = customerId || conv.customer;
      return out;
    });

    res.json({ success: true, data: result });
  } catch (error) {
    console.error('获取店铺对话列表错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/shop-messages/conversations/:conversationId
// @desc    获取店铺对话消息
// @access  Private
router.get('/conversations/:conversationId', protect, async (req, res) => {
  try {
    const conversation = await Conversation.findById(req.params.conversationId)
      .populate('shop', 'name logo employees')
      .populate('participants.user', 'username avatar');
    if (!conversation) return res.status(404).json({ message: '对话不存在' });

    const isCustomer = conversation.participants.some(p =>
      p.user._id.toString() === req.user._id.toString());
    // 复用 populate 出来的 shop，避免同一请求再次 findById（权限语义不变）
    const shop = conversation.shop && conversation.shop.employees
      ? conversation.shop
      : await Shop.findById(conversation.shop?._id || conversation.shop).select('employees').lean();
    const isShopEmployee = shop && shop.employees.some(
      e => e.user.toString() === req.user._id.toString());
    if (!isCustomer && !isShopEmployee && req.user.role !== 'superadmin') {
      return res.status(403).json({ message: '无权访问此对话' });
    }

    const { beforeSeq } = req.query;
    const { limit } = parsePagination(req.query, 50, 100);
    const messages = await chatService.getMessages(req.params.conversationId, {
      beforeSeq, limit
    });
    await chatService.markRead(req.params.conversationId, req.user._id);

    const customerId = conversation.participants.find(p => p.user && p.user._id)?.user;

    res.json({
      success: true,
      data: {
        conversation: {
          _id: conversation._id,
          shop: conversation.shop,
          customer: customerId || conversation.customer,
          createdAt: conversation.createdAt
        },
        messages: messages.map(m => ({
          _id: m._id, seq: m.seq,
          conversation: m.conversation,
          sender: m.sender,
          content: m.content,
          isRead: [{ _id: req.user._id }],
          createdAt: m.createdAt
        })),
        pagination: {
          hasMore: messages.length === limit,
          nextBeforeSeq: messages.length ? messages[0].seq : null
        }
      }
    });
  } catch (error) {
    console.error('获取店铺对话消息错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/shop-messages/conversations/:conversationId
// @desc    发送店铺对话消息
// @access  Private
router.post('/conversations/:conversationId', protect, async (req, res) => {
  try {
    const { content } = req.body;
    if (!content || !String(content).trim()) {
      return res.status(400).json({ message: '消息内容不能为空' });
    }
    const conversation = await Conversation.findById(req.params.conversationId)
      .populate('shop', 'name logo employees');
    if (!conversation) return res.status(404).json({ message: '对话不存在' });

    const isCustomer = conversation.participants.some(p =>
      p.user.toString() === req.user._id.toString());
    // 与 GET 一致：复用 populate 结果，减少一次 Shop 查询
    const shop = conversation.shop && conversation.shop.employees
      ? conversation.shop
      : await Shop.findById(conversation.shop?._id || conversation.shop).select('employees').lean();
    const isShopEmployee = shop && shop.employees.some(
      e => e.user.toString() === req.user._id.toString());
    if (!isCustomer && !isShopEmployee && req.user.role !== 'superadmin') {
      return res.status(403).json({ message: '无权在此对话中发送消息' });
    }

    const { message, seq, recipients } = await chatService.sendMessage(
      req.params.conversationId, req.user._id, String(content).trim().slice(0, 1000)
    );
    broadcastMessage(req.params.conversationId, {
      seq, sender: req.user._id.toString(), recipients, resource: 'shopMessage'
    });

    res.status(201).json({
      success: true,
      data: {
        _id: message._id, seq: message.seq,
        conversation: message.conversation,
        sender: { _id: req.user._id, username: req.user.username, avatar: req.user.avatar },
        content: message.content,
        isRead: [{ _id: req.user._id }],
        createdAt: message.createdAt
      }
    });
  } catch (error) {
    console.error('发送店铺对话消息错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/shop-messages/contact/:shopId
// @desc    联系店铺（创建或获取对话，可带初始消息）
// @access  Private
router.post('/contact/:shopId', protect, async (req, res) => {
  try {
    const { initialMessage } = req.body;
    const shopId = req.params.shopId;
    const shop = await Shop.findById(shopId);
    if (!shop) return res.status(404).json({ message: '店铺不存在' });

    // 顾客 + 店铺所有者作为参与者（店铺所有者从 owner 推断）
    const ownerId = shop.owner ? shop.owner.toString() : null;
    const participants = [{ user: req.user._id }];
    if (ownerId && ownerId !== req.user._id.toString()) {
      participants.push({ user: shop.owner });
    }

    let conv = await Conversation.findOne({
      type: 'shop', shop: shopId, 'participants.user': req.user._id
    });
    if (!conv) {
      conv = await Conversation.create({ type: 'shop', shop: shopId, participants });
    }

    // 初始消息走新模型
    if (initialMessage && String(initialMessage).trim()) {
      const { message, seq, recipients } = await chatService.sendMessage(
        conv._id, req.user._id, String(initialMessage).trim().slice(0, 1000)
      );
      broadcastMessage(conv._id, {
        seq, sender: req.user._id.toString(), recipients, resource: 'shopMessage'
      });
      await conv.populate('shop', 'name logo');
      return res.json({
        success: true,
        data: {
          conversationId: conv._id,
          message: {
            _id: message._id, seq: message.seq, conversation: message.conversation,
            sender: { _id: req.user._id, username: req.user.username, avatar: req.user.avatar },
            content: message.content, isRead: [{ _id: req.user._id }], createdAt: message.createdAt
          }
        }
      });
    }

    await conv.populate('shop', 'name logo');
    res.json({
      success: true,
      data: {
        conversationId: conv._id,
        conversation: {
          _id: conv._id, shop: conv.shop, customer: req.user._id,
          createdAt: conv.createdAt, updatedAt: conv.updatedAt
        }
      }
    });
  } catch (error) {
    console.error('联系店铺错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/shop-messages/unread-count
// @desc    获取店铺消息未读总数
// @access  Private
router.get('/unread-count', protect, async (req, res) => {
  try {
    const convs = await Conversation.find({ type: 'shop', 'participants.user': req.user._id }).select('_id lastSeq').lean();
    const ids = convs.map(c => c._id);
    const states = await require('../models/ConversationState').find({
      user: req.user._id, conversation: { $in: ids }
    }).lean();
    const stateMap = new Map(states.map(s => [s.conversation.toString(), s.lastReadSeq]));
    const totalUnread = convs.reduce((sum, c) =>
      sum + Math.max(0, (c.lastSeq || 0) - (stateMap.get(c._id.toString()) || 0)), 0);
    res.json({ success: true, count: totalUnread });
  } catch (error) {
    console.error('获取未读消息数错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

module.exports = router;
