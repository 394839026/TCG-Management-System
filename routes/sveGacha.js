const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const User = require('../models/User');
const SveGachaCard = require('../models/SveGachaCard');
const SveGachaSave = require('../models/SveGachaSave');
const { deductCoinsAtomic, addCoinsAtomic, executeWithUserLock } = require('../middleware/concurrencyControl');
const engine = require('../services/sveGachaEngine');
const queryCache = require('../services/queryCache');

// 与 frontend/src/lib/image.ts 一致：只有白名单域名的卡图需要走后端代理
const PROXY_HOSTS = new Set([
  'shadowverse-evolve.com',
  'en.shadowverse-evolve.com',
  'cdn.playloltcg.com',
]);

function isProxyHost(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && PROXY_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

// 卡册同款图片字段：image 为代理后的地址，imageRemote 为官网原图地址
function toClientCard(doc) {
  const remote = doc.imageRemote || '';
  return {
    id: doc.cardId,
    name: doc.name || '',
    jp: doc.jp || '',
    set: doc.set || '',
    craft: doc.craft || '',
    type: doc.type || '',
    race: doc.race || '',
    rarity: doc.rarity || '',
    cost: doc.cost,
    atk: doc.atk,
    hp: doc.hp,
    artist: doc.artist || '',
    release: doc.release || '',
    desc: doc.desc || '',
    imageRemote: remote,
    image: isProxyHost(remote)
      ? '/api/image-proxy?url=' + encodeURIComponent(remote)
      : (remote || '/card-placeholder.svg'),
  };
}

// 卡池变动不频繁，缓存 5 分钟并使用 singleflight 防止并发抽卡击穿；key 含查询条件
const CARD_QUERY = {};
async function getCards() {
  const cacheKey = `sve-gacha:cards:${JSON.stringify(CARD_QUERY)}`;
  return queryCache.getOrSet(cacheKey, 5 * 60 * 1000, async () => {
    const docs = await SveGachaCard.find(CARD_QUERY).lean();
    return docs.map(toClientCard);
  });
}

// 导入卡池后可调用：require('./routes/sveGacha').invalidateCardCache()
function invalidateCardCache() {
  queryCache.invalidate('sve-gacha:cards:');
}

async function loadState(userId, cards) {
  const doc = await SveGachaSave.findOne({ userId }).lean();
  const raw = doc
    ? Object.assign({}, doc.state || {}, {
        totalDraws: doc.totalDraws,
        dust: doc.dust,
        totalDustEarned: doc.totalDustEarned,
        disassembled: doc.disassembled,
        soundEnabled: doc.soundEnabled,
      })
    : engine.initialState();
  return engine.sanitizeState(raw, cards.map(c => c.id));
}

async function persistState(userId, state) {
  const data = engine.toPersisted(state);
  return SveGachaSave.findOneAndUpdate(
    { userId },
    {
      $set: {
        version: data.version,
        totalDraws: data.totalDraws,
        dust: data.dust,
        totalDustEarned: data.totalDustEarned,
        disassembled: data.disassembled,
        soundEnabled: data.soundEnabled,
        state: {
          collection: data.collection,
          history: data.history,
          achievements: data.achievements,
        },
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
}

function clientState(state, coins) {
  return Object.assign({}, engine.toPersisted(state), { coins });
}

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

// @route   GET /api/sve-gacha/cards
// @desc    获取完整卡池（从数据库读取，卡图地址与卡册一致走代理）
// @access  Private
router.get('/cards', protect, async (req, res) => {
  try {
    const cards = await getCards();
    res.json({ success: true, count: cards.length, data: cards });
  } catch (error) {
    console.error('[SveGacha] 读取卡池失败:', error);
    res.status(500).json({ success: false, message: '读取卡池失败: ' + error.message });
  }
});

// @route   GET /api/sve-gacha/state
// @desc    读取当前用户存档与星币余额
// @access  Private
router.get('/state', protect, async (req, res) => {
  try {
    const save = await SveGachaSave.findOne({ userId: req.user._id }).lean();
    const user = await User.findById(req.user._id).select('coins').lean();
    res.json({
      success: true,
      exists: !!save,
      data: save
        ? clientState({
            totalDraws: save.totalDraws,
            dust: save.dust,
            totalDustEarned: save.totalDustEarned,
            disassembled: save.disassembled,
            soundEnabled: save.soundEnabled,
            collection: save.state?.collection || {},
            history: save.state?.history || [],
            achievements: save.state?.achievements || {},
          }, user?.coins || 0)
        : Object.assign(engine.initialState(), { coins: user?.coins || 0 }),
    });
  } catch (error) {
    console.error('[SveGacha] 读取存档失败:', error);
    res.status(500).json({ success: false, message: '读取存档失败: ' + error.message });
  }
});

// @route   PUT /api/sve-gacha/state
// @desc    仅保存非经济偏好（soundEnabled）。经济字段一律由服务端权威接口写入：
//          /draw、/exchange、/disassemble、/redeem。防止客户端伪造 dust/图鉴/成就。
// @access  Private
router.put('/state', protect, async (req, res) => {
  try {
    const cards = await getCards();
    const state = await loadState(req.user._id, cards);
    state.soundEnabled = req.body?.soundEnabled !== false;
    await persistState(req.user._id, state);
    res.json({ success: true, message: '偏好已保存' });
  } catch (error) {
    console.error('[SveGacha] 保存偏好失败:', error);
    res.status(500).json({ success: false, message: '保存偏好失败: ' + error.message });
  }
});

// @route   POST /api/sve-gacha/draw
// @desc    服务端权威抽卡：星币 100/抽；以太抽卡券不重复扣星币。结果、成就奖励和存档由服务端写入
// @access  Private
router.post('/draw', protect, async (req, res) => {
  try {
    const count = Number(req.body?.count) === 10 ? 10 : 1;
    const source = req.body?.source === 'ticket' ? 'ticket' : 'coins';
    const craft = typeof req.body?.craft === 'string' ? req.body.craft : 'all';
    const set = typeof req.body?.set === 'string' ? req.body.set : 'all';

    const result = await executeWithUserLock(String(req.user._id), async () => {
      const cards = await getCards();
      const state = await loadState(req.user._id, cards);
      const ticketCost = engine.TICKET_DUST_COST[count];
      let cost = 0;
      let coins = 0;
      let coinsDeducted = false;

      try {
        if (source === 'coins') {
          cost = engine.DRAW_COINS_PER_PULL * count;
          const updated = await deductCoinsAtomic(req.user._id, cost);
          coinsDeducted = true;
          coins = updated.coins;
        } else {
          cost = ticketCost;
          if (state.dust < cost) throw badRequest('以太不足，无法使用抽卡券');
          state.dust -= cost;
          const user = await User.findById(req.user._id).select('coins').lean();
          coins = user?.coins || 0;
        }

        const results = engine.drawCards(state, cards, { count, craft, set, source });
        const unlocked = engine.checkAchievements(state, cards);
        await persistState(req.user._id, state);

        return {
          state: clientState(state, coins),
          coins,
          results,
          cost,
          costCurrency: source === 'coins' ? 'coins' : 'dust',
          unlockedAchievements: unlocked,
        };
      } catch (err) {
        // 扣了星币但后续失败时必须退回，避免重复扣费
        if (coinsDeducted) await addCoinsAtomic(req.user._id, cost);
        throw err;
      }
    });

    res.json({ success: true, data: result });
  } catch (error) {
    const status = error.status || (error.message === '星币不足' ? 400 : 500);
    if (status >= 500) console.error('[SveGacha] 抽卡失败:', error);
    res.status(status).json({ success: false, message: error.message || '抽卡失败' });
  }
});

// @route   POST /api/sve-gacha/exchange
// @desc    星币 1:1 兑换以太（单向，不支持以太换回星币）
// @access  Private
router.post('/exchange', protect, async (req, res) => {
  try {
    const amount = Number(req.body?.amount);
    if (!Number.isInteger(amount) || amount < 1 || amount > 1000000) {
      throw badRequest('兑换数量必须为 1 ~ 1000000 之间的整数');
    }

    const result = await executeWithUserLock(String(req.user._id), async () => {
      const user = await User.findById(req.user._id).select('coins').lean();
      if (!user) throw badRequest('用户不存在');
      if (user.coins < amount) throw badRequest('星币不足');

      await deductCoinsAtomic(req.user._id, amount);
      try {
        const cards = await getCards();
        const state = await loadState(req.user._id, cards);
        state.dust += amount;
        state.totalDustEarned += amount;
        const unlocked = engine.checkAchievements(state, cards);
        await persistState(req.user._id, state);
        return {
          coins: user.coins - amount,
          dust: state.dust,
          totalDustEarned: state.totalDustEarned,
          state: clientState(state, user.coins - amount),
          unlockedAchievements: unlocked,
        };
      } catch (err) {
        await addCoinsAtomic(req.user._id, amount);
        throw err;
      }
    });

    res.json({ success: true, data: result });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[SveGacha] 兑换失败:', error);
    res.status(status).json({ success: false, message: error.message || '兑换失败' });
  }
});

// 商店卡牌兑换价格（与前端 SHOP_ITEMS 保持一致）
const SHOP_CARD_COSTS = { GR: 800, LG: 3500, UR: 5000 };

// @route   POST /api/sve-gacha/disassemble
// @desc    服务端权威分解重复卡：按稀有度结算以太，拒绝伪造图鉴数量
// @access  Private
router.post('/disassemble', protect, async (req, res) => {
  try {
    const all = req.body?.all === true;
    const cardId = typeof req.body?.cardId === 'string' ? req.body.cardId : '';
    if (!all && !cardId) throw badRequest('请指定要分解的卡牌');

    const result = await executeWithUserLock(String(req.user._id), async () => {
      const cards = await getCards();
      const state = await loadState(req.user._id, cards);
      const cardMap = new Map(cards.map(c => [c.id, c]));
      const targets = all ? Object.keys(state.collection) : [cardId];

      let count = 0;
      let gain = 0;
      targets.forEach(id => {
        const rec = state.collection[id];
        const card = cardMap.get(id);
        const dustValue = card && engine.RARITY[card.rarity] ? engine.RARITY[card.rarity].dust : 0;
        if (!rec || !card || !dustValue || rec.count <= 1) return;
        const extra = Math.floor(rec.count) - 1;
        count += extra;
        gain += extra * dustValue;
        rec.count = 1;
      });
      if (!count) throw badRequest('没有可分解的重复卡');

      state.dust += gain;
      state.totalDustEarned += gain;
      state.disassembled += count;
      const unlocked = engine.checkAchievements(state, cards);
      await persistState(req.user._id, state);

      const user = await User.findById(req.user._id).select('coins').lean();
      return {
        state: clientState(state, user?.coins || 0),
        coins: user?.coins || 0,
        count,
        gain,
        unlockedAchievements: unlocked,
      };
    });

    res.json({ success: true, data: result });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[SveGacha] 分解失败:', error);
    res.status(status).json({ success: false, message: error.message || '分解失败' });
  }
});

// @route   POST /api/sve-gacha/redeem
// @desc    服务端权威商店兑换：校验以太余额、服务端随机选卡并入账
// @access  Private
router.post('/redeem', protect, async (req, res) => {
  try {
    const rarity = typeof req.body?.rarity === 'string' ? req.body.rarity : '';
    const cost = SHOP_CARD_COSTS[rarity];
    if (!cost) throw badRequest('无效的兑换项');

    const result = await executeWithUserLock(String(req.user._id), async () => {
      const cards = await getCards();
      const state = await loadState(req.user._id, cards);
      if (state.dust < cost) throw badRequest('以太不足');

      const candidates = cards.filter(c => c.rarity === rarity);
      if (!candidates.length) throw badRequest('暂无可兑换卡片');

      const seed = engine.hashSeed(`redeem:${rarity}:${state.dust}:${state.totalDraws}:${Date.now()}`);
      const rng = engine.mulberry32(seed);
      const card = engine.weightedPick(candidates, () => 1, rng);

      state.dust -= cost;
      const rec = state.collection[card.id] || { count: 0, firstSeed: seed, last: 0 };
      rec.count += 1;
      rec.last = Date.now();
      state.collection[card.id] = rec;
      state.history.unshift({ t: Date.now(), id: card.id, rarity, seed, source: 'shop' });
      if (state.history.length > 5000) state.history.length = 5000;

      const unlocked = engine.checkAchievements(state, cards);
      await persistState(req.user._id, state);

      const user = await User.findById(req.user._id).select('coins').lean();
      return {
        state: clientState(state, user?.coins || 0),
        coins: user?.coins || 0,
        results: [{ card, seed, rarity }],
        unlockedAchievements: unlocked,
      };
    });

    res.json({ success: true, data: result });
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error('[SveGacha] 兑换失败:', error);
    res.status(status).json({ success: false, message: error.message || '兑换失败' });
  }
});

// @route   DELETE /api/sve-gacha/state
// @desc    重置当前用户存档（不退回已消耗的星币）
// @access  Private
router.delete('/state', protect, async (req, res) => {
  try {
    await SveGachaSave.deleteOne({ userId: req.user._id });
    res.json({ success: true, message: '存档已重置' });
  } catch (error) {
    console.error('[SveGacha] 重置存档失败:', error);
    res.status(500).json({ success: false, message: '重置存档失败: ' + error.message });
  }
});

router.invalidateCardCache = invalidateCardCache;

module.exports = router;
