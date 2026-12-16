/**
 * ABAC (Attribute-Based Access Control) 权限控制中间件
 * 基于资源的访问控制,结合RBAC使用
 */

/**
 * ABAC权限检查中间件工厂
 * @param {Object} options - 权限配置
 * @param {String} options.resource - 资源类型 ('team', 'shop', 'deck', 'inventory')
 * @param {Array} options.actions - 允许的操作 ('read', 'write', 'delete', 'manage')
 */
const abac = (options) => {
  return async (req, res, next) => {
    const user = req.user;
    
    if (!user) {
      return res.status(401).json({ message: '未授权,请先登录' });
    }
    
    const resourceId = req.params.id || req.params.teamId || req.params.shopId || req.params.deckId || req.params.inventoryId || req.params.shelfId;
    
    if (process.env.DEBUG === 'true') {
      console.log('[ABAC]', { user: user.username, userId: user._id, resource: options.resource, actions: options.actions, resourceId });
    }
    
    try {
      // 超级管理员拥有所有权限
      if (user.role === 'superadmin') {
        return next();
      }
      
      // 检查资源所有权或成员资格
      const hasPermission = await checkResourcePermission(user, resourceId, options);
      
      if (!hasPermission) {
        return res.status(403).json({
          message: '您没有权限执行此操作'
        });
      }
      
      next();
    } catch (error) {
      console.error('ABAC权限检查错误:', error);
      res.status(500).json({ message: '权限检查失败' });
    }
  };
};

/**
 * 检查资源权限
 */
async function checkResourcePermission(user, resourceId, options) {
  const { resource } = options;
  
  switch (resource) {
    case 'team':
      return await checkTeamPermission(user, resourceId, options.actions);
    case 'shop':
      return await checkShopPermission(user, resourceId, options.actions);
    case 'deck':
      return await checkDeckPermission(user, resourceId, options.actions);
    case 'inventory':
      return await checkInventoryPermission(user, resourceId, options.actions);
    default:
      return false;
  }
}

/**
 * 检查战队权限
 */
async function checkTeamPermission(user, teamId, actions) {
  const Team = require('../models/Team');
  const team = await Team.findById(teamId);
  
  if (!team) return false;
  
  // 所有者拥有所有权限
  if (team.owner.toString() === user._id.toString()) {
    return true;
  }
  
  // 检查成员权限
  const member = team.members.find(m => m.user.toString() === user._id.toString());
  if (!member) return false;
  
  // 根据角色和操作判断权限
  if (actions.includes('read')) {
    return true; // 所有成员可读
  }
  
  if (actions.includes('write')) {
    const perms = member.permissions || {};
    return member.role === 'leader' || 
           member.role === 'manager' || 
           perms.canManageInventory === true;
  }
  
  if (actions.includes('delete')) {
    return member.role === 'leader'; // 仅队长可删除
  }
  
  if (actions.includes('manage')) {
    return member.role === 'leader'; // 仅队长可管理
  }
  
  return false;
}

/**
 * 检查店铺权限
 */
async function checkShopPermission(user, shopId, actions) {
  const Shop = require('../models/Shop');
  const shop = await Shop.findById(shopId);
  
  if (!shop) return false;
  
  // 所有者拥有所有权限
  if (shop.owner.toString() === user._id.toString()) {
    return true;
  }
  
  // 检查员工权限
  const employee = shop.employees.find(e => {
    const userId = typeof e.user === 'object' ? e.user._id.toString() : e.user.toString();
    return userId === user._id.toString();
  });
  if (!employee) return false;
  
  const perms = employee.permissions || {};
  // 普通库存读取：在职员工即可；报表/看板/客户列表需显式 canViewReports
  if (actions.includes('read')) {
    return true;
  }
  if (actions.includes('readReports')) {
    return employee.role === 'owner' || employee.role === 'operator' || perms.canViewReports === true;
  }

  // 销售记账专用：仅显式授权 canRecordSales 的员工或店主/operator 可执行，
  // 避免只被授予库存管理权的 staff 越权记账。
  if (actions.includes('recordSales')) {
    return employee.role === 'owner' || employee.role === 'operator' || perms.canRecordSales === true;
  }

  // 设置/店铺信息修改：仅店主、operator 或显式授权管理员工的角色可执行
  if (actions.includes('manage')) {
    return employee.role === 'owner' || 
           employee.role === 'operator' || 
           perms.canManageEmployees === true;
  }

  if (actions.includes('write')) {
    return employee.role === 'owner' || 
           employee.role === 'operator' || 
           perms.canManageInventory === true ||
           perms.canRecordSales === true;
  }
  
  // 关闭店铺属于最高危操作，仅店主本人（shop.owner）可执行，operator 不可。
  if (actions.includes('delete')) {
    return shop.owner && shop.owner.toString() === user._id.toString();
  }
  
  return false;
}

/**
 * 检查卡组权限
 */
async function checkDeckPermission(user, deckId, actions) {
  const Deck = require('../models/Deck');
  const deck = await Deck.findById(deckId);
  
  if (!deck) return false;
  
  // 所有者拥有所有权限
  if (deck.owner.toString() === user._id.toString()) {
    return true;
  }
  
  // 公共卡组可读
  if (actions.includes('read') && deck.isPublic) {
    return true;
  }
  
  return false;
}

/**
 * 检查库存权限
 */
async function checkInventoryPermission(user, itemId, actions) {
  const InventoryItem = require('../models/Inventory');
  const item = await InventoryItem.findById(itemId);
  
  if (!item) return false;
  
  // 所有者拥有所有权限
  if (item.userId.toString() === user._id.toString()) {
    return true;
  }
  
  // 非所有者默认拒绝；如需开放公开物品读取，应在此显式校验公开标记，
  // 而非无条件放行（避免后续路由复用时形成越权）
  return false;
}

module.exports = abac;
