const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { protect } = require('../middleware/auth');
const TradeListing = require('../models/TradeListing');
const TradeMessage = require('../models/TradeMessage');
const User = require('../models/User');
const UserInventory = require('../models/UserInventory');
const InventoryItem = require('../models/Inventory');
const Notification = require('../models/Notification');
const { updateTaskProgress } = require('../utils/taskProgress');
const { executeWithUserLock } = require('../middleware/concurrencyControl');
const { body, validationResult } = require('express-validator');

// 将挂单物品规范化：出售/交换会记录卡牌 ID，用于电子卡册占用与释放
function normalizeTradeItems(items, type) {
  return (Array.isArray(items) ? items : []).map(item => {
    const rawId = item && (item.item ?? item.itemId ?? item._id);
    let itemId = null;
    if (type !== 'buy' && rawId && mongoose.Types.ObjectId.isValid(String(rawId))) {
      itemId = new mongoose.Types.ObjectId(String(rawId));
    }
    const itemName = String(
      item?.itemName ||
      (item?.item && typeof item.item === 'object' ? (item.item.itemName || item.item.name) : '') ||
      ''
    ).trim() || '未命名物品';
    return {
      item: itemId,
      itemName,
      quantity: Math.max(1, parseInt(item?.quantity) || 1),
      condition: item?.condition || 'near_mint'
    };
  });
}

function normalizeRequestedItems(items) {
  return (Array.isArray(items) ? items : []).map(item => ({
    itemName: String(item?.itemName || '').trim() || '未指定物品',
    quantity: Math.max(1, parseInt(item?.quantity) || 1)
  }));
}

function totalsByItem(items) {
  const totals = new Map();
  for (const item of items || []) {
    if (!item?.item) continue;
    const id = String(item.item);
    totals.set(id, (totals.get(id) || 0) + (Number(item.quantity) || 0));
  }
  return totals;
}

const inventoryError = (message) => {
  const error = new Error(message);
  error.code = 'INSUFFICIENT_INVENTORY';
  return error;
};

// 按新旧挂单差异调整电子卡册：正数扣减，负数退回。与卡组构筑共用用户锁。
async function applyTradeInventoryChange(userId, oldTotals, newTotals) {
  return executeWithUserLock(userId, async () => {
    const returns = new Map();
    const deductions = new Map();
    for (const id of new Set([...oldTotals.keys(), ...newTotals.keys()])) {
      const delta = (newTotals.get(id) || 0) - (oldTotals.get(id) || 0);
      if (delta > 0) deductions.set(id, delta);
      else if (delta < 0) returns.set(id, -delta);
    }

    if (deductions.size > 0) {
      const records = await UserInventory.find({
        userId,
        inventoryItemId: { $in: [...deductions.keys()] }
      }).lean();
      const owned = new Map(records.map(record => [String(record.inventoryItemId), record.quantity || 0]));
      for (const [id, quantity] of deductions) {
        if ((owned.get(id) || 0) < quantity) {
          const card = await InventoryItem.findById(id).select('itemName').lean();
          throw inventoryError(`电子卡册中「${card?.itemName || '卡牌'}」不足，需要 ${quantity} 张`);
        }
      }
    }

    const applied = [];
    for (const [id, quantity] of returns) {
      await UserInventory.findOneAndUpdate(
        { userId, inventoryItemId: id },
        { $inc: { quantity } },
        { upsert: true }
      );
      applied.push({ id, delta: quantity });
    }
    for (const [id, quantity] of deductions) {
      const updated = await UserInventory.findOneAndUpdate(
        { userId, inventoryItemId: id, quantity: { $gte: quantity } },
        { $inc: { quantity: -quantity } },
        { new: true }
      );
      if (!updated) {
        for (const op of applied.reverse()) {
          await UserInventory.findOneAndUpdate(
            { userId, inventoryItemId: op.id },
            { $inc: { quantity: -op.delta } }
          );
        }
        throw inventoryError('电子卡册库存不足');
      }
      applied.push({ id, delta: -quantity });
    }
    return applied;
  });
}

async function rollbackTradeInventoryChange(userId, applied) {
  if (!applied?.length) return;
  await executeWithUserLock(userId, async () => {
    for (const op of applied) {
      await UserInventory.findOneAndUpdate(
        { userId, inventoryItemId: op.id },
        { $inc: { quantity: -op.delta } }
      );
    }
  });
}

// 当前用户被星网挂单占用的卡牌数量（编辑挂单时可排除自身）
async function collectTradeUsage(userId, excludeListingId = null) {
  const filter = {
    seller: userId,
    status: { $in: ['active', 'pending'] },
    'items.item': { $exists: true, $ne: null }
  };
  if (excludeListingId && mongoose.Types.ObjectId.isValid(String(excludeListingId))) {
    filter._id = { $ne: new mongoose.Types.ObjectId(String(excludeListingId)) };
  }
  const listings = await TradeListing.find(filter).select('items').lean();
  const usage = {};
  let totalUsed = 0;
  for (const listing of listings) {
    for (const [id, quantity] of totalsByItem(listing.items)) {
      usage[id] = (usage[id] || 0) + quantity;
      totalUsed += quantity;
    }
  }
  return { usage, totalUsed };
}

const respondInventoryError = (res, error) => {
  if (error?.code === 'INSUFFICIENT_INVENTORY') {
    return res.status(400).json({ message: error.message });
  }
  throw error;
};

// @route   POST /api/trade/listings
// @desc    发布交易信息
// @access  Private
router.post('/listings', protect, [], async (req, res) => {
  try {
    console.log('📝 收到创建订单请求:', req.body);

    const { type, items, price, requestedItems, expiresAt } = req.body;

    if (!type) {
      return res.status(400).json({ message: '交易类型是必填项' });
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: '请至少提供一个物品' });
    }

    const normalizedItems = normalizeTradeItems(items, type);
    const newTotals = totalsByItem(normalizedItems);

    // 出售/交换的物品从电子卡册扣减，库存不足时直接拒绝发布
    let applied = [];
    try {
      applied = await applyTradeInventoryChange(req.user._id, new Map(), newTotals);
    } catch (error) {
      return respondInventoryError(res, error);
    }

    const listing = new TradeListing({
      seller: req.user._id,
      type,
      items: normalizedItems,
      requestedItems: normalizeRequestedItems(requestedItems),
      price: price || 0,
      expiresAt: expiresAt || undefined,
      status: 'active'
    });

    let savedListing;
    try {
      savedListing = await listing.save();
    } catch (saveError) {
      await rollbackTradeInventoryChange(req.user._id, applied);
      throw saveError;
    }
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

    const occupied = ['active', 'pending'].includes(listing.status);
    if (occupied) {
      await applyTradeInventoryChange(listing.seller, totalsByItem(listing.items), new Map());
    }
    try {
      listing.status = 'cancelled';
      await listing.save();
    } catch (saveError) {
      if (occupied) {
        await applyTradeInventoryChange(listing.seller, new Map(), totalsByItem(listing.items));
      }
      throw saveError;
    }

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

// @route   GET /api/trade/usage
// @desc    当前用户被星网挂单占用的卡牌数量
// @access  Private
router.get('/usage', protect, async (req, res) => {
  try {
    const result = await collectTradeUsage(req.user._id, req.query.excludeListingId);
    res.json({ success: true, data: result });
  } catch (error) {
    console.error('获取星网挂单占用失败:', error);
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

    const { type, items, requestedItems, price, expiresAt } = req.body;
    const newType = type !== undefined ? type : listing.type;
    const normalizedItems = (Array.isArray(items) && items.length > 0)
      ? normalizeTradeItems(items, newType)
      : listing.items;
    const oldTotals = totalsByItem(listing.items);
    const newTotals = totalsByItem(normalizedItems);

    let applied = [];
    try {
      applied = await applyTradeInventoryChange(listing.seller, oldTotals, newTotals);
    } catch (error) {
      return respondInventoryError(res, error);
    }

    listing.type = newType;
    listing.items = normalizedItems;
    if (Array.isArray(requestedItems)) listing.requestedItems = normalizeRequestedItems(requestedItems);
    if (price !== undefined) listing.price = Math.max(0, Number(price) || 0);
    if (expiresAt !== undefined) listing.expiresAt = expiresAt || undefined;

    try {
      await listing.save();
    } catch (saveError) {
      await rollbackTradeInventoryChange(listing.seller, applied);
      throw saveError;
    }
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
    const occupied = ['active', 'pending'].includes(listing.status);
    if (occupied) {
      await applyTradeInventoryChange(listing.seller, totalsByItem(listing.items), new Map());
    }
    try {
      await listing.deleteOne();
    } catch (deleteError) {
      if (occupied) {
        await applyTradeInventoryChange(listing.seller, new Map(), totalsByItem(listing.items));
      }
      throw deleteError;
    }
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
