const express = require('express');
const router = express.Router();
const Bounty = require('../models/Bounty');
const UserBounty = require('../models/UserBounty');
const User = require('../models/User');
const InventoryItem = require('../models/Inventory');
const Notification = require('../models/Notification');
const { protect, authorize } = require('../middleware/auth');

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
  if (eligibility.excludeUsers && eligibility.excludeUsers.includes(user._id)) {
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
    
    // 获取用户的进度
    const userBounties = await UserBounty.find({ userId: req.user._id });
    const userProgressMap = new Map();
    userBounties.forEach(ub => {
      userProgressMap.set(ub.bountyId.toString(), ub);
    });
    
    // 检查每个悬赏令的资格并组合数据
    const result = [];
    for (const bounty of bounties) {
      const userProgress = userProgressMap.get(bounty._id.toString());
      const eligibility = await checkEligibility(req.user, bounty);
      
      result.push({
        ...bounty.toObject(),
        userProgress: userProgress || null,
        eligible: eligibility.eligible,
        eligibilityReason: eligibility.reason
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
router.post('/progress/:action', protect, async (req, res) => {
  try {
    const { action } = req.params;
    const { inventoryItemId, cardType, gameType, count = 1 } = req.body;
    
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
        userBounty.progress + count,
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
    const userBounty = await UserBounty.findOne({
      userId: req.user._id,
      bountyId: req.params.bountyId
    }).populate('bountyId');
    
    if (!userBounty) {
      return res.status(404).json({ message: '悬赏令记录不存在' });
    }
    
    if (userBounty.status !== 'completed') {
      return res.status(400).json({ message: '悬赏令未完成' });
    }
    
    if (userBounty.status === 'claimed') {
      return res.status(400).json({ message: '奖励已领取' });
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
    
    // 更新状态
    userBounty.status = 'claimed';
    userBounty.claimedAt = new Date();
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
// 管理员接口
// ==============================================

// 获取所有悬赏令（管理员）
router.get('/admin/all', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const bounties = await Bounty.find()
      .sort({ createdAt: -1 })
      .populate('createdBy', 'username');
    
    res.json({
      success: true,
      data: bounties
    });
  } catch (error) {
    console.error('获取悬赏令列表失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 创建悬赏令（管理员）
router.post('/admin', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const bountyData = {
      ...req.body,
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
    res.status(500).json({ 
      success: false, 
      message: '服务器错误',
      error: error.message 
    });
  }
});

// 更新悬赏令（管理员）
router.put('/admin/:id', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const bounty = await Bounty.findByIdAndUpdate(
      req.params.id,
      req.body,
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
    res.status(500).json({ 
      success: false, 
      message: '服务器错误',
      error: error.message 
    });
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
    
    res.json({
      success: true,
      message: '悬赏令删除成功'
    });
  } catch (error) {
    console.error('删除悬赏令失败:', error);
    res.status(500).json({ 
      success: false, 
      message: '服务器错误',
      error: error.message 
    });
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
