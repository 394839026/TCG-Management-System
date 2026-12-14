const express = require('express');
const router = express.Router();
const Bounty = require('../models/Bounty');
const UserBounty = require('../models/UserBounty');
const User = require('../models/User');
const InventoryItem = require('../models/Inventory');
const Notification = require('../models/Notification');
const { protect, authorize } = require('../middleware/auth');
const { executeWithUserLock, withLock } = require('../middleware/concurrencyControl');
const { broadcast } = require('../utils/eventBus');
const { parsePagination } = require('../utils/pagination');

// 发布悬赏时从发布者账号扣除赏金；余额不足直接拒绝
async function deductResource(userId, currency, amount) {
  return executeWithUserLock(userId, async () => {
    const field = currency === 'points' ? 'points' : 'coins';
    const user = await User.findOne({ _id: userId, [field]: { $gte: amount } });
    if (!user) throw new Error(`余额不足，无法发布 ${amount} ${field}`);
    user[field] -= amount;
    await user.save();
    return user[field];
  });
}

// 确认完成发奖 / 取消退款
async function addResource(userId, currency, amount) {
  return executeWithUserLock(userId, async () => {
    const field = currency === 'points' ? 'points' : 'coins';
    const user = await User.findById(userId);
    if (!user) throw new Error('用户不存在');
    user[field] += amount;
    await user.save();
    return user[field];
  });
}

const ACTIVE_SHARE_STATUSES = ['accepted', 'in-progress', 'submitted', 'completed', 'claimed', 'rejected'];

// 批量买取各条目的接取 / 完成 / 剩余份额
function buildShareStats(bounty, shares = []) {
  if (bounty.type !== 'batch') return [];
  return (bounty.items || []).map((raw, index) => {
    const item = typeof raw.toObject === 'function' ? raw.toObject() : raw;
    const itemShares = shares.filter(share => (share.itemIndex || 0) === index && ACTIVE_SHARE_STATUSES.includes(share.status));
    const completed = itemShares.filter(share => ['completed', 'claimed'].includes(share.status)).length;
    return {
      ...item,
      index,
      taken: itemShares.length,
      completed,
      remaining: Math.max(0, (item.quantity || 1) - itemShares.length)
    };
  });
}

// 发放悬赏令的自定义奖励（道具入库存，徽章/称号入用户档案）
// 单项失败不影响其他奖励与奖励领取主流程，失败原因随响应返回便于排查
async function grantCustomRewards(userId, customRewards = []) {
  const results = [];

  for (const reward of customRewards) {
    const name = reward.name || '未命名奖励';
    const quantity = Math.max(1, Number(reward.quantity) || 1);

    try {
      if (reward.type === 'item' && reward.itemId) {
        const template = await InventoryItem.findById(reward.itemId);
        if (!template) {
          results.push({ type: 'item', name, status: 'failed', reason: '物品模板不存在' });
          continue;
        }

        const created = await InventoryItem.create({
          userId,
          isTemplate: false,
          sourceTemplateId: template._id,
          acquisitionSource: 'bounty',
          acquisitionDate: new Date(),
          itemName: template.itemName || name,
          itemNo: template.itemNo,
          itemCode: template.itemCode,
          rarity: template.rarity,
          gameType: template.gameType,
          itemType: template.itemType || 'card',
          quantity,
          value: template.value || 0,
          condition: template.condition,
          description: reward.description || template.description || '',
          tags: template.tags || [],
          images: template.images || [],
          runeCardInfo: template.runeCardInfo,
          cardProperty: template.cardProperty,
          colorIdentity: template.colorIdentity
        });

        results.push({ type: 'item', name: created.itemName, quantity, status: 'granted', itemId: created._id });
      } else if (['badge', 'title', 'other'].includes(reward.type)) {
        await User.findByIdAndUpdate(userId, {
          $push: {
            customRewards: {
              type: reward.type,
              name,
              description: reward.description || '',
              quantity,
              awardedAt: new Date(),
              source: 'bounty'
            }
          }
        });
        results.push({ type: reward.type, name, quantity, status: 'granted' });
      } else {
        results.push({ type: reward.type || 'unknown', name, status: 'skipped', reason: '奖励类型不支持或缺少物品 ID' });
      }
    } catch (error) {
      results.push({ type: reward.type || 'unknown', name, status: 'failed', reason: error.message });
    }
  }

  const granted = results.filter(r => r.status === 'granted');
  if (granted.length > 0) {
    try {
      await Notification.create({
        recipient: userId,
        type: 'system',
        title: '悬赏奖励已发放',
        content: `获得自定义奖励：${granted.map(r => `${r.name} ×${r.quantity || 1}`).join('、')}`,
        data: { source: 'bounty', rewards: granted }
      });
    } catch (error) {
      console.error('悬赏奖励通知发送失败:', error.message);
    }
  }

  return results;
}

// 检查用户是否符合悬赏令接取条件
async function checkEligibility(user, bounty) {
  const eligibility = bounty.eligibility;
  
  // 检查等级
  if (user.level < eligibility.minLevel || user.level > eligibility.maxLevel) {
    return { eligible: false, reason: '等级不符合要求' };
  }
  
  // 检查角色
  if (eligibility.requiredRoles && eligibility.requiredRoles.length > 0) {
    if (!eligibility.requiredRoles.includes(user.role)) {
      return { eligible: false, reason: '角色不符合要求' };
    }
  }
  
  // 检查排除用户
  if (eligibility.excludeUsers && eligibility.excludeUsers.some(id => id.toString() === user._id.toString())) {
    return { eligible: false, reason: '您无法接取此悬赏令' };
  }
  
  // 检查战队
  if (eligibility.requiredTeams && eligibility.requiredTeams.length > 0) {
    const userTeamIds = user.teams?.map(t => t.toString() || t) || [];
    const hasRequiredTeam = eligibility.requiredTeams.some(teamId => 
      userTeamIds.includes(teamId.toString())
    );
    if (!hasRequiredTeam) {
      return { eligible: false, reason: '需要加入指定战队' };
    }
  }
  
  // 检查参与人数限制
  if (eligibility.maxParticipants > 0) {
    const participantCount = await UserBounty.countDocuments({
      bountyId: bounty._id,
      status: { $in: ['accepted', 'in-progress', 'completed', 'claimed'] }
    });
    if (participantCount >= eligibility.maxParticipants) {
      return { eligible: false, reason: '参与人数已满' };
    }
  }
  
  // 检查是否已接取
  if (eligibility.onePerUser) {
    const existing = await UserBounty.findOne({
      userId: user._id,
      bountyId: bounty._id,
      status: { $in: ['accepted', 'in-progress', 'completed', 'claimed'] }
    });
    if (existing) {
      return { eligible: false, reason: '每人只能接取一次' };
    }
  }
  
  return { eligible: true };
}

// ==============================================
// 用户端接口
// ==============================================

// 获取所有可用的悬赏令
router.get('/', protect, async (req, res) => {
  try {
    const now = new Date();
    
    // 获取激活的悬赏令
    const bounties = await Bounty.find({
      isActive: true,
      validFrom: { $lte: now },
      $or: [
        { validUntil: { $exists: false } },
        { validUntil: { $gte: now } }
      ]
    })
    .sort({ isFeatured: -1, sortOrder: 1, createdAt: -1 })
    .populate('createdBy', 'username avatar');
    
    // 获取全部参与份额（批量买取同一用户可能有多条）
    const allShares = await UserBounty.find({ bountyId: { $in: bounties.map(b => b._id) } }).lean();
    const sharesByBounty = new Map();
    const userSharesByBounty = new Map();
    allShares.forEach(share => {
      const key = share.bountyId.toString();
      if (!sharesByBounty.has(key)) sharesByBounty.set(key, []);
      sharesByBounty.get(key).push(share);
      if (share.userId.toString() === req.user._id.toString()) {
        if (!userSharesByBounty.has(key)) userSharesByBounty.set(key, []);
        userSharesByBounty.get(key).push(share);
      }
    });

    // 检查每个悬赏令的资格并组合数据
    const result = [];
    for (const bounty of bounties) {
      const key = bounty._id.toString();
      const userShares = userSharesByBounty.get(key) || [];
      const userProgress = userShares[userShares.length - 1] || null;
      const eligibility = await checkEligibility(req.user, bounty);
      const shareStats = buildShareStats(bounty, sharesByBounty.get(key) || []);

      result.push({
        ...bounty.toObject(),
        userProgress: userProgress || null,
        userShares,
        shareStats,
        eligible: eligibility.eligible && (bounty.type !== 'batch' || shareStats.some(x => x.remaining > 0)),
        eligibilityReason: bounty.type === 'batch' && shareStats.every(x => x.remaining <= 0)
          ? '所有份额已被接取'
          : eligibility.reason
      });
    }
    
    res.json({
      success: true,
      data: result
    });
  } catch (error) {
    console.error('获取悬赏令失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 获取我的悬赏令
router.get('/my', protect, async (req, res) => {
  try {
    const userBounties = await UserBounty.find({ userId: req.user._id })
      .populate('bountyId')
      .sort({ createdAt: -1 });
    
    res.json({
      success: true,
      data: userBounties
    });
  } catch (error) {
    console.error('获取我的悬赏令失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 接取悬赏令
router.post('/:bountyId/accept', protect, async (req, res) => {
  try {
    const bounty = await Bounty.findById(req.params.bountyId);
    if (!bounty) {
      return res.status(404).json({ message: '悬赏令不存在' });
    }
    if (['buyout', 'batch'].includes(bounty.type) && bounty.createdBy?.toString() === req.user._id.toString()) {
      return res.status(400).json({ message: '不能接取自己发布的悬赏' });
    }
    
    const now = new Date();
    if (!bounty.isActive || 
        bounty.validFrom > now || 
        (bounty.validUntil && bounty.validUntil < now)) {
      return res.status(400).json({ message: '悬赏令不可用' });
    }
    
    // 检查资格
    const eligibility = await checkEligibility(req.user, bounty);
    if (!eligibility.eligible) {
      return res.status(400).json({ message: eligibility.reason });
    }
    
    // 批量买取：按条目接取份额，同一玩家与不同玩家都可接取多份
    if (bounty.type === 'batch') {
      const result = await withLock(`bounty:accept:${bounty._id}`, async () => {
        const itemIndex = Number(req.body.itemIndex);
        const item = bounty.items?.[itemIndex];
        if (!Number.isInteger(itemIndex) || !item) {
          return { status: 400, message: '请选择要接取的卡牌条目' };
        }
        const shares = await UserBounty.find({ bountyId: bounty._id, itemIndex }).lean();
        const taken = shares.filter(x => ACTIVE_SHARE_STATUSES.includes(x.status)).length;
        if (taken >= (item.quantity || 1)) {
          return { status: 400, message: '该卡片的份额已被接完' };
        }
        const seq = shares.filter(x => x.userId.toString() === req.user._id.toString()).length + 1;
        const share = await UserBounty.create({
          userId: req.user._id,
          bountyId: bounty._id,
          itemIndex,
          shareQuantity: 1,
          shareReward: item.unitReward || 0,
          currency: bounty.escrow.currency,
          shareSeq: seq,
          status: 'accepted',
          acceptedAt: now,
          ...(bounty.timeLimit ? { expiresAt: new Date(now.getTime() + bounty.timeLimit * 60 * 60 * 1000) } : {})
        });
        await Bounty.findByIdAndUpdate(bounty._id, { $inc: { totalParticipants: 1 } });
        return { status: 200, message: `已接取「${item.cardName || '卡牌'}」的第 ${seq} 份，请联系发布者完成线下交易`, data: share };
      });
      return res.status(result.status).json(result.status === 200
        ? { success: true, message: result.message, data: result.data }
        : { message: result.message });
    }

    // 检查是否已接取
    let userBounty = await UserBounty.findOne({
      userId: req.user._id,
      bountyId: bounty._id
    });
    
    if (userBounty) {
      if (['accepted', 'in-progress', 'completed'].includes(userBounty.status)) {
        return res.status(400).json({ message: '您已接取此悬赏令' });
      }
      if (userBounty.status === 'claimed') {
        return res.status(400).json({ message: '您已完成此悬赏令' });
      }
    }
    
    // 实体单卡买取只允许一名接取者
    if (bounty.type === 'buyout') {
      const taken = await UserBounty.countDocuments({
        bountyId: bounty._id,
        status: { $in: ['accepted', 'in-progress', 'submitted', 'completed', 'claimed'] },
        userId: { $ne: req.user._id }
      });
      if (taken > 0) return res.status(400).json({ message: '该悬赏已被其他玩家接取' });
    }

    // 创建或更新用户悬赏令
    if (!userBounty) {
      userBounty = new UserBounty({
        userId: req.user._id,
        bountyId: bounty._id
      });
    }
    
    userBounty.status = 'accepted';
    userBounty.acceptedAt = now;
    userBounty.progress = 0;
    
    // 设置过期时间
    if (bounty.timeLimit) {
      userBounty.expiresAt = new Date(now.getTime() + bounty.timeLimit * 60 * 60 * 1000);
    }
    
    await userBounty.save();
    
    // 更新悬赏令参与人数
    await Bounty.findByIdAndUpdate(bounty._id, {
      $inc: { totalParticipants: 1 }
    });
    
    res.json({
      success: true,
      message: '悬赏令接取成功',
      data: userBounty
    });
  } catch (error) {
    console.error('接取悬赏令失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 更新悬赏令进度
router.post('/progress/:action', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const { action } = req.params;
    const { inventoryItemId, cardType, gameType, count = 1 } = req.body;
    // 仅供管理端补录；买取/批量悬赏必须由发布者确认，禁止自动累计
    if (!Number.isInteger(Number(count)) || Number(count) < 1 || Number(count) > 10) {
      return res.status(400).json({ message: 'count 必须是 1～10 的整数' });
    }
    const safeCount = Number(count);

    const now = new Date();
    
    // 查找用户进行中的悬赏令
    const userBounties = await UserBounty.find({
      userId: req.user._id,
      status: { $in: ['accepted', 'in-progress'] }
    }).populate('bountyId');
    
    let updatedCount = 0;
    let completedBounties = [];
    
    for (const userBounty of userBounties) {
      const bounty = userBounty.bountyId;
      if (!bounty) continue;
      // 买取型与批量买取悬赏均由发布者人工确认，不参与自动进度累计
      if (['buyout', 'batch'].includes(bounty.type)) continue;
      
      // 检查是否过期
      if (userBounty.expiresAt && userBounty.expiresAt < now) {
        userBounty.status = 'expired';
        await userBounty.save();
        continue;
      }
      
      // 检查目标是否匹配
      if (bounty.target.action !== action) continue;
      
      // 检查额外条件
      let match = true;
      if (bounty.target.inventoryItemId && 
          bounty.target.inventoryItemId.toString() !== inventoryItemId?.toString()) {
        match = false;
      }
      if (bounty.target.cardType && bounty.target.cardType !== cardType) {
        match = false;
      }
      if (bounty.target.gameType && bounty.target.gameType !== gameType) {
        match = false;
      }
      
      if (!match) continue;
      
      // 更新进度
      userBounty.progress = Math.min(
        userBounty.progress + safeCount,
        bounty.target.value
      );
      
      if (userBounty.progress >= bounty.target.value) {
        userBounty.status = 'completed';
        userBounty.completedAt = now;
        completedBounties.push({
          bountyId: bounty._id,
          title: bounty.title,
          rewards: bounty.rewards
        });
        // 更新悬赏令完成数
        await Bounty.findByIdAndUpdate(bounty._id, {
          $inc: { totalCompleted: 1 }
        });
      } else if (userBounty.progress > 0) {
        userBounty.status = 'in-progress';
      }
      
      await userBounty.save();
      updatedCount++;
    }
    
    res.json({
      success: true,
      message: '悬赏令进度更新成功',
      data: {
        updated: updatedCount,
        completedBounties
      }
    });
  } catch (error) {
    console.error('更新悬赏令进度失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 领取悬赏令奖励
router.post('/:bountyId/claim', protect, async (req, res) => {
  try {
    // 原子抢占领取状态，避免并发重复发奖
    const userBounty = await UserBounty.findOneAndUpdate(
      { userId: req.user._id, bountyId: req.params.bountyId, status: 'completed' },
      { $set: { status: 'claimed', claimedAt: new Date() } },
      { new: true }
    ).populate('bountyId');

    if (!userBounty) {
      return res.status(400).json({ message: '悬赏令未完成或奖励已领取' });
    }

    const bounty = userBounty.bountyId;
    const user = await User.findById(req.user._id);
    
    // 发放奖励
    let levelUpResult = null;
    if (bounty.rewards.exp > 0) {
      levelUpResult = await user.addExp(bounty.rewards.exp);
    }
    if (bounty.rewards.points > 0) {
      await user.addPoints(bounty.rewards.points);
    }
    if (bounty.rewards.coins > 0) {
      await user.addCoins(bounty.rewards.coins);
    }
    
    // 发放自定义奖励（道具/徽章/称号/其他）
    const customRewardResults = await grantCustomRewards(
      req.user._id,
      Array.isArray(bounty.rewards?.customRewards) ? bounty.rewards.customRewards : []
    );
    
    userBounty.rewardsClaimed = bounty.rewards;
    await userBounty.save();
    
    res.json({
      success: true,
      message: '奖励领取成功',
      data: {
        rewards: bounty.rewards,
        customRewardsGranted: customRewardResults,
        levelUp: levelUpResult?.levelUp || false,
        newLevel: levelUpResult?.newLevel || user.level
      }
    });
  } catch (error) {
    console.error('领取悬赏令奖励失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// ==============================================
// 买取型悬赏：玩家发布 / 接取 / 凭证 / 发布者确认
// ==============================================

// 发布批量买取悬赏：多种卡、每种多份，总赏金 = Σ(单价 × 份数)
router.post('/batch', protect, async (req, res) => {
  try {
    const { title, description, currency = 'coins', items = [], validUntil } = req.body;
    if (!title || !String(title).trim()) return res.status(400).json({ message: '请填写悬赏标题' });
    if (!Array.isArray(items) || items.length === 0 || items.length > 20) {
      return res.status(400).json({ message: '批量悬赏需包含 1～20 个卡牌条目' });
    }

    const normalized = items.map(item => {
      const quantity = Number(item.quantity);
      const unitReward = Number(item.unitReward);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
        throw new Error('每种卡牌的数量必须是 1～50 的整数');
      }
      if (!Number.isInteger(unitReward) || unitReward <= 0) {
        throw new Error('每份赏金必须是正整数');
      }
      return {
        cardName: String(item.cardName || '').slice(0, 100),
        cardNo: String(item.cardNo || '').slice(0, 50),
        gameType: String(item.gameType || '').slice(0, 50),
        condition: String(item.condition || '').slice(0, 50),
        note: String(item.note || '').slice(0, 200),
        quantity,
        unitReward
      };
    });

    const escrowCurrency = currency === 'points' ? 'points' : 'coins';
    const total = normalized.reduce((sum, item) => sum + item.quantity * item.unitReward, 0);
    if (total > 1000000) return res.status(400).json({ message: '总赏金超过上限' });

    try {
      await deductResource(req.user._id, escrowCurrency, total);
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }

    let bounty;
    try {
      bounty = await Bounty.create({
        type: 'batch',
        title: String(title).trim(),
        description: description || '',
        category: 'other',
        difficulty: 'medium',
        items: normalized,
        buyout: {
          cardName: normalized[0].cardName,
          cardNo: normalized[0].cardNo,
          gameType: normalized[0].gameType,
          condition: normalized[0].condition,
          quantity: normalized.reduce((sum, item) => sum + item.quantity, 0),
          note: `批量悬赏，共 ${normalized.length} 种卡`
        },
        target: { action: 'buyout', value: normalized.reduce((sum, item) => sum + item.quantity, 0) },
        rewards: { exp: 0, points: 0, coins: 0, customRewards: [] },
        escrow: { currency: escrowCurrency, amount: total, deductedAt: new Date(), refundedAmount: 0 },
        validFrom: new Date(),
        ...(validUntil ? { validUntil: new Date(validUntil) } : {}),
        isActive: true,
        createdBy: req.user._id
      });
    } catch (error) {
      await addResource(req.user._id, escrowCurrency, total).catch(console.error);
      throw error;
    }

    res.status(201).json({ success: true, message: `批量悬赏发布成功，已托管 ${total} ${escrowCurrency}`, data: bounty });
  } catch (error) {
    console.error('发布批量悬赏失败:', error);
    res.status(500).json({ message: '发布失败' });
  }
});

// 发布买取悬赏：发布时从本人账号扣除赏金并托管
router.post('/', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const { title, description, buyout = {}, currency = 'coins', amount, validUntil } = req.body;
    const value = Number(amount);

    if (!title || !String(title).trim()) {
      return res.status(400).json({ message: '请填写悬赏标题' });
    }
    if (!Number.isInteger(value) || value <= 0) {
      return res.status(400).json({ message: '赏金必须是正整数' });
    }
    const escrowCurrency = currency === 'points' ? 'points' : 'coins';

    try {
      await deductResource(req.user._id, escrowCurrency, value);
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }

    let bounty;
    try {
      bounty = await Bounty.create({
        type: 'buyout',
        title: String(title).trim(),
        description: description || '',
        category: 'other',
        difficulty: 'medium',
        buyout: {
          cardName: buyout.cardName || '',
          cardNo: buyout.cardNo || '',
          gameType: buyout.gameType || '',
          condition: buyout.condition || '',
          quantity: Math.max(1, Number(buyout.quantity) || 1),
          note: buyout.note || ''
        },
        target: { action: 'buyout', value: Math.max(1, Number(buyout.quantity) || 1) },
        rewards: {
          exp: 0,
          points: escrowCurrency === 'points' ? value : 0,
          coins: escrowCurrency === 'coins' ? value : 0,
          customRewards: []
        },
        escrow: { currency: escrowCurrency, amount: value, deductedAt: new Date() },
        validFrom: new Date(),
        ...(validUntil ? { validUntil: new Date(validUntil) } : {}),
        isActive: true,
        createdBy: req.user._id
      });
    } catch (error) {
      // 创建失败时原路退还
      await addResource(req.user._id, escrowCurrency, value).catch(console.error);
      throw error;
    }

    res.status(201).json({ success: true, message: '悬赏发布成功，赏金已托管', data: bounty });
  } catch (error) {
    console.error('发布买取悬赏失败:', error);
    res.status(500).json({ message: '发布失败' });
  }
});

// 我发布的悬赏
router.get('/published', protect, async (req, res) => {
  try {
    const bounties = await Bounty.find({ createdBy: req.user._id, type: { $in: ['buyout', 'batch'] } })
      .sort({ createdAt: -1 });
    const ids = bounties.map(b => b._id);
    const allShares = await UserBounty.find({ bountyId: { $in: ids } })
      .populate('userId', 'username avatar').lean();
    const sharesByBounty = new Map();
    allShares.forEach(share => {
      const key = share.bountyId._id.toString();
      if (!sharesByBounty.has(key)) sharesByBounty.set(key, []);
      sharesByBounty.get(key).push(share);
    });

    const data = bounties.map(b => {
      const shares = sharesByBounty.get(b._id.toString()) || [];
      return {
        ...b.toObject(),
        shareStats: buildShareStats(b, shares),
        participants: shares
          .map(p => ({
            id: p._id,
            userId: p.userId,
            status: p.status,
            itemIndex: p.itemIndex || 0,
            shareReward: p.shareReward || 0,
            currency: p.currency || b.escrow?.currency,
            note: p.note,
            proofImages: p.proofImages,
            submittedAt: p.submittedAt,
            reviewedAt: p.reviewedAt,
            reviewNote: p.reviewNote
          }))
      };
    });

    res.json({ success: true, data });
  } catch (error) {
    console.error('获取我发布的悬赏失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 发布者查看某条悬赏的凭证列表
router.get('/submissions/:bountyId', protect, async (req, res) => {
  try {
    const bounty = await Bounty.findById(req.params.bountyId);
    if (!bounty) return res.status(404).json({ message: '悬赏不存在' });
    if (bounty.createdBy.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: '只有发布者可以查看凭证' });
    }
    const submissions = await UserBounty.find({ bountyId: bounty._id, status: 'submitted' })
      .populate('userId', 'username avatar')
      .sort({ submittedAt: -1 });
    res.json({ success: true, data: submissions });
  } catch (error) {
    console.error('获取凭证列表失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 接取者提交凭证
router.post('/:bountyId/submit', protect, async (req, res) => {
  try {
    const { note = '', proofImages = [], submissionId } = req.body;
    const query = { userId: req.user._id, bountyId: req.params.bountyId };
    if (submissionId) query._id = submissionId;
    const shares = await UserBounty.find(query).populate('bountyId');
    const userBounty = submissionId
      ? shares[0]
      : (shares.find(x => ['accepted', 'rejected'].includes(x.status)) || shares[0]);

    if (!userBounty) return res.status(404).json({ message: '悬赏记录不存在' });
    if (!['buyout', 'batch'].includes(userBounty.bountyId?.type)) {
      return res.status(400).json({ message: '该悬赏不支持凭证提交' });
    }
    if (!['accepted', 'rejected'].includes(userBounty.status)) {
      return res.status(400).json({ message: '当前状态不能提交凭证' });
    }

    userBounty.note = String(note).slice(0, 500);
    userBounty.proofImages = Array.isArray(proofImages)
      ? proofImages.filter(x => typeof x === 'string').slice(0, 5)
      : [];
    userBounty.status = 'submitted';
    userBounty.submittedAt = new Date();
    userBounty.reviewNote = '';
    await userBounty.save();

    await Notification.create({
      recipient: userBounty.bountyId.createdBy,
      type: 'system',
      title: '悬赏凭证已提交',
      content: `您发布的悬赏「${userBounty.bountyId.title}」收到新的完成凭证，请确认。`,
      data: { bountyId: userBounty.bountyId._id, submissionId: userBounty._id }
    }).catch(console.error);

    res.json({ success: true, message: '凭证已提交，等待发布者确认', data: userBounty });
  } catch (error) {
    console.error('提交悬赏凭证失败:', error);
    res.status(500).json({ message: '提交失败' });
  }
});

// 发布者确认完成：发放托管赏金
router.post('/:bountyId/confirm', protect, async (req, res) => {
  try {
    const { submissionId, reviewNote = '' } = req.body;
    const bounty = await Bounty.findById(req.params.bountyId);
    if (!bounty) return res.status(404).json({ message: '悬赏不存在' });
    if (bounty.createdBy.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: '只有发布者可以确认完成' });
    }
    if (!['buyout', 'batch'].includes(bounty.type)) return res.status(400).json({ message: '该悬赏不支持确认操作' });

    const result = await withLock(`bounty:confirm:${submissionId}`, async () => {
      // 原子抢占凭证状态，避免并发重复打款
      const claimed = await UserBounty.findOneAndUpdate(
        { _id: submissionId, bountyId: bounty._id, status: 'submitted' },
        {
          $set: {
            status: 'completed',
            reviewedAt: new Date(),
            reviewedBy: req.user._id,
            reviewNote: String(reviewNote).slice(0, 200),
            completedAt: new Date(),
            claimedAt: new Date()
          }
        },
        { new: true }
      );
      if (!claimed) return null;

      const shareReward = bounty.type === 'batch' ? (claimed.shareReward || 0) : bounty.escrow.amount;
      await addResource(claimed.userId, bounty.escrow.currency, shareReward);

      claimed.rewardsClaimed = {
        ...bounty.rewards,
        points: bounty.type === 'batch' && bounty.escrow.currency === 'points' ? shareReward : bounty.rewards.points,
        coins: bounty.type === 'batch' && bounty.escrow.currency === 'coins' ? shareReward : bounty.rewards.coins
      };
      await claimed.save();

      await Bounty.findByIdAndUpdate(bounty._id, {
        $inc: { totalCompleted: 1, 'escrow.paidAmount': shareReward }
      });

      return { claimed, shareReward };
    });

    if (!result) return res.status(400).json({ message: '待确认的凭证不存在或已处理' });

    await Notification.create({
      recipient: result.claimed.userId,
      type: 'system',
      title: '悬赏已完成',
      content: `您接取的悬赏「${bounty.title}」已被发布者确认完成，赏金已发放。`,
      data: { bountyId: bounty._id, submissionId: result.claimed._id }
    }).catch(console.error);

    res.json({ success: true, message: '已确认完成，赏金已发放', data: result.claimed });
  } catch (error) {
    console.error('确认悬赏失败:', error);
    res.status(500).json({ message: '确认失败' });
  }
});

// 发布者驳回：退回接取者可重新提交
router.post('/:bountyId/reject', protect, async (req, res) => {
  try {
    const { submissionId, reviewNote = '' } = req.body;
    const bounty = await Bounty.findById(req.params.bountyId);
    if (!bounty || bounty.createdBy.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: '只有发布者可以驳回' });
    }
    const submission = await UserBounty.findOne({
      _id: submissionId, bountyId: bounty._id, status: 'submitted'
    });
    if (!submission) return res.status(400).json({ message: '待审核的凭证不存在' });

    submission.status = 'rejected';
    submission.reviewedAt = new Date();
    submission.reviewedBy = req.user._id;
    submission.reviewNote = String(reviewNote).slice(0, 200);
    await submission.save();

    await Notification.create({
      recipient: submission.userId,
      type: 'system',
      title: '悬赏凭证被驳回',
      content: `悬赏「${bounty.title}」的凭证未通过：${submission.reviewNote || '请补充后重新提交'}`,
      data: { bountyId: bounty._id, submissionId: submission._id }
    }).catch(console.error);

    res.json({ success: true, message: '已驳回，等待重新提交', data: submission });
  } catch (error) {
    console.error('驳回悬赏失败:', error);
    res.status(500).json({ message: '驳回失败' });
  }
});

// 发布者取消悬赏：按未成交份额退还托管赏金
router.post('/:bountyId/cancel', protect, async (req, res) => {
  try {
    const bounty = await Bounty.findById(req.params.bountyId);
    if (!bounty) return res.status(404).json({ message: '悬赏不存在' });
    if (bounty.createdBy.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: '只有发布者可以取消' });
    }
    if (!['buyout', 'batch'].includes(bounty.type)) return res.status(400).json({ message: '该悬赏不支持取消退款' });

    const result = await withLock(`bounty:cancel:${bounty._id}`, async () => {
      // 原子抢占取消权，避免并发双重退款
      const claimed = await Bounty.findOneAndUpdate(
        { _id: bounty._id, isActive: true },
        { $set: { isActive: false } },
        { new: true }
      );
      if (!claimed) return null;

      const completedShares = await UserBounty.find({
        bountyId: claimed._id, status: { $in: ['completed', 'claimed'] }
      }).lean();
      if (claimed.type === 'buyout' && completedShares.length > 0) {
        await Bounty.findByIdAndUpdate(claimed._id, { $set: { isActive: true } });
        return { error: '已有成交记录，不能取消' };
      }

      const completedAmount = claimed.type === 'batch'
        ? completedShares.reduce((sum, share) => sum + (share.shareReward || 0), 0)
        : 0;
      const refundable = Math.max(0, claimed.escrow.amount - (claimed.escrow.refundedAmount || 0) - completedAmount);
      if (refundable > 0) await addResource(req.user._id, claimed.escrow.currency, refundable);
      claimed.escrow.refundedAmount = (claimed.escrow.refundedAmount || 0) + refundable;
      if (claimed.escrow.refundedAmount >= claimed.escrow.amount) claimed.escrow.refundedAt = new Date();
      await claimed.save();

      await UserBounty.updateMany(
        { bountyId: claimed._id, status: { $nin: ['completed', 'claimed'] } },
        { $set: { status: 'cancelled' } }
      );

      return {
        message: refundable > 0
          ? `悬赏已取消，退还 ${refundable} ${claimed.escrow.currency === 'points' ? '积分' : '星币'}${completedAmount > 0 ? `；已成交 ${completedAmount} 不退还` : ''}`
          : '悬赏已取消，赏金已全部用于已成交份额，无退款'
      };
    });

    if (!result) return res.status(400).json({ message: '悬赏已结束或赏金已退还' });
    if (result.error) return res.status(400).json({ message: result.error });
    res.json({ success: true, message: result.message });
  } catch (error) {
    console.error('取消悬赏失败:', error);
    res.status(500).json({ message: '取消失败' });
  }
});

// ==============================================
// 管理员接口
// ==============================================

// 获取所有悬赏令（管理员）
router.get('/admin/all', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    // 管理端需要看到全部悬赏，给足够高的硬上限，杜绝无界查询。
    const { page, limit, skip } = parsePagination(req.query, 1000, 1000);
    const [bounties, total] = await Promise.all([
      Bounty.find()
        .sort({ createdAt: -1 })
        .populate('createdBy', 'username')
        .skip(skip)
        .limit(limit)
        .lean(),
      Bounty.countDocuments()
    ]);

    res.json({
      success: true,
      total,
      currentPage: page,
      limit,
      pages: Math.ceil(total / limit),
      data: bounties
    });
  } catch (error) {
    console.error('获取悬赏令列表失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 管理员可配置的悬赏字段白名单（排除 createdBy / escrow / 统计等内部字段）
const ADMIN_BOUNTY_FIELDS = [
  'type', 'buyout', 'items', 'title', 'description', 'category', 'difficulty',
  'eligibility', 'target', 'rewards', 'validFrom', 'validUntil', 'timeLimit',
  'isActive', 'isFeatured', 'sortOrder',
];
function pickAdminBountyFields(body) {
  const out = {};
  Object.keys(body || {}).forEach(key => {
    if (key.startsWith('$')) return; // 拒绝 Mongo 操作符注入
    if (ADMIN_BOUNTY_FIELDS.includes(key)) out[key] = body[key];
  });
  return out;
}

// 创建悬赏令（管理员）
router.post('/admin', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const bountyData = {
      ...pickAdminBountyFields(req.body),
      createdBy: req.user._id
    };
    
    const bounty = await Bounty.create(bountyData);
    const populatedBounty = await Bounty.findById(bounty._id)
      .populate('createdBy', 'username');
    
    res.status(201).json({
      success: true,
      message: '悬赏令创建成功',
      data: populatedBounty
    });
  } catch (error) {
    console.error('创建悬赏令失败:', error);
    if (error.name === 'ValidationError') {
      const errors = Object.values(error.errors).map(err => err.message);
      return res.status(400).json({ 
        success: false, 
        message: '数据验证失败', 
        errors 
      });
    }
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// 更新悬赏令（管理员）
router.put('/admin/:id', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const update = pickAdminBountyFields(req.body);
    const bounty = await Bounty.findByIdAndUpdate(
      req.params.id,
      update,
      { new: true, runValidators: true }
    ).populate('createdBy', 'username');
    
    if (!bounty) {
      return res.status(404).json({ success: false, message: '悬赏令不存在' });
    }
    
    res.json({
      success: true,
      message: '悬赏令更新成功',
      data: bounty
    });
  } catch (error) {
    console.error('更新悬赏令失败:', error);
    if (error.name === 'ValidationError') {
      const errors = Object.values(error.errors).map(err => err.message);
      return res.status(400).json({ 
        success: false, 
        message: '数据验证失败', 
        errors 
      });
    }
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// 删除悬赏令（管理员）
router.delete('/admin/:id', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const bounty = await Bounty.findByIdAndDelete(req.params.id);
    if (!bounty) {
      return res.status(404).json({ success: false, message: '悬赏令不存在' });
    }
    
    // 同时删除相关的用户悬赏令记录
    await UserBounty.deleteMany({ bountyId: req.params.id });

    broadcast({ type: 'delete', resource: 'bounty', id: req.params.id });
    res.json({
      success: true,
      message: '悬赏令删除成功'
    });
  } catch (error) {
    console.error('删除悬赏令失败:', error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

// 获取悬赏令详情（管理员）
router.get('/admin/:id', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const bounty = await Bounty.findById(req.params.id)
      .populate('createdBy', 'username');
    
    if (!bounty) {
      return res.status(404).json({ message: '悬赏令不存在' });
    }
    
    // 获取参与统计
    const stats = await UserBounty.aggregate([
      { $match: { bountyId: bounty._id } },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 }
        }
      }
    ]);
    
    res.json({
      success: true,
      data: {
        bounty,
        statistics: stats
      }
    });
  } catch (error) {
    console.error('获取悬赏令详情失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

module.exports = router;
