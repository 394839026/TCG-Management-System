const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const InventoryItem = require('../models/Inventory');
const UserInventory = require('../models/UserInventory');
const UserStatsHistory = require('../models/UserStatsHistory');
const Task = require('../models/Task');
const UserTask = require('../models/UserTask');
const InventoryViewRequest = require('../models/InventoryViewRequest');
const User = require('../models/User');
const { filterSensitiveFields, USER_INVENTORY_ALLOWED } = require('../utils/security');
const TradeListing = require('../models/TradeListing');
const Deck = require('../models/Deck');

const { getPeriodStart, getPeriodEnd, updateTaskProgress } = require('../utils/taskProgress');
const {
  SVE_LINKAGE_IP_SETS,
  isAdminRole,
  isGameAllowedForUser,
  buildAdminOnlyGameExclusion
} = require('../utils/constants');
const { parsePagination } = require('../utils/pagination');
const { applyCardSearch, buildManaCostBucketQuery } = require('../utils/cardSearch');

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toPlainObject(doc) {
  return doc && typeof doc.toObject === 'function' ? doc.toObject() : doc;
}

// 影之诗职业筛选项：普通职业 + 联动 IP 名（按对应卡盒聚合）
const SVE_PROFESSIONS = ['龙族', '皇家', '妖精', '巫师', '梦魇', '主教', '中立'];
const SVE_LINKAGE_IPS = Object.keys(SVE_LINKAGE_IP_SETS);

router.get('/', protect, async (req, res) => {
  try {
    const { itemType, search, sort = 'createdAt', order = 'desc', page = 1, limit, rarity, gameType, priceMin, priceMax, showZeroQuantity, version, cardProperty, colorIdentity, profession, setName, rarityCode, manaCost } = req.query;

    // 「物料」为管理员专属品类，普通玩家显式查询时直接拒绝
    if (gameType && gameType !== 'all' && !isGameAllowedForUser(gameType, req.user)) {
      return res.status(403).json({ message: '无权访问物料品类' });
    }

    
    // 用户库存获取所有数据（包括模板，模板的用户数量会显示为0）
    const query = {};

    if (itemType && itemType !== 'all') {
      if (itemType.includes(',')) {
        query.itemType = { $in: itemType.split(',') };
      } else {
        query.itemType = itemType;
      }
    }

    // 搜索覆盖卡名/编号/描述/关键词；已有过滤条件会安全合并到 $and
    applyCardSearch(query, search);

    if (rarity && rarity !== 'all') {
      if (rarity.includes(',')) {
        query.rarity = { $in: rarity.split(',') };
      } else {
        query.rarity = rarity;
      }
    }

    if (gameType && gameType !== 'all') {
      const gameTypeCondition = {
        $or: [
          { gameType: gameType },
          { gameType: { $elemMatch: { $eq: gameType } } }
        ]
      };
      
      if (query.$and) {
        // 如果已经有 $and（来自 search），把 gameType 条件加入进去
        query.$and.push(gameTypeCondition);
      } else if (query.$or) {
        // 如果有 $or 但没有 $and，需要改成 $and 结构
        const existingOr = query.$or;
        delete query.$or;
        query.$and = [
          { $or: existingOr },
          gameTypeCondition
        ];
      } else {
        // 直接用 gameType 的 $or 条件
        Object.assign(query, gameTypeCondition);
      }
    }

    if (version && version !== 'all') {
      if (version.includes(',')) {
        query['runeCardInfo.version'] = { $in: version.split(',') };
      } else {
        query['runeCardInfo.version'] = version;
      }
    }

    if (cardProperty && cardProperty !== 'all') {
      if (cardProperty.includes(',')) {
        query.cardProperty = { $in: cardProperty.split(',') };
      } else {
        query.cardProperty = cardProperty;
      }
    }

    if (colorIdentity && colorIdentity !== 'all') {
      if (colorIdentity.includes(',')) {
        query.colorIdentity = { $in: colorIdentity.split(',') };
      } else {
        query.colorIdentity = colorIdentity;
      }
    }

    // 影之诗职业/联动筛选（无职业概念的游戏不使用该字段）
    // 普通职业按 profession 字段，联动 IP 按对应卡盒 setName 聚合。
    // 各维度之间取交集（AND）：普通职业 ∩ 联动IP ∩ 卡盒；同一维度内多选仍为并集（$in）。
    if (profession && profession !== 'all') {
      const values = String(profession).split(',').filter(Boolean);
      const normalProfessions = values.filter(v => SVE_PROFESSIONS.includes(v));
      const linkageSets = [];
      values.filter(v => SVE_LINKAGE_IPS.includes(v)).forEach(ip => {
        linkageSets.push(...SVE_LINKAGE_IP_SETS[ip]);
      });
      // 分别追加到 $and，避免两类条件相互覆盖，也避免被卡盒 setName 条件覆盖
      if (normalProfessions.length) {
        query.$and = (query.$and || []).concat([{ gameType: 'shadowverse-evolve', profession: { $in: normalProfessions } }]);
      }
      if (linkageSets.length) {
        query.$and = (query.$and || []).concat([{ gameType: 'shadowverse-evolve', setName: { $in: [...new Set(linkageSets)] } }]);
      }
    }

    // 影之诗卡盒（setName）：与职业/联动IP维度取交集
    if (setName && setName !== 'all') {
      query.$and = (query.$and || []).concat([{ gameType: 'shadowverse-evolve', setName }]);
    }

    // 原始稀有度代号（BR/GR/SR 等）
    if (rarityCode && rarityCode !== 'all') {
      query.originalRarity = rarityCode.includes(',')
        ? { $in: rarityCode.split(',') }
        : rarityCode;
    }

    // 费用档位筛选（全部 IP 通用）：0-6 / 7+ / 未标注
    // 同一维度多选取并集，与搜索/IP/职业等其它维度保持 AND
    const manaCostCondition = buildManaCostBucketQuery(manaCost);
    if (manaCostCondition) {
      query.$and = (query.$and || []).concat([manaCostCondition]);
    }

    if (priceMin) {
      query.value = query.value || {};
      query.value.$gte = parseFloat(priceMin);
    }
    if (priceMax) {
      query.value = query.value || {};
      query.value.$lte = parseFloat(priceMax);
    }

    // 普通玩家在任何查询条件下都看不到管理员专属的物料品类
    if (!isAdminRole(req.user)) {
      query.$and = (query.$and || []).concat([buildAdminOnlyGameExclusion()]);
    }

    const sortOrder = order === 'asc' ? 1 : -1;
    let sortOptions = { [sort]: sortOrder };

    if (sort === 'userQuantity') {
      sortOptions = {};
    }

    // 只展示已拥有卡牌时，先用用户库存记录缩小范围，避免把整张卡表读进内存
    const onlyOwned = showZeroQuantity === 'false';
    const { page: safePage, limit: safeLimit, skip } = parsePagination(req.query, 100, 500);
    const userInventory = await UserInventory.find({
      userId: req.user._id,
      ...(onlyOwned ? { quantity: { $gt: 0 } } : {}),
    }).lean();

    const userInventoryMap = new Map();
    userInventory.forEach(ui => {
      userInventoryMap.set(ui.inventoryItemId.toString(), ui);
    });

    let items;
    let total;

    const needsMemorySort = sort === 'userQuantity' || sort === 'userValue';
    if (onlyOwned) {
      // 个人资产通常较小；仅内存排序时取可见窗口，其余分页下沉到数据库
      query._id = { $in: userInventory.map(ui => ui.inventoryItemId) };
      [items, total] = await Promise.all([
        InventoryItem.find(query).sort(sortOptions)
          .skip(needsMemorySort ? 0 : skip)
          .limit(needsMemorySort ? Math.min(500, skip + safeLimit) : safeLimit)
          .lean(),
        InventoryItem.countDocuments(query)
      ]);
    } else {
      // 浏览全部卡牌时分页下沉到数据库，避免读取 8000+ 文档后再切片
      [items, total] = await Promise.all([
        InventoryItem.find(query).sort(sortOptions)
          .skip(needsMemorySort ? 0 : skip)
          .limit(needsMemorySort ? Math.min(500, skip + safeLimit) : safeLimit)
          .lean(),
        InventoryItem.countDocuments(query)
      ]);
    }

    let itemsWithUserInfo = items.map(item => {
      const userItem = userInventoryMap.get(item._id.toString());
      return {
        ...toPlainObject(item),
        userQuantity: userItem?.quantity || 0,
        userBorrowedQuantity: userItem?.borrowedQuantity || 0,
        userValue: userItem?.value || 0,
        userIsFavorite: userItem?.isFavorite || false,
        userNotes: userItem?.notes || '',
        userInventoryId: userItem?._id || null
      };
    });

    if (sort === 'userQuantity') {
      itemsWithUserInfo.sort((a, b) => {
        return sortOrder * (a.userQuantity - b.userQuantity);
      });
    } else if (sort === 'userValue') {
      itemsWithUserInfo.sort((a, b) => {
        return sortOrder * (a.userValue - b.userValue);
      });
    }

    // 数据库层已完成分页；内存排序的字段需按可见窗口切片
    let paginatedItems = itemsWithUserInfo;
    if (needsMemorySort) {
      paginatedItems = itemsWithUserInfo.slice(skip, skip + safeLimit);
    }

    res.json({
      success: true,
      count: paginatedItems.length,
      total,
      page: safePage,
      pages: Math.ceil(total / safeLimit),
      data: paginatedItems
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 清空个人电子卡册属于高危操作，仅管理员及以上角色可用
router.delete('/clear-all', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    // 存在占用中的卡牌时拒绝清空，否则取消挂单/删除卡组会凭空重建卡册记录
    const activeTrade = await TradeListing.countDocuments({
      seller: req.user._id,
      status: { $in: ['active', 'pending'] },
      'items.item': { $exists: true, $ne: null }
    });
    const activeDeck = await Deck.countDocuments({ owner: req.user._id, builtFromInventory: true });
    if (activeTrade > 0 || activeDeck > 0) {
      return res.status(400).json({
        message: `仍有 ${activeTrade} 个进行中的星网挂单和 ${activeDeck} 个库存构筑卡组占用卡牌，请先取消挂单或删除卡组后再清空`
      });
    }
    const result = await UserInventory.deleteMany({ userId: req.user._id });
    res.json({
      success: true,
      message: `已清空 ${result.deletedCount} 条电子卡册数据`
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: '服务器错误' });
  }
});

router.get('/stats', protect, async (req, res) => {
  try {
    let userInventory = await UserInventory.find({ userId: req.user._id }).populate('inventoryItemId').lean();
    // 普通玩家的统计不含管理员专属物料
    if (!isAdminRole(req.user)) {
      userInventory = userInventory.filter(ui => isGameAllowedForUser(ui.inventoryItemId?.gameType, req.user));
    }
    
    const totalQuantity = userInventory.reduce((sum, ui) => sum + ui.quantity, 0);
    const totalValue = userInventory.reduce((sum, ui) => sum + (ui.quantity * (ui.inventoryItemId?.value || ui.value || 0)), 0);
    
    const itemsWithQuantity = userInventory.filter(ui => ui.quantity > 0);
    const totalItems = itemsWithQuantity.length;
    
    // 计算物品种类数（按 inventoryItemId 去重，仅统计仍有数量的卡）
    const uniqueItemIds = new Set(userInventory
      .filter(ui => ui.quantity > 0 && ui.inventoryItemId)
      .map(ui => ui.inventoryItemId._id.toString()));
    const itemTypes = uniqueItemIds.size;
    
    // 辅助函数：检查物品是否属于某个游戏类型
    const isGameType = (item, type) => {
      if (!item.gameType) return false;
      if (Array.isArray(item.gameType)) {
        return item.gameType.includes(type);
      }
      return item.gameType === type;
    };

    // 过滤掉没有关联物品模板的记录
    const validItemsWithQuantity = itemsWithQuantity.filter(ui => ui.inventoryItemId);
    
    // 计算种类总数（有多少种不同的卡牌
    const digimonTypeCount = validItemsWithQuantity.filter(ui => isGameType(ui.inventoryItemId, 'digimon')).length;
    const runeTypeCount = validItemsWithQuantity.filter(ui => isGameType(ui.inventoryItemId, 'rune')).length;
    const pokemonTypeCount = validItemsWithQuantity.filter(ui => isGameType(ui.inventoryItemId, 'pokemon')).length;
    const shadowverseEvolveTypeCount = validItemsWithQuantity.filter(ui => isGameType(ui.inventoryItemId, 'shadowverse-evolve')).length;
    
    // 计算物品总数（所有卡牌加起来的数量
    const digimonCount = validItemsWithQuantity.filter(ui => isGameType(ui.inventoryItemId, 'digimon')).reduce((sum, ui) => sum + ui.quantity, 0);
    const runeCount = validItemsWithQuantity.filter(ui => isGameType(ui.inventoryItemId, 'rune')).reduce((sum, ui) => sum + ui.quantity, 0);
    const pokemonCount = validItemsWithQuantity.filter(ui => isGameType(ui.inventoryItemId, 'pokemon')).reduce((sum, ui) => sum + ui.quantity, 0);
    const shadowverseEvolveCount = validItemsWithQuantity.filter(ui => isGameType(ui.inventoryItemId, 'shadowverse-evolve')).reduce((sum, ui) => sum + ui.quantity, 0);
    
    // 获取昨天的历史记录来计算变化
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(0, 0, 0, 0);
    
    let yesterdayStats = await UserStatsHistory.findOne({
      userId: req.user._id,
      date: yesterday
    });
    
    // 记录今天的统计数据
    const todayStats = await UserStatsHistory.getOrCreateToday(req.user._id);
    todayStats.totalItems = totalItems;
    todayStats.totalQuantity = totalQuantity;
    todayStats.totalValue = totalValue;
    todayStats.itemTypes = itemTypes;
    todayStats.digimonCount = digimonCount;
    todayStats.runeCount = runeCount;
    todayStats.pokemonCount = pokemonCount;
    todayStats.shadowverseEvolveCount = shadowverseEvolveCount;
    await todayStats.save();
    
    // 计算变化
    let changes = {
      totalValueChange: 0,
      totalValuePercent: 0,
      itemTypesChange: 0,
      totalItemsChange: 0
    };
    
    if (yesterdayStats) {
      // 计算总价值变化
      const valueDiff = totalValue - yesterdayStats.totalValue;
      changes.totalValueChange = valueDiff;
      if (yesterdayStats.totalValue > 0) {
        changes.totalValuePercent = Math.round((valueDiff / yesterdayStats.totalValue) * 100);
      } else if (totalValue > 0) {
        changes.totalValuePercent = 100; // 从0到有，算100%增长
      }
      
      // 计算物品种类变化
      changes.itemTypesChange = itemTypes - yesterdayStats.itemTypes;
      
      // 计算物品总数变化
      changes.totalItemsChange = totalItems - yesterdayStats.totalItems;
    }

    res.json({
      success: true,
      data: {
        totalItems,
        totalQuantity,
        totalValue,
        digimonCount,
        runeCount,
        pokemonCount,
        shadowverseEvolveCount,
        itemTypes,
        changes
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 拍照入库等场景填写的是「本次新增数量」，在此原子累加，
// 避免前端先读取总数再写回造成并发更新互相覆盖。
router.put('/:id/increment', protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: '物品不存在' });
    }
    const quantity = Number(req.body?.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return res.status(400).json({ success: false, message: '新增数量必须为正整数' });
    }

    const inventoryItem = await InventoryItem.findById(req.params.id);
    if (!inventoryItem) {
      return res.status(404).json({ message: '物品不存在' });
    }
    if (!isGameAllowedForUser(inventoryItem.gameType, req.user)) {
      return res.status(403).json({ message: '无权操作物料品类' });
    }

    let userInventory = await UserInventory.findOne({
      userId: req.user._id,
      inventoryItemId: req.params.id
    });

    const isFirstOwned = !userInventory;
    if (isFirstOwned) {
      userInventory = await UserInventory.create({
        userId: req.user._id,
        inventoryItemId: req.params.id,
        quantity
      });
      // 首次拥有该卡牌，累计「收藏种类」类任务
      await updateTaskProgress(req.user._id, 'unique_items', 1);
    } else {
      userInventory = await UserInventory.findOneAndUpdate(
        { _id: userInventory._id },
        { $inc: { quantity } },
        { new: true }
      );
    }

    const taskResult = await updateTaskProgress(req.user._id, 'add_inventory', quantity, {
      inventoryItemId: req.params.id,
      gameType: inventoryItem.gameType
    });

    res.json({
      success: true,
      message: '入库成功',
      data: userInventory,
      tasksUpdated: taskResult.updated,
      completedTasks: taskResult.completedTasks
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: '服务器错误' });
  }
});

router.put('/:id', protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ message: '物品不存在' });
    }
    const allowedData = filterSensitiveFields(req.body, USER_INVENTORY_ALLOWED);

    const inventoryItem = await InventoryItem.findById(req.params.id);
    if (!inventoryItem) {
      return res.status(404).json({ message: '物品不存在' });
    }
    if (!isGameAllowedForUser(inventoryItem.gameType, req.user)) {
      return res.status(403).json({ message: '无权操作物料品类' });
    }

    let userInventory = await UserInventory.findOne({
      userId: req.user._id,
      inventoryItemId: req.params.id
    });

    let quantityChange = 0;
    
    if (!userInventory) {
      userInventory = await UserInventory.create({
        userId: req.user._id,
        inventoryItemId: req.params.id,
        ...allowedData
      });
      
      // 新增物品，计算变化
      quantityChange = allowedData.quantity || 1;
      // 首次拥有该卡牌，累计「收藏种类」类任务
      await updateTaskProgress(req.user._id, 'unique_items', 1);
    } else {
      const oldQuantity = userInventory.quantity || 0;
      Object.assign(userInventory, allowedData);
      // 借入的数量不能靠手动改数量"抹掉"：自有数量下限就是借用数量。
      // 否则归还时无法扣回，会造成战队资产流失。
      const borrowedQty = userInventory.borrowedQuantity || 0;
      if ((userInventory.quantity || 0) < borrowedQty) {
        userInventory.quantity = borrowedQty;
      }
      await userInventory.save();
      
      // 计算数量变化
      const newQuantity = userInventory.quantity || 0;
      if (newQuantity > oldQuantity) {
        quantityChange = newQuantity - oldQuantity;
      }
    }

    // 更新任务进度（如果数量有增加
    let taskResult = { updated: 0, completedTasks: [] };
    if (quantityChange > 0) {
      console.log(`🔄 更新添加库存，数量变化: ${quantityChange}`);
      taskResult = await updateTaskProgress(req.user._id, 'add_inventory', quantityChange, {
        inventoryItemId: req.params.id,
        gameType: userInventory.gameType
      });
    }

    res.json({
      success: true,
      message: '更新成功',
      data: userInventory,
      tasksUpdated: taskResult.updated,
      completedTasks: taskResult.completedTasks
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// 查看他人库存
router.get('/user/:userId', protect, async (req, res) => {
  try {
    const { userId } = req.params;
    const { itemType, search, sort = 'createdAt', order = 'desc', page = 1, limit, rarity, gameType, showZeroQuantity, version, cardProperty } = req.query;

    if (gameType && gameType !== 'all' && !isGameAllowedForUser(gameType, req.user)) {
      return res.status(403).json({ message: '无权访问物料品类' });
    }
    
    // 如果是查看自己的库存，直接返回
    if (userId === req.user._id.toString()) {
      return res.redirect('/api/user-inventory');
    }

    // 检查是否有查看权限
    const permission = await InventoryViewRequest.findOne({
      requester: req.user._id,
      owner: userId,
      status: 'accepted'
    });

    if (!permission || permission.isExpired()) {
      return res.status(403).json({ 
        success: false, 
        message: '您没有权限查看该用户的库存，请先申请查看权限' 
      });
    }

    // 获取用户信息
    const ownerUser = await User.findById(userId).select('username avatar');
    if (!ownerUser) {
      return res.status(404).json({ message: '用户不存在' });
    }

    console.log('=== 查看他人库存 ===');
    console.log('查看用户:', ownerUser.username);
    
    // 用户库存获取所有数据（包括模板，模板的用户数量会显示为0）
    const query = {};

    if (itemType && itemType !== 'all') {
      if (itemType.includes(',')) {
        query.itemType = { $in: itemType.split(',') };
      } else {
        query.itemType = itemType;
      }
    }

    applyCardSearch(query, search);

    if (rarity && rarity !== 'all') {
      if (rarity.includes(',')) {
        query.rarity = { $in: rarity.split(',') };
      } else {
        query.rarity = rarity;
      }
    }

    if (gameType && gameType !== 'all') {
      const gameTypeCondition = {
        $or: [
          { gameType: gameType },
          { gameType: { $elemMatch: { $eq: gameType } } }
        ]
      };
      
      if (query.$and) {
        query.$and.push(gameTypeCondition);
      } else if (query.$or) {
        const existingOr = query.$or;
        delete query.$or;
        query.$and = [
          { $or: existingOr },
          gameTypeCondition
        ];
      } else {
        Object.assign(query, gameTypeCondition);
      }
    }

    if (version && version !== 'all') {
      if (version.includes(',')) {
        query['runeCardInfo.version'] = { $in: version.split(',') };
      } else {
        query['runeCardInfo.version'] = version;
      }
    }

    if (cardProperty && cardProperty !== 'all') {
      if (cardProperty.includes(',')) {
        query.cardProperty = { $in: cardProperty.split(',') };
      } else {
        query.cardProperty = cardProperty;
      }
    }

    // 查看他人库存时同样隐藏管理员专属物料
    if (!isAdminRole(req.user)) {
      query.$and = (query.$and || []).concat([buildAdminOnlyGameExclusion()]);
    }

    const sortOrder = order === 'asc' ? 1 : -1;
    let sortOptions = { [sort]: sortOrder };

    if (sort === 'userQuantity') {
      sortOptions = {};
    }

    const { page: safePage, limit: safeLimit, skip } = parsePagination(req.query, 100, 500);
    const userInventory = await UserInventory.find({ userId: userId }).lean();
    console.log('用户拥有的库存记录数:', userInventory.length);

    const onlyOwned = showZeroQuantity === 'false';
    const needsMemorySort = sort === 'userQuantity' || sort === 'userValue';
    const ownedIds = userInventory.map(ui => ui.inventoryItemId);
    const itemQuery = onlyOwned ? { ...query, _id: { $in: ownedIds } } : query;
    const [items, total] = await Promise.all([
      InventoryItem.find(itemQuery).sort(sortOptions)
        .limit(needsMemorySort ? Math.min(500, skip + safeLimit) : safeLimit)
        .skip(needsMemorySort ? 0 : skip)
        .lean(),
      InventoryItem.countDocuments(itemQuery)
    ]);
    console.log('数据库物品总数:', total);
    
    const userInventoryMap = new Map();
    userInventory.forEach(ui => {
      userInventoryMap.set(ui.inventoryItemId.toString(), ui);
    });

    let itemsWithUserInfo = items.map(item => {
      const userItem = userInventoryMap.get(item._id.toString());
      return {
        ...toPlainObject(item),
        userQuantity: userItem?.quantity || 0,
        userValue: userItem?.value || 0,
        // 不返回收藏、笔记等私人信息
      };
    });

    if (showZeroQuantity === 'false') {
      itemsWithUserInfo = itemsWithUserInfo.filter(item => item.userQuantity > 0);
    }

    if (sort === 'userQuantity') {
      itemsWithUserInfo.sort((a, b) => {
        return sortOrder * (a.userQuantity - b.userQuantity);
      });
    } else if (sort === 'userValue') {
      itemsWithUserInfo.sort((a, b) => {
        return sortOrder * (a.userValue - b.userValue);
      });
    }

    // 分页：DB 已分页；仅在按用户持有量/价值排序时于内存切片
    let paginatedItems = itemsWithUserInfo;
    if (needsMemorySort) {
      paginatedItems = itemsWithUserInfo.slice(skip, skip + safeLimit);
    }

    // 计算简单统计信息
    const totalQuantity = userInventory.reduce((sum, ui) => sum + ui.quantity, 0);
    const totalValue = userInventory.reduce((sum, ui) => sum + (ui.quantity * ui.value), 0);
    
    const itemsWithQuantity = userInventory.filter(ui => ui.quantity > 0);
    const totalItems = itemsWithQuantity.length;

    res.json({
      success: true,
      count: paginatedItems.length,
      total,
      page: safePage,
      pages: Math.ceil(total / safeLimit),
      data: paginatedItems,
      owner: ownerUser,
      stats: {
        totalItems,
        totalQuantity,
        totalValue
      },
      permissionExpiresAt: permission.expiresAt
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: '服务器错误' });
  }
});

module.exports = router;
