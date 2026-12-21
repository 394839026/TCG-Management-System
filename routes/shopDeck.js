const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const Shop = require('../models/Shop');
const Deck = require('../models/Deck');
const User = require('../models/User');
const { protect } = require('../middleware/auth');
const { attachCardInfoToDecks } = require('../utils/deckCardInfo');

// 判断用户对店铺的权限
// isManager：店主 / 拥有 canManageInventory 权限的员工 / 超级管理员
// isInsider：所有员工 + 店主 + 超级管理员（用于非公开店铺的可见性）
const checkShopAccess = async (user, shopId) => {
  const shop = await Shop.findById(shopId);
  if (!shop) return { exists: false, shop: null, isManager: false, isInsider: false };

  const isOwner = shop.owner && shop.owner.toString() === user._id.toString();
  const employee = shop.employees.find(
    e => e.user && e.user.toString() === user._id.toString()
  );
  const isSuperadmin = user.role === 'superadmin';
  const isManager = isOwner || isSuperadmin || !!employee?.permissions?.canManageInventory;
  const isInsider = isManager || !!employee;

  return { exists: true, shop, isOwner, employee, isManager, isInsider };
};

// 把若干用户 ID 映射为 { _id, username, avatar }
const loadUserBrief = async (ids) => {
  const unique = [...new Set(ids.filter(Boolean).map(id => id.toString()))];
  if (!unique.length) return {};
  const users = await User.find({ _id: { $in: unique } }).select('username avatar');
  const map = {};
  users.forEach(u => { map[u._id.toString()] = { _id: u._id, username: u.username, avatar: u.avatar }; });
  return map;
};

// @route   GET /api/shop-decks/:shopId/decks
// @desc    查看店铺共享卡组列表（所有登录玩家可读）
// @access  Private（非公开店铺仅内部成员可见）
router.get('/:shopId/decks', protect, async (req, res) => {
  try {
    const { shopId } = req.params;
    const access = await checkShopAccess(req.user, shopId);
    if (!access.exists) return res.status(404).json({ message: '店铺不存在' });
    if (!access.shop.settings?.isPublic && !access.isInsider) {
      return res.status(403).json({ message: '该店铺未公开共享内容' });
    }

    const sharedDecks = access.shop.sharedDecks || [];
    const deckIds = sharedDecks.map(sd => sd.deck);
    const decks = await Deck.find({ _id: { $in: deckIds } });
    const userMap = await loadUserBrief([
      ...sharedDecks.map(sd => sd.addedBy),
      ...sharedDecks.map(sd => sd.borrowedBy)
    ]);

    const baseDecks = decks.map(deck => {
      const info = sharedDecks.find(sd => sd.deck && sd.deck.toString() === deck._id.toString());
      return {
        ...deck.toObject(),
        sharedAt: info?.addedAt,
        isAvailable: info?.isAvailable ?? true,
        borrowedBy: info?.borrowedBy ? (userMap[info.borrowedBy.toString()] || info.borrowedBy) : undefined,
        borrowedAt: info?.borrowedAt,
        returnDate: info?.returnDate,
        addedBy: info?.addedBy ? (userMap[info.addedBy.toString()] || info.addedBy) : undefined
      };
    });

    // 附加快照，供共享卡组卡片/卡表弹窗直接展示卡名与卡图
    const enrichedDecks = await attachCardInfoToDecks(baseDecks);

    const stats = {
      totalDecks: enrichedDecks.length,
      availableDecks: enrichedDecks.filter(d => d.isAvailable).length,
      borrowedDecks: enrichedDecks.filter(d => !d.isAvailable).length
    };

    res.json({ success: true, data: enrichedDecks, stats });
  } catch (error) {
    console.error('获取店铺共享卡组错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/shop-decks/:shopId/decks
// @desc    添加卡组到店铺共享
// @access  Private（店主 / 管理员工）
router.post('/:shopId/decks', protect, [
  body('deckId').notEmpty().withMessage('卡组ID不能为空')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { shopId } = req.params;
    const { deckId } = req.body;
    const access = await checkShopAccess(req.user, shopId);
    if (!access.exists) return res.status(404).json({ message: '店铺不存在' });
    if (!access.isManager) return res.status(403).json({ message: '您没有权限管理该店铺的共享卡组' });

    const deck = await Deck.findById(deckId);
    if (!deck) return res.status(404).json({ message: '卡组不存在' });
    // 与战队一致：只能共享自己拥有的卡组，超级管理员例外
    if (deck.owner.toString() !== req.user._id.toString() && req.user.role !== 'superadmin') {
      return res.status(403).json({ message: '您只能共享自己的卡组' });
    }

    if (!access.shop.sharedDecks) access.shop.sharedDecks = [];
    const alreadyShared = access.shop.sharedDecks.some(
      sd => sd.deck && sd.deck.toString() === deckId
    );
    if (alreadyShared) return res.status(400).json({ message: '该卡组已在店铺共享列表中' });

    access.shop.sharedDecks.push({
      deck: deckId,
      addedBy: req.user._id,
      isAvailable: true
    });
    await access.shop.save();

    res.status(201).json({ success: true, message: '卡组已添加到店铺共享' });
  } catch (error) {
    console.error('添加店铺共享卡组错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   DELETE /api/shop-decks/:shopId/decks/:deckId
// @desc    从店铺共享移除卡组
// @access  Private（店主 / 管理员工 / 添加者）
router.delete('/:shopId/decks/:deckId', protect, async (req, res) => {
  try {
    const { shopId, deckId } = req.params;
    const access = await checkShopAccess(req.user, shopId);
    if (!access.exists) return res.status(404).json({ message: '店铺不存在' });

    const sharedDecks = access.shop.sharedDecks || [];
    const index = sharedDecks.findIndex(sd => sd.deck && sd.deck.toString() === deckId);
    if (index === -1) return res.status(404).json({ message: '该卡组不在店铺共享列表中' });

    const shared = sharedDecks[index];
    const isAdder = shared.addedBy && shared.addedBy.toString() === req.user._id.toString();
    if (!access.isManager && !isAdder) {
      return res.status(403).json({ message: '您没有权限移除该卡组' });
    }
    if (!shared.isAvailable) {
      return res.status(400).json({ message: '该卡组正在被借用，无法移除' });
    }

    sharedDecks.splice(index, 1);
    await access.shop.save();

    res.json({ success: true, message: '卡组已从店铺共享移除' });
  } catch (error) {
    console.error('移除店铺共享卡组错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/shop-decks/:shopId/deck-borrow-requests
// @desc    创建卡组借用申请（玩家）
// @access  Private
router.post('/:shopId/deck-borrow-requests', protect, [
  body('deckId').notEmpty().withMessage('卡组ID不能为空')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { shopId } = req.params;
    const { deckId, note, returnDate } = req.body;
    const access = await checkShopAccess(req.user, shopId);
    if (!access.exists) return res.status(404).json({ message: '店铺不存在' });
    if (!access.shop.settings?.isPublic && !access.isInsider) {
      return res.status(403).json({ message: '该店铺未公开共享内容' });
    }

    const shared = (access.shop.sharedDecks || []).find(
      sd => sd.deck && sd.deck.toString() === deckId
    );
    if (!shared) return res.status(400).json({ message: '该卡组不在店铺共享列表中' });
    if (!shared.isAvailable) return res.status(400).json({ message: '该卡组当前已被借用' });

    // 同一用户对该卡组已有待处理申请时不重复提交
    const pending = (access.shop.deckBorrowRequests || []).some(
      r => r.deck && r.deck.toString() === deckId &&
           r.requestedBy && r.requestedBy.toString() === req.user._id.toString() &&
           r.status === 'pending'
    );
    if (pending) return res.status(400).json({ message: '您已有该卡组的待处理借用申请' });

    const deck = await Deck.findById(deckId);
    if (!deck) return res.status(404).json({ message: '卡组不存在' });

    if (!access.shop.deckBorrowRequests) access.shop.deckBorrowRequests = [];
    access.shop.deckBorrowRequests.push({
      deck: deckId,
      deckName: deck.name,
      requestedBy: req.user._id,
      requestDate: new Date(),
      status: 'pending',
      returnDate: returnDate ? new Date(returnDate) : undefined,
      note: note || ''
    });
    await access.shop.save();

    // 通知店主
    const Notification = require('../models/Notification');
    if (access.shop.owner && access.shop.owner.toString() !== req.user._id.toString()) {
      await new Notification({
        recipient: access.shop.owner,
        type: 'system',
        title: '新的卡组借用申请',
        content: `${req.user.username} 申请借用店铺卡组「${deck.name}」`,
        data: { shopId: access.shop._id }
      }).save();
    }

    res.status(201).json({ success: true, message: '借用申请已提交，等待店主处理' });
  } catch (error) {
    console.error('创建店铺卡组借用申请错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/shop-decks/:shopId/deck-borrow-requests
// @desc    获取借用申请列表（店主/管理员工）
// @access  Private
router.get('/:shopId/deck-borrow-requests', protect, async (req, res) => {
  try {
    const { shopId } = req.params;
    const { status } = req.query;
    const access = await checkShopAccess(req.user, shopId);
    if (!access.exists) return res.status(404).json({ message: '店铺不存在' });
    if (!access.isManager) return res.status(403).json({ message: '您没有权限查看借用申请' });

    let requests = access.shop.deckBorrowRequests || [];
    if (status && status !== 'all') requests = requests.filter(r => r.status === status);

    const userMap = await loadUserBrief([
      ...requests.map(r => r.requestedBy),
      ...requests.map(r => r.handledBy)
    ]);
    // 批量取回卡组详情，供前端展示封面缩略图（与战队借用申请一致）
    const deckIds = requests.map(r => r.deck).filter(Boolean);
    const decks = deckIds.length
      ? await Deck.find({ _id: { $in: deckIds } }).lean()
      : [];
    const deckById = new Map(decks.map(d => [d._id.toString(), d]));

    const enriched = requests.map(request => ({
      _id: request._id,
      deck: request.deck ? (deckById.get(request.deck.toString()) || request.deck) : null,
      deckName: request.deckName || deckById.get(request.deck?.toString())?.name || '未知卡组',
      requestedBy: request.requestedBy
        ? (userMap[request.requestedBy.toString()] || request.requestedBy)
        : undefined,
      requestDate: request.requestDate,
      status: request.status,
      handledBy: request.handledBy
        ? (userMap[request.handledBy.toString()] || request.handledBy)
        : undefined,
      handledDate: request.handledDate,
      returnDate: request.returnDate,
      note: request.note
    }));
    enriched.sort((a, b) => new Date(b.requestDate) - new Date(a.requestDate));

    res.json({ success: true, data: enriched });
  } catch (error) {
    console.error('获取店铺卡组借用申请错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/shop-decks/:shopId/deck-borrow-requests/:requestId/handle
// @desc    处理借用申请（批准/拒绝）
// @access  Private（店主 / 管理员工）
router.post('/:shopId/deck-borrow-requests/:requestId/handle', protect, async (req, res) => {
  try {
    const { shopId, requestId } = req.params;
    const { action } = req.body;
    if (!['approve', 'reject'].includes(action)) {
      return res.status(400).json({ message: '无效的操作' });
    }

    const access = await checkShopAccess(req.user, shopId);
    if (!access.exists) return res.status(404).json({ message: '店铺不存在' });
    if (!access.isManager) return res.status(403).json({ message: '您没有权限处理借用申请' });

    const requests = access.shop.deckBorrowRequests || [];
    const index = requests.findIndex(r => r._id.toString() === requestId);
    if (index === -1) return res.status(404).json({ message: '借用申请不存在' });

    const request = requests[index];
    if (request.status !== 'pending') {
      return res.status(400).json({ message: '该申请已被处理过了' });
    }
    request.handledBy = req.user._id;
    request.handledDate = new Date();

    if (action === 'approve') {
      const shared = (access.shop.sharedDecks || []).find(
        sd => sd.deck && sd.deck.toString() === request.deck.toString() && sd.isAvailable
      );
      if (!shared) return res.status(400).json({ message: '该卡组已不可用' });

      shared.isAvailable = false;
      shared.borrowedBy = request.requestedBy;
      shared.borrowedAt = new Date();
      shared.returnDate = request.returnDate;

      if (!access.shop.deckBorrowRecords) access.shop.deckBorrowRecords = [];
      access.shop.deckBorrowRecords.push({
        deck: request.deck,
        deckName: request.deckName,
        borrowedBy: request.requestedBy,
        borrowedAt: new Date(),
        returnDate: request.returnDate,
        status: 'borrowed',
        note: request.note
      });
      request.status = 'approved';
    } else {
      request.status = 'rejected';
    }
    await access.shop.save();

    if (request.requestedBy && request.requestedBy.toString() !== req.user._id.toString()) {
      const Notification = require('../models/Notification');
      await new Notification({
        recipient: request.requestedBy,
        type: 'system',
        title: action === 'approve' ? '卡组借用申请已批准' : '卡组借用申请已拒绝',
        content: `您申请的店铺卡组「${request.deckName}」${action === 'approve' ? '已被批准' : '已被拒绝'}`,
        data: { shopId: access.shop._id }
      }).save();
    }

    res.json({
      success: true,
      message: action === 'approve' ? '借用已批准，卡组已借出' : '借用已拒绝'
    });
  } catch (error) {
    console.error('处理店铺卡组借用申请错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/shop-decks/:shopId/deck-borrow-records
// @desc    获取借用记录（店主/管理员工）
// @access  Private
router.get('/:shopId/deck-borrow-records', protect, async (req, res) => {
  try {
    const { shopId } = req.params;
    const { status } = req.query;
    const access = await checkShopAccess(req.user, shopId);
    if (!access.exists) return res.status(404).json({ message: '店铺不存在' });
    if (!access.isManager) return res.status(403).json({ message: '您没有权限查看借用记录' });

    let records = access.shop.deckBorrowRecords || [];
    if (status && status !== 'all') records = records.filter(r => r.status === status);

    const userMap = await loadUserBrief(records.map(r => r.borrowedBy));
    // 批量取回卡组详情，供前端展示封面缩略图（与战队借用记录一致）
    const deckIds = records.map(r => r.deck).filter(Boolean);
    const decks = deckIds.length
      ? await Deck.find({ _id: { $in: deckIds } }).lean()
      : [];
    const deckById = new Map(decks.map(d => [d._id.toString(), d]));

    const enriched = records.map(record => ({
      _id: record._id,
      deck: record.deck ? (deckById.get(record.deck.toString()) || record.deck) : null,
      deckName: record.deckName || deckById.get(record.deck?.toString())?.name || '未知卡组',
      borrowedBy: record.borrowedBy
        ? (userMap[record.borrowedBy.toString()] || record.borrowedBy)
        : undefined,
      borrowedAt: record.borrowedAt,
      returnedAt: record.returnedAt,
      returnDate: record.returnDate,
      status: record.status,
      note: record.note
    }));
    enriched.sort((a, b) => new Date(b.borrowedAt) - new Date(a.borrowedAt));

    res.json({ success: true, data: enriched });
  } catch (error) {
    console.error('获取店铺卡组借用记录错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/shop-decks/:shopId/deck-borrow-records/:recordId/return
// @desc    归还卡组
// @access  Private（借用人 / 店主 / 管理员工）
router.post('/:shopId/deck-borrow-records/:recordId/return', protect, async (req, res) => {
  try {
    const { shopId, recordId } = req.params;
    const access = await checkShopAccess(req.user, shopId);
    if (!access.exists) return res.status(404).json({ message: '店铺不存在' });

    const records = access.shop.deckBorrowRecords || [];
    const index = records.findIndex(r => r._id.toString() === recordId);
    if (index === -1) return res.status(404).json({ message: '借用记录不存在' });

    const record = records[index];
    if (record.status !== 'borrowed') return res.status(400).json({ message: '该卡组已归还' });
    const isBorrower = record.borrowedBy && record.borrowedBy.toString() === req.user._id.toString();
    if (!isBorrower && !access.isManager) {
      return res.status(403).json({ message: '只有借用人或店铺管理员可以归还卡组' });
    }

    record.status = 'returned';
    record.returnedAt = new Date();

    const shared = (access.shop.sharedDecks || []).find(
      sd => sd.deck && sd.deck.toString() === record.deck.toString()
    );
    if (shared) {
      shared.isAvailable = true;
      shared.borrowedBy = undefined;
      shared.borrowedAt = undefined;
      shared.returnDate = undefined;
    }
    await access.shop.save();

    res.json({ success: true, message: '卡组已归还' });
  } catch (error) {
    console.error('归还店铺卡组错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/shop-decks/:shopId/decks/my-borrows
// @desc    我借用的店铺卡组
// @access  Private
router.get('/:shopId/decks/my-borrows', protect, async (req, res) => {
  try {
    const { shopId } = req.params;
    const access = await checkShopAccess(req.user, shopId);
    if (!access.exists) return res.status(404).json({ message: '店铺不存在' });

    const myBorrows = (access.shop.sharedDecks || []).filter(
      sd => sd.borrowedBy && sd.borrowedBy.toString() === req.user._id.toString()
    );
    // 同时取当前用户未归还的借用记录，把 recordId 一并返回，供借用者自行归还
    // （借用者无权访问需管理权限的 deck-borrow-records 列表）。
    const myActiveRecords = (access.shop.deckBorrowRecords || []).filter(
      r => r.status === 'borrowed' && r.borrowedBy && r.borrowedBy.toString() === req.user._id.toString()
    );
    const decks = await Deck.find({ _id: { $in: myBorrows.map(b => b.deck) } });
    const enriched = decks.map(deck => {
      const info = myBorrows.find(si => si.deck && si.deck.toString() === deck._id.toString());
      const record = myActiveRecords.find(r => r.deck && r.deck.toString() === deck._id.toString());
      return {
        ...deck.toObject(),
        borrowedAt: info?.borrowedAt,
        returnDate: info?.returnDate,
        borrowRecordId: record?._id?.toString() || null
      };
    });

    res.json({ success: true, data: enriched });
  } catch (error) {
    console.error('获取我的店铺卡组借用错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

module.exports = router;
