/**
 * 卡组码编解码工具
 *
 * 目的：把卡组导出为一段可复制的紧凑文本，粘贴后即可还原为卡组，便于快速分享。
 * 格式：TCG1:<base64url(JSON)>
 *   - 以卡牌 itemNo 作为标识（卡池内全局唯一且稳定），不依赖数据库 ObjectId，
 *     因此跨环境、跨用户复制都能解析。
 *   - 只编码构筑所需字段：名称/游戏/类型/定位/职业 + 各分区的 [itemNo, 数量]。
 *
 * 载荷（紧凑数组，降低长度）：
 *   [版本, 名称, game, type, format, deckProfession,
 *     { L:[[itemNo,qty]...], M:[...], X:[...], B:[...], R:[...], T:[...] }]
 * 分区键：L=legend 主战/传奇, M=mainDeck 主卡组, X=sideDeck 备牌/进化,
 *         B=battlefield 战场, R=runes 符文, T=tokens
 */

const PREFIX = 'TCG1:';
const SLOTS = ['L', 'M', 'X', 'B', 'R', 'T'];
const SLOT_FIELD = { L: 'legend', M: 'mainDeck', X: 'sideDeck', B: 'battlefield', R: 'runes', T: 'tokens' };

/** Buffer/base64url 兼容 Node 与浏览器（此处用于后端，Node 优先） */
function toBase64Url(str) {
  const buf = Buffer.from(str, 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64Url(b64url) {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64').toString('utf8');
}

/**
 * 从一张卡的引用中解析出 itemNo。
 * card 可能是：ObjectId 字符串、{ itemNo }、{ name/itemName }、完整卡对象。
 * @param {any} cardRef
 * @param {Map<string,string>} idToNo  id -> itemNo
 * @param {Map<string,string>} nameToNo name -> itemNo
 */
function resolveItemNo(cardRef, idToNo, nameToNo) {
  if (cardRef == null) return '';
  if (typeof cardRef === 'string') return idToNo.get(cardRef) || '';
  if (typeof cardRef === 'object') {
    if (cardRef.itemNo) return String(cardRef.itemNo);
    const id = cardRef._id || cardRef.id;
    if (id && idToNo.has(String(id))) return idToNo.get(String(id));
    const name = cardRef.itemName || cardRef.name;
    if (name && nameToNo.has(String(name))) return nameToNo.get(String(name));
  }
  return '';
}

/**
 * 导出卡组码
 * @param {object} deck 卡组文档（lean 或普通对象）
 * @param {Array<{_id:any,itemNo:string,itemName:string}>} catalogCards 卡池（用于 id/name -> itemNo）
 * @returns {string} 卡组码
 */
function encodeDeckCode(deck, catalogCards = []) {
  const idToNo = new Map();
  const nameToNo = new Map();
  for (const c of catalogCards) {
    if (!c) continue;
    if (c._id) idToNo.set(String(c._id), c.itemNo);
    if (c.itemName && !nameToNo.has(c.itemName)) nameToNo.set(c.itemName, c.itemNo);
  }

  const sections = {};
  for (const slot of SLOTS) {
    const field = SLOT_FIELD[slot];
    const entries = Array.isArray(deck[field]) ? deck[field] : [];
    const pairs = [];
    for (const entry of entries) {
      const no = resolveItemNo(entry.card, idToNo, nameToNo);
      const qty = Math.max(1, Math.floor(Number(entry.quantity) || 1));
      if (no) pairs.push([no, qty]);
    }
    if (pairs.length) sections[slot] = pairs;
  }

  // 兼容旧格式 cards（带 sideboard 标记）：仅在分区字段全空时使用
  if (!Object.keys(sections).length && Array.isArray(deck.cards) && deck.cards.length) {
    const main = [], side = [];
    for (const entry of deck.cards) {
      const no = resolveItemNo(entry.card, idToNo, nameToNo);
      const qty = Math.max(1, Math.floor(Number(entry.quantity) || 1));
      if (!no) continue;
      (entry.sideboard ? side : main).push([no, qty]);
    }
    if (main.length) sections.M = main;
    if (side.length) sections.X = side;
  }

  const payload = [
    1,
    String(deck.name || '导入卡组').slice(0, 100),
    String(deck.game || ''),
    String(deck.type || 'deck'),
    String(deck.format || ''),
    String(deck.deckProfession || ''),
    sections
  ];
  return PREFIX + toBase64Url(JSON.stringify(payload));
}

/** 解析失败抛出带 code 的错误，便于前端给出明确提示 */
function codeError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/**
 * 解析卡组码
 * @param {string} code
 * @returns {{name,game,type,format,deckProfession,sections:Record<string,Array<[string,number]>>}}
 */
function decodeDeckCode(code) {
  if (typeof code !== 'string' || !code.trim()) throw codeError('EMPTY_CODE', '卡组码不能为空');
  const trimmed = code.trim();
  if (!trimmed.startsWith(PREFIX)) throw codeError('BAD_PREFIX', '卡组码格式不正确（应以 TCG1: 开头）');

  let payload;
  try {
    payload = JSON.parse(fromBase64Url(trimmed.slice(PREFIX.length)));
  } catch {
    throw codeError('BAD_PAYLOAD', '卡组码内容已损坏，无法解析');
  }
  if (!Array.isArray(payload) || payload.length < 7) throw codeError('BAD_PAYLOAD', '卡组码内容不完整');

  const [version, name, game, type, format, profession, sections] = payload;
  if (version !== 1) throw codeError('UNSUPPORTED_VERSION', `不支持的卡组码版本：${version}`);
  if (typeof name !== 'string' || !name.trim()) throw codeError('BAD_NAME', '卡组码缺少名称');
  if (typeof game !== 'string' || !game) throw codeError('BAD_GAME', '卡组码缺少游戏类型');
  if (!sections || typeof sections !== 'object' || Array.isArray(sections)) {
    throw codeError('BAD_SECTIONS', '卡组码缺少卡牌数据');
  }

  const normalized = {};
  let total = 0;
  for (const slot of SLOTS) {
    const pairs = sections[slot];
    if (!Array.isArray(pairs)) continue;
    const clean = [];
    for (const pair of pairs) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const no = String(pair[0] || '').trim();
      const qty = Math.max(1, Math.min(9, Math.floor(Number(pair[1]) || 1)));
      if (!no) continue;
      clean.push([no, qty]);
      total += qty;
    }
    if (clean.length) normalized[slot] = clean;
  }
  if (total === 0) throw codeError('EMPTY_DECK', '卡组码中没有有效卡牌');

  return {
    name: name.trim().slice(0, 100),
    game,
    type: type === 'building' ? 'building' : 'deck',
    format: typeof format === 'string' ? format : '',
    deckProfession: typeof profession === 'string' ? profession : '',
    sections: normalized,
    totalCards: total
  };
}

module.exports = {
  PREFIX,
  SLOTS,
  SLOT_FIELD,
  encodeDeckCode,
  decodeDeckCode,
  resolveItemNo
};
