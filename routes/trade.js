const express = require('express');
const { parsePagination } = require('../utils/pagination');
const router = express.Router();
const mongoose = require('mongoose');
const { protect, authorize } = require('../middleware/auth');
const TradeListing = require('../models/TradeListing');
const Review = require('../models/Review');
const TradeMessage = require('../models/TradeMessage');
const chatService = require('../services/chatService');
const { broadcastMessage } = require('../utils/eventBus');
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

// 挂单列表展示所需的商品详情字段（图片 / 稀有度 / 游戏类型 / 编号 / 品相等）
const LISTING_ITEM_DETAIL_FIELDS = 'itemName itemType images rarity originalRarity gameType itemNo itemCode condition value description foil setName language';

// 批量为挂单 items 附加商品详情快照，供订单页展示图片与相关信息。
// 关键：item 字段仍保留为卡牌 ID，详情单独挂到 detail，避免影响编辑表单
// 与库存占用/释放逻辑（那些逻辑依赖 item 为 ObjectId）。
// 采用一次批量查询，避免逐条查库造成 N+1。
async function attachItemDetails(listings) {
  const list = Array.isArray(listings) ? listings : (listings ? [listings] : []);
  if (list.length === 0) return listings;

  const ids = new Set();
  for (const listing of list) {
    for (const item of listing.items || []) {
      const ref = item?.item;
      const id = ref && typeof ref === 'object' ? (ref._id || ref.id) : ref;
      if (id && mongoose.Types.ObjectId.isValid(String(id))) ids.add(String(id));
    }
  }
  if (ids.size === 0) return listings;

  const docs = await InventoryItem.find({ _id: { $in: [...ids] } })
    .select(LISTING_ITEM_DETAIL_FIELDS)
    .lean();
  const byId = new Map(docs.map(d => [String(d._id), d]));

  for (const listing of list) {
    for (const item of listing.items || []) {
      const ref = item?.item;
      const id = ref && typeof ref === 'object' ? (ref._id || ref.id) : ref;
      const doc = id ? byId.get(String(id)) : null;
      item.detail = doc ? {
        _id: String(doc._id),
        itemName: doc.itemName || '',
        itemType: doc.itemType || '',
        images: Array.isArray(doc.images) ? doc.images : [],
        rarity: doc.rarity || '',
        originalRarity: doc.originalRarity || '',
        gameType: Array.isArray(doc.gameType) ? doc.gameType : [],
        itemNo: doc.itemNo || '',
        itemCode: doc.itemCode || '',
        condition: doc.condition || 'near_mint',
        value: doc.value || 0,
        description: doc.description || '',
        foil: !!doc.foil,
        setName: doc.setName || '',
        language: doc.language || '',
      } : null;
    }
  }
  return listings;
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
    // item 可能是 ObjectId，也可能是被 populate 过的对象，统一取出真实 id
    const ref = item.item;
    const rawId = ref && typeof ref === 'object' ? (ref._id || ref.id) : ref;
    if (!rawId) continue;
    const id = String(rawId);
    totals.set(id, (totals.get(id) || 0) + (Number(item.quantity) || 0));
  }
  return totals;
}

const inventoryError = (message) => {
  const error = new Error(message);
  error.code = 'INSUFFICIENT_INVENTORY';
  return error;
};

// 可自由支配的卡数：借用的卡牌仍在卡册里，但不能拿去挂单出售
function availableUserQuantity(record) {
  const owned = Number(record?.quantity) || 0;
  const borrowed = Number(record?.borrowedQuantity) || 0;
  return Math.max(0, owned - borrowed);
}

// 无锁核心：按新旧挂单差异调整电子卡册；调用方必须持有对应用户锁
async function applyTradeInventoryChangeUnlocked(userId, oldTotals, newTotals) {
  const returns = new Map();
  const deductions = new Map();
  for (const id of new Set([...oldTotals.keys(), ...newTotals.keys()])) {
    const delta = (newTotals.get(id) || 0) - (oldTotals.get(id) || 0);
    if (delta > 0) deductions.set(id, delta);
    else if (delta < 0) returns.set(id, -delta);
  }

  const owned = new Map();
  if (deductions.size > 0) {
    const records = await UserInventory.find({
      userId,
      inventoryItemId: { $in: [...deductions.keys()] }
    }).lean();
    for (const record of records) {
      owned.set(String(record.inventoryItemId), {
        recordId: record._id,
        available: availableUserQuantity(record),
        borrowed: Number(record.borrowedQuantity) || 0,
      });
    }
    for (const [id, quantity] of deductions) {
      if ((owned.get(id)?.available || 0) < quantity) {
        const card = await InventoryItem.findById(id).select('itemName').lean();
        throw inventoryError(`电子卡册中「${card?.itemName || '卡牌'}」可用数量不足，需要 ${quantity} 张`);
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
    const record = owned.get(id);
    // 借用数量受保护：扣减后总数量仍必须 >= borrowedQuantity
    const updated = await UserInventory.findOneAndUpdate(
      {
        _id: record?.recordId,
        userId,
        inventoryItemId: id,
        quantity: { $gte: quantity + (record?.borrowed || 0) }
      },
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
}

// 带用户锁的库存调整包装
async function applyTradeInventoryChange(userId, oldTotals, newTotals) {
  return executeWithUserLock(userId, () =>
    applyTradeInventoryChangeUnlocked(userId, oldTotals, newTotals)
  );
}

// 原子释放挂单占用：在用户锁内重新读取状态，仅当仍占用时才退回，防止并发重复退回
// 返回 { released:boolean, listing }；released=false 表示已被其他请求处理
async function releaseListingOccupation(listingId, mutate, { mutateWhenIdle = false } = {}) {
  const listing = await TradeListing.findById(listingId);
  if (!listing) return { released: false, listing: null };
  const sellerId = listing.seller;
  return executeWithUserLock(sellerId, async () => {
    // 锁内重新读取，确保状态判断与库存退回串行
    const current = await TradeListing.findById(listingId);
    if (!current) return { released: false, listing: null };
    const occupied = ['active', 'pending'].includes(current.status);
    if (!occupied) {
      // 非占用状态：默认不改；删除等场景可通过 mutateWhenIdle 强制执行
      if (mutateWhenIdle) await mutate(current);
      return { released: false, listing: current };
    }
    await applyTradeInventoryChangeUnlocked(sellerId, totalsByItem(current.items), new Map());
    try {
      await mutate(current);
    } catch (mutateError) {
      // 状态变更失败时把已退回的卡牌重新扣回，避免库存凭空增加
      await applyTradeInventoryChangeUnlocked(sellerId, new Map(), totalsByItem(current.items));
      throw mutateError;
    }
    return { released: true, listing: current };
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
      price: Math.max(0, Number(price) || 0),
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
    
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// @route   GET /api/trade/listings
// @desc    获取交易列表(支持筛选和搜索)
// @access  Public
router.get('/listings', async (req, res) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, 20);

    let filter = { status: 'active' };
    
    if (req.query.type) {
      filter.type = req.query.type;
    }

    // 查询并populate seller信息；lean 后便于附加商品详情快照
    const listings = await TradeListing.find(filter)
      .populate('seller', 'username avatar reputation')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    // 为订单卡片附加商品图片与详情（不改变 item ID 字段）
    await attachItemDetails(listings);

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
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// @route   GET /api/trade/listings/:id
// @desc    获取交易详情
// @access  Public
router.get('/listings/:id', async (req, res) => {
  try {
    const listing = await TradeListing.findById(req.params.id)
      .populate('seller', 'username avatar reputation')
      .lean();

    if (!listing) {
      return res.status(404).json({ message: '交易不存在' });
    }

    await attachItemDetails(listing);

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

    // 若已非占用状态，视为已取消（幂等），不再重复退回库存
    if (!['active', 'pending'].includes(listing.status)) {
      return res.json({ success: true, message: '交易已取消', data: listing });
    }

    await releaseListingOccupation(req.params.id, async (current) => {
      current.status = 'cancelled';
      await current.save();
    });

    const updated = await TradeListing.findById(req.params.id);
    res.json({
      success: true,
      message: '交易已取消',
      data: updated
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
      .populate('interestedUsers', 'username avatar')
      .populate('buyer', 'username avatar')
      .sort({ createdAt: -1 })
      .lean();

    await attachItemDetails(listings);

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

// @route   GET /api/trade/available-inventory
// @desc    发布/编辑挂单时可选用的库存（只取用户实际拥有的卡牌，含当前挂单占用）
// @access  Private
router.get('/available-inventory', protect, async (req, res) => {
  try {
    // 编辑时把当前挂单已占用的数量加回，避免「未改数量却提示库存不足」
    const reservedByCurrentListing = new Map();
    const excluded = req.query.excludeListingId;
    if (excluded && mongoose.Types.ObjectId.isValid(String(excluded))) {
      const current = await TradeListing.findOne({
        _id: excluded,
        seller: req.user._id
      }).select('items').lean();
      if (current) {
        for (const [id, quantity] of totalsByItem(current.items)) {
          reservedByCurrentListing.set(id, quantity);
        }
      }
    }

    // 查询范围：卡册中数量 > 0 的卡 + 当前挂单占用的卡。
    // 关键：挂单发布时库存已被扣减，被占用的卡在卡册里 quantity 可能为 0，
    // 若只按 quantity>0 查询，编辑时这些卡会消失，前端校验会误报「库存不足」。
    const reservedIds = [...reservedByCurrentListing.keys()]
      .filter(id => mongoose.Types.ObjectId.isValid(String(id)))
      .map(id => new mongoose.Types.ObjectId(String(id)));
    const inventoryQuery = {
      userId: req.user._id,
      $or: [
        { quantity: { $gt: 0 } },
        ...(reservedIds.length ? [{ inventoryItemId: { $in: reservedIds } }] : [])
      ]
    };
    const records = await UserInventory.find(inventoryQuery).lean();

    const data = [];
    if (records.length) {
      const templates = await InventoryItem.find({
        _id: { $in: records.map(record => record.inventoryItemId) }
      }).select(LISTING_ITEM_DETAIL_FIELDS).lean();
      const byId = new Map(templates.map(doc => [String(doc._id), doc]));

      for (const record of records) {
        const id = String(record.inventoryItemId);
        const doc = byId.get(id);
        if (!doc) continue;

        const remaining = availableUserQuantity(record);
        const reserved = reservedByCurrentListing.get(id) || 0;
        const listable = remaining + reserved;
        if (listable <= 0) continue;

        data.push({
          _id: id,
          id,
          itemName: doc.itemName || '',
          name: doc.itemName || '',
          itemType: doc.itemType || '',
          images: Array.isArray(doc.images) ? doc.images : [],
          rarity: doc.rarity || '',
          originalRarity: doc.originalRarity || '',
          gameType: Array.isArray(doc.gameType) ? doc.gameType : (doc.gameType ? [doc.gameType] : []),
          itemNo: doc.itemNo || '',
          itemCode: doc.itemCode || '',
          condition: doc.condition || 'near_mint',
          value: Number(record.value ?? doc.value) || 0,
          quantity: listable,
          userQuantity: listable,
          availableQuantity: remaining,
          reservedByCurrentListing: reserved,
          listableQuantity: listable,
        });
      }
    }

    data.sort((a, b) => a.itemName.localeCompare(b.itemName, 'zh-CN'));
    res.json({ success: true, data });
  } catch (error) {
    console.error('获取可发布库存失败:', error);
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
    const states = await require('../models/ConversationState').find({ user: req.user._id }).lean();
    const unreadCount = states.reduce((sum, s) => sum + (s.unreadCount || 0), 0);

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
    // 直接读会话表，不再把所有历史消息拉到内存分组（O(会话数) 而非 O(消息数)）
    const convs = await chatService.getConversationsForUser(req.user._id, { type: 'private' });
    const otherIds = convs.map(c =>
      c.participants.find(p => p.user.toString() !== req.user._id.toString())?.user
    ).filter(Boolean);
    const others = await User.find({ _id: { $in: otherIds } }).select('username avatar');
    const otherMap = new Map(others.map(u => [u._id.toString(), u]));

    const conversations = convs.map(c => {
      const otherId = c.participants.find(p => p.user.toString() !== req.user._id.toString())?.user;
      const other = otherMap.get(otherId?.toString());
      const lastMsg = c.lastMessage
        ? {
            _id: c._id,
            sender: c.lastMessage.sender,
            receiver: otherId,
            content: c.lastMessage.content,
            isRead: (c.lastMessage.seq || 0) <= (c.lastReadSeq || 0),
            createdAt: c.lastMessage.createdAt
          }
        : null;
      return {
        // 前端把「会话 ID」当对方用户 ID 用，这里保持 _id = 对方 ID
        _id: otherId,
        conversationId: c._id,
        participants: [
          { _id: req.user._id, username: req.user.username, avatar: req.user.avatar },
          { _id: otherId, username: other?.username || '未知用户', avatar: other?.avatar || '' }
        ],
        listingId: c.listing || null,
        lastMessage: lastMsg,
        unreadCount: c.unreadCount,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt
      };
    });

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
    const conv = await chatService.findPrivateByOther(req.user._id, req.params.userId);
    if (!conv) {
      return res.json({ success: true, count: 0, data: [] });
    }
    const { beforeSeq, limit } = req.query;
    const docs = await chatService.getMessages(conv._id, { beforeSeq, limit: limit || 50 });
    await chatService.markRead(conv._id, req.user._id);

    const senderIds = [...new Set(docs.map(m => m.sender.toString()))];
    const senders = await User.find({ _id: { $in: senderIds } }).select('username avatar');
    const senderMap = new Map(senders.map(u => [u._id.toString(), u]));
    const messages = docs.map(m => {
      const s = senderMap.get(m.sender.toString()) || {};
      return {
        _id: m._id, seq: m.seq,
        sender: { _id: m.sender, username: s.username || '未知用户', avatar: s.avatar || '' },
        receiver: { _id: req.params.userId },
        listing: conv.listing,
        content: m.content,
        isRead: true,
        createdAt: m.createdAt
      };
    });

    res.json({
      success: true,
      count: messages.length,
      data: messages,
      pagination: {
        hasMore: messages.length === Math.min(Number(limit) || 50, 100),
        nextBeforeSeq: messages.length ? messages[0].seq : null
      }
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
    if (!receiverId || !content) {
      return res.status(400).json({ message: '接收者和消息内容不能为空' });
    }
    const conv = await chatService.getOrCreatePrivate(req.user._id, receiverId, listingId);
    const { message, seq, recipients } = await chatService.sendMessage(conv._id, req.user._id, String(content).trim().slice(0, 1000));
    broadcastMessage(conv._id, {
      seq, sender: req.user._id.toString(), recipients, resource: 'privateMessage'
    });

    await message.populate('sender', 'username avatar');
    res.status(201).json({
      success: true,
      message: '消息发送成功',
      data: {
        _id: message._id, seq,
        sender: message.sender,
        receiver: { _id: receiverId },
        listing: listingId || null,
        content: message.content,
        isRead: false,
        createdAt: message.createdAt
      }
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
    const conv = await chatService.findPrivateByOther(req.user._id, req.params.userId);
    if (conv) await chatService.markRead(conv._id, req.user._id);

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
    const initial = await TradeListing.findById(req.params.id);
    if (!initial) return res.status(404).json({ message: '交易挂单不存在' });
    if (initial.seller.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: '只能编辑自己的挂单' });
    }

    const { type, items, requestedItems, price, expiresAt } = req.body;

    // 全程持卖家用户锁：与 cancel/delete 串行，锁内重读状态并一次性完成
    // 「状态校验 → 库存调整 → 保存」，避免编辑覆盖已被取消/删除的挂单导致卡重复退回。
    const result = await executeWithUserLock(initial.seller, async () => {
      const listing = await TradeListing.findById(req.params.id);
      if (!listing) return { status: 404, message: '交易挂单不存在' };
      if (listing.status !== 'active') return { status: 400, message: '只能编辑招募中的挂单' };

      const newType = type !== undefined ? type : listing.type;
      const normalizedItems = (Array.isArray(items) && items.length > 0)
        ? normalizeTradeItems(items, newType)
        : listing.items;
      const oldTotals = totalsByItem(listing.items);
      const newTotals = totalsByItem(normalizedItems);

      let applied = [];
      try {
        applied = await applyTradeInventoryChangeUnlocked(listing.seller, oldTotals, newTotals);
      } catch (error) {
        return { inventoryError: error };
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
      return { status: 200, data: listing };
    });

    if (result.inventoryError) return respondInventoryError(res, result.inventoryError);
    if (result.status !== 200) return res.status(result.status).json({ message: result.message });
    res.json({ success: true, message: '挂单已更新', data: result.data });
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
    // 复用原子释放：在同一用户锁内完成「占用判断 → 退回 → 删除」，失败自动补偿
    // 已取消/已完成的挂单也要能删除（mutateWhenIdle）
    await releaseListingOccupation(req.params.id, async (current) => {
      await current.deleteOne();
    }, { mutateWhenIdle: true });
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

    // 原子抢占：仅当仍为 active 时才能响应，$addToSet 去重响应者。
    // 避免 cancel/delete 在用户锁内退卡后，本接口读到旧 active 状态又写回 pending（一卡多卖）。
    const updated = await TradeListing.findOneAndUpdate(
      { _id: req.params.id, status: 'active' },
      {
        $addToSet: { interestedUsers: req.user._id },
        $set: { status: 'pending' }
      },
      { new: true }
    );
    if (!updated) return res.status(400).json({ message: '挂单已结束或已被响应' });

    await Notification.create({
      recipient: updated.seller,
      type: 'trade',
      title: '有人响应了您的挂单',
      content: `${req.user.username} 对您的交易挂单「${updated.items?.[0]?.itemName || '卡牌'}」表达了意向。`,
      relatedId: updated._id
    }).catch(error => console.error('交易响应通知失败:', error.message));

    res.json({ success: true, message: '已向卖家发送交易意向', data: updated });
  } catch (error) {
    console.error('响应挂单错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// ==================== 信誉评价系统 ====================
// 平台不碰钱货，只记录成交事实与双方互评，形成信用账本。

// 重算用户信誉分（写评价 / 隐藏差评后调用）。采用重算而非增量，逻辑简单不会漂移。
async function recalcReputation(userId) {
  if (!userId) return;
  const reviews = await Review.find({ to: userId, hidden: false }).select('rating');
  const count = reviews.length;
  const sum = reviews.reduce((s, r) => s + (r.rating || 0), 0);
  const positive = reviews.filter(r => r.rating >= 4).length;
  const dealCount = await TradeListing.countDocuments({
    $or: [{ seller: userId }, { buyer: userId }],
    status: 'completed'
  });
  await User.findByIdAndUpdate(userId, {
    'reputation.average': count ? Math.round(sum / count * 10) / 10 : 0,
    'reputation.count': count,
    'reputation.positiveRate': count ? Math.round(positive / count * 100) : 0,
    'reputation.dealCount': dealCount
  });
}

// @route   POST /api/trade/listings/:id/confirm-deal
// @desc    确认成交：卖家指定买家 或 买家自认领，写入 buyer 并标记 completed，解锁互评
// @access  Private
router.post('/listings/:id/confirm-deal', protect, async (req, res) => {
  try {
    const listing = await TradeListing.findById(req.params.id);
    if (!listing) return res.status(404).json({ message: '挂单不存在' });
    if (listing.status !== 'pending') {
      return res.status(400).json({ message: '该挂单未处于待成交状态（需先有人响应）' });
    }

    const uid = req.user._id.toString();
    const sellerId = listing.seller.toString();
    const isSeller = sellerId === uid;
    const { buyerId, asBuyer } = req.body;

    let buyerObjectId = null;
    // 买家自认领时，CAS 条件要求 buyer 尚未被他人占用，防止多响应者并发认领
    let buyerGuard = {};
    if (isSeller) {
      // 卖家指定买家：必须传 buyerId，且不能是自己
      if (!buyerId || !mongoose.Types.ObjectId.isValid(buyerId)) {
        return res.status(400).json({ message: '请指定成交买家（buyerId）' });
      }
      if (buyerId === sellerId) {
        return res.status(400).json({ message: '不能与自己成交' });
      }
      // 买家必须是对该挂单表达过意向的响应者
      const isRespondent = (listing.interestedUsers || []).some(
        id => id.toString() === buyerId
      );
      if (!isRespondent) {
        return res.status(400).json({ message: '该用户未响应此挂单，不能指定为买家' });
      }
      buyerObjectId = new mongoose.Types.ObjectId(buyerId);
    } else {
      // 买家自认领：若已有别的买家被指定，拒绝
      if (asBuyer !== true) {
        return res.status(400).json({ message: '非卖家需以 asBuyer=true 认领成交' });
      }
      if (listing.buyer && listing.buyer.toString() !== uid) {
        return res.status(400).json({ message: '卖家已指定其他买家' });
      }
      const isRespondent = (listing.interestedUsers || []).some(
        id => id.toString() === uid
      );
      if (!isRespondent) {
        return res.status(400).json({ message: '你未响应此挂单，无法认领成交' });
      }
      buyerObjectId = req.user._id;
      buyerGuard = { $or: [{ buyer: { $exists: false } }, { buyer: null }, { buyer: req.user._id }] };
    }

    // 原子抢占：仅 status 仍为 pending 且 buyer 未被他人占用时才成交
    const settled = await TradeListing.findOneAndUpdate(
      { _id: listing._id, status: 'pending', ...buyerGuard },
      {
        $set: {
          buyer: buyerObjectId,
          confirmedBy: req.user._id,
          status: 'completed',
          completedAt: new Date()
        }
      },
      { new: true }
    );
    if (!settled) {
      return res.status(400).json({ message: '挂单状态已变化，请刷新后重试' });
    }
    listing.buyer = settled.buyer;
    listing.status = 'completed';

    // 通知双方进入评价期
    const itemName = listing.items?.[0]?.itemName || '卡牌';
    const notify = (recipient, title, content) => Notification.create({
      recipient, type: 'trade', title, content, data: { listingId: listing._id }
    }).catch(e => console.error('成交通知失败:', e.message));
    await notify(listing.seller, '交易已完成，可为对方评价', `「${itemName}」已确认成交，请在交易记录中为对方评价。`);
    if (buyerObjectId.toString() !== sellerId) {
      await notify(buyerObjectId, '交易已完成，可为对方评价', `「${itemName}」已确认成交，请在交易记录中为对方评价。`);
    }

    res.json({ success: true, message: '已确认成交，双方现在可以互评', data: listing });
  } catch (error) {
    console.error('确认成交错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/trade/listings/:id/reviews
// @desc    对已完成的交易互评，每方限一次
// @access  Private
router.post('/listings/:id/reviews', protect, async (req, res) => {
  try {
    const { rating, aspects, comment } = req.body;
    if (!rating || rating < 1 || rating > 5) {
      return res.status(400).json({ message: '评分必须为 1-5 的整数' });
    }
    const listing = await TradeListing.findById(req.params.id);
    if (!listing) return res.status(404).json({ message: '挂单不存在' });
    if (listing.status !== 'completed') {
      return res.status(400).json({ message: '仅已完成的交易可以评价' });
    }

    const uid = req.user._id.toString();
    const sellerId = listing.seller.toString();
    const buyerId = listing.buyer ? listing.buyer.toString() : null;
    const isSeller = sellerId === uid;
    const isBuyer = buyerId === uid;
    if (!isSeller && !isBuyer) {
      return res.status(403).json({ message: '只有交易双方可以评价' });
    }

    const existed = await Review.findOne({ listing: listing._id, from: req.user._id });
    if (existed) return res.status(400).json({ message: '你已评价过这笔交易' });

    const role = isBuyer ? 'buyer_to_seller' : 'seller_to_buyer';
    const to = isBuyer ? listing.seller : listing.buyer;
    if (!to) return res.status(400).json({ message: '交易对象不存在，无法评价' });

    await Review.create({
      listing: listing._id,
      from: req.user._id,
      to,
      role,
      rating,
      aspects: aspects || {},
      comment: String(comment || '').slice(0, 500)
    });

    await recalcReputation(to);

    // 通知被评价者
    await Notification.create({
      recipient: to,
      type: 'trade_review_received',
      title: '你收到了一条交易评价',
      content: `${req.user.username} 对你评价了 ${rating} 星。`,
      data: { listingId: listing._id }
    }).catch(e => console.error('评价通知失败:', e.message));

    res.json({ success: true, message: '评价成功' });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({ message: '你已评价过这笔交易' });
    }
    console.error('提交评价错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/trade/reviews/me/pending
// @desc    我待评价的成交列表（completed 且我未评价）
// @access  Private
router.get('/reviews/me/pending', protect, async (req, res) => {
  try {
    const uid = req.user._id;
    // 我参与且已完成的交易
    const deals = await TradeListing.find({
      $or: [{ seller: uid }, { buyer: uid }],
      status: 'completed'
    }).sort({ completedAt: -1 }).lean();
    // 我已评价过的 listing id
    const reviewed = await Review.find({ from: uid }).select('listing').lean();
    const reviewedIds = new Set(reviewed.map(r => r.listing.toString()));
    const pending = deals
      .filter(d => !reviewedIds.has(d._id.toString()))
      .map(d => ({
        _id: d._id,
        orderNumber: d.orderNumber,
        itemName: d.items?.[0]?.itemName || '卡牌',
        role: d.seller.toString() === uid.toString() ? 'seller' : 'buyer',
        counterpartId: d.seller.toString() === uid.toString() ? d.buyer : d.seller,
        completedAt: d.completedAt
      }));
    res.json({ success: true, count: pending.length, data: pending });
  } catch (error) {
    console.error('查询待评列表错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/trade/reviews/user/:userId
// @desc    某用户收到的公开评价列表（隐藏的不返回）
// @access  Private
router.get('/reviews/user/:userId', protect, async (req, res) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { to: req.params.userId, hidden: false };
    const [reviews, total] = await Promise.all([
      Review.find(filter)
        .populate('from', 'username avatar')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Review.countDocuments(filter)
    ]);
    res.json({ success: true, total, page, limit, data: reviews });
  } catch (error) {
    console.error('查询评价列表错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/trade/admin/reviews/:id/hide
// @desc    管理员隐藏/恢复评价（留痕，不物理删除）
// @access  Private (admin/superadmin)
router.put('/admin/reviews/:id/hide', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const { hidden, reason } = req.body;
    const review = await Review.findById(req.params.id);
    if (!review) return res.status(404).json({ message: '评价不存在' });
    review.hidden = hidden === true;
    review.hiddenReason = hidden === true ? String(reason || '').slice(0, 200) : '';
    await review.save();
    await recalcReputation(review.to);
    res.json({ success: true, message: review.hidden ? '评价已隐藏' : '评价已恢复', data: review });
  } catch (error) {
    console.error('隐藏评价错误:', error);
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

    // 确保私聊会话实体存在（消息走新模型）
    const conv = await chatService.getOrCreatePrivate(req.user._id, otherId, listingId);

    res.json({
      success: true,
      data: {
        _id: other._id,
        conversationId: conv._id,
        participants: [
          { _id: req.user._id, username: req.user.username, avatar: req.user.avatar },
          { _id: other._id, username: other.username, avatar: other.avatar }
        ],
        listingId: listingId || null,
        unreadCount: 0,
        createdAt: conv.createdAt,
        updatedAt: conv.updatedAt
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
    const receiver = await User.findById(req.params.userId).select('_id username avatar');
    if (!receiver) return res.status(404).json({ message: '接收者不存在' });

    const conv = await chatService.getOrCreatePrivate(req.user._id, receiver._id, req.body.listingId);
    const { message, seq, recipients } = await chatService.sendMessage(conv._id, req.user._id, String(content).trim().slice(0, 1000));
    broadcastMessage(conv._id, {
      seq, sender: req.user._id.toString(), recipients, resource: 'privateMessage'
    });

    res.status(201).json({
      success: true, message: '消息发送成功',
      data: {
        _id: message._id, seq,
        sender: { _id: req.user._id, username: req.user.username, avatar: req.user.avatar },
        receiver: { _id: receiver._id, username: receiver.username, avatar: receiver.avatar },
        listing: req.body.listingId || null,
        content: message.content,
        isRead: false,
        createdAt: message.createdAt
      }
    });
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
    const conv = await chatService.findPrivateByOther(req.user._id, req.params.userId);
    if (conv) await chatService.markRead(conv._id, req.user._id);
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
    await chatService.markAllRead(req.user._id);
    res.json({ success: true, message: '全部消息已标记为已读' });
  } catch (error) {
    console.error('标记全部已读错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 定时清理过期挂单：取消并退回占用的卡牌，避免用户永远拿不回卡
async function cleanupExpiredListings() {
  try {
    const now = new Date();
    const expired = await TradeListing.find({
      status: { $in: ['active', 'pending'] },
      expiresAt: { $exists: true, $ne: null, $lte: now }
    });
    for (const listing of expired) {
      await releaseListingOccupation(listing._id, async (current) => {
        current.status = 'cancelled';
        await current.save();
      });
    }
    if (expired.length) {
      console.log(`[定时任务] 已清理 ${expired.length} 个过期挂单并退回占用卡牌`);
    }
    return expired.length;
  } catch (error) {
    console.error('[定时任务] 清理过期挂单失败:', error);
    return 0;
  }
}

module.exports = router;
module.exports.cleanupExpiredListings = cleanupExpiredListings;
