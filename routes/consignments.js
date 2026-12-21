const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const mongoose = require('mongoose');
const Consignment = require('../models/Consignment');
const InventoryItem = require('../models/Inventory');
const UserInventory = require('../models/UserInventory');
const Deck = require('../models/Deck');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { protect, authorize } = require('../middleware/auth');
const { parsePagination } = require('../utils/pagination');
const { encodeDeckCode, decodeDeckCode, SLOT_FIELD } = require('../utils/deckCode');
const { createLimiter } = require('../services/sharedState');

// 寄存码失败尝试限流：按「用户 + IP」维度，每分钟最多 10 次失败；
// 只在失败时计数，正常查询/领取不受影响。Redis 模式下多实例共享计数。
const pickupCodeLimiter = createLimiter('consignment-pickup-code');
const PICKUP_FAIL_WINDOW_MS = 60 * 1000;
const PICKUP_FAIL_MAX = 10;

function pickupClientKey(req, code) {
  const user = req.user && req.user._id ? String(req.user._id) : 'anon';
  const ip = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
  return `${user}:${ip}`;
}

// 记录一次失败尝试；超过阈值时返回 429 响应，否则返回 null。
async function registerPickupFailure(req, res, code, reason) {
  console.warn(`[寄存码审计] 失败尝试 code=${code || '(空)'} user=${req.user && req.user._id} ip=${req.ip || (req.socket && req.socket.remoteAddress)} 原因=${reason}`);
  const { allowed, retryAfter } = await pickupCodeLimiter.check(
    pickupClientKey(req), PICKUP_FAIL_WINDOW_MS, PICKUP_FAIL_MAX
  );
  if (!allowed) {
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(429).json({ message: `错误尝试次数过多，请 ${retryAfter} 秒后再试` });
  }
  return null;
}

// 成功领取写审计日志（敏感操作可追溯）
function auditPickupSuccess(req, code, consignment) {
  console.info(`[寄存码审计] 成功领取 code=${code} user=${req.user && req.user._id} ip=${req.ip || (req.socket && req.socket.remoteAddress)} 清单=${consignment && consignment.consignmentNumber}`);
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const isAdmin = (user) => user && (user.role === 'admin' || user.role === 'superadmin');

// 凭码查询/领取的权限：指定接收人优先（仅其可领），未指定则任何持码登录用户可领；管理员全部可操作。
const canClaimByCode = (consignment, user) => {
  if (isAdmin(user)) return true;
  if (consignment.preferredRecipient) {
    return String(consignment.preferredRecipient) === String(user._id);
  }
  return true; // 未指定接收人：任何持码人
};

const createNotification = async (recipient, type, title, content, data = {}) => {
  try {
    await Notification.create({ recipient, type, title, content, data });
  } catch (error) {
    console.error('创建寄存通知失败:', error.message);
  }
};

// 从卡组文档生成卡组码快照（携带当时的构筑，不受原卡组后续改动影响）
const buildDeckSnapshot = async (deck) => {
  const catalogCards = await InventoryItem.find({}, '_id itemNo itemName').lean();
  const code = encodeDeckCode(deck, catalogCards);
  let totalCards = 0;
  for (const pairs of Object.values(decodeDeckCode(code).sections)) {
    totalCards += pairs.reduce((sum, pair) => sum + pair[1], 0);
  }
  return { code, totalCards };
};

// 凭卡组码在指定用户名下还原一份新卡组（不扣减实体库存，仅复制构筑方案）
const createDeckFromCode = async (code, ownerId, nameSuffix = '') => {
  const parsed = decodeDeckCode(code);
  if (!['rune', 'digimon', 'pokemon', 'shadowverse-evolve'].includes(parsed.game)) {
    throw new Error(`不支持的游戏类型：${parsed.game}`);
  }
  const nos = [...new Set(Object.values(parsed.sections).flat().map((p) => p[0]))];
  const cards = await InventoryItem.find({ itemNo: { $in: nos } })
    .select('_id itemNo itemName').lean();
  const byNo = new Map(cards.map((c) => [c.itemNo, c]));

  const payload = {
    name: `${parsed.name}${nameSuffix}`.slice(0, 100),
    game: parsed.game,
    type: parsed.type,
    format: parsed.format,
    deckProfession: parsed.deckProfession || '',
    owner: ownerId,
    isPublic: false,
    builtFromInventory: false,
    legend: [], mainDeck: [], sideDeck: [], battlefield: [], runes: [], tokens: [], cards: []
  };
  for (const [slot, pairs] of Object.entries(parsed.sections)) {
    const field = SLOT_FIELD[slot];
    if (!field) continue;
    payload[field] = pairs
      .filter((p) => byNo.has(p[0]))
      .map((p) => ({ card: String(byNo.get(p[0])._id), quantity: p[1] }));
  }
  return Deck.create(payload);
};

/**
 * 转交核心（管理员按 ID 转交 / 收件方凭码领取 共用）：
 * 校验状态与行、库存过户/卡组还原、条件更新清单、通知，失败自动补偿回滚。
 * @returns 保存后的清单 lean 文档；抛错表示失败（已回滚）
 */
async function executeTransfer({ consignment, lines, recipient, recipientName, operator, operatorName, note, contact, notify }) {
  const granted = [];
  const createdDecks = [];
  try {
    if (consignment.status === 'cancelled') throw new Error('已取消的清单不能转交');
    if (consignment.status === 'completed') throw new Error('清单已全部转交');
    if (consignment.status === 'expired') throw new Error('清单已过期，不能转交');
    if (consignment.expiresAt && new Date(consignment.expiresAt).getTime() <= Date.now()) {
      throw new Error('清单已超过转交期限，不能转交');
    }

    const needsRecipient = lines.some(line => {
      const item = consignment.items.find(it => String(it._id) === String(line.itemId));
      return item && (item.source === 'inventory' || item.source === 'deck');
    });
    if (needsRecipient && !recipient) {
      throw new Error('领取卡册物品或卡组时必须指定接收人');
    }

    // 先在内存里校验全部行，避免部分过户后才发现问题
    const seen = new Set();
    const transferItems = [];
    for (const line of lines) {
      const item = consignment.items.find(it => String(it._id) === String(line.itemId));
      if (!item) throw new Error('清单中不存在该物品');
      if (seen.has(String(line.itemId))) throw new Error('同一物品不能重复转交');
      seen.add(String(line.itemId));
      const quantity = Number(line.quantity);
      if (item.transferredQuantity + quantity > item.quantity) {
        throw new Error(`「${item.name}」剩余可转交数量不足`);
      }
      transferItems.push({ itemId: item._id, name: item.name, quantity, source: item.source });
    }

    // 执行库存过户 / 卡组还原
    for (const line of transferItems) {
      const item = consignment.items.find(it => String(it._id) === String(line.itemId));
      if (line.source === 'inventory') {
        const target = await UserInventory.findOne({
          userId: recipient._id, inventoryItemId: item.inventoryItemId
        });
        if (target) {
          await UserInventory.updateOne({ _id: target._id }, { $inc: { quantity: line.quantity } });
        } else {
          await UserInventory.create({
            userId: recipient._id,
            inventoryItemId: item.inventoryItemId,
            quantity: line.quantity
          });
        }
        granted.push({ userId: recipient._id, inventoryItemId: item.inventoryItemId, quantity: line.quantity });
      } else if (line.source === 'deck') {
        if (!item.deckCode) throw new Error(`「${item.name}」缺少卡组码快照，无法还原`);
        const restored = await createDeckFromCode(item.deckCode, recipient._id, '（寄存转交）');
        createdDecks.push(restored._id);
      }
    }

    // 条件更新清单：仅当状态仍为 pending/partial 时生效，防止并发重复领取
    const allDone = consignment.items.every(it => {
      const line = transferItems.find(t => String(t.itemId) === String(it._id));
      return it.transferredQuantity + (line ? line.quantity : 0) >= it.quantity;
    });
    const incUpdates = {};
    for (const line of transferItems) {
      const index = consignment.items.findIndex(it => String(it._id) === String(line.itemId));
      incUpdates[`items.${index}.transferredQuantity`] = line.quantity;
    }
    const updateResult = await Consignment.updateOne(
      { _id: consignment._id, status: { $in: ['pending', 'partial'] } },
      {
        $inc: incUpdates,
        $push: {
          transfers: {
            recipient: recipient ? recipient._id : null,
            recipientName: recipient ? recipient.username || '' : String(recipientName || '').trim(),
            items: transferItems,
            note: String(note || '').trim(),
            contact: String(contact || '').trim(),
            transferredBy: operator._id,
            transferredByName: String(operatorName || ''),
            transferredAt: new Date()
          }
        },
        $set: { status: allDone ? 'completed' : 'partial' }
      }
    );
    if (updateResult.modifiedCount === 0) throw new Error('清单状态已变更，转交未生效');

    const saved = await Consignment.findById(consignment._id).lean();
    await createNotification(
      saved.depositor, 'system',
      (notify && notify.depositorTitle) || '寄存清单已转交',
      (notify && notify.depositorContent)
        ? notify.depositorContent(saved, operatorName)
        : `您的寄存清单 ${saved.consignmentNumber} 已由 ${operatorName || '管理员'} 转交，请查看清单详情。`,
      { consignmentId: saved._id, consignmentNumber: saved.consignmentNumber }
    );
    if (recipient) {
      await createNotification(
        recipient._id, 'system',
        (notify && notify.recipientTitle) || '收到转交物品',
        (notify && notify.recipientContent)
          ? notify.recipientContent(saved, operatorName)
          : `管理员已将寄存清单 ${saved.consignmentNumber} 的物品转交给您。`,
        { consignmentId: saved._id, consignmentNumber: saved.consignmentNumber }
      );
    }
    return saved;
  } catch (error) {
    for (const entry of granted) {
      await UserInventory.updateOne(
        { userId: entry.userId, inventoryItemId: entry.inventoryItemId },
        { $inc: { quantity: -entry.quantity } }
      );
    }
    for (const deckId of createdDecks) {
      await Deck.deleteOne({ _id: deckId });
    }
    throw error;
  }
}

const generateConsignmentNumber = () => {
  const date = new Date();
  const yy = date.getFullYear().toString().slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
  return `CSP${yy}${mm}${dd}${ms}${random}`;
};

// 生成清单编号，极低概率撞唯一键时重试
const createUniqueConsignmentNumber = async () => {
  for (let attempt = 0; attempt < 5; attempt++) {
    const number = generateConsignmentNumber();
    const exists = await Consignment.exists({ consignmentNumber: number });
    if (!exists) return number;
  }
  throw new Error('清单编号生成失败，请重试');
};

// 寄存码：8 位大写字母数字，剔除易混淆的 O/0/I/1，便于口头与手输
const PICKUP_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const generatePickupCode = () => {
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += PICKUP_CODE_CHARS[Math.floor(Math.random() * PICKUP_CODE_CHARS.length)];
  }
  return code;
};

// 生成唯一寄存码，撞唯一键时重试
const createUniquePickupCode = async () => {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = generatePickupCode();
    const exists = await Consignment.exists({ pickupCode: code });
    if (!exists) return code;
  }
  throw new Error('寄存码生成失败，请重试');
};

// 卡册来源子查询：投影出用于清单快照的字段
const ITEM_SNAPSHOT_FIELDS = 'itemName itemNo rarity originalRarity itemType gameType images description';

/**
 * POST /api/consignments
 * 玩家创建寄存清单。卡册来源的物品会原子扣减寄存人库存（寄存锁定）。
 * MongoDB 单机无事务，扣减失败时逐笔补偿回滚。
 */
router.post('/', protect, [
  body('items').isArray({ min: 1 }).withMessage('寄存物品不能为空'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('每件物品数量至少为1'),
  body('items.*.source').optional().isIn(['manual', 'inventory', 'deck']).withMessage('物品来源无效'),
  body('items.*.name').optional().trim().notEmpty().withMessage('手动物品名称不能为空'),
  body('items.*.inventoryItemId').optional().isMongoId().withMessage('卡册物品ID无效'),
  body('items.*.deckId').optional().isMongoId().withMessage('卡组ID无效'),
  body('recipient').optional().isMongoId().withMessage('接收人ID无效'),
  body('deadlineDays').optional().isInt({ min: 1, max: 365 }).withMessage('期限须为1-365天'),
  body('contact').optional().isString().trim().isLength({ max: 200 }).withMessage('联系方式过长')
], async (req, res) => {
  const locked = []; // 已扣减的库存，失败时回滚
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const depositor = await User.findById(req.user._id).select('username').lean();
    if (!depositor) return res.status(404).json({ message: '用户不存在' });

    // 创建时可选指定系统内接收人（管理员转交时默认带出）
    let preferredRecipient = null;
    let preferredRecipientName = '';
    if (req.body.recipient) {
      const recipientUser = await User.findById(req.body.recipient).select('username').lean();
      if (!recipientUser) return res.status(404).json({ message: '指定的接收人不存在' });
      preferredRecipient = recipientUser._id;
      preferredRecipientName = recipientUser.username || '';
    }

    const preparedItems = [];
    for (const raw of req.body.items) {
      const source = raw.source || 'manual';
      const quantity = Number(raw.quantity);

      if (source === 'inventory') {
        if (!raw.inventoryItemId) return res.status(400).json({ message: '卡册来源缺少物品ID' });
        // 原子扣减：仅当库存 >= 数量时成功，避免并发超扣
        const updated = await UserInventory.findOneAndUpdate(
          { userId: req.user._id, inventoryItemId: raw.inventoryItemId, quantity: { $gte: quantity } },
          { $inc: { quantity: -quantity } },
          { new: true }
        );
        if (!updated) return res.status(400).json({ message: '卡册中没有足够的该物品可寄存' });
        locked.push({ inventoryItemId: raw.inventoryItemId, quantity });

        const item = await InventoryItem.findById(raw.inventoryItemId).select(ITEM_SNAPSHOT_FIELDS).lean();
        if (!item) return res.status(400).json({ message: '卡册物品不存在' });
        preparedItems.push({
          source: 'inventory',
          inventoryItemId: new mongoose.Types.ObjectId(raw.inventoryItemId),
          name: item.itemName,
          itemNo: item.itemNo || '',
          rarity: item.originalRarity || item.rarity || '',
          itemType: item.itemType || '',
          gameType: item.gameType || [],
          images: item.images || [],
          description: item.description || '',
          quantity
        });
      } else if (source === 'deck') {
        if (!raw.deckId) return res.status(400).json({ message: '卡组来源缺少卡组ID' });
        const deck = await Deck.findById(raw.deckId).lean();
        if (!deck) return res.status(400).json({ message: '卡组不存在' });
        if (String(deck.owner) !== String(req.user._id)) {
          return res.status(403).json({ message: '只能寄存自己的卡组' });
        }
        let snapshot;
        try {
          snapshot = await buildDeckSnapshot(deck);
        } catch (snapErr) {
          return res.status(400).json({ message: `卡组无法生成快照：${snapErr.message}` });
        }
        preparedItems.push({
          source: 'deck',
          deckId: new mongoose.Types.ObjectId(raw.deckId),
          deckCode: snapshot.code,
          deckGame: deck.game || '',
          deckType: deck.type || 'deck',
          deckProfession: deck.deckProfession || '',
          deckTotalCards: snapshot.totalCards,
          name: deck.name,
          itemType: '卡组',
          gameType: deck.game ? [deck.game] : [],
          description: String(deck.description || '').trim(),
          quantity: 1 // 卡组方案按 1 份寄存，不可拆分
        });
      } else {
        if (!raw.name || !String(raw.name).trim()) {
          return res.status(400).json({ message: '手动物品名称不能为空' });
        }
        preparedItems.push({
          source: 'manual',
          name: String(raw.name).trim(),
          itemNo: String(raw.itemNo || '').trim(),
          rarity: String(raw.rarity || '').trim(),
          itemType: String(raw.itemType || '').trim(),
          gameType: Array.isArray(raw.gameType) ? raw.gameType : [],
          images: Array.isArray(raw.images) ? raw.images : [],
          description: String(raw.description || '').trim(),
          quantity
        });
      }
    }

    const consignmentNumber = await createUniqueConsignmentNumber();
    const pickupCode = await createUniquePickupCode();
    // 期限：默认30天，从创建时刻起算 expiresAt
    const deadlineDays = req.body.deadlineDays === undefined ? 30 : Number(req.body.deadlineDays);
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + deadlineDays * 24 * 60 * 60 * 1000);
    const created = await Consignment.create({
      consignmentNumber,
      pickupCode,
      depositor: req.user._id,
      depositorName: depositor.username || '',
      preferredRecipient,
      preferredRecipientName,
      items: preparedItems,
      note: String(req.body.note || '').trim(),
      contact: String(req.body.contact || '').trim(),
      deadlineDays,
      expiresAt,
      status: 'pending'
    });

    await createNotification(
      req.user._id,
      'system',
      '寄存清单已创建',
      `清单 ${consignmentNumber} 已创建，共 ${preparedItems.length} 种物品。寄存码 ${pickupCode}，请转交给收件方凭码领取；也可由管理员在 ${deadlineDays} 天内转交（到期 ${expiresAt.toLocaleDateString()}）。`,
      { consignmentId: created._id, consignmentNumber, pickupCode }
    );

    res.status(201).json({ success: true, message: '寄存清单已创建', data: created });
  } catch (error) {
    // 补偿回滚已扣减的库存
    for (const entry of locked) {
      await UserInventory.updateOne(
        { userId: req.user._id, inventoryItemId: entry.inventoryItemId },
        { $inc: { quantity: entry.quantity } }
      );
    }
    console.error('创建寄存清单失败:', error);
    res.status(500).json({ message: '创建寄存清单失败' });
  }
});

/**
 * GET /api/consignments
 * 玩家看自己的清单，管理员看全部。支持 number / status / depositor / 分页查询。
 */
router.get('/', protect, async (req, res) => {
  try {
    const query = {};
    if (!isAdmin(req.user)) {
      query.depositor = req.user._id;
    } else if (req.query.depositor && mongoose.Types.ObjectId.isValid(req.query.depositor)) {
      query.depositor = req.query.depositor;
    }
    if (req.query.status) query.status = String(req.query.status);
    if (req.query.number) {
      query.consignmentNumber = { $regex: escapeRegex(String(req.query.number)), $options: 'i' };
    }
    if (req.query.q) {
      const regex = { $regex: escapeRegex(String(req.query.q)), $options: 'i' };
      query.$or = [
        { consignmentNumber: regex },
        { depositorName: regex },
        { 'items.name': regex }
      ];
    }

    const { limit, skip } = parsePagination(req.query, 20, 100);
    const [items, total] = await Promise.all([
      Consignment.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Consignment.countDocuments(query)
    ]);

    res.json({
      success: true,
      data: items,
      total,
      pagination: { page: Math.floor(skip / limit) + 1, limit, total }
    });
  } catch (error) {
    console.error('查询寄存清单失败:', error);
    res.status(500).json({ message: '查询寄存清单失败' });
  }
});

// 按编号精确查询（静态路由必须在 /:id 之前）
router.get('/number/:number', protect, async (req, res) => {
  try {
    const item = await Consignment.findOne({ consignmentNumber: String(req.params.number).trim() }).lean();
    if (!item) return res.status(404).json({ message: '未找到该编号的寄存清单' });
    if (!isAdmin(req.user) && String(item.depositor) !== String(req.user._id)) {
      return res.status(403).json({ message: '无权查看该寄存清单' });
    }
    res.json({ success: true, data: item });
  } catch (error) {
    console.error('按编号查询寄存清单失败:', error);
    res.status(500).json({ message: '查询失败' });
  }
});

// 按寄存码查询（领取页用）。权限：指定接收人优先，否则持码人可查；管理员全部可查。
// 对收件方隐藏卡组码快照与寄存人信息，仅保留领取所需字段。
router.get('/code/:code', protect, async (req, res) => {
  try {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ message: '寄存码不能为空' });
    const item = await Consignment.findOne({ pickupCode: code }).lean();
    if (!item) {
      const blocked = await registerPickupFailure(req, res, code, '码不存在');
      if (blocked) return blocked;
      return res.status(404).json({ message: '寄存码无效，请核对后重试' });
    }
    if (!canClaimByCode(item, req.user)) {
      const blocked = await registerPickupFailure(req, res, code, '接收人不匹配');
      if (blocked) return blocked;
      return res.status(403).json({ message: '该寄存清单指定了其他接收人，您无权领取' });
    }

    const isOwner = String(item.depositor) === String(req.user._id);
    const detail = {
      _id: item._id,
      consignmentNumber: item.consignmentNumber,
      pickupCode: item.pickupCode,
      status: item.status,
      deadlineDays: item.deadlineDays,
      expiresAt: item.expiresAt,
      expiredAt: item.expiredAt,
      contact: item.contact,
      preferredRecipientName: item.preferredRecipientName,
      depositorName: item.depositorName,
      createdAt: item.createdAt,
      items: item.items.map((it) => ({
        _id: it._id,
        source: it.source,
        name: it.name,
        itemNo: it.itemNo,
        rarity: it.rarity,
        itemType: it.itemType,
        gameType: it.gameType,
        images: it.images,
        description: it.description,
        quantity: it.quantity,
        transferredQuantity: it.transferredQuantity,
        deckTotalCards: it.deckTotalCards,
        remaining: it.quantity - it.transferredQuantity
      })),
      transfers: (item.transfers || []).map((t) => ({
        recipientName: t.recipientName,
        transferredByName: t.transferredByName,
        transferredAt: t.transferredAt,
        note: t.note
      }))
    };
    res.json({ success: true, data: detail, canClaim: true, isOwner, isAdmin: isAdmin(req.user) });
  } catch (error) {
    console.error('按寄存码查询失败:', error);
    res.status(500).json({ message: '查询失败' });
  }
});

// 系统内用户候选列表（创建时指定接收人 / 管理员转交时选择共用）
// 支持 q 搜索用户名；静态路由必须在 /:id 之前
router.get('/recipients', protect, async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const query = { role: { $in: ['user', 'admin', 'superadmin'] } };
    if (q) query.username = { $regex: escapeRegex(q), $options: 'i' };
    const users = await User.find(query)
      .select('username avatar _id').sort({ username: 1 }).limit(50).lean();
    res.json({ success: true, data: users });
  } catch (error) {
    console.error('查询接收人列表失败:', error);
    res.status(500).json({ message: '查询接收人失败' });
  }
});

router.get('/:id', protect, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: '清单ID无效' });
    }
    const item = await Consignment.findById(req.params.id).lean();
    if (!item) return res.status(404).json({ message: '寄存清单不存在' });
    if (!isAdmin(req.user) && String(item.depositor) !== String(req.user._id)) {
      return res.status(403).json({ message: '无权查看该寄存清单' });
    }
    res.json({ success: true, data: item });
  } catch (error) {
    console.error('查询寄存清单详情失败:', error);
    res.status(500).json({ message: '查询失败' });
  }
});

/**
 * POST /api/consignments/:id/transfer
 * 管理员转交。卡册来源的物品过户到接收人卡册；手动来源仅记录转交。
 * 用条件更新（status 未取消/未完成）防止并发重复转交，失败时补偿回滚库存。
 */
router.post('/:id/transfer', protect, authorize('admin', 'superadmin'), [
  body('items').isArray({ min: 1 }).withMessage('转交物品不能为空'),
  body('items.*.itemId').isMongoId().withMessage('物品ID无效'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('转交数量至少为1'),
  body('recipient').optional().isMongoId().withMessage('接收人ID无效'),
  body('contact').optional().isString().trim().isLength({ max: 200 }).withMessage('联系方式过长')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const consignment = await Consignment.findById(req.params.id);
    if (!consignment) return res.status(404).json({ message: '寄存清单不存在' });

    let recipient = null;
    if (req.body.recipient) {
      recipient = await User.findById(req.body.recipient).select('username').lean();
      if (!recipient) return res.status(404).json({ message: '接收人不存在' });
    }
    const admin = await User.findById(req.user._id).select('username').lean();

    const saved = await executeTransfer({
      consignment,
      lines: req.body.items,
      recipient,
      recipientName: req.body.recipientName,
      operator: req.user,
      operatorName: admin ? admin.username || '' : '',
      note: req.body.note,
      contact: req.body.contact,
    });
    res.json({ success: true, message: '转交成功', data: saved });
  } catch (error) {
    console.error('转交寄存清单失败:', error);
    res.status(400).json({ message: error.message || '转交失败' });
  }
});

/**
 * POST /api/consignments/pickup
 * 收件方凭寄存码自助领取。领取人 = 当前登录用户；
 * 权限：指定接收人优先（仅其可领），未指定则任何持码登录用户可领；管理员不受限。
 * 卡册物品/卡组过户到领取人名下，手动来源仅记录。复用 executeTransfer 保证一致性与回滚。
 */
router.post('/pickup', protect, [
  body('code').isString().trim().notEmpty().withMessage('寄存码不能为空'),
  body('items').isArray({ min: 1 }).withMessage('领取物品不能为空'),
  body('items.*.itemId').isMongoId().withMessage('物品ID无效'),
  body('items.*.quantity').isInt({ min: 1 }).withMessage('领取数量至少为1'),
  body('contact').optional().isString().trim().isLength({ max: 200 }).withMessage('联系方式过长')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const code = String(req.body.code).trim().toUpperCase();
    const consignment = await Consignment.findOne({ pickupCode: code });
    if (!consignment) {
      const blocked = await registerPickupFailure(req, res, code, '码不存在');
      if (blocked) return blocked;
      return res.status(404).json({ message: '寄存码无效，请核对后重试' });
    }
    if (!canClaimByCode(consignment, req.user)) {
      const blocked = await registerPickupFailure(req, res, code, '接收人不匹配');
      if (blocked) return blocked;
      return res.status(403).json({ message: '该寄存清单指定了其他接收人，您无权领取' });
    }

    // 自助领取：领取人即接收人；管理员凭码代领时可通过 recipient 指定其他人
    let recipient = await User.findById(req.user._id).select('username').lean();
    if (isAdmin(req.user) && req.body.recipient) {
      const designated = await User.findById(req.body.recipient).select('username').lean();
      if (!designated) return res.status(404).json({ message: '指定的接收人不存在' });
      recipient = designated;
    }

    const saved = await executeTransfer({
      consignment,
      lines: req.body.items,
      recipient,
      recipientName: recipient ? recipient.username || '' : '',
      operator: req.user,
      operatorName: recipient ? recipient.username || '' : '',
      note: req.body.note,
      contact: req.body.contact,
      notify: {
        depositorTitle: '寄存清单已被领取',
        depositorContent: (doc, who) => `您的寄存清单 ${doc.consignmentNumber} 已由 ${who || '收件方'} 凭寄存码 ${code} 领取，请查看清单详情。`,
        recipientTitle: '领取成功',
        recipientContent: (doc) => `您已凭寄存码 ${code} 领取寄存清单 ${doc.consignmentNumber} 的物品。`
      }
    });
    auditPickupSuccess(req, code, saved);
    res.json({ success: true, message: '领取成功', data: saved });
  } catch (error) {
    console.error('凭码领取寄存清单失败:', error);
    res.status(400).json({ message: error.message || '领取失败' });
  }
});

/**
 * POST /api/consignments/:id/cancel
 * 取消清单。卡册来源中尚未转交的部分退回寄存人；已转交部分不回退。
 */
router.post('/:id/cancel', protect, async (req, res) => {
  const returned = [];
  try {
    const consignment = await Consignment.findById(req.params.id);
    if (!consignment) return res.status(404).json({ message: '寄存清单不存在' });
    if (!isAdmin(req.user) && String(consignment.depositor) !== String(req.user._id)) {
      return res.status(403).json({ message: '无权取消该寄存清单' });
    }
    if (consignment.status === 'cancelled') return res.status(400).json({ message: '清单已取消' });
    if (consignment.status === 'completed') return res.status(400).json({ message: '清单已全部转交，无法取消' });
    if (consignment.status === 'expired') return res.status(400).json({ message: '清单已过期，物品已自动退回，无需取消' });

    for (const item of consignment.items) {
      const remaining = item.quantity - item.transferredQuantity;
      if (item.source === 'inventory' && remaining > 0 && item.inventoryItemId) {
        await UserInventory.updateOne(
          { userId: consignment.depositor, inventoryItemId: item.inventoryItemId },
          { $inc: { quantity: remaining } }
        );
        returned.push({ inventoryItemId: item.inventoryItemId, quantity: remaining });
      }
    }

    const updateResult = await Consignment.updateOne(
      { _id: consignment._id, status: { $in: ['pending', 'partial'] } },
      { $set: { status: 'cancelled', cancelledAt: new Date(), cancelledBy: req.user._id } }
    );
    if (updateResult.modifiedCount === 0) throw new Error('清单状态已变更，取消未生效');

    const saved = await Consignment.findById(consignment._id).lean();
    await createNotification(
      consignment.depositor,
      'system',
      '寄存清单已取消',
      `您的寄存清单 ${saved.consignmentNumber} 已取消，未转交的物品已退回卡册。`,
      { consignmentId: saved._id, consignmentNumber: saved.consignmentNumber }
    );

    res.json({ success: true, message: '清单已取消', data: saved });
  } catch (error) {
    for (const entry of returned) {
      await UserInventory.updateOne(
        { userId: consignment.depositor, inventoryItemId: entry.inventoryItemId },
        { $inc: { quantity: -entry.quantity } }
      );
    }
    console.error('取消寄存清单失败:', error);
    res.status(500).json({ message: '取消失败' });
  }
});

/**
 * 处理已到期的寄存清单：未转交完成的清单标记为 expired，
 * 卡册来源中尚未转交的部分退回寄存人（已转交部分不回退）。
 * 返回 { scanned, expired, returned }，供定时任务与手动触发共用。
 */
async function expireConsignments() {
  const now = new Date();
  const due = await Consignment.find({
    status: { $in: ['pending', 'partial'] },
    expiresAt: { $lte: now }
  });
  let expired = 0;
  const returned = [];

  for (const consignment of due) {
    const rolledBack = [];
    try {
      // 退回卡册来源中未转交的部分
      for (const item of consignment.items) {
        const remaining = item.quantity - item.transferredQuantity;
        if (item.source === 'inventory' && remaining > 0 && item.inventoryItemId) {
          await UserInventory.updateOne(
            { userId: consignment.depositor, inventoryItemId: item.inventoryItemId },
            { $inc: { quantity: remaining } }
          );
          rolledBack.push({ inventoryItemId: item.inventoryItemId, quantity: remaining });
          returned.push({ inventoryItemId: item.inventoryItemId, quantity: remaining });
        }
      }
      // 条件更新：仅当仍为 pending/partial 时生效，避免并发重复退回
      const result = await Consignment.updateOne(
        { _id: consignment._id, status: { $in: ['pending', 'partial'] } },
        { $set: { status: 'expired', expiredAt: now } }
      );
      if (result.modifiedCount === 0) {
        // 已被其它流程处理，回滚刚才的库存增加
        for (const entry of rolledBack) {
          await UserInventory.updateOne(
            { userId: consignment.depositor, inventoryItemId: entry.inventoryItemId },
            { $inc: { quantity: -entry.quantity } }
          );
        }
        continue;
      }
      expired += 1;
      await createNotification(
        consignment.depositor,
        'system',
        '寄存清单已过期',
        `您的寄存清单 ${consignment.consignmentNumber} 已超过转交期限，未转交的物品已退回卡册。`,
        { consignmentId: consignment._id, consignmentNumber: consignment.consignmentNumber }
      );
    } catch (error) {
      for (const entry of rolledBack) {
        await UserInventory.updateOne(
          { userId: consignment.depositor, inventoryItemId: entry.inventoryItemId },
          { $inc: { quantity: -entry.quantity } }
        );
      }
      console.error(`处理过期寄存清单 ${consignment.consignmentNumber} 失败:`, error.message);
    }
  }
  return { scanned: due.length, expired, returned: returned.length };
}

// 管理员手动触发过期处理（便于不重启服务时立即生效）
router.post('/expire/run', protect, authorize('admin', 'superadmin'), async (req, res) => {
  try {
    const result = await expireConsignments();
    res.json({ success: true, message: '过期清单处理完成', data: result });
  } catch (error) {
    console.error('手动触发过期处理失败:', error);
    res.status(500).json({ message: '过期处理失败' });
  }
});

// 暴露给 server.js 定时任务调用
router.expireConsignments = expireConsignments;

module.exports = router;
