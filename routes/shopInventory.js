const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const abac = require('../middleware/abac');
const Shop = require('../models/Shop');
const Inventory = require('../models/Inventory');
const ShopInventoryItem = require('../models/ShopInventoryItem');
const UserInventory = require('../models/UserInventory');
const User = require('../models/User');

// @route   GET /api/shops/:shopId/inventory
// @desc    获取店铺库存
// @access  Private (店员及以上)
router.get('/:shopId/inventory', protect, abac({ resource: 'shop', actions: ['read'] }), async (req, res) => {
  try {
    const shopId = req.params.shopId;
    const { search, rarity, itemType } = req.query;

    const shop = await Shop.findById(shopId);
    if (!shop) {
      return res.status(404).json({ message: '店铺不存在' });
    }

    // 先检查旧格式的数据
    const oldInventory = await Inventory.find({ relatedShop: shopId });
    console.log('找到旧格式的店铺库存项:', oldInventory.length);
    
    // 如果有旧数据，先还回电子卡册，然后删除旧数据
    if (oldInventory.length > 0) {
      console.log('开始清理旧数据...');
      for (const oldItem of oldInventory) {
        // 把物品还回电子卡册
        const userInventory = await Inventory.findOne({
          _id: oldItem._id,
          userId: req.user._id
        });
        
        if (userInventory) {
          // 恢复电子卡册的 inShop 状态
          userInventory.inShop = false;
          userInventory.relatedShop = undefined;
          await userInventory.save();
          console.log('已还回电子卡册:', oldItem.itemName);
        }
        
        // 然后删除旧格式的店铺库存标记
        const updateResult = await Inventory.updateOne(
          { _id: oldItem._id },
          { $unset: { relatedShop: 1, inShop: 1 } }
        );
        console.log('删除 oldItem 的 relatedShop/inShop 标记');
      }
    }

    let filter = { shop: shopId };
    
    // 如果有搜索或筛选条件，需要先找到匹配的模板
    if (search || rarity || itemType) {
      const templateFilter = {};
      if (search) {
        templateFilter.$or = [
          { itemName: { $regex: search, $options: 'i' } },
          { 'runeCardInfo.cardNumber': { $regex: search, $options: 'i' } }
        ];
      }
      if (rarity) templateFilter.rarity = rarity;
      if (itemType) templateFilter.itemType = itemType;
      
      const matchingTemplates = await Inventory.find(templateFilter).select('_id');
      const templateIds = matchingTemplates.map(t => t._id);
      filter.template = { $in: templateIds };
    }

    console.log('查找店铺库存，filter:', filter);
    const inventory = await ShopInventoryItem.find(filter)
      .populate('template')
      .populate('addedBy', 'username');
    
    console.log('找到', inventory.length, '个店铺库存项');
    console.log('第一项数据:', inventory[0] ? JSON.stringify(inventory[0], null, 2) : '无数据');

    // 确保返回的数据中没有品相字段
    const sanitizedInventory = inventory.map(item => {
      const obj = item.toObject();
      delete obj.condition; // 明确删除品相字段
      return obj;
    });

    res.json({
      success: true,
      data: sanitizedInventory,
      stats: {
        totalItems: inventory.length,
        totalQuantity: inventory.reduce((sum, item) => sum + item.quantity, 0),
        totalValue: inventory.reduce((sum, item) => sum + (item.price * item.quantity), 0)
      }
    });
  } catch (error) {
    console.error('获取店铺库存错误:', error);
    res.status(500).json({ message: '服务器错误', error: error.message });
  }
});

// @route   POST /api/shops/:shopId/inventory
// @desc    添加物品到店铺库存
// @access  Private (manager)
router.post('/:shopId/inventory', protect, abac({ resource: 'shop', actions: ['write'] }), async (req, res) => {
  try {
    console.log('=== 添加物品到店铺库存请求:', {
      shopId: req.params.shopId,
      body: req.body,
      user: req.user._id
    });
    
    const shopId = req.params.shopId;
    const { inventoryItemId, price, source = 'personal_inventory', sourceNote = '' } = req.body;
    const quantity = Number(req.body.quantity ?? 1);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) {
      return res.status(400).json({ message: '数量必须是 1～1000 的整数' });
    }

    const shop = await Shop.findById(shopId);
    console.log('找到店铺:', shop ? shop._id : null);
    if (!shop) {
      console.log('店铺不存在:', shopId);
      return res.status(404).json({ message: '店铺不存在' });
    }

    const inventoryItem = await Inventory.findById(inventoryItemId);
    console.log('找到物品模板:', inventoryItem ? inventoryItem._id : null);
    if (!inventoryItem) {
      console.log('物品不存在:', inventoryItemId);
      return res.status(404).json({ message: '物品不存在' });
    }

    // 原子扣减电子卡册，避免并发超扣
    const userInventory = await UserInventory.findOneAndUpdate(
      { userId: req.user._id, inventoryItemId, quantity: { $gte: quantity } },
      { $inc: { quantity: -quantity } },
      { new: true }
    );
    if (!userInventory) {
      return res.status(400).json({ message: '您的电子卡册中没有足够数量的该物品' });
    }

    // 检查是否已存在店铺库存（使用 shop 和 template 字段）
    console.log('检查店铺库存是否存在:', { shopId, inventoryItemId });
    let shopItem = await ShopInventoryItem.findOne({ 
      shop: shopId, 
      template: inventoryItemId 
    }).populate('template');
    console.log('找到的店铺库存项:', shopItem ? shopItem._id : '不存在');
    
    if (shopItem) {
      // 如果已存在，增加数量
      shopItem.quantity += quantity;
      if (price !== undefined) shopItem.price = price;
      if (source) shopItem.source = source;
      if (sourceNote) shopItem.sourceNote = sourceNote;
    } else {
      // 创建新的店铺库存项
      shopItem = new ShopInventoryItem({
        shop: shopId,
        template: inventoryItemId,
        quantity: quantity,
        price: price !== undefined ? price : inventoryItem.value,
        addedBy: req.user._id,
        source: source,
        sourceNote: sourceNote,
        isListed: false
      });
    }

    await shopItem.save();
    await shopItem.populate('template');
    
    console.log('物品已保存到店铺库存');

    // 确保返回的数据中没有品相字段
    const sanitizedItem = shopItem.toObject();
    delete sanitizedItem.condition;

    res.status(201).json({
      success: true,
      message: '物品已添加到店铺库存',
      data: sanitizedItem
    });
  } catch (error) {
    console.error('添加店铺库存错误:', error);
    res.status(500).json({ message: '服务器错误', error: error.message });
  }
});

// @route   DELETE /api/shops/:shopId/inventory/:itemId
// @desc    从店铺库存移除物品
// @access  Private (manager)
router.delete('/:shopId/inventory/:itemId', protect, abac({ resource: 'shop', actions: ['write'] }), async (req, res) => {
  try {
    const { shopId, itemId } = req.params;

    const shop = await Shop.findById(shopId);
    if (!shop) {
      return res.status(404).json({ message: '店铺不存在' });
    }

    const shopItem = await ShopInventoryItem.findOne({ _id: itemId, shop: shopId });
    if (!shopItem) {
      return res.status(404).json({ message: '物品不存在于该店铺' });
    }

    // 退回原提供者，避免操作者借他人店铺库存套取电子卡册
    const returnUserId = shopItem.addedBy || req.user._id;
    let userInventory = await UserInventory.findOne({
      userId: returnUserId,
      inventoryItemId: shopItem.template
    });
    
    if (userInventory) {
      // 把数量还回电子卡册
      userInventory.quantity += shopItem.quantity;
      await userInventory.save();
      console.log('已将物品还回电子卡册');
    } else {
      // 如果用户没有电子卡册记录，则创建一个
      userInventory = new UserInventory({
        userId: returnUserId,
        inventoryItemId: shopItem.template,
        quantity: shopItem.quantity
      });
      await userInventory.save();
      console.log('已为用户创建电子卡册记录');
    }

    await ShopInventoryItem.findByIdAndDelete(itemId);

    res.json({
      success: true,
      message: '物品已从店铺库存移除并还回电子卡册'
    });
  } catch (error) {
    console.error('移除店铺库存错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/shops/:shopId/inventory/:itemId
// @desc    更新店铺库存物品（只能编辑数量、价格）
// @access  Private (manager)
router.put('/:shopId/inventory/:itemId', protect, abac({ resource: 'shop', actions: ['write'] }), async (req, res) => {
  try {
    const { shopId, itemId } = req.params;
    const { price } = req.body;
    const quantity = Number(req.body.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) {
      return res.status(400).json({ message: '数量必须是 1～1000 的整数' });
    }

    const shop = await Shop.findById(shopId);
    if (!shop) {
      return res.status(404).json({ message: '店铺不存在' });
    }

    const shopItem = await ShopInventoryItem.findOne({ _id: itemId, shop: shopId }).populate('template');
    if (!shopItem) {
      return res.status(404).json({ message: '物品不存在于该店铺' });
    }

    // 库存变化必须由提供者电子卡册背书：增加则原子扣减，减少则原子退回
    const delta = quantity - shopItem.quantity;
    if (delta !== 0) {
      const ownerId = shopItem.addedBy || req.user._id;
      if (delta > 0) {
        const updated = await UserInventory.findOneAndUpdate(
          { userId: ownerId, inventoryItemId: shopItem.template, quantity: { $gte: delta } },
          { $inc: { quantity: -delta } },
          { new: true }
        );
        if (!updated) return res.status(400).json({ message: '提供者电子卡册不足，无法增加店铺库存' });
      } else {
        await UserInventory.findOneAndUpdate(
          { userId: ownerId, inventoryItemId: shopItem.template },
          { $inc: { quantity: -delta } },
          { upsert: true, new: true }
        );
      }
      shopItem.quantity = quantity;
    }
    if (price !== undefined) shopItem.price = price;

    await shopItem.save();

    // 确保返回的数据中没有品相字段
    const sanitizedItem = shopItem.toObject();
    delete sanitizedItem.condition;

    res.json({
      success: true,
      message: '库存物品已更新',
      data: sanitizedItem
    });
  } catch (error) {
    console.error('更新店铺库存错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/shops/:shopId/inventory/:itemId/toggle-listed
// @desc    切换物品上下架状态
// @access  Private (manager)
router.put('/:shopId/inventory/:itemId/toggle-listed', protect, abac({ resource: 'shop', actions: ['write'] }), async (req, res) => {
  try {
    const { shopId, itemId } = req.params;
    const { isListed } = req.body;

    const shop = await Shop.findById(shopId);
    if (!shop) {
      return res.status(404).json({ message: '店铺不存在' });
    }

    const shopItem = await ShopInventoryItem.findOne({ _id: itemId, shop: shopId }).populate('template');
    if (!shopItem) {
      return res.status(404).json({ message: '物品不存在于该店铺' });
    }

    shopItem.isListed = isListed;
    await shopItem.save();

    // 确保返回的数据中没有品相字段
    const sanitizedItem = shopItem.toObject();
    delete sanitizedItem.condition;

    res.json({
      success: true,
      message: `物品已${isListed ? '上架' : '下架'}`,
      data: sanitizedItem
    });
  } catch (error) {
    console.error('切换上下架状态错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/shops/:shopId/inventory/stats
// @desc    获取店铺库存统计
// @access  Private (店员及以上)
router.get('/:shopId/inventory/stats', protect, abac({ resource: 'shop', actions: ['read'] }), async (req, res) => {
  try {
    const shopId = req.params.shopId;

    const shop = await Shop.findById(shopId);
    if (!shop) {
      return res.status(404).json({ message: '店铺不存在' });
    }

    const inventory = await ShopInventoryItem.find({ shop: shopId }).populate('template');

    const stats = {
      totalItems: inventory.length,
      totalQuantity: inventory.reduce((sum, item) => sum + item.quantity, 0),
      totalValue: inventory.reduce((sum, item) => sum + (item.price * item.quantity), 0)
    };

    res.json({
      success: true,
      data: stats
    });
  } catch (error) {
    console.error('获取店铺库存统计错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

module.exports = router;
