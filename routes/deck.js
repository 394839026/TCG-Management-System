const express = require('express');
const { parsePagination } = require('../utils/pagination');
const router = express.Router();
const { protect } = require('../middleware/auth');
const abac = require('../middleware/abac');
const { broadcast } = require('../utils/eventBus');
const Deck = require('../models/Deck');
const UserInventory = require('../models/UserInventory');
const InventoryItem = require('../models/Inventory');
const { executeWithUserLock } = require('../middleware/concurrencyControl');
const Task = require('../models/Task');
const UserTask = require('../models/UserTask');
const { body, validationResult } = require('express-validator');

const { getPeriodStart, getPeriodEnd, updateTaskProgress } = require('../utils/taskProgress');
const { isSveLinkageSet, getSveLinkageSets, SVE_LINKAGE_PROFESSIONS } = require('../utils/constants');

// 私密卡组的只读/互动访问边界：仅所有者与管理层可见，避免通过 ID 枚举读取卡组内容
function canAccessDeck(deck, user) {
  if (!deck) return false;
  if (deck.isPublic) return true;
  if (deck.owner && deck.owner.toString() === user._id.toString()) return true;
  return user.role === 'admin' || user.role === 'superadmin';
}

// 影之诗进化对决构筑校验（官方规则）：
// - 主战者：正好 1 张（存于 legend）
// - 主卡组：40~50 张，随从/法术/护符，同名最多 3 张（存于 mainDeck）
// - 进化卡组：最多 10 张，允许「随从·进化」「护符·进化」「随从·上级」「法术·上级」（含「进化」或「上级」标签），同名最多 3 张（存于 sideDeck）
// - 职业：只能使用所选主战者职业 + 中立卡
// 进化卡组允许的标签：含「进化」或「上级」
const isEvolveCardType = (type = '') => type.includes('进化') || type.includes('上级');
const validateShadowverseDeck = (deck, cardInfoById = {}) => {
  const errors = [];
  const warnings = [];
  const { legend = [], mainDeck = [], sideDeck = [], tokens = [] } = deck;
  // 联动主战所选的卡组职业；职业主战不使用该字段
  const deckProfession = deck.deckProfession || '';

  const totalOf = (entries = []) => entries.reduce((sum, c) => sum + (Number(c.quantity) || 0), 0);
  const infoOf = (entry) => cardInfoById[String(entry.card)] || {};

  // 1. 主战者正好 1 张
  if (totalOf(legend) !== 1) errors.push('主战者必须正好有1张');

  // 2. 主卡组 40~50 张；「其他」标签卡归入 TOKEN，进化/上级标签卡归入进化卡组，均不得放进主卡组
  const mainTotal = totalOf(mainDeck);
  if (mainTotal < 40 || mainTotal > 50) {
    errors.push(`主卡组需要 40~50 张（当前 ${mainTotal}）`);
  }
  const otherInMain = mainDeck.find(entry => (infoOf(entry).itemType || '') === '其他');
  if (otherInMain) {
    const name = infoOf(otherInMain).itemName || String(otherInMain.card);
    errors.push(`「${name}」属于「其他」标签，应放入 TOKEN 而非主卡组`);
  }
  const evolveInMain = mainDeck.find(entry => isEvolveCardType(infoOf(entry).itemType));
  if (evolveInMain) {
    const name = infoOf(evolveInMain).itemName || String(evolveInMain.card);
    errors.push(`「${name}」属于进化/上级卡，应放入进化卡组而非主卡组`);
  }

  // 3. 进化卡组最多 10 张，且只能放含「进化」或「上级」标签的卡（随从·进化/护符·进化/随从·上级/法术·上级）
  const evolveTotal = totalOf(sideDeck);
  if (evolveTotal > 10) errors.push(`进化卡组最多10张（当前 ${evolveTotal}）`);
  const nonEvolve = sideDeck.find(entry => {
    const type = infoOf(entry).itemType || '';
    return type && !isEvolveCardType(type);
  });
  if (nonEvolve) {
    const name = infoOf(nonEvolve).itemName || String(nonEvolve.card);
    errors.push(`进化卡组只能放「随从·进化/护符·进化/随从·上级/法术·上级」，「${name}」不符合`);
  }

  // 4. 同名卡上限（主卡组与进化卡组分别按卡名统计，各≤3）
  for (const [label, entries] of [['主卡组', mainDeck], ['进化卡组', sideDeck]]) {
    const nameCounts = {};
    entries.forEach(entry => {
      const name = infoOf(entry).itemName || String(entry.card);
      nameCounts[name] = (nameCounts[name] || 0) + (Number(entry.quantity) || 0);
    });
    Object.entries(nameCounts).forEach(([name, count]) => {
      if (count > 3) errors.push(`${label}中「${name}」超过3张（当前 ${count} 张）`);
    });
  }

  // 5. 职业/联动盒限制
  //    - 职业主战（BP/SD 等）：主卡组与进化卡组只能用主战者职业 + 中立卡
  //    - 联动主战（CP/CSD/DSD/ETD）：只能用同一联动 IP 盒内的卡，且职业为所选卡组职业 + 中立
  const leaderInfo = infoOf(legend[0] || {});
  const leaderSet = leaderInfo.setName || '';
  const isLinkage = isSveLinkageSet(leaderSet);
  const allowedSets = isLinkage ? getSveLinkageSets(leaderSet) : [];
  // 职业主战用主战者自带职业；联动主战用用户所选卡组职业
  const effectiveProf = isLinkage ? deckProfession : (leaderInfo.profession || '');

  const allDeckCards = [...mainDeck, ...sideDeck];
  if (isLinkage) {
    if (!deckProfession) {
      errors.push('联动主战需要选择卡组职业');
    }
    // 联动盒限制：卡的 setName 必须属于同一 IP 盒集合
    const outsideBox = allDeckCards.find(entry => {
      const s = infoOf(entry).setName || '';
      return s && !allowedSets.includes(s);
    });
    if (outsideBox) {
      const name = infoOf(outsideBox).itemName || String(outsideBox.card);
      errors.push(`「${name}」不属于联动主战「${leaderInfo.itemName || ''}」可用的卡盒（${allowedSets.join('/')}）`);
    }
  }

  // 联动 IP 职业（赛马娘/偶像大师等）由上面的卡盒集合约束，卡牌本身仍是基础职业，跳过基础职业一致性校验
  if (effectiveProf && !SVE_LINKAGE_PROFESSIONS.includes(effectiveProf)) {
    const illegal = allDeckCards.find(entry => {
      const p = infoOf(entry).profession || '';
      return p && p !== '中立' && p !== effectiveProf;
    });
    if (illegal) {
      const name = infoOf(illegal).itemName || String(illegal.card);
      errors.push(`「${name}」的职业与${isLinkage ? '所选卡组职业' : '主战者'}「${effectiveProf}」不符`);
    }
  } else if (!isLinkage && !effectiveProf) {
    warnings.push('未能确定主战者职业，跳过职业一致性校验');
  }

  // 6. TOKEN：仅允许「其他」标签卡，数量与同名张数不限制
  const nonToken = tokens.find(entry => (infoOf(entry).itemType || '') !== '其他');
  if (nonToken) {
    const name = infoOf(nonToken).itemName || String(nonToken.card);
    errors.push(`TOKEN 只能放「其他」标签卡，「${name}」不符合`);
  }

  return { isValid: errors.length === 0, errors, warnings };
};

const validateRuneDeck = (deck, nameByCard = {}) => {
  const errors = [];
  const warnings = [];
  
  const { legend = [], mainDeck = [], sideDeck = [], battlefield = [], runes = [], tokens = [] } = deck;
  
  // 获取所有卡牌
  const allCards = [...legend, ...mainDeck, ...sideDeck, ...battlefield, ...runes, ...tokens];
  
  // 检查同名卡（除符文外）
  const cardCounts = {};
  allCards.forEach(card => {
    // 这里需要获取卡牌信息，但我们先假设验证通过
    // 在实际生产环境中需要从数据库获取卡牌属性
    cardCounts[card.card] = (cardCounts[card.card] || 0) + card.quantity;
  });
  
  // 1. 传奇验证（必须正好1张）
  const legendTotal = legend.reduce((sum, c) => sum + c.quantity, 0);
  if (legendTotal !== 1) {
    errors.push('传奇必须正好有1张');
  }
  
  // 2. 主卡组验证（必须正好40张）
  const mainTotal = mainDeck.reduce((sum, c) => sum + c.quantity, 0);
  if (mainTotal !== 40) {
    errors.push('主卡组必须正好有40张');
  }
  
  // 3. 备用卡组验证（最多10张）
  const sideTotal = sideDeck.reduce((sum, c) => sum + c.quantity, 0);
  if (sideTotal > 10) {
    errors.push('备用卡组最多10张');
  }

  // 同名卡（主卡组 + 备牌合并）最多 3 张：按卡名统计，异画/重印/不同编号同样计入
  const mainSideCounts = {};
  [...mainDeck, ...sideDeck].forEach(card => {
    const id = String(card.card);
    const name = nameByCard[id] || id;
    mainSideCounts[name] = (mainSideCounts[name] || 0) + card.quantity;
  });
  Object.entries(mainSideCounts).forEach(([name, count]) => {
    if (count > 3) errors.push(`卡牌「${name}」在主卡组与备牌中合计超过3张`);
  });
  
  // 4. 战场（必须正好3张）
  const battlefieldTotal = battlefield.reduce((sum, c) => sum + c.quantity, 0);
  if (battlefieldTotal !== 3) {
    errors.push('战场必须正好有3张');
  }
  
  // 5. 符文（必须正好12张）
  const runeTotal = runes.reduce((sum, c) => sum + c.quantity, 0);
  if (runeTotal !== 12) {
    errors.push('符文必须正好有12张');
  }
  
  return { isValid: errors.length === 0, errors, warnings };
};

// 统计卡组各分区按卡牌模板汇总的数量
function cardTotalsFromDeck(deck, excludeSections = []) {
  const totals = new Map();
  const addEntries = (entries) => {
    for (const entry of entries || []) {
      const id = String(entry.card?._id || entry.card || '');
      if (!id || id === 'undefined' || id === 'null') continue;
      const quantity = Number(entry.quantity) || 0;
      if (quantity <= 0) continue;
      totals.set(id, (totals.get(id) || 0) + quantity);
    }
  };
  ['legend', 'mainDeck', 'sideDeck', 'battlefield', 'runes', 'tokens']
    .filter(section => !excludeSections.includes(section))
    .forEach(section => addEntries(deck?.[section]));
  if (totals.size === 0) addEntries(deck?.cards);
  return totals;
}

// 按卡组新旧差异调整电子卡册：正数为扣减，负数为退回
async function applyDeckInventoryChange(userId, oldTotals, newTotals, useInventory) {
  return executeWithUserLock(userId, async () => {
    const returns = new Map();
    const deductions = new Map();

    if (!useInventory) {
      // 原来占用库存的卡全部退回
      for (const [id, quantity] of oldTotals) if (quantity > 0) returns.set(id, quantity);
    } else {
      const ids = new Set([...oldTotals.keys(), ...newTotals.keys()]);
      for (const id of ids) {
        const delta = (newTotals.get(id) || 0) - (oldTotals.get(id) || 0);
        if (delta > 0) deductions.set(id, delta);
        else if (delta < 0) returns.set(id, -delta);
      }
    }

    // 先校验所有扣减，避免部分扣减后才发现不足
    if (deductions.size > 0) {
      const records = await UserInventory.find({
        userId,
        inventoryItemId: { $in: [...deductions.keys()] }
      }).lean();
      const owned = new Map(records.map(record => [String(record.inventoryItemId), record.quantity || 0]));
      for (const [id, quantity] of deductions) {
        if ((owned.get(id) || 0) < quantity) {
          const card = await InventoryItem.findById(id).select('itemName').lean();
          throw new Error(`INSUFFICIENT_INVENTORY:电子卡册中「${card?.itemName || '卡牌'}」不足，需要 ${quantity} 张`);
        }
      }
    }

    const applied = [];
    for (const [id, quantity] of returns) {
      await UserInventory.findOneAndUpdate(
        { userId, inventoryItemId: id },
        { $inc: { quantity } },
        { upsert: true }
      );
      applied.push({ id, delta: quantity });
    }
    for (const [id, quantity] of deductions) {
      const updated = await UserInventory.findOneAndUpdate(
        { userId, inventoryItemId: id, quantity: { $gte: quantity } },
        { $inc: { quantity: -quantity } },
        { new: true }
      );
      if (!updated) {
        for (const op of applied.reverse()) {
          await UserInventory.findOneAndUpdate(
            { userId, inventoryItemId: op.id },
            { $inc: { quantity: -op.delta } }
          );
        }
        throw new Error('INSUFFICIENT_INVENTORY:电子卡册库存不足');
      }
      applied.push({ id, delta: -quantity });
    }
    return applied;
  });
}

async function rollbackDeckInventoryChange(userId, applied) {
  if (!applied?.length) return;
  await executeWithUserLock(userId, async () => {
    for (const op of applied) {
      await UserInventory.findOneAndUpdate(
        { userId, inventoryItemId: op.id },
        { $inc: { quantity: -op.delta } }
      );
    }
  });
}

// 用卡牌 ID 查询卡名，供同名卡限制使用（异画/重印按卡名合并）
async function getCardNameMap(deck) {
  const ids = [...new Set(
    [...(deck.legend || []), ...(deck.mainDeck || []), ...(deck.sideDeck || []),
     ...(deck.battlefield || []), ...(deck.runes || []), ...(deck.tokens || [])]
      .map(entry => String(entry.card?._id || entry.card || ''))
      .filter(Boolean)
  )];
  if (ids.length === 0) return {};
  const cards = await InventoryItem.find({ _id: { $in: ids } }).select('itemName').lean();
  return Object.fromEntries(cards.map(card => [String(card._id), card.itemName]));
}

// 按卡牌 ID 获取完整信息（名称/类型/职业），供影之诗构筑校验使用
async function getCardInfoMap(deck) {
  const ids = [...new Set(
    [...(deck.legend || []), ...(deck.mainDeck || []), ...(deck.sideDeck || []), ...(deck.tokens || [])]
      .map(entry => String(entry?.card || ''))
      .filter(id => id && id !== 'undefined' && id !== 'null')
  )];
  if (ids.length === 0) return {};
  const cards = await InventoryItem.find({ _id: { $in: ids } })
    .select('itemName itemType profession setName')
    .lean();
  return Object.fromEntries(cards.map(card => [String(card._id), {
    itemName: card.itemName,
    itemType: card.itemType,
    profession: card.profession || '',
    setName: card.setName || '',
  }]));
}

// @route   POST /api/decks
// @desc    创建卡组
// @access  Private
router.post('/', protect, [
  body('name').trim().isLength({ min: 1, max: 100 }).withMessage('卡组名称需要1-100个字符'),
  body('game').isIn(['rune', 'digimon', 'pokemon', 'shadowverse-evolve']).withMessage('游戏类型无效')
], async (req, res) => {
  try {
    console.log('收到创建卡组请求，卡组名:', req.body?.name || req.body?.deckName || '(未命名)');
    
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      console.log('验证错误:', errors.array());
      return res.status(400).json({ errors: errors.array() });
    }

    const { name, game, type, format, description, tags, isPublic, cards, legend, mainDeck, sideDeck, battlefield, runes, tokens, deckProfession } = req.body;
    const useInventory = req.body.builtFromInventory === true;
    console.log('解析后的游戏类型:', game);
    
    // 按游戏类型执行对应的构筑校验
    if (game === 'rune') {
      const nameByCard = await getCardNameMap({ legend, mainDeck, sideDeck, battlefield, runes, tokens });
      const validation = validateRuneDeck({ legend, mainDeck, sideDeck, battlefield, runes, tokens }, nameByCard);
      if (!validation.isValid) {
        return res.status(400).json({
          errors: validation.errors.map(msg => ({ msg })),
          warnings: validation.warnings
        });
      }
    } else if (game === 'shadowverse-evolve') {
      const cardInfoById = await getCardInfoMap({ legend, mainDeck, sideDeck, tokens });
      const validation = validateShadowverseDeck({ legend, mainDeck, sideDeck, tokens, deckProfession }, cardInfoById);
      if (!validation.isValid) {
        return res.status(400).json({
          errors: validation.errors.map(msg => ({ msg })),
          warnings: validation.warnings
        });
      }
    }

    // 使用库存构筑时先校验并扣减电子卡册（TOKEN 不占库存）
    let appliedInventory = [];
    if (useInventory) {
      const excluded = game === 'shadowverse-evolve' ? ['tokens'] : [];
      appliedInventory = await applyDeckInventoryChange(
        req.user._id,
        new Map(),
        cardTotalsFromDeck(req.body, excluded),
        true
      );
    }

    const deck = new Deck({
      name,
      game,
      type: type || 'deck',
      format,
      description,
      tags,
      owner: req.user._id,
      isPublic: isPublic || false,
      builtFromInventory: useInventory,
      deckProfession: deckProfession || '',
      legend: legend || [],
      mainDeck: mainDeck || [],
      sideDeck: sideDeck || [],
      battlefield: battlefield || [],
      runes: runes || [],
      tokens: tokens || [],
      cards: cards || [] // 兼容旧格式
    });

    try {
      await deck.save();
    } catch (saveError) {
      await rollbackDeckInventoryChange(req.user._id, appliedInventory);
      throw saveError;
    }
    console.log('卡组保存成功');
    
    // 更新任务进度
    console.log('🔄 更新创建卡组任务进度');
    const taskResult = await updateTaskProgress(req.user._id, 'create_deck', 1);

    res.status(201).json({
      success: true,
      message: '卡组创建成功',
      data: deck,
      tasksUpdated: taskResult.updated,
      completedTasks: taskResult.completedTasks
    });
  } catch (error) {
    console.error('创建卡组错误:', error);
    if (error.message?.startsWith('INSUFFICIENT_INVENTORY:')) {
      return res.status(400).json({ message: error.message.replace('INSUFFICIENT_INVENTORY:', '') });
    }
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/decks
// @desc    获取我的卡组列表
// @access  Private
router.get('/', protect, async (req, res) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, 20);

    const filter = { owner: req.user._id };
    
    if (req.query.game) {
      filter.game = req.query.game;
    }

    const decks = await Deck.find(filter)
      .populate('cards.card')
      .populate('owner', 'username avatar')
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Deck.countDocuments(filter);

    res.json({
      success: true,
      count: decks.length,
      total,
      pages: Math.ceil(total / limit),
      currentPage: page,
      data: decks
    });
  } catch (error) {
    console.error('获取卡组列表错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/decks/public
// @desc    获取公共卡组
// @access  Public
router.get('/public', async (req, res) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, 20);

    const filter = { isPublic: true };
    
    if (req.query.game) {
      filter.game = req.query.game;
    }
    
    if (req.query.format) {
      filter.format = req.query.format;
    }

    const decks = await Deck.find(filter)
      .populate('owner', 'username avatar')
      .select('-cards')
      .sort({ likes: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Deck.countDocuments(filter);

    res.json({
      success: true,
      count: decks.length,
      total,
      pages: Math.ceil(total / limit),
      currentPage: page,
      data: decks
    });
  } catch (error) {
    console.error('获取公共卡组错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/decks/usage
// @desc    当前用户被库存构筑卡组占用的卡牌数量
// @access  Private
router.get('/usage', protect, async (req, res) => {
  try {
    const decks = await Deck.find({ owner: req.user._id, builtFromInventory: true }).lean();
    const usage = {};
    let totalUsed = 0;
    for (const deck of decks) {
      for (const [cardId, quantity] of cardTotalsFromDeck(deck)) {
        usage[cardId] = (usage[cardId] || 0) + quantity;
        totalUsed += quantity;
      }
    }
    res.json({ success: true, data: { usage, totalUsed } });
  } catch (error) {
    console.error('获取卡组库存占用失败:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   GET /api/decks/:id
// @desc    获取卡组详情
// @access  Private (或Public如果卡组公开)
router.get('/:id', protect, async (req, res) => {
  try {
    const deck = await Deck.findById(req.params.id)
      .populate('owner', 'username avatar')
      .populate('cards.card')
      .populate('likes', 'username');

    if (!deck) {
      return res.status(404).json({ message: '卡组不存在' });
    }

    // 检查访问权限
    if (!deck.isPublic && deck.owner._id.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: '您没有权限查看此卡组' });
    }

    res.json({
      success: true,
      data: deck
    });
  } catch (error) {
    console.error('获取卡组详情错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/decks/:id
// @desc    更新卡组
// @access  Private (owner)
router.put('/:id', protect, abac({ resource: 'deck', actions: ['write'] }), async (req, res) => {
  try {
    console.log('收到更新卡组请求, ID:', req.params.id);
    console.log('更新卡组请求，字段:', Object.keys(req.body || {}).join(','));

    const { name, game, type, format, description, tags, isPublic, stats, cards, legend, mainDeck, sideDeck, battlefield, runes, tokens, deckProfession } = req.body;

    const deck = await Deck.findById(req.params.id);
    if (!deck) {
      console.log('卡组不存在');
      return res.status(404).json({ message: '卡组不存在' });
    }
    
    console.log('找到卡组:', deck._id, '当前游戏类型:', deck.game);

    const wasBuiltFromInventory = deck.builtFromInventory === true;
    const effectiveGameForInventory = game || deck.game;
    const inventoryExcluded = effectiveGameForInventory === 'shadowverse-evolve' ? ['tokens'] : [];
    const oldInventoryTotals = wasBuiltFromInventory ? cardTotalsFromDeck(deck, inventoryExcluded) : new Map();
    const useInventory = req.body.builtFromInventory !== undefined
      ? req.body.builtFromInventory === true
      : wasBuiltFromInventory;

    // 符文战场验证 - 只在明确是符文战场游戏时验证
    const effectiveGame = game || deck.game;
    if (effectiveGame === 'rune') {
      console.log('验证符文战场卡组');
      const nextDeck = {
        legend: legend !== undefined ? legend : deck.legend,
        mainDeck: mainDeck !== undefined ? mainDeck : deck.mainDeck,
        sideDeck: sideDeck !== undefined ? sideDeck : deck.sideDeck,
        battlefield: battlefield !== undefined ? battlefield : deck.battlefield,
        runes: runes !== undefined ? runes : deck.runes,
        tokens: tokens !== undefined ? tokens : deck.tokens
      };
      const nameByCard = await getCardNameMap(nextDeck);
      const validation = validateRuneDeck(nextDeck, nameByCard);
      if (!validation.isValid) {
        console.log('验证失败:', validation.errors);
        return res.status(400).json({ 
          errors: validation.errors.map(msg => ({ msg })),
          warnings: validation.warnings 
        });
      }
      console.log('验证通过');
    } else if (effectiveGame === 'shadowverse-evolve') {
      console.log('验证影之诗进化对决卡组');
      const nextDeck = {
        legend: legend !== undefined ? legend : deck.legend,
        mainDeck: mainDeck !== undefined ? mainDeck : deck.mainDeck,
        sideDeck: sideDeck !== undefined ? sideDeck : deck.sideDeck,
        tokens: tokens !== undefined ? tokens : deck.tokens,
        deckProfession: deckProfession !== undefined ? deckProfession : (deck.deckProfession || ''),
      };
      const cardInfoById = await getCardInfoMap(nextDeck);
      const validation = validateShadowverseDeck(nextDeck, cardInfoById);
      if (!validation.isValid) {
        return res.status(400).json({
          errors: validation.errors.map(msg => ({ msg })),
          warnings: validation.warnings
        });
      }
    }

    // 更新字段 - 使用更宽松的判断
    if (name !== undefined) deck.name = name;
    if (game !== undefined) deck.game = game;
    if (type !== undefined) deck.type = type;
    if (format !== undefined) deck.format = format;
    if (description !== undefined) deck.description = description;
    if (tags !== undefined) deck.tags = tags;
    if (isPublic !== undefined) deck.isPublic = isPublic;
    if (deckProfession !== undefined) deck.deckProfession = deckProfession;
    if (stats !== undefined) deck.stats = { ...deck.stats, ...stats };
    if (cards !== undefined) deck.cards = cards;
    // 更新新格式数据
    if (legend !== undefined) deck.legend = legend;
    if (mainDeck !== undefined) deck.mainDeck = mainDeck;
    if (sideDeck !== undefined) deck.sideDeck = sideDeck;
    if (battlefield !== undefined) deck.battlefield = battlefield;
    if (runes !== undefined) deck.runes = runes;
    if (tokens !== undefined) deck.tokens = tokens;
    deck.builtFromInventory = useInventory;

    // 按卡组差异调整电子卡册（退回卡组主人而非操作者），失败时回滚库存变动
    const ownerId = deck.owner?._id || deck.owner;
    let appliedInventory = [];
    try {
      appliedInventory = await applyDeckInventoryChange(
        ownerId,
        oldInventoryTotals,
        cardTotalsFromDeck(deck, inventoryExcluded),
        useInventory
      );
      console.log('准备保存卡组');
      await deck.save();
    } catch (saveError) {
      await rollbackDeckInventoryChange(ownerId, appliedInventory);
      throw saveError;
    }
    console.log('卡组保存成功');

    res.json({
      success: true,
      message: '卡组更新成功',
      data: deck
    });
  } catch (error) {
    console.error('更新卡组错误:', error);
    console.error('错误详情:', error.message);
    if (error.message?.startsWith('INSUFFICIENT_INVENTORY:')) {
      return res.status(400).json({ message: error.message.replace('INSUFFICIENT_INVENTORY:', '') });
    }
    if (error.name === 'ValidationError') {
      const validationErrors = Object.values(error.errors).map(err => ({ msg: err.message }));
      return res.status(400).json({ message: '数据验证失败', errors: validationErrors });
    }
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   DELETE /api/decks/:id
// @desc    删除卡组
// @access  Private (owner)
router.delete('/:id', protect, abac({ resource: 'deck', actions: ['delete'] }), async (req, res) => {
  try {
    const deck = await Deck.findById(req.params.id);
    if (!deck) {
      return res.status(404).json({ message: '卡组不存在' });
    }

    // 使用库存构筑的卡组，删除时把卡牌退回卡组主人（而非操作者）的电子卡册
    const ownerId = deck.owner?._id || deck.owner;
    let appliedInventory = [];
    if (deck.builtFromInventory) {
      appliedInventory = await applyDeckInventoryChange(
        ownerId,
        cardTotalsFromDeck(deck),
        new Map(),
        false
      );
    }
    try {
      await deck.deleteOne();
    } catch (deleteError) {
      await rollbackDeckInventoryChange(ownerId, appliedInventory);
      throw deleteError;
    }

    broadcast({ type: 'delete', resource: 'deck', id: req.params.id });
    res.json({
      success: true,
      message: '卡组已删除'
    });
  } catch (error) {
    console.error('删除卡组错误:', error);
    if (error.message?.startsWith('INSUFFICIENT_INVENTORY:')) {
      return res.status(400).json({ message: error.message.replace('INSUFFICIENT_INVENTORY:', '') });
    }
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/decks/:id/cards
// @desc    添加卡牌到卡组
// @access  Private (owner)
router.post('/:id/cards', protect, abac({ resource: 'deck', actions: ['write'] }), async (req, res) => {
  try {
    const { cardId, quantity, sideboard } = req.body;
    const deck = await Deck.findById(req.params.id);
    
    if (!deck) {
      return res.status(404).json({ message: '卡组不存在' });
    }
    // 库存构筑卡组只能通过主编辑接口调整，避免绕过库存扣减/退回
    if (deck.builtFromInventory) {
      return res.status(400).json({ message: '库存构筑卡组请通过编辑卡组界面调整卡牌' });
    }

    // 检查卡牌是否已在卡组中
    const existingCard = deck.cards.find(c => c.card.toString() === cardId);
    if (existingCard) {
      existingCard.quantity += quantity || 1;
      if (sideboard !== undefined) existingCard.sideboard = sideboard;
    } else {
      deck.cards.push({
        card: cardId,
        quantity: quantity || 1,
        sideboard: sideboard || false
      });
    }

    await deck.save();

    res.json({
      success: true,
      message: '卡牌已添加到卡组',
      data: deck
    });
  } catch (error) {
    console.error('添加卡牌错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   PUT /api/decks/:id/cards/:cardId
// @desc    更新卡牌数量
// @access  Private (owner)
router.put('/:id/cards/:cardId', protect, abac({ resource: 'deck', actions: ['write'] }), async (req, res) => {
  try {
    const { quantity, sideboard } = req.body;
    const deck = await Deck.findById(req.params.id);
    
    if (!deck) {
      return res.status(404).json({ message: '卡组不存在' });
    }
    if (deck.builtFromInventory) {
      return res.status(400).json({ message: '库存构筑卡组请通过编辑卡组界面调整卡牌' });
    }

    const cardEntry = deck.cards.find(c => c.card.toString() === req.params.cardId);
    if (!cardEntry) {
      return res.status(404).json({ message: '卡牌不在卡组中' });
    }

    if (quantity !== undefined) cardEntry.quantity = quantity;
    if (sideboard !== undefined) cardEntry.sideboard = sideboard;

    await deck.save();

    res.json({
      success: true,
      message: '卡牌信息已更新',
      data: deck
    });
  } catch (error) {
    console.error('更新卡牌错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   DELETE /api/decks/:id/cards/:cardId
// @desc    从卡组移除卡牌
// @access  Private (owner)
router.delete('/:id/cards/:cardId', protect, abac({ resource: 'deck', actions: ['write'] }), async (req, res) => {
  try {
    const deck = await Deck.findById(req.params.id);
    if (!deck) {
      return res.status(404).json({ message: '卡组不存在' });
    }
    if (deck.builtFromInventory) {
      return res.status(400).json({ message: '库存构筑卡组请通过编辑卡组界面调整卡牌' });
    }

    deck.cards = deck.cards.filter(c => c.card.toString() !== req.params.cardId);
    await deck.save();

    res.json({
      success: true,
      message: '卡牌已从卡组移除',
      data: deck
    });
  } catch (error) {
    console.error('移除卡牌错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/decks/:id/share
// @desc    分享卡组为公共
// @access  Private (owner)
router.post('/:id/share', protect, abac({ resource: 'deck', actions: ['write'] }), async (req, res) => {
  try {
    const deck = await Deck.findById(req.params.id);
    if (!deck) {
      return res.status(404).json({ message: '卡组不存在' });
    }

    deck.isPublic = true;
    await deck.save();

    res.json({
      success: true,
      message: '卡组已分享为公共卡组',
      data: deck
    });
  } catch (error) {
    console.error('分享卡组错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   DELETE /api/decks/:id/share
// @desc    取消分享卡组
// @access  Private (owner)
router.delete('/:id/share', protect, abac({ resource: 'deck', actions: ['write'] }), async (req, res) => {
  try {
    const deck = await Deck.findById(req.params.id);
    if (!deck) {
      return res.status(404).json({ message: '卡组不存在' });
    }

    deck.isPublic = false;
    await deck.save();

    res.json({
      success: true,
      message: '已取消分享卡组',
      data: deck
    });
  } catch (error) {
    console.error('取消分享错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/decks/:id/favorite
// @desc    收藏卡组
// @access  Private
router.post('/:id/favorite', protect, async (req, res) => {
  try {
    const deck = await Deck.findById(req.params.id);
    if (!deck) {
      return res.status(404).json({ message: '卡组不存在' });
    }
    if (!canAccessDeck(deck, req.user)) {
      return res.status(403).json({ message: '无权访问此卡组' });
    }

    deck.isFavorite = true;
    await deck.save();

    res.json({
      success: true,
      message: '卡组已收藏',
      data: deck
    });
  } catch (error) {
    console.error('收藏卡组错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   POST /api/decks/:id/like
// @desc    点赞卡组
// @access  Private
router.post('/:id/like', protect, async (req, res) => {
  try {
    const deck = await Deck.findById(req.params.id);
    if (!deck) {
      return res.status(404).json({ message: '卡组不存在' });
    }
    if (!canAccessDeck(deck, req.user)) {
      return res.status(403).json({ message: '无权访问此卡组' });
    }

    // 检查是否已点赞
    const alreadyLiked = deck.likes.some(userId => userId.toString() === req.user._id.toString());
    if (alreadyLiked) {
      return res.status(400).json({ message: '您已点赞过此卡组' });
    }

    deck.likes.push(req.user._id);
    await deck.save();

    res.json({
      success: true,
      message: '点赞成功',
      data: deck
    });
  } catch (error) {
    console.error('点赞卡组错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

// @route   DELETE /api/decks/:id/like
// @desc    取消点赞卡组
// @access  Private
router.delete('/:id/like', protect, async (req, res) => {
  try {
    const deck = await Deck.findById(req.params.id);
    if (!deck) {
      return res.status(404).json({ message: '卡组不存在' });
    }
    if (!canAccessDeck(deck, req.user)) {
      return res.status(403).json({ message: '无权访问此卡组' });
    }

    deck.likes = deck.likes.filter(userId => userId.toString() !== req.user._id.toString());
    await deck.save();

    res.json({
      success: true,
      message: '已取消点赞',
      data: deck
    });
  } catch (error) {
    console.error('取消点赞错误:', error);
    res.status(500).json({ message: '服务器错误' });
  }
});

module.exports = router;
