const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const { withLock, rateLimit, redeemLimiter, executeTransaction, atomicUpdate } = require('../middleware/concurrencyControl');
const PlatformStoreItem = require('../models/PlatformStoreItem');
const PlatformStoreRedemption = require('../models/PlatformStoreRedemption');
const { broadcast } = require('../utils/eventBus');
const User = require('../models/User');
const Team = require('../models/Team');
const InventoryItem = require('../models/Inventory');
const UserInventory = require('../models/UserInventory');
const Backpack = require('../models/Backpack');
const InviteCode = require('../models/InviteCode');
const { generateInviteCode, normalizeInviteCode } = require('../utils/inviteCode');

// 默认邀请码有效期（30 天）
const INVITE_CODE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

async function generateUniqueInviteCode(session) {
  let code;
  let attempts = 0;
  do {
    code = generateInviteCode();
    attempts++;
    const [inBackpack, inInviteCodes] = await Promise.all([
      Backpack.findOne({ redemptionCode: code }).session(session),
      InviteCode.findOne({ code }).session(session)
    ]);
    if (!inBackpack && !inInviteCodes) return code;
  } while (attempts < 20);
  throw new Error('无法生成唯一邀请码');
}

function generateRedemptionCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 16; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
    if ((i + 1) % 4 === 0 && i !== 15) {
      code += '-';
    }
  }
  return code;
}

async function generateUniqueCode() {
  let code;
  let attempts = 0;
  do {
    code = generateRedemptionCode();
    attempts++;
  } while (await Backpack.findOne({ redemptionCode: code }) && attempts < 10);
  
  if (attempts >= 10) {
    throw new Error('无法生成唯一兑换码');
  }
  
  return code;
}

const PHYSICAL_ITEM_TYPES = ['physical_item', 'digital_item', 'coupon', 'membership'];

// @route   GET /api/platform-store
// @desc    获取所有有效的商店物品
// @access  Public
router.get('/', async (req, res) => {
  try {
    const now = new Date();
    
    const items = await PlatformStoreItem.find({
      isActive: true,
      $and: [
        { $or: [{ validFrom: { $exists: false } }, { validFrom: { $lte: now } }] },
        { $or: [{ validUntil: { $exists: false } }, { validUntil: { $gte: now } }] }
      ]
    })
      .sort({ sortOrder: 1, createdAt: -1 })
      .populate('inventoryItem')
      .limit(500)
      .lean();

    res.json({
      success: true,
      data: items
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// @route   GET /api/platform-store/admin/all
// @desc    获取所有商店物品（管理员）
// @access  Private/Admin
router.get('/admin/all', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const items = await PlatformStoreItem.find()
      .sort({ sortOrder: 1, createdAt: -1 })
      .populate('inventoryItem')
      .populate('createdBy', 'username email uid')
      .limit(1000)
      .lean();

    res.json({
      success: true,
      data: items
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// @route   GET /api/platform-store/admin/invite-codes
// @desc    获取邀请码列表与统计（管理员）
// @access  Private/Admin
router.get('/admin/invite-codes', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const now = new Date();
    // 将已过期的未使用邀请码标记为 expired
    await InviteCode.updateMany(
      { status: 'unused', expiresAt: { $ne: null, $lte: now } },
      { $set: { status: 'expired' } }
    );

    const { status, search } = req.query;
    const query = {};
    if (status && ['unused', 'used', 'expired', 'revoked'].includes(status)) {
      query.status = status;
    }
    if (typeof search === 'string' && search.trim()) {
      query.code = normalizeInviteCode(search.trim());
    }

    const [codes, stats] = await Promise.all([
      InviteCode.find(query)
        .populate('createdBy', 'username email uid')
        .populate('usedBy', 'username email uid')
        .populate('storeItem', 'itemName')
        .sort({ createdAt: -1 })
        .limit(500)
        .lean(),
      InviteCode.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ])
    ]);

    const summary = { unused: 0, used: 0, expired: 0, revoked: 0, total: 0 };
    stats.forEach(s => {
      if (summary[s._id] !== undefined) summary[s._id] = s.count;
      summary.total += s.count;
    });

    res.json({ success: true, data: codes, summary });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// @route   POST /api/platform-store/admin/invite-codes/:id/revoke
// @desc    撤销未使用的邀请码（管理员）
// @access  Private/Admin
router.post('/admin/invite-codes/:id/revoke', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const code = await InviteCode.findOneAndUpdate(
      { _id: req.params.id, status: 'unused' },
      { $set: { status: 'revoked', revokedAt: new Date() } },
      { new: true }
    );
    if (!code) {
      return res.status(400).json({ success: false, message: '邀请码不存在或已使用/撤销' });
    }
    await Backpack.updateOne({ _id: code.backpackItem }, { $set: { status: 'expired' } });
    broadcast({ type: 'sync', resource: 'platformStoreInviteCode', id: String(code._id) });
    res.json({ success: true, message: '邀请码已撤销', data: code });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// @route   GET /api/platform-store/:id
// @desc    获取单个商店物品详情
// @access  Public
router.get('/:id', async (req, res) => {
  try {
    const item = await PlatformStoreItem.findById(req.params.id).populate('inventoryItem');

    if (!item) {
      return res.status(404).json({ success: false, message: '物品不存在' });
    }

    res.json({
      success: true,
      data: item
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// @route   POST /api/platform-store
// @desc    创建商店物品
// @access  Private/Admin
router.post('/', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const { itemName, description, itemType, currencyType, price, allowedFor, inventoryItem, stock, itemQuantity, limitPerUser, validFrom, validUntil, isActive, sortOrder, image, tags } = req.body;

    const storeItem = await PlatformStoreItem.create({
      itemName,
      description,
      itemType,
      currencyType,
      price,
      allowedFor,
      inventoryItem,
      stock,
      itemQuantity,
      limitPerUser,
      validFrom,
      validUntil,
      isActive,
      sortOrder,
      image,
      tags,
      createdBy: req.user._id
    });

    const populatedItem = await PlatformStoreItem.findById(storeItem._id)
      .populate('inventoryItem')
      .populate('createdBy', 'username email uid');

    broadcast({ type: 'sync', resource: 'platformStoreItem', id: String(storeItem._id) });
    res.status(201).json({
      success: true,
      data: populatedItem,
      message: '物品创建成功'
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// @route   PUT /api/platform-store/:id
// @desc    更新商店物品
// @access  Private/Admin
router.put('/:id', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const item = await PlatformStoreItem.findById(req.params.id);

    if (!item) {
      return res.status(404).json({ success: false, message: '物品不存在' });
    }

    const { itemName, description, itemType, currencyType, price, allowedFor, inventoryItem, stock, itemQuantity, limitPerUser, validFrom, validUntil, isActive, sortOrder, image, tags } = req.body;

    if (itemName !== undefined) item.itemName = itemName;
    if (description !== undefined) item.description = description;
    if (itemType !== undefined) item.itemType = itemType;
    if (currencyType !== undefined) item.currencyType = currencyType;
    if (price !== undefined) item.price = price;
    if (allowedFor !== undefined) item.allowedFor = allowedFor;
    if (inventoryItem !== undefined) item.inventoryItem = inventoryItem;
    if (stock !== undefined) item.stock = stock;
    if (itemQuantity !== undefined) item.itemQuantity = itemQuantity;
    if (limitPerUser !== undefined) item.limitPerUser = limitPerUser;
    if (validFrom !== undefined) item.validFrom = validFrom;
    if (validUntil !== undefined) item.validUntil = validUntil;
    if (isActive !== undefined) item.isActive = isActive;
    if (sortOrder !== undefined) item.sortOrder = sortOrder;
    if (image !== undefined) item.image = image;
    if (tags !== undefined) item.tags = tags;

    await item.save();

    const populatedItem = await PlatformStoreItem.findById(item._id)
      .populate('inventoryItem')
      .populate('createdBy', 'username email uid');

    broadcast({ type: 'sync', resource: 'platformStoreItem', id: String(item._id) });
    res.json({
      success: true,
      data: populatedItem,
      message: '物品更新成功'
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// @route   DELETE /api/platform-store/:id
// @desc    删除商店物品
// @access  Private/Admin
router.delete('/:id', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const item = await PlatformStoreItem.findById(req.params.id);

    if (!item) {
      return res.status(404).json({ success: false, message: '物品不存在' });
    }

    await item.deleteOne();

    broadcast({ type: 'delete', resource: 'platformStoreItem', id: req.params.id });
    res.json({
      success: true,
      message: '物品删除成功'
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// @route   POST /api/platform-store/:id/redeem
// @desc    兑换商店物品（高并发安全版本）
// @access  Private
router.post('/:id/redeem', protect, rateLimit(redeemLimiter), async (req, res) => {
  try {
    const quantity = Number(req.body.quantity ?? 1);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      return res.status(400).json({ success: false, message: '兑换数量必须是 1～10 的整数' });
    }
    const storeItemId = req.params.id;
    const userId = req.user._id;

    // 使用分布式锁确保并发安全
    const result = await withLock(`redeem:${userId}:${storeItemId}`, async () => {
      // 使用事务确保数据一致性
      return await executeTransaction(async (session) => {
        // 获取商店物品并锁定
        const storeItem = await PlatformStoreItem.findById(storeItemId).session(session);

        if (!storeItem) {
          throw new Error('物品不存在');
        }

        if (!storeItem.isActive) {
          throw new Error('物品已下架');
        }

        if (!storeItem.isValid()) {
          throw new Error('物品不在有效期内');
        }
        
        // 检查商品是否允许个人兑换
        const allowedFor = storeItem.allowedFor || 'both';
        if (allowedFor !== 'both' && allowedFor !== 'personal') {
          throw new Error('该商品不支持个人兑换');
        }
        if (storeItem.itemType === 'invite_code' && allowedFor !== 'personal') {
          throw new Error('邀请码商品仅支持个人兑换');
        }

        // 检查库存
        if (storeItem.stock !== -1 && storeItem.redeemedCount + quantity > storeItem.stock) {
          throw new Error('库存不足');
        }

        // 检查用户限购
        if (storeItem.limitPerUser !== -1) {
          const userRedemptions = await PlatformStoreRedemption.countDocuments({
            userId, 
            storeItem: storeItemId
          }).session(session);
          
          if (userRedemptions + quantity > storeItem.limitPerUser) {
            throw new Error('已达到个人限购数量');
          }
        }

        const totalCost = storeItem.price * quantity;

        // 获取用户并锁定
        const user = await User.findById(userId).session(session);

        if (!user) {
          throw new Error('用户不存在');
        }

        // 检查并扣除货币：使用带余额条件的原子更新，防止并发/事务降级下扣成负数
        const currencyField = storeItem.currencyType === 'points' ? 'points' : 'coins';
        const insufficientMessage = storeItem.currencyType === 'points' ? '积分不足' : '星币不足';
        const updatedUser = await User.findOneAndUpdate(
          { _id: userId, [currencyField]: { $gte: totalCost } },
          { $inc: { [currencyField]: -totalCost } },
          { new: true, session }
        );
        if (!updatedUser) throw new Error(insufficientMessage);
        user[currencyField] = updatedUser[currencyField];

        const actualItemQuantity = (storeItem.itemQuantity || 1) * quantity;
        let userInventoryItem = null;
        let backpackItem = null;
        let inviteCodes = [];

        if (storeItem.itemType === 'inventory_item' && storeItem.inventoryItem) {
          const templateItem = await InventoryItem.findById(storeItem.inventoryItem).session(session);
          if (templateItem) {
            // 已持有该卡时用 upsert + $inc，避免违反 (userId, inventoryItemId) 唯一索引
            const upserted = await UserInventory.findOneAndUpdate(
              { userId, inventoryItemId: templateItem._id },
              {
                $inc: { quantity: actualItemQuantity },
                $setOnInsert: {
                  userId,
                  inventoryItemId: templateItem._id,
                  addedBy: userId,
                  acquisitionSource: 'platform_store',
                  value: storeItem.price || 0
                }
              },
              { new: true, upsert: true, session }
            );
            userInventoryItem = Array.isArray(upserted) ? upserted[0] : upserted;
          }
        } else if (storeItem.itemType === 'points') {
          await User.findByIdAndUpdate(
            userId,
            { $inc: { points: (storeItem.price * quantity) * (storeItem.itemQuantity || 1) } },
            { new: true, session }
          );
        } else if (storeItem.itemType === 'exp') {
          // 处理经验值
          const expToAdd = (storeItem.price * quantity) * (storeItem.itemQuantity || 1);
          
          // 直接操作经验值，不使用addExp方法（避免事务问题）
          if (user.level < 100 && expToAdd > 0) {
            user.exp += expToAdd;
            // 检查是否升级，上限100级
            while (user.exp >= 100 && user.level < 100) {
              user.exp -= 100;
              user.level += 1;
            }
            // 使用事务保存
            await user.save({ session });
          }
        } else if (storeItem.itemType === 'coins') {
          await User.findByIdAndUpdate(
            userId,
            { $inc: { coins: (storeItem.price * quantity) * (storeItem.itemQuantity || 1) } },
            { new: true, session }
          );
        } else if (storeItem.itemType === 'invite_code') {
          // 每个邀请码独立成一条背包记录与一条 InviteCode 记录，保证一次性可核销
          const codeCount = Math.min(actualItemQuantity, 100);
          const expiresAt = storeItem.validUntil ? new Date(storeItem.validUntil) : new Date(Date.now() + INVITE_CODE_TTL_MS);
          const createdCodes = [];
          for (let i = 0; i < codeCount; i++) {
            const code = await generateUniqueInviteCode(session);
            const [bp] = await Backpack.create([{
              userId,
              storeItemId: storeItem._id,
              itemName: storeItem.itemName,
              itemDescription: storeItem.description || '分享给新用户，注册时填入此邀请码',
              redemptionCode: code,
              itemType: 'invite_code',
              quantity: 1,
              expirationDate: expiresAt,
              acquiredFrom: 'platform_store',
              additionalInfo: {
                originalPrice: storeItem.price,
                currencyType: storeItem.currencyType,
                kind: 'invite_code'
              }
            }], { session });
            await InviteCode.create([{
              code,
              storeItem: storeItem._id,
              backpackItem: bp._id,
              createdBy: userId,
              status: 'unused',
              expiresAt
            }], { session });
            createdCodes.push(code);
            if (i === 0) backpackItem = bp;
          }
          inviteCodes = createdCodes;
          console.log('[兑换] 邀请码生成:', { count: createdCodes.length, userId: String(userId) });
        } else if (PHYSICAL_ITEM_TYPES.includes(storeItem.itemType) || storeItem.isPhysical) {
          console.log('[兑换] 物品进入背包逻辑:', {
            itemType: storeItem.itemType,
            isPhysical: storeItem.isPhysical,
            itemName: storeItem.itemName
          });
          const redemptionCode = await generateUniqueCode();
          let expirationDate = null;
          if (storeItem.validUntil) {
            expirationDate = new Date(storeItem.validUntil);
            expirationDate.setDate(expirationDate.getDate() + 90);
          }
          
          backpackItem = await Backpack.create([{
            userId,
            storeItemId: storeItem._id,
            itemName: storeItem.itemName,
            itemDescription: storeItem.description,
            redemptionCode,
            itemType: storeItem.itemType === 'physical_item' ? 'physical' : 
                      storeItem.itemType === 'digital_item' ? 'digital' :
                      storeItem.itemType === 'coupon' ? 'coupon' :
                      storeItem.itemType === 'membership' ? 'membership' : 'other',
            quantity: actualItemQuantity,
            expirationDate,
            acquiredFrom: 'platform_store',
            additionalInfo: {
              originalPrice: storeItem.price,
              currencyType: storeItem.currencyType
            }
          }], { session });
          backpackItem = backpackItem[0];
        }

        // 原子更新已兑换数量
        await PlatformStoreItem.findByIdAndUpdate(
          storeItemId,
          { $inc: { redeemedCount: quantity } },
          { new: true, session }
        );

        // 创建兑换记录
        const redemption = await PlatformStoreRedemption.create([{
          userId,
          storeItem: storeItem._id,
          itemName: storeItem.itemName,
          currencyType: storeItem.currencyType,
          price: storeItem.price,
          quantity,
          userInventoryItem: userInventoryItem?._id || null,
          notes: backpackItem ? `兑换码已存入背包: ${backpackItem._id}` : '',
          status: 'completed'
        }], { session });

        // 获取最终的用户数据
        const finalUser = await User.findById(userId).session(session);

        return {
          redemption: redemption[0],
          user: {
            points: finalUser.points,
            coins: finalUser.coins
          },
          backpackItem: backpackItem ? {
            _id: backpackItem._id,
            redemptionCode: backpackItem.redemptionCode,
            itemName: backpackItem.itemName
          } : null,
          inviteCodes
        };
      });
    });

    // 填充关联数据（需要在事务外查询）
    const populatedRedemption = await PlatformStoreRedemption.findById(result.redemption._id)
      .populate('storeItem userInventoryItem');

    res.json({
      success: true,
      data: {
        redemption: populatedRedemption,
        user: result.user,
        backpackItem: result.backpackItem,
        inviteCodes: result.inviteCodes
      },
      message: result.inviteCodes.length ? '兑换成功，邀请码已存入背包' :
        result.backpackItem ? '兑换成功，兑换码已存入背包' : '兑换成功'
    });
  } catch (error) {
    console.error(error);
    res.status(400).json({ 
      success: false, 
      message: error.message || '兑换失败，请稍后再试' 
    });
  }
});

// @route   GET /api/platform-store/redemptions/my
// @desc    获取用户的兑换记录
// @access  Private
router.get('/redemptions/my', protect, async (req, res) => {
  try {
    const redemptions = await PlatformStoreRedemption.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .populate('storeItem userInventoryItem')
      .limit(200)
      .lean();

    res.json({
      success: true,
      data: redemptions
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// @route   POST /api/platform-store/:id/team-redeem
// @desc    战队兑换商店物品（队长使用）
// @access  Private
router.post('/:id/team-redeem', protect, rateLimit(redeemLimiter), async (req, res) => {
  try {
    const quantity = Number(req.body.quantity ?? 1);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      return res.status(400).json({ success: false, message: '兑换数量必须是 1～10 的整数' });
    }
    const { teamId } = req.body;
    const storeItemId = req.params.id;
    const userId = req.user._id;

    if (!teamId) {
      return res.status(400).json({ success: false, message: '战队ID是必填项' });
    }

    // 使用分布式锁确保并发安全
    const result = await withLock(`team-redeem:${teamId}:${storeItemId}`, async () => {
      // 使用事务确保数据一致性
      return await executeTransaction(async (session) => {
        // 获取战队并验证用户是否是队长
        const team = await Team.findById(teamId).session(session);
        
        if (!team) {
          throw new Error('战队不存在');
        }
        
        // 验证用户是否是队长
        if (String(team.owner) !== String(userId)) {
          throw new Error('只有战队队长可以执行此操作');
        }

        // 获取商店物品并锁定
        const storeItem = await PlatformStoreItem.findById(storeItemId).session(session);

        if (!storeItem) {
          throw new Error('物品不存在');
        }

        if (!storeItem.isActive) {
          throw new Error('物品已下架');
        }

        if (!storeItem.isValid()) {
          throw new Error('物品不在有效期内');
        }
        
        // 检查商品是否允许战队兑换
        const allowedFor = storeItem.allowedFor || 'both';
        if (allowedFor !== 'both' && allowedFor !== 'team') {
          throw new Error('该商品不支持战队兑换');
        }
        if (storeItem.itemType === 'invite_code') {
          throw new Error('邀请码商品仅支持个人兑换');
        }

        // 战队兑换只支持积分
        if (storeItem.currencyType !== 'points') {
          throw new Error('战队兑换只支持积分');
        }

        // 检查库存
        if (storeItem.stock !== -1 && storeItem.redeemedCount + quantity > storeItem.stock) {
          throw new Error('库存不足');
        }

        // 检查战队限购
        if (storeItem.limitPerUser !== -1) {
          const teamRedemptions = await PlatformStoreRedemption.countDocuments({
            teamId, 
            storeItem: storeItemId
          }).session(session);
          
          if (teamRedemptions + quantity > storeItem.limitPerUser) {
            throw new Error('已达到战队限购数量');
          }
        }

        const totalCost = storeItem.price * quantity;

        // 带余额条件的原子扣分，防止并发/事务降级下扣成负数
        const updatedTeam = await Team.findOneAndUpdate(
          { _id: teamId, currentPoints: { $gte: totalCost } },
          { $inc: { currentPoints: -totalCost } },
          { new: true, session }
        );
        if (!updatedTeam) throw new Error('战队积分不足');
        team.currentPoints = updatedTeam.currentPoints;

        const actualItemQuantity = (storeItem.itemQuantity || 1) * quantity;
        let userInventoryItem = null;
        let backpackItem = null;

        if (storeItem.itemType === 'inventory_item' && storeItem.inventoryItem) {
          const templateItem = await InventoryItem.findById(storeItem.inventoryItem).session(session);
          if (templateItem) {
            const upserted = await UserInventory.findOneAndUpdate(
              { userId, inventoryItemId: templateItem._id },
              {
                $inc: { quantity: actualItemQuantity },
                $setOnInsert: {
                  userId,
                  inventoryItemId: templateItem._id,
                  addedBy: userId,
                  acquisitionSource: 'team_platform_store',
                  value: storeItem.price || 0
                }
              },
              { new: true, upsert: true, session }
            );
            userInventoryItem = Array.isArray(upserted) ? upserted[0] : upserted;
          }
        } else if (storeItem.itemType === 'points') {
          await Team.findByIdAndUpdate(
            teamId,
            { $inc: { currentPoints: (storeItem.price * quantity) * (storeItem.itemQuantity || 1) } },
            { new: true, session }
          );
        } else if (PHYSICAL_ITEM_TYPES.includes(storeItem.itemType) || storeItem.isPhysical) {
          const redemptionCode = await generateUniqueCode();
          let expirationDate = null;
          if (storeItem.validUntil) {
            expirationDate = new Date(storeItem.validUntil);
            expirationDate.setDate(expirationDate.getDate() + 90);
          }
          
          backpackItem = await Backpack.create([{
            userId,
            storeItemId: storeItem._id,
            itemName: storeItem.itemName,
            itemDescription: storeItem.description,
            redemptionCode,
            itemType: storeItem.itemType === 'physical_item' ? 'physical' : 
                      storeItem.itemType === 'digital_item' ? 'digital' :
                      storeItem.itemType === 'coupon' ? 'coupon' :
                      storeItem.itemType === 'membership' ? 'membership' : 'other',
            quantity: actualItemQuantity,
            expirationDate,
            acquiredFrom: 'team_platform_store',
            additionalInfo: {
              originalPrice: storeItem.price,
              currencyType: storeItem.currencyType,
              teamId: teamId.toString()
            }
          }], { session });
          backpackItem = backpackItem[0];
        }

        // 原子更新已兑换数量
        await PlatformStoreItem.findByIdAndUpdate(
          storeItemId,
          { $inc: { redeemedCount: quantity } },
          { new: true, session }
        );

        // 创建兑换记录
        const redemption = await PlatformStoreRedemption.create([{
          teamId,
          userId,
          storeItem: storeItem._id,
          itemName: storeItem.itemName,
          currencyType: storeItem.currencyType,
          price: storeItem.price,
          quantity,
          userInventoryItem: userInventoryItem?._id || null,
          notes: backpackItem ? `兑换码已存入背包: ${backpackItem._id}` : '',
          status: 'completed'
        }], { session });

        // 获取最终的战队数据
        const finalTeam = await Team.findById(teamId).session(session);

        return {
          redemption: redemption[0],
          team: {
            currentPoints: finalTeam.currentPoints
          },
          backpackItem: backpackItem ? {
            _id: backpackItem._id,
            redemptionCode: backpackItem.redemptionCode,
            itemName: backpackItem.itemName
          } : null
        };
      });
    });

    // 填充关联数据（需要在事务外查询）
    const populatedRedemption = await PlatformStoreRedemption.findById(result.redemption._id)
      .populate('storeItem userInventoryItem');

    res.json({
      success: true,
      data: {
        redemption: populatedRedemption,
        team: result.team,
        backpackItem: result.backpackItem
      },
      message: result.backpackItem ? '战队兑换成功，兑换码已存入背包' : '战队兑换成功'
    });
  } catch (error) {
    console.error(error);
    res.status(400).json({ 
      success: false, 
      message: error.message || '战队兑换失败，请稍后再试' 
    });
  }
});

// @route   GET /api/platform-store/redemptions/team/:teamId
// @desc    获取战队的兑换记录
// @access  Private
router.get('/redemptions/team/:teamId', protect, async (req, res) => {
  try {
    const teamId = req.params.teamId;
    
    // 验证用户是否是战队队长
    const team = await Team.findById(teamId);
    
    if (!team) {
      return res.status(404).json({ success: false, message: '战队不存在' });
    }
    
    if (String(team.owner) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: '只有战队队长可以查看' });
    }

    const redemptions = await PlatformStoreRedemption.find({ teamId })
      .sort({ createdAt: -1 })
      .populate('storeItem userInventoryItem')
      .limit(200)
      .lean();

    res.json({
      success: true,
      data: redemptions
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

module.exports = router;
