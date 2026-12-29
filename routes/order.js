const express = require('express');
const mongoose = require('mongoose');
const router = express.Router({ mergeParams: true });
const { protect } = require('../middleware/auth');
const abac = require('../middleware/abac');
const Order = require('../models/Order');
const Shop = require('../models/Shop');
const ShopInventoryItem = require('../models/ShopInventoryItem');
const InventoryItem = require('../models/Inventory');
const UserInventory = require('../models/UserInventory');
const User = require('../models/User');
const chatService = require('../services/chatService');
const Notification = require('../models/Notification');
const { body, validationResult } = require('express-validator');
const { withLock } = require('../middleware/concurrencyControl');
const { parsePagination } = require('../utils/pagination');
const { getShopItemName, getShopItemImages, getShopItemType } = require('../utils/shopItem');

const createNotification = async (recipient, type, title, content, data = {}) => {
  try {
    await Notification.create({
      recipient,
      type,
      title,
      content,
      data
    });
  } catch (error) {
    console.error('创建通知失败:', error);
  }
};

router.post('/', protect, [
  body('items').isArray({ min: 1 }).withMessage('订单项不能为空'),
  body('items.*.shopInventoryItemId').notEmpty().withMessage('物品ID是必填项'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('数量至少为1'),
  body('notes').optional().isLength({ max: 500 }).withMessage('备注不能超过500字符')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    // 支持两种挂载前缀：/api/shops/:shopId/orders（路径参数）与 /api/orders（body 传 shopId）
    const shopId = req.params.shopId || req.body.shopId;
    const { items, notes } = req.body;

    if (!shopId) {
      return res.status(400).json({ message: '店铺ID是必填项' });
    }
    if (!mongoose.isValidObjectId(shopId)) {
      return res.status(400).json({ message: '店铺ID格式不正确' });
    }

    const shop = await Shop.findById(shopId);
    if (!shop) {
      return res.status(404).json({ message: '店铺不存在' });
    }

    const orderItems = [];
    let totalAmount = 0;

    for (const item of items) {
      const shopInventoryItem = await ShopInventoryItem.findById(item.shopInventoryItemId)
        .populate('template');
      
      if (!shopInventoryItem) {
        return res.status(404).json({ message: `物品 ${item.shopInventoryItemId} 不存在` });
      }

      const itemDisplayName = getShopItemName(shopInventoryItem);

      if (shopInventoryItem.shop.toString() !== shopId) {
        return res.status(400).json({ message: `物品 ${itemDisplayName} 不属于该店铺` });
      }

      if (shopInventoryItem.quantity < item.quantity) {
        return res.status(400).json({
          message: `物品 ${itemDisplayName} 库存不足，当前库存: ${shopInventoryItem.quantity}`
        });
      }

      if (!shopInventoryItem.isListed) {
        return res.status(400).json({
          message: `物品 ${itemDisplayName} 未上架，无法订购`
        });
      }

      const itemTotal = shopInventoryItem.price * item.quantity;
      totalAmount += itemTotal;

      orderItems.push({
        shopInventoryItem: shopInventoryItem._id,
        quantity: item.quantity,
        price: shopInventoryItem.price,
        itemName: itemDisplayName,
        itemSnapshot: {
          rarity: shopInventoryItem.template?.rarity,
          itemType: getShopItemType(shopInventoryItem),
          gameType: shopInventoryItem.template?.gameType,
          images: getShopItemImages(shopInventoryItem),
          runeCardInfo: shopInventoryItem.template?.runeCardInfo
        }
      });
    }

    const date = new Date();
    const year = date.getFullYear().toString().slice(-2);
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const day = date.getDate().toString().padStart(2, '0');
    // 毫秒时间戳 + 4 位随机，碰撞空间约 8.64e7×1e4，避免高并发下同日订单号撞唯一键
    const ms = String(date.getMilliseconds()).padStart(3, '0');
    const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
    const orderNumber = `ORD${year}${month}${day}${ms}${random}`;

    const order = new Order({
      orderNumber,
      user: req.user._id,
      shop: shopId,
      items: orderItems,
      totalAmount,
      notes
    });

    await order.save();

    const shopWithEmployees = await Shop.findById(shopId);
    console.log('=== 订单创建 - 店铺信息 ===');
    console.log('shopId:', shopId);
    console.log('shopWithEmployees:', shopWithEmployees ? '存在' : '不存在');
    if (shopWithEmployees) {
      console.log('店铺名称:', shopWithEmployees.name);
      console.log('店铺员工数量:', shopWithEmployees.employees ? shopWithEmployees.employees.length : 0);
      console.log('店铺员工列表:', JSON.stringify(shopWithEmployees.employees, null, 2));
    }
    
    if (shopWithEmployees && shopWithEmployees.employees && shopWithEmployees.employees.length > 0) {
      const shopEmployees = shopWithEmployees.employees.filter(e => e.role === 'owner' || e.role === 'operator' || e.role === 'staff');
      console.log('符合条件的员工数量:', shopEmployees.length);
      console.log('符合条件的员工列表:', JSON.stringify(shopEmployees, null, 2));
      
      for (const employee of shopEmployees) {
        await createNotification(
          employee.user,
          'order_created',
          '新订单',
          `您有一笔新订单：${orderNumber}，金额：¥${totalAmount}`,
          { orderId: order._id, shopId }
        );
      }

      try {
        const groupMembers = [];

        groupMembers.push({
          user: req.user._id,
          role: 'member',
          joinedAt: new Date()
        });

        for (const employee of shopEmployees) {
          if (employee.user) {
            let chatRole = 'member';
            if (employee.role === 'owner') {
              chatRole = 'owner';
            } else if (employee.role === 'operator') {
              chatRole = 'admin';
            }
            groupMembers.push({
              user: employee.user,
              role: chatRole,
              joinedAt: new Date()
            });
          }
        }

        const groupName = `${orderNumber} - ${shopWithEmployees.name}`;
        const groupChat = await chatService.createGroupConversation({
          name: groupName,
          description: `订单群聊：${orderNumber}`,
          creator: req.user._id,
          participants: groupMembers,
          groupType: 'custom',
          level: 1,
          isPublic: false,
          maxMembers: 50,
          settings: {
            allowInvite: false,
            allowImages: true,
            allowAnonymous: false,
            allowNicknameChange: true
          }
        }, `群聊 ${groupName} 创建成功！`);

        order.groupChat = groupChat._id;
        await order.save();
      } catch (groupError) {
        console.error('创建群聊失败 (订单仍成功):', groupError.message);
      }
    }

    res.status(201).json({
      success: true,
      message: '订单创建成功',
      data: order
    });
  } catch (error) {
    console.error('创建订单错误:', error);
    res.status(500).json({ success: false, message: '服务器错误' });
  }
});

router.get('/', protect, async (req, res) => {
  try {
    const { status } = req.query;
    const { page, limit, skip } = parsePagination(req.query, 20);

    const filter = { user: req.user._id };
    if (status) {
      filter.status = status;
    }

    const orders = await Order.find(filter)
      .populate('shop', 'name logo employees')
      .populate('user', 'username email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    // 一次性批量取所有订单涉及的店铺员工 user 信息，避免逐订单查询（N+1）
    const allEmployeeIds = new Set();
    for (const order of orders) {
      if (order.shop?.employees?.length) {
        order.shop.employees.forEach(e => { if (e.user) allEmployeeIds.add(String(e.user)); });
      }
    }
    const userMap = {};
    if (allEmployeeIds.size) {
      const users = await User.find({ _id: { $in: [...allEmployeeIds] } }).select('_id username email').lean();
      users.forEach(u => { userMap[u._id.toString()] = { _id: u._id, username: u.username, email: u.email }; });
    }
    for (const order of orders) {
      if (order.shop?.employees?.length) {
        order.shop.employees = order.shop.employees.map(e => {
          const userIdStr = e.user?.toString ? e.user.toString() : String(e.user);
          return { ...e, user: userMap[userIdStr] || e.user };
        });
      }
    }

    const total = await Order.countDocuments(filter);

    res.json({
      success: true,
      data: orders,
      pagination: {
        total,
        pages: Math.ceil(total / limit),
        currentPage: page,
        limit
      }
    });
  } catch (error) {
    console.error('获取订单列表错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

router.get('/:orderId', protect, async (req, res) => {
  try {
    const order = await Order.findById(req.params.orderId)
      .populate('shop', 'name logo location contactInfo employees')
      .populate('user', 'username email');

    if (!order) {
      return res.status(404).json({ message: '订单不存在' });
    }

    const isOrderUser = order.user._id.toString() === req.user._id.toString();
    const shop = await Shop.findById(order.shop._id);
    const isShopEmployee = shop && shop.employees.some(e => e.user.toString() === req.user._id.toString());

    if (!isOrderUser && !isShopEmployee && req.user.role !== 'superadmin') {
      return res.status(403).json({ message: '无权查看此订单' });
    }

    res.json({
      success: true,
      data: order
    });
  } catch (error) {
    console.error('获取订单详情错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 设置群聊过期时间的辅助函数
const setGroupChatExpiration = async (order, senderUserId, days = 3) => {
  if (order.groupChat) {
    try {
      const Conversation = require('../models/Conversation').Conversation;
      const groupChat = await Conversation.findById(order.groupChat);
      if (groupChat) {
        // 设置过期时间为N天后
        const expirationDate = new Date();
        expirationDate.setDate(expirationDate.getDate() + days);
        groupChat.expiresAt = expirationDate;
        await groupChat.save();
        // 系统消息走 chatService（独立 Message 文档 + lastMessage 摘要）
        await chatService.sendMessage(
          order.groupChat, senderUserId,
          `订单 ${order.orderNumber} 已完成！本群聊将在 ${days} 天后自动解散。如有需要，请保存重要内容。`,
          'system'
        );
        console.log(`订单 ${order.orderNumber} 群聊 ${order.groupChat} 已设置为 ${days} 天后过期`);
      }
    } catch (groupError) {
      console.error('设置群聊过期时间失败:', groupError);
    }
  }
};

router.put('/:orderId/cancel', protect, async (req, res) => {
  try {
    const { reason } = req.body;
    const order = await Order.findById(req.params.orderId);

    if (!order) {
      return res.status(404).json({ message: '订单不存在' });
    }

    if (order.status !== 'pending') {
      return res.status(400).json({ message: '只能取消待确认的订单' });
    }

    const isOrderUser = order.user.toString() === req.user._id.toString();
    const shop = await Shop.findById(order.shop);
    // 店铺方取消订单属于写操作：仅店主/operator 或具备库存/销售管理权限的员工可执行，
    // 与 confirm/complete 的 abac write 权限保持一致，避免低权 staff 越权取消。
    const shopEmployee = shop?.employees.find(e => e.user.toString() === req.user._id.toString());
    const canShopCancel = !!shopEmployee && (
      ['owner', 'operator'].includes(shopEmployee.role) ||
      shopEmployee.permissions?.canManageInventory === true ||
      shopEmployee.permissions?.canRecordSales === true
    );

    if (!isOrderUser && !canShopCancel && req.user.role !== 'superadmin') {
      return res.status(403).json({ message: '无权取消此订单' });
    }

    // 原子抢占状态：与 confirm 并发时只有一个成功
    const cancelledOrder = await Order.findOneAndUpdate(
      { _id: order._id, status: 'pending' },
      {
        $set: {
          status: 'cancelled',
          cancelReason: reason || '',
          cancelledBy: req.user._id,
          cancelledAt: new Date()
        }
      },
      { new: true }
    );
    if (!cancelledOrder) {
      return res.status(400).json({ message: '订单状态已变化，请刷新后重试' });
    }
    order.status = 'cancelled';

    // 如果订单有关联的群聊，则解散群聊（级联清理消息与已读状态）
    if (order.groupChat) {
      try {
        const Conversation = require('../models/Conversation').Conversation;
        const groupChat = await Conversation.findById(order.groupChat);
        if (groupChat) {
          await chatService.sendMessage(
            order.groupChat, req.user._id,
            `由于订单 ${order.orderNumber} 已取消，群聊即将解散`, 'system'
          );
          await chatService.deleteConversation(order.groupChat);
          console.log(`订单 ${order.orderNumber} 已取消，群聊 ${order.groupChat} 已解散`);
        }
      } catch (groupError) {
        console.error('解散群聊失败:', groupError);
      }
    }

    if (shop) {
      const shopOwners = shop.employees.filter(e => e.role === 'owner' || e.role === 'manager');
      for (const owner of shopOwners) {
        await createNotification(
          owner.user,
          'order_cancelled',
          '订单取消',
          `订单 ${order.orderNumber} 已被取消，取消原因：${reason || '未填写'}`,
          { orderId: order._id, shopId: shop._id }
        );
      }
    }

    await createNotification(
      order.user,
      'order_cancelled',
      '订单已取消',
      `您的订单 ${order.orderNumber} 已被取消，取消原因：${reason || '未填写'}`,
      { orderId: order._id, shopId: order.shop }
    );

    res.json({
      success: true,
      message: '订单已取消',
      data: order
    });
  } catch (error) {
    console.error('取消订单错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 校验订单所属店铺与 URL 中的 shopId 一致，防止跨店铺越权操作
// 兼容 /api/orders/:orderId/* 挂载点：ABAC 依赖 shopId，这里从订单反查并注入
const injectShopIdFromOrder = async (req, res, next) => {
  if (req.params.shopId || !req.params.orderId) return next();
  try {
    const order = await Order.findById(req.params.orderId).select('shop').lean();
    if (order?.shop) req.params.shopId = order.shop.toString();
  } catch { /* 交给后续路由处理 */ }
  next();
};

const assertOrderShop = (order, req, res) => {
  if (req.params.shopId && order.shop && order.shop.toString() !== req.params.shopId) {
    res.status(403).json({ message: '订单不属于当前店铺' });
    return false;
  }
  return true;
};

router.put('/:orderId/confirm', protect, injectShopIdFromOrder, abac({ resource: 'shop', actions: ['write'] }), async (req, res) => {
  try {
    const order = await Order.findById(req.params.orderId);

    if (!order) {
      return res.status(404).json({ message: '订单不存在' });
    }
    if (!assertOrderShop(order, req, res)) return;

    if (order.status !== 'pending') {
      return res.status(400).json({ message: '只能确认待确认的订单' });
    }

    for (const item of order.items) {
      const shopItem = await ShopInventoryItem.findById(item.shopInventoryItem);
      if (!shopItem) {
        return res.status(404).json({ message: `物品 ${item.itemName} 不存在` });
      }

      if (shopItem.quantity < item.quantity) {
        return res.status(400).json({ 
          message: `物品 ${item.itemName} 库存不足，当前库存: ${shopItem.quantity}，需要: ${item.quantity}` 
        });
      }
    }

    // 原子抢占状态：并发确认/取消时只有一个成功，避免"读 status→save"互相覆盖
    const confirmedOrder = await Order.findOneAndUpdate(
      { _id: order._id, status: 'pending' },
      { $set: { status: 'confirmed', confirmedBy: req.user._id, confirmedAt: new Date() } },
      { new: true }
    );
    if (!confirmedOrder) {
      return res.status(400).json({ message: '订单状态已变化，请刷新后重试' });
    }
    order.status = 'confirmed';

    await createNotification(
      order.user,
      'order_confirmed',
      '订单已确认',
      `您的订单 ${order.orderNumber} 已确认！`,
      { orderId: order._id, shopId: order.shop }
    );

    res.json({
      success: true,
      message: '订单已确认',
      data: order
    });
  } catch (error) {
    console.error('确认订单错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

router.put('/:orderId/complete', protect, injectShopIdFromOrder, abac({ resource: 'shop', actions: ['write'] }), async (req, res) => {
  try {
    const orderId = req.params.orderId;
    // 在锁外先做跨店铺越权校验（ABAC 只校验 URL 中的 shopId）
    if (req.params.shopId) {
      const targetOrder = await Order.findById(orderId).select('shop').lean();
      if (!targetOrder) return res.status(404).json({ message: '订单不存在' });
      if (targetOrder.shop && targetOrder.shop.toString() !== req.params.shopId) {
        return res.status(403).json({ message: '订单不属于当前店铺' });
      }
    }
    const result = await withLock(`order:complete:${orderId}`, async () => {
      // 原子抢占订单状态，避免并发重复完成
      const claimed = await Order.findOneAndUpdate(
        { _id: orderId, status: 'confirmed' },
        { $set: { status: 'completed', completedBy: req.user._id, completedAt: new Date() } },
        { new: true }
      );
      if (!claimed) return { error: 'ORDER_NOT_CLAIMABLE' };

      // 带库存条件的原子扣减；任一失败则回滚已扣减项并恢复订单状态
      const deducted = [];
      try {
        for (const item of claimed.items) {
          const updated = await ShopInventoryItem.findOneAndUpdate(
            { _id: item.shopInventoryItem, quantity: { $gte: item.quantity } },
            { $inc: { quantity: -item.quantity } },
            { new: true }
          );
          if (!updated) throw new Error(`物品 ${item.itemName} 库存不足`);
          deducted.push({ id: item.shopInventoryItem, quantity: item.quantity });
        }
      } catch (error) {
        for (const entry of deducted) {
          await ShopInventoryItem.findByIdAndUpdate(entry.id, { $inc: { quantity: entry.quantity } });
        }
        await Order.findByIdAndUpdate(orderId, {
          $set: { status: 'confirmed' }, $unset: { completedBy: 1, completedAt: 1 }
        });
        return { error: error.message };
      }

      // 仅卡牌商品入用户电子卡册（原子 upsert）；自定义商品不入库，由店家线下交付
      const credited = [];
      let hasCardItem = false;
      try {
        for (const item of claimed.items) {
          const shopInventoryItem = await ShopInventoryItem.findById(item.shopInventoryItem);
          if (!shopInventoryItem?.template) continue;
          hasCardItem = true;
          await UserInventory.findOneAndUpdate(
            { userId: claimed.user, inventoryItemId: shopInventoryItem.template },
            {
              $inc: { quantity: item.quantity },
              $setOnInsert: {
                userId: claimed.user,
                inventoryItemId: shopInventoryItem.template,
                value: item.price
              }
            },
            { upsert: true, new: true }
          );
          credited.push({ userId: claimed.user, inventoryItemId: shopInventoryItem.template, quantity: item.quantity });
        }
      } catch (creditError) {
        // 卡册入账失败：回滚店铺库存、已入账物品与订单状态
        for (const entry of deducted) {
          await ShopInventoryItem.findByIdAndUpdate(entry.id, { $inc: { quantity: entry.quantity } });
        }
        for (const entry of credited) {
          await UserInventory.findOneAndUpdate(
            { userId: entry.userId, inventoryItemId: entry.inventoryItemId },
            { $inc: { quantity: -entry.quantity } }
          );
        }
        await Order.findByIdAndUpdate(orderId, {
          $set: { status: 'confirmed' }, $unset: { completedBy: 1, completedAt: 1 }
        });
        return { error: `入账失败：${creditError.message}` };
      }

      // 店铺订单为线下结算：系统不代收星币，因此不累加店铺营收（避免"零付款却虚增营收"）。
      // 线上支付走平台商店 platformStore，营收由那边的扣款链路记账。

      await createNotification(
        claimed.user,
        'order_completed',
        '订单已完成',
        `您的订单 ${claimed.orderNumber} 已完成，感谢购买！${hasCardItem ? '卡牌已添加到您的电子卡册' : '请与店家确认交付方式'}。`,
        { orderId: claimed._id, shopId: claimed.shop }
      );

      await setGroupChatExpiration(claimed, req.user._id, 3);
      return { order: claimed, hasCardItem };
    });

    if (result.error === 'ORDER_NOT_CLAIMABLE') {
      return res.status(400).json({ message: '订单不存在或不是已确认状态' });
    }
    if (result.error) {
      return res.status(400).json({ message: result.error });
    }

    res.json({
      success: true,
      message: result.hasCardItem ? '订单已完成，库存已扣减，卡牌已添加到用户电子卡册' : '订单已完成，库存已扣减',
      data: result.order
    });
  } catch (error) {
    console.error('完成订单错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

router.get('/shop/list', protect, abac({ resource: 'shop', actions: ['readReports'] }), async (req, res) => {
  try {
    const shopId = req.params.shopId;
    const { status } = req.query;
    const { page, limit, skip } = parsePagination(req.query, 20);

    const filter = { shop: shopId };
    if (status) {
      filter.status = status;
    }

    const orders = await Order.find(filter)
      .populate('user', 'username email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Order.countDocuments(filter);

    res.json({
      success: true,
      data: orders,
      pagination: {
        total,
        pages: Math.ceil(total / limit),
        currentPage: page,
        limit
      }
    });
  } catch (error) {
    console.error('获取店铺订单列表错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

module.exports = router;
