const express = require('express');
const router = express.Router();
const Task = require('../models/Task');
const UserTask = require('../models/UserTask');
const User = require('../models/User');
const { protect, authorize } = require('../middleware/auth');
const { broadcast } = require('../utils/eventBus');

// 统一任务进度工具（周期计算、进度更新与完成通知）
const { getPeriodStart, getPeriodEnd, findUserTask, updateTaskProgress } = require('../utils/taskProgress');

function toPlainObject(doc) {
  return doc && typeof doc.toObject === 'function' ? doc.toObject() : doc;
}

// @route   GET /api/tasks
// @desc    获取所有可用任务
// @access  Private
router.get('/', protect, async (req, res) => {
  try {
    const now = new Date();
    
    // 获取所有激活的任务
    const tasks = await Task.find({
      isActive: true,
      $or: [
        { validUntil: { $exists: false } },
        { validUntil: { $gte: now } }
      ]
    }).sort({ sortOrder: 1, createdAt: -1 }).limit(200).lean();
    
    // 获取用户在当前周期的任务进度
    const userTaskPromises = tasks.map(async (task) => {
      let userTask = await findUserTask(req.user._id, task);
      
      return {
        ...toPlainObject(task),
        userProgress: userTask || null
      };
    });
    
    const tasksWithProgress = await Promise.all(userTaskPromises);
    
    res.json({
      success: true,
      data: tasksWithProgress
    });
  } catch (error) {
    console.error('获取任务失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/tasks/my
// @desc    获取用户自己的任务进度
// @access  Private
router.get('/my', protect, async (req, res) => {
  try {
    const now = new Date();
    
    // 获取所有激活的任务
    const tasks = await Task.find({
      isActive: true,
      $or: [
        { validUntil: { $exists: false } },
        { validUntil: { $gte: now } }
      ]
    }).sort({ sortOrder: 1, createdAt: -1 }).limit(200).lean();
    
    // 获取用户在当前周期的所有任务进度
    const dailyPeriodStart = getPeriodStart('daily');
    const weeklyPeriodStart = getPeriodStart('weekly');
    const noPeriodTaskIds = tasks
      .filter(task => task.type === 'achievement' || task.type === 'one-time')
      .map(task => task._id);

    const userTasks = await UserTask.find({
      userId: req.user._id,
      $or: [
        { periodStart: dailyPeriodStart },
        { periodStart: weeklyPeriodStart },
        { taskId: { $in: noPeriodTaskIds } }
      ]
    }).sort({ createdAt: -1 }).limit(500).lean();
    
    // 合并任务和进度
    const result = tasks.map(task => {
      const periodStart = getPeriodStart(task.type);
      const userTask = userTasks.find(ut => 
        ut.taskId.toString() === task._id.toString() && 
        (task.type === 'achievement' || task.type === 'one-time' || 
         ut.periodStart.getTime() === periodStart.getTime())
      );
      
      return {
        ...toPlainObject(task),
        userProgress: userTask || null
      };
    });
    
    res.json({
      success: true,
      data: result
    });
  } catch (error) {
    console.error('获取我的任务失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/tasks/:taskId/claim
// @desc    领取任务奖励
// @access  Private
router.post('/:taskId/claim', protect, async (req, res) => {
  try {
    const task = await Task.findById(req.params.taskId);
    if (!task) {
      return res.status(404).json({ message: '任务不存在' });
    }
    
    // 原子抢占领取状态，避免并发重复发奖
    const claimQuery = { userId: req.user._id, taskId: task._id, status: 'completed' };
    if (task.type === 'daily' || task.type === 'weekly') {
      claimQuery.periodStart = getPeriodStart(task.type);
    }
    const userTask = await UserTask.findOneAndUpdate(
      claimQuery,
      { $set: { status: 'claimed', claimedAt: new Date() } },
      { new: true }
    );
    if (!userTask) {
      return res.status(400).json({ message: '任务未完成或奖励已领取' });
    }

    // 获取用户
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ message: '用户不存在' });
    }
    
    // 发放奖励
    let levelUpResult = null;
    if (task.rewards.exp > 0) {
      levelUpResult = await user.addExp(task.rewards.exp);
    }
    if (task.rewards.points > 0) {
      await user.addPoints(task.rewards.points);
    }
    if (task.rewards.coins > 0) {
      await user.addCoins(task.rewards.coins);
    }
    
    res.json({
      success: true,
      message: '奖励领取成功',
      data: {
        rewards: task.rewards,
        levelUp: levelUpResult?.levelUp || false,
        newLevel: levelUpResult?.newLevel || user.level
      }
    });
  } catch (error) {
    console.error('领取奖励失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/tasks/init-default
// @desc    初始化默认任务（管理员
// @access  Private, Admin/SuperAdmin
router.post('/init-default', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const defaultTasks = [
      // 每日任务
      {
        name: '每日签到',
        description: '完成每日签到',
        type: 'daily',
        category: 'other',
        target: { action: 'check_in', value: 1 },
        rewards: { exp: 5, points: 10, coins: 5 },
        sortOrder: 1
      },
      {
        name: '添加物品',
        description: '在电子卡册中添加3个物品',
        type: 'daily',
        category: 'inventory',
        target: { action: 'add_inventory', value: 3 },
        rewards: { exp: 10, points: 20, coins: 10 },
        sortOrder: 2
      },
      {
        name: '创建卡组',
        description: '创建或编辑1个卡组',
        type: 'daily',
        category: 'deck',
        target: { action: 'create_deck', value: 1 },
        rewards: { exp: 8, points: 15, coins: 8 },
        sortOrder: 3
      },
      // 每周任务
      {
        name: '卡牌收藏家',
        description: '一周内累计添加20个物品',
        type: 'weekly',
        category: 'inventory',
        target: { action: 'add_inventory', value: 20 },
        rewards: { exp: 50, points: 100, coins: 50 },
        sortOrder: 10
      },
      {
        name: '活跃玩家',
        description: '一周内完成3次签到',
        type: 'weekly',
        category: 'other',
        target: { action: 'check_in', value: 3 },
        rewards: { exp: 30, points: 60, coins: 30 },
        sortOrder: 11
      },
      // 成就任务
      {
        name: '初来乍到',
        description: '完成首次签到',
        type: 'achievement',
        category: 'other',
        target: { action: 'check_in', value: 1 },
        rewards: { exp: 20, points: 50, coins: 25 },
        sortOrder: 100
      },
      {
        name: '收藏达人',
        description: '电子卡册中拥有50种不同的物品',
        type: 'achievement',
        category: 'inventory',
        target: { action: 'unique_items', value: 50 },
        rewards: { exp: 100, points: 200, coins: 100 },
        sortOrder: 101
      }
    ];

    console.log('开始同步默认任务...');
    // 按名称+类型+动作幂等 upsert，避免重复初始化产生多套同名任务
    const createdTasks = [];
    for (const definition of defaultTasks) {
      const task = await Task.findOneAndUpdate(
        { name: definition.name, type: definition.type, 'target.action': definition.target.action },
        { $set: definition },
        { upsert: true, new: true, runValidators: true }
      );
      createdTasks.push(task);
    }
    console.log('默认任务同步完成:', createdTasks.length);

    res.json({
      success: true,
      message: '默认任务初始化成功',
      data: {
        count: createdTasks.length,
        tasks: createdTasks
      }
    });
  } catch (error) {
    console.error('初始化默认任务失败:', error);
    res.status(500).json({ 
      success: false, 
      message: '初始化默认任务失败',
      error: error.message 
    });
  }
});

// =============================================
// 任务进度更新接口（供内部调用
// =============================================

// @route   POST /api/tasks/progress/:action
// @desc    更新任务进度
// @access  Private
router.post('/progress/:action', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const { action } = req.params;
    const { inventoryItemId, cardType, gameType, count = 1 } = req.body;
    // 仅供管理端调试/补录；业务动作应在各自路由内直接调用 updateTaskProgress
    const safeCount = Math.min(10, Math.max(0, Number(count) || 0));
    if (!Number.isInteger(Number(count)) || Number(count) < 1) {
      return res.status(400).json({ message: 'count 必须是 1～10 的整数' });
    }
    const result = await updateTaskProgress(req.user._id, action, safeCount, {
      inventoryItemId, cardType, gameType
    });

    res.json({
      success: true,
      message: '任务进度更新成功',
      data: result
    });
  } catch (error) {
    console.error('更新任务进度失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// =============================================
// 管理员接口
// =============================================

// @route   GET /api/tasks/admin/all
// @desc    获取所有任务（含未激活
// @access  Private, Admin/SuperAdmin
router.get('/admin/all', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const tasks = await Task.find().sort({ sortOrder: 1, createdAt: -1 }).limit(500).lean();
    res.json({
      success: true,
      data: tasks
    });
  } catch (error) {
    console.error('获取所有任务失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/tasks/admin
// @desc    创建新任务
// @access  Private, Admin/SuperAdmin
router.post('/admin', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    console.log('收到创建任务请求:', JSON.stringify(req.body, null, 2));
    
    // 确保rewards对象有完整的默认值
    if (req.body.rewards) {
      req.body.rewards = {
        exp: req.body.rewards.exp !== undefined ? req.body.rewards.exp : 0,
        points: req.body.rewards.points !== undefined ? req.body.rewards.points : 0,
        coins: req.body.rewards.coins !== undefined ? req.body.rewards.coins : 0
      };
    }
    
    const task = await Task.create(req.body);
    console.log('任务创建成功:', task);
    res.status(201).json({
      success: true,
      message: '任务创建成功',
      data: task
    });
  } catch (error) {
    console.error('创建任务失败:', error);
    if (error.name === 'ValidationError') {
      const errors = Object.values(error.errors).map(err => err.message);
      return res.status(400).json({ 
        success: false, 
        message: '数据验证失败', 
        errors: errors 
      });
    }
    res.status(500).json({ 
      success: false, 
      message: '服务器错误',
      error: error.message 
    });
  }
});

// @route   PUT /api/tasks/admin/:id
// @desc    更新任务
// @access  Private, Admin/SuperAdmin
router.put('/admin/:id', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    console.log('更新任务请求:', req.params.id, JSON.stringify(req.body, null, 2));
    
    // 确保rewards对象有完整的默认值
    if (req.body.rewards) {
      req.body.rewards = {
        exp: req.body.rewards.exp !== undefined ? req.body.rewards.exp : 0,
        points: req.body.rewards.points !== undefined ? req.body.rewards.points : 0,
        coins: req.body.rewards.coins !== undefined ? req.body.rewards.coins : 0
      };
    }
    
    const task = await Task.findByIdAndUpdate(
      req.params.id, 
      req.body, 
      { new: true, runValidators: true }
    );
    
    if (!task) {
      return res.status(404).json({ success: false, message: '任务不存在' });
    }
    res.json({
      success: true,
      message: '任务更新成功',
      data: task
    });
  } catch (error) {
    console.error('更新任务失败:', error);
    if (error.name === 'ValidationError') {
      const errors = Object.values(error.errors).map(err => err.message);
      return res.status(400).json({ 
        success: false, 
        message: '数据验证失败', 
        errors: errors 
      });
    }
    res.status(500).json({ 
      success: false, 
      message: '服务器错误',
      error: error.message 
    });
  }
});

// @route   DELETE /api/tasks/admin/:id
// @desc    删除任务
// @access  Private, Admin/SuperAdmin
router.delete('/admin/:id', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const task = await Task.findByIdAndDelete(req.params.id);
    if (!task) {
      return res.status(404).json({ success: false, message: '任务不存在' });
    }
    broadcast({ type: 'delete', resource: 'task', id: req.params.id });
    res.json({
      success: true,
      message: '任务删除成功'
    });
  } catch (error) {
    console.error('删除任务失败:', error);
    res.status(500).json({ 
      success: false, 
      message: '服务器错误',
      error: error.message 
    });
  }
});

module.exports = router;
