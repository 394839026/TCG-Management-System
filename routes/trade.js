const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { protect } = require('../middleware/auth');
const TradeListing = require('../models/TradeListing');
const TradeMessage = require('../models/TradeMessage');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { updateTaskProgress } = require('../utils/taskProgress');
const { body, validationResult } = require('express-validator');

// @route   POST /api/trade/listings
// @desc    发布交易信息
// @access  Private
router.post('/listings', protect, [], async (req, res) => {
  try {
    console.log('📝 收到创建订单请求:', req.body);

    const { type, items, price } = req.body;

    if (!type) {
      return res.status(400).json({ message: '交易类型是必填项' });
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: '请至少提供一个物品' });
    }

    // 简化创建，避免复杂的验证问题
    const listing = new TradeListing({
      seller: req.user._id,
      type,
      items: items.map(item => ({
        itemName: String(item.itemName || item.item || '未命名物品').trim() || '未命名物品',
        quantity: Math.max(1, parseInt(item.quantity) || 1)
      })),
      price: price || 0,
      status: 'active'
    });

    const savedListing = await listing.save();
    await updateTaskProgress(req.user._id, 'create_trade', 1);

    console.log('✅ 订单创建成功:', savedListing._id);

    res.status(201).json({
      success: true,
      message: '交易信息发布成功',
      data: savedListing
    });
  } catch (error) {
    console.error('❌ 发布交易错误:', error);
    console.error('❌ 错误名称:', error.name);
    console.error('❌ 错误消息:', error.message);
    
    res.status(500).json({ 
      success: false,
      message: '服务器错误', 
      error: error.message
    });
  }
});

// @route   GET /api/trade/listings
// @desc    获取交易列表(支持筛选和搜索)
// @access  Public
router.get('/listings', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    let filter = { status: 'active' };
    
    if (req.query.type) {
      filter.type = req.query.type;
    }

    // 查询并populate seller信息
    const listings = await TradeListing.find(filter)
      .populate('seller', 'username avatar')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);
    
    const total = await TradeListing.countDocuments(filter);

    res.json({
      success: true,
      count: listings.length,
      total,
      pages: Math.ceil(total / limit),
      currentPage: page,
      data: listings
    });
  } catch (error) {
    console.error('获取交易列表错误:', error);
    res.status(500).json({ 
      success: false,
      message: '服务器错误', 
      error: error.message 
    });
  }
});

// @route   GET /api/trade/listings/:id
// @desc    获取交易详情
// @access  Public
router.get('/listings/:id', async (req, res) => {
  try {
    const listing = await TradeListing.findById(req.params.id)
      .populate('seller', 'username avatar');

    if (!listing) {
      return res.status(404).json({ message: '交易不存在' });
    }

    res.json({
      success: true,
      data: listing
    });
  } catch (error) {
    console.error('获取交易详情错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/trade/listings/:id/cancel
// @desc    取消交易(卖家取消自己的订单)
// @access  Private (seller only)
router.put('/listings/:id/cancel', protect, async (req, res) => {
  try {
    const listing = await TradeListing.findById(req.params.id);
    if (!listing) {
      return res.status(404).json({ message: '交易不存在' });
    }

    const isSeller = listing.seller.toString() === req.user._id.toString();
    const isAdmin = req.user.role === 'admin' || req.user.role === 'superadmin';

    if (!isSeller && !isAdmin) {
      return res.status(403).json({ message: '您没有权限取消此交易' });
    }

    listing.status = 'cancelled';
    await listing.save();

    res.json({
      success: true,
      message: '交易已取消',
      data: listing
    });
  } catch (error) {
    console.error('取消交易错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/trade/my-listings
// @desc    我发布的交易
// @access  Private
router.get('/my-listings', protect, async (req, res) => {
  try {
    const listings = await TradeListing.find({ seller: req.user._id })
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      count: listings.length,
      data: listings
    });
  } catch (error) {
    console.error('获取我的交易错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/trade/stats
// @desc    获取交易统计数据
// @access  Public
router.get('/stats', async (req, res) => {
  try {
    const activeFilter = { status: 'active' };
    
    const total = await TradeListing.countDocuments(activeFilter);
    const sellCount = await TradeListing.countDocuments({ ...activeFilter, type: 'sell' });
    const buyCount = await TradeListing.countDocuments({ ...activeFilter, type: 'buy' });
    const tradeCount = await TradeListing.countDocuments({ ...activeFilter, type: 'trade' });

    res.json({
      success: true,
      data: {
        total,
        sell: sellCount,
        buy: buyCount,
        trade: tradeCount
      }
    });
  } catch (error) {
    console.error('获取交易统计错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/trade/messages/unread-count
// @desc    获取未读消息总数
// @access  Private
router.get('/messages/unread-count', protect, async (req, res) => {
  try {
    const unreadCount = await TradeMessage.countDocuments({
      receiver: req.user._id,
      isRead: false
    });

    res.json({
      success: true,
      count: unreadCount
    });
  } catch (error) {
    console.error('获取未读消息数错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/trade/messages/conversations
// @desc    获取对话列表
// @access  Private
router.get('/messages/conversations', protect, async (req, res) => {
  try {
    const messages = await TradeMessage.find({
      $or: [
        { sender: req.user._id },
        { receiver: req.user._id }
      ]
    })
      .populate('sender', 'username avatar')
      .populate('receiver', 'username avatar')
      .populate('listing')
      .sort({ createdAt: -1 });

    // 按参与者分组对话
    const conversationsMap = new Map();

    for (const msg of messages) {
      const otherUserId = msg.sender._id.toString() === req.user._id.toString()
        ? msg.receiver._id.toString()
        : msg.sender._id.toString();

      if (!conversationsMap.has(otherUserId)) {
        const otherUser = msg.sender._id.toString() === req.user._id.toString()
          ? msg.receiver
          : msg.sender;

        conversationsMap.set(otherUserId, {
          _id: otherUserId,
          participants: [
            { _id: req.user._id, username: req.user.username, avatar: req.user.avatar },
            { _id: otherUser._id, username: otherUser.username, avatar: otherUser.avatar }
          ],
          listingId: msg.listing?._id,
          lastMessage: msg,
          unreadCount: 0,
          createdAt: msg.createdAt,
          updatedAt: msg.createdAt
        });
      }

      const conv = conversationsMap.get(otherUserId);
      
      // 更新最后消息
      if (new Date(msg.createdAt) > new Date(conv.updatedAt)) {
        conv.lastMessage = msg;
        conv.updatedAt = msg.createdAt;
      }

      // 统计未读消息
      if (msg.receiver._id.toString() === req.user._id.toString() && !msg.isRead) {
        conv.unreadCount++;
      }
    }

    const conversations = Array.from(conversationsMap.values());

    res.json({
      success: true,
      count: conversations.length,
      data: conversations
    });
  } catch (error) {
    console.error('获取对话列表错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/trade/messages/conversation/:userId
// @desc    获取与指定用户的对话消息
// @access  Private
router.get('/messages/conversation/:userId', protect, async (req, res) => {
  try {
    const messages = await TradeMessage.find({
      $or: [
        { sender: req.user._id, receiver: req.params.userId },
        { sender: req.params.userId, receiver: req.user._id }
      ]
    })
      .populate('sender', 'username avatar')
      .populate('receiver', 'username avatar')
      .populate('listing')
      .sort({ createdAt: 1 });

    // 标记未读消息为已读
    await TradeMessage.updateMany(
      {
        sender: req.params.userId,
        receiver: req.user._id,
        isRead: false
      },
      { isRead: true }
    );

    res.json({
      success: true,
      count: messages.length,
      data: messages
    });
  } catch (error) {
    console.error('获取对话消息错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/trade/messages
// @desc    发送消息
// @access  Private
router.post('/messages', protect, async (req, res) => {
  try {
    const { receiverId, listingId, content } = req.body;

    const message = new TradeMessage({
      listing: listingId,
      sender: req.user._id,
      receiver: receiverId,
      content
    });

    await message.save();
    await message.populate('sender', 'username avatar');
    await message.populate('receiver', 'username avatar');
    await message.populate('listing');

    res.status(201).json({
      success: true,
      message: '消息发送成功',
      data: message
    });
  } catch (error) {
    console.error('发送消息错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/trade/messages/read/:userId
// @desc    标记与指定用户的对话为已读
// @access  Private
router.put('/messages/read/:userId', protect, async (req, res) => {
  try {
    await TradeMessage.updateMany(
      {
        sender: req.params.userId,
        receiver: req.user._id,
        isRead: false
      },
      { isRead: true }
    );

    res.json({
      success: true,
      message: '已标记为已读'
    });
  } catch (error) {
    console.error('标记已读错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/trade/listings/:id
// @desc    编辑自己的交易挂单
// @access  Private
router.put('/listings/:id', protect, async (req, res) => {
  try {
    const listing = await TradeListing.findById(req.params.id);
    if (!listing) return res.status(404).json({ message: '交易挂单不存在' });
    if (listing.seller.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: '只能编辑自己的挂单' });
    }
    if (listing.status !== 'active') {
      return res.status(400).json({ message: '只能编辑招募中的挂单' });
    }

    const { type, items, requestedItems, price } = req.body;
    if (type !== undefined) listing.type = type;
    if (Array.isArray(items) && items.length > 0) {
      listing.items = items.map(item => ({
        item: item.item || null,
        itemName: String(item.itemName || item.item || '未命名物品').trim() || '未命名物品',
        quantity: Math.max(1, parseInt(item.quantity) || 1),
        condition: item.condition || 'near_mint'
      }));
    }
    if (Array.isArray(requestedItems)) listing.requestedItems = requestedItems;
    if (price !== undefined) listing.price = Math.max(0, Number(price) || 0);

    await listing.save();
    res.json({ success: true, message: '挂单已更新', data: listing });
  } catch (error) {
    console.error('编辑挂单错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   DELETE /api/trade/listings/:id
// @desc    删除自己的交易挂单
// @access  Private
router.delete('/listings/:id', protect, async (req, res) => {
  try {
    const listing = await TradeListing.findById(req.params.id);
    if (!listing) return res.status(404).json({ message: '交易挂单不存在' });
    if (listing.seller.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: '只能删除自己的挂单' });
    }
    await listing.deleteOne();
    res.json({ success: true, message: '挂单已删除' });
  } catch (error) {
    console.error('删除挂单错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/trade/listings/:id/respond
// @desc    对挂单表达交易意向，通知卖家
// @access  Private
router.post('/listings/:id/respond', protect, async (req, res) => {
  try {
    const listing = await TradeListing.findById(req.params.id);
    if (!listing) return res.status(404).json({ message: '交易挂单不存在' });
    if (listing.seller.toString() === req.user._id.toString()) {
      return res.status(400).json({ message: '不能响应自己的挂单' });
    }
    if (listing.status !== 'active') return res.status(400).json({ message: '挂单已结束' });

    listing.status = 'pending';
    await listing.save();

    await Notification.create({
      recipient: listing.seller,
      type: 'trade',
      title: '有人响应了您的挂单',
      content: `${req.user.username} 对您的交易挂单「${listing.items?.[0]?.itemName || '卡牌'}」表达了意向。`,
      relatedId: listing._id
    }).catch(error => console.error('交易响应通知失败:', error.message));

    res.json({ success: true, message: '已向卖家发送交易意向', data: listing });
  } catch (error) {
    console.error('响应挂单错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/trade/messages/conversations
// @desc    获取或创建与指定用户的对话（对话由消息派生）
// @access  Private
router.post('/messages/conversations', protect, async (req, res) => {
  try {
    const { listingId, userId } = req.body;
    const otherId = userId || (listingId
      ? (await TradeListing.findById(listingId))?.seller?.toString()
      : null);
    if (!otherId || otherId === req.user._id.toString()) {
      return res.status(400).json({ message: '请选择有效的对话对象' });
    }
    const other = await User.findById(otherId).select('username avatar');
    if (!other) return res.status(404).json({ message: '用户不存在' });

    res.json({
      success: true,
      data: {
        _id: other._id,
        participants: [
          { _id: req.user._id, username: req.user.username, avatar: req.user.avatar },
          { _id: other._id, username: other.username, avatar: other.avatar }
        ],
        listingId: listingId || null,
        unreadCount: 0,
        createdAt: new Date(),
        updatedAt: new Date()
      }
    });
  } catch (error) {
    console.error('创建对话错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/trade/messages/conversation/:userId
// @desc    在与指定用户的对话中发送消息（兼容前端会话 ID = 对方用户 ID）
// @access  Private
router.post('/messages/conversation/:userId', protect, async (req, res) => {
  try {
    const { content } = req.body;
    if (!content || !String(content).trim()) {
      return res.status(400).json({ message: '消息内容不能为空' });
    }
    const receiver = await User.findById(req.params.userId).select('_id');
    if (!receiver) return res.status(404).json({ message: '接收者不存在' });

    const message = new TradeMessage({
      listing: req.body.listingId || null,
      sender: req.user._id,
      receiver: receiver._id,
      content: String(content).trim().slice(0, 1000)
    });
    await message.save();
    await message.populate('sender', 'username avatar');
    await message.populate('receiver', 'username avatar');
    res.status(201).json({ success: true, message: '消息发送成功', data: message });
  } catch (error) {
    console.error('发送会话消息错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/trade/messages/conversations/:userId/read
// @desc    标记与指定用户的对话为已读
// @access  Private
router.put('/messages/conversations/:userId/read', protect, async (req, res) => {
  try {
    await TradeMessage.updateMany(
      { sender: req.params.userId, receiver: req.user._id, isRead: false },
      { isRead: true }
    );
    res.json({ success: true, message: '已标记为已读' });
  } catch (error) {
    console.error('标记已读错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/trade/messages/read-all
// @desc    标记所有收到的消息为已读
// @access  Private
router.put('/messages/read-all', protect, async (req, res) => {
  try {
    await TradeMessage.updateMany({ receiver: req.user._id, isRead: false }, { isRead: true });
    res.json({ success: true, message: '全部消息已标记为已读' });
  } catch (error) {
    console.error('标记全部已读错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

module.exports = router;
