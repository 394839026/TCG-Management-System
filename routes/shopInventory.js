const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const abac = require('../middleware/abac');
const Shop = require('../models/Shop');
const Inventory = require('../models/Inventory');
const ShopInventoryItem = require('../models/ShopInventoryItem');
const UserInventory = require('../models/UserInventory');
const User = require('../models/User');
const { escapeRegex } = require('../utils/regex');
const { isCustomShopItem, isValidCustomImageUrl } = require('../utils/shopItem');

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

    // GET 接口保持纯读：旧格式数据迁移已由一次性脚本处理，不在此处写入

    let filter = { shop: shopId };
    
    // 如果有搜索或筛选条件，卡牌按模板匹配，自定义商品按名称/类型匹配
    if (search || rarity || itemType) {
      const templateFilter = {};
      const keyword = search ? escapeRegex(String(search).slice(0, 100)) : null;
      if (keyword) {
        templateFilter.$or = [
          { itemName: { $regex: keyword, $options: 'i' } },
          { 'runeCardInfo.cardNumber': { $regex: keyword, $options: 'i' } }
        ];
      }
      if (rarity) templateFilter.rarity = rarity;
      if (itemType && itemType !== 'custom') templateFilter.itemType = itemType;

      const matchingTemplates = await Inventory.find(templateFilter).select('_id');
      const conditions = [{ template: { $in: matchingTemplates.map(t => t._id) } }];
      if (keyword && !rarity && (!itemType || itemType === 'custom')) {
        conditions.push({ 'customItem.name': { $regex: keyword, $options: 'i' } });
      } else if (!keyword && itemType === 'custom' && !rarity) {
        conditions.push({ 'customItem.name': { $exists: true, $ne: '' } });
      }
      filter.$or = conditions;
    }

    if (process.env.DEBUG === 'true') console.log('查找店铺库存，filter:', filter);
    const inventory = await ShopInventoryItem.find(filter)
      .populate('template')
      .populate('addedBy', 'username');
    
    if (process.env.DEBUG === 'true') {
      console.log('找到', inventory.length, '个店铺库存项');
      console.log('第一项数据:', inventory[0] ? JSON.stringify(inventory[0], null, 2) : '无数据');
    }

    // 移除内部字段，避免对外暴露
    const sanitizedInventory = inventory.map(item => {
      const obj = item.toObject();
      delete obj.condition;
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
    res.status(500).json({ message: '服务器错误' });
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

    // 移除内部字段，避免对外暴露
    const sanitizedItem = shopItem.toObject();
    delete sanitizedItem.condition;

    res.status(201).json({
      success: true,
      message: '物品已添加到店铺库存',
      data: sanitizedItem
    });
  } catch (error) {
    console.error('添加店铺库存错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/shops/:shopId/inventory/custom
// @desc    添加/累加自定义商品（非卡牌）到店铺库存，可同时上架到指定货架
// @access  Private (manager)
router.post('/:shopId/inventory/custom', protect, abac({ resource: 'shop', actions: ['write'] }), async (req, res) => {
  try {
    const shopId = req.params.shopId;
    const {
      name, description, category, imageUrl, unit,
      price, shelfId
    } = req.body;
    const quantity = Number(req.body.quantity ?? 1);
    const trimmedName = typeof name === 'string' ? name.trim() : '';
    const numPrice = Number(price);

    if (!trimmedName || trimmedName.length > 100) {
      return res.status(400).json({ message: '商品名称必填且不能超过100个字符' });
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) {
      return res.status(400).json({ message: '数量必须是 1～1000 的整数' });
    }
    if (!Number.isFinite(numPrice) || numPrice < 0 || numPrice > 1e9) {
      return res.status(400).json({ message: '价格必须是非负数字' });
    }
    if (!isValidCustomImageUrl(imageUrl)) {
      return res.status(400).json({ message: '图片地址不合法，仅支持 http(s) 或站内路径' });
    }

    const shop = await Shop.findById(shopId);
    if (!shop) return res.status(404).json({ message: '店铺不存在' });

    let shelf = null;
    if (shelfId) {
      shelf = shop.shelves.find(s => s._id.toString() === shelfId);
      if (!shelf) return res.status(404).json({ message: '货架不存在' });
    }

    let shopItem = await ShopInventoryItem.findOne({ shop: shopId, 'customItem.name': trimmedName });
    if (shopItem) {
      // 同名累加时只覆盖显式传入的字段，避免抹掉已有图片/描述
      shopItem.quantity += quantity;
      shopItem.price = numPrice;
      if (description !== undefined) shopItem.customItem.description = String(description || '').trim().slice(0, 500);
      if (category !== undefined) shopItem.customItem.category = String(category || '').trim().slice(0, 40) || '其他';
      if (imageUrl !== undefined) shopItem.customItem.imageUrl = typeof imageUrl === 'string' ? imageUrl.trim() : '';
      if (unit !== undefined) shopItem.customItem.unit = String(unit || '').trim().slice(0, 20) || '件';
    } else {
      shopItem = new ShopInventoryItem({
        shop: shopId,
        customItem: {
          name: trimmedName,
          description: typeof description === 'string' ? description.trim().slice(0, 500) : '',
          category: typeof category === 'string' && category.trim() ? category.trim().slice(0, 40) : '其他',
          imageUrl: typeof imageUrl === 'string' ? imageUrl.trim() : '',
          unit: typeof unit === 'string' && unit.trim() ? unit.trim().slice(0, 20) : '件'
        },
        quantity,
        price: numPrice,
        addedBy: req.user._id,
        source: 'custom',
        isListed: Boolean(shelf)
      });
    }

    if (shelf) {
      // 新增数量同步入库，直接上架新增数量不会超过库存
      const existing = shelf.items.find(i => i.inventoryItem.toString() === shopItem._id.toString());
      if (existing) existing.quantity += quantity;
      else shelf.items.push({ inventoryItem: shopItem._id, quantity, addedAt: new Date() });
      shelf.updatedAt = new Date();
      shopItem.isListed = true;
    }

    await shopItem.save();
    if (shelf) await shop.save();

    res.status(201).json({
      success: true,
      message: shelf ? '自定义商品已添加并上架' : '自定义商品已添加到店铺库存',
      data: shopItem
    });
  } catch (error) {
    console.error('添加自定义商品错误:', error);
    res.status(500).json({ message: '服务器错误' });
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

    // 自定义商品不占用电子卡册，移除时同步清理货架上的悬挂引用
    if (isCustomShopItem(shopItem)) {
      const shop = await Shop.findById(shopId);
      if (shop) {
        shop.shelves.forEach(s => {
          s.items = s.items.filter(i => i.inventoryItem?.toString() !== itemId);
        });
        await shop.save();
      }
      await ShopInventoryItem.findByIdAndDelete(itemId);
      return res.json({ success: true, message: '自定义商品已移除' });
    }

    // 退回原提供者，避免操作者借他人店铺库存套取电子卡册（原子 upsert，避免并发丢失更新）
    const returnUserId = shopItem.addedBy || req.user._id;
    await UserInventory.findOneAndUpdate(
      { userId: returnUserId, inventoryItemId: shopItem.template },
      { $inc: { quantity: shopItem.quantity }, $setOnInsert: { userId: returnUserId, inventoryItemId: shopItem.template } },
      { upsert: true, new: true }
    );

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

    // 自定义商品不关联电子卡册，直接更新数量、价格与自定义属性
    if (isCustomShopItem(shopItem)) {
      const updates = req.body.customItem || {};
      if (price !== undefined) {
        const numPrice = Number(price);
        if (!Number.isFinite(numPrice) || numPrice < 0 || numPrice > 1e9) {
          return res.status(400).json({ message: '价格必须是非负数字' });
        }
        shopItem.price = numPrice;
      }
      if (updates.name !== undefined) {
        const trimmedName = String(updates.name).trim();
        if (!trimmedName || trimmedName.length > 100) {
          return res.status(400).json({ message: '商品名称必填且不能超过100个字符' });
        }
        const duplicated = await ShopInventoryItem.findOne({
          shop: shopId, 'customItem.name': trimmedName, _id: { $ne: itemId }
        });
        if (duplicated) {
          return res.status(400).json({ message: '同名自定义商品已存在' });
        }
        shopItem.customItem.name = trimmedName;
      }
      for (const key of ['description', 'category', 'imageUrl', 'unit']) {
        if (updates[key] !== undefined) shopItem.customItem[key] = String(updates[key]).trim();
      }
      if (!isValidCustomImageUrl(shopItem.customItem.imageUrl)) {
        return res.status(400).json({ message: '图片地址不合法，仅支持 http(s) 或站内路径' });
      }
      shopItem.quantity = quantity;
      await shopItem.save();
      return res.json({
        success: true,
        message: '自定义商品已更新',
        data: shopItem
      });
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

    // 移除内部字段，避免对外暴露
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

    // 移除内部字段，避免对外暴露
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
