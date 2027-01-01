const Task = require('../models/Task');
const UserTask = require('../models/UserTask');
const Notification = require('../models/Notification');
const { beijingDayStart } = require('./beijingDay');

// 一次性 / 成就任务没有周期重置，使用固定周期起点保证跨次触发仍然命中同一条进度
const NO_PERIOD_START = new Date(0);

const ACTION_ALIASES = {
  add_item: 'add_inventory',
  create_trade_listing: 'create_trade',
};

function normalizeAction(action) {
  return ACTION_ALIASES[action] || action;
}

function getPeriodStart(taskType) {
  const now = new Date();
  if (taskType === 'daily' || taskType === 'weekly') {
    const periodStart = new Date(now);
    if (taskType === 'daily') {
      return beijingDayStart(now);
    } else {
      const day = periodStart.getDay();
      const diff = periodStart.getDate() - day + (day === 0 ? -6 : 1);
      periodStart.setDate(diff);
      periodStart.setHours(0, 0, 0, 0);
    }
    return periodStart;
  }
  return new Date(NO_PERIOD_START);
}

function getPeriodEnd(taskType) {
  if (taskType !== 'daily' && taskType !== 'weekly') return undefined;
  const periodEnd = getPeriodStart(taskType);
  if (taskType === 'daily') {
    periodEnd.setHours(23, 59, 59, 999);
  } else {
    periodEnd.setDate(periodEnd.getDate() + 6);
    periodEnd.setHours(23, 59, 59, 999);
  }
  return periodEnd;
}

// 每日/每周按周期精确匹配；一次性/成就兼容历史动态 periodStart，取最新一条
async function findUserTask(userId, task) {
  const base = { userId, taskId: task._id };
  if (task.type === 'daily' || task.type === 'weekly') {
    return UserTask.findOne({ ...base, periodStart: getPeriodStart(task.type) });
  }
  return UserTask.findOne(base).sort({ createdAt: -1 });
}

// 统一的任务进度更新：各业务路由只需调用此函数
async function updateTaskProgress(userId, action, count = 1, filters = {}) {
  const normalizedAction = normalizeAction(action);
  const { inventoryItemId, cardType, gameType } = filters;

  try {
    const now = new Date();
    const tasks = await Task.find({
      isActive: true,
      'target.action': { $in: [...new Set([action, normalizedAction])] },
      $or: [
        { validUntil: { $exists: false } },
        { validUntil: { $gte: now } }
      ]
    });

    if (tasks.length === 0) return { updated: 0, completedTasks: [] };

    let updatedCount = 0;
    const completedTasks = [];

    for (const task of tasks) {
      if (task.target.inventoryItemId &&
          task.target.inventoryItemId.toString() !== inventoryItemId?.toString()) continue;
      if (task.target.cardType && task.target.cardType !== cardType) continue;
      if (task.target.gameType && task.target.gameType !== gameType) continue;

      let userTask = await findUserTask(userId, task);
      if (!userTask) {
        userTask = new UserTask({
          userId,
          taskId: task._id,
          progress: 0,
          status: 'not-started',
          periodStart: getPeriodStart(task.type),
          periodEnd: getPeriodEnd(task.type)
        });
      }

      if (userTask.status === 'completed' || userTask.status === 'claimed') continue;
      if ((task.type === 'achievement' || task.type === 'one-time') && userTask.claimedAt) continue;

      const before = userTask.status;
      const increment = Math.max(0, Number(count) || 0);
      userTask.progress = Math.min(userTask.progress + increment, task.target.value);

      if (userTask.progress >= task.target.value) {
        userTask.status = 'completed';
        userTask.completedAt = new Date();
        completedTasks.push({
          taskId: task._id,
          taskName: task.name,
          rewards: task.rewards
        });
      } else if (userTask.progress > 0) {
        userTask.status = 'in-progress';
      } else {
        userTask.status = 'not-started';
      }

      await userTask.save();
      updatedCount++;

      // 首次完成时发站内通知，避免玩家错过可领取的奖励
      if (before !== 'completed' && userTask.status === 'completed') {
        await Notification.create({
          recipient: userId,
          type: 'task_reward',
          title: '任务已完成',
          content: `任务「${task.name}」已完成，记得领取奖励。`,
          data: { taskId: task._id, userTaskId: userTask._id }
        }).catch(error => console.error('任务完成通知失败:', error.message));
      }
    }

    return { updated: updatedCount, completedTasks };
  } catch (error) {
    console.error('更新任务进度失败:', error);
    return { updated: 0, completedTasks: [] };
  }
}

module.exports = {
  NO_PERIOD_START,
  ACTION_ALIASES,
  normalizeAction,
  getPeriodStart,
  getPeriodEnd,
  findUserTask,
  updateTaskProgress,
};
