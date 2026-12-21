/**
 * 共享业务枚举常量
 * 集中管理跨模型重复的字面量，新增品类时只需改一处。
 * 注意：修改枚举会影响所有引用模型的校验，请保持向后兼容（只增不删）。
 */

// 游戏类型（CardType / Deck / Inventory）
// 公开游戏类型：所有玩家都可见，卡组/卡牌类型等模块沿用此枚举。
const GAME_TYPES = ['rune', 'digimon', 'pokemon', 'shadowverse-evolve'];

// 管理员专属品类：仅出现在「我的卡册」中，普通玩家看不到入口、也查不到数据。
// 不并入 GAME_TYPES，避免泄漏到卡组、卡牌类型等公开模块。
const ADMIN_ONLY_GAMES = ['material'];
const ADMIN_GAME_TYPES = [...GAME_TYPES, ...ADMIN_ONLY_GAMES];

// 角色判断与品类可见性工具（后端接口统一复用）
const isAdminRole = (user) => Boolean(user && ['admin', 'superadmin'].includes(user.role));

const hasAdminOnlyGame = (gameType) => {
  if (!gameType) return false;
  if (Array.isArray(gameType)) return gameType.some(g => ADMIN_ONLY_GAMES.includes(g));
  return ADMIN_ONLY_GAMES.includes(gameType);
};

const isGameAllowedForUser = (gameType, user) =>
  !hasAdminOnlyGame(gameType) || isAdminRole(user);

// 供 MongoDB 查询使用：普通玩家排除管理员专属品类（同时兼容 gameType 为字符串或数组的历史数据）
const buildAdminOnlyGameExclusion = () => ({
  $nor: ADMIN_ONLY_GAMES.flatMap(game => [
    { gameType: game },
    { gameType: { $elemMatch: { $eq: game } } }
  ])
});

// 卡牌属性（CardType / Inventory）
const CARD_PROPERTIES = ['传奇', '英雄', '专属', '单位', '装备', '法术', '战场', '指示物', '符文'];

// 影之诗进化对决在卡册筛选与构筑向导中实际使用的卡牌类型
const SVE_CARD_TYPES = [
  '随从', '法术', '护符', '随从·进化', '随从·代币', '法术·代币', '主战者', '其他',
  '护符·代币', '随从·上级', '进化点', '法术·上级', '护符·进化'
];

// 其他游戏在卡册/构筑中实际使用的卡牌类型名
const DIGIMON_CARD_TYPES = ['数码蛋', '成长期', '完全体'];
const POKEMON_CARD_TYPES = ['基础宝可梦', '训练家卡'];

// 卡牌类型记录的可用属性：符文属性 + 各游戏类型名。
// 注意 Inventory 的 cardProperty 仍为符文专属（CARD_PROPERTIES），这里只放宽 CardType。
const ALL_CARD_TYPE_PROPERTIES = [
  ...new Set([...CARD_PROPERTIES, ...SVE_CARD_TYPES, ...DIGIMON_CARD_TYPES, ...POKEMON_CARD_TYPES])
];

// 系统内实际在用的卡牌类型/属性，按游戏分组。
// 卡牌类型管理页的“同步现有类型”据此幂等补齐数据库记录，避免前台选项与管理端数据脱节。
// 每条类型的 cardProperty 默认等于自身名称，保证管理界面每个类型都有对应属性。
const SYSTEM_CARD_TYPES = [
  ...CARD_PROPERTIES.map(name => ({ name, gameType: 'rune', cardProperty: name })),
  ...SVE_CARD_TYPES.map(name => ({ name, gameType: 'shadowverse-evolve', cardProperty: name })),
  ...DIGIMON_CARD_TYPES.map(name => ({ name, gameType: 'digimon', cardProperty: name })),
  ...POKEMON_CARD_TYPES.map(name => ({ name, gameType: 'pokemon', cardProperty: name })),
];

// 稀有度：符文系 + 通用系（Inventory 同时使用两套）
const RARITIES = [
  'N', 'N_FOIL', 'U', 'U_FOIL', 'R', 'E', 'AA', 'AA_SIGN', 'AA_ULTIMATE',
  'common', 'uncommon', 'rare', 'super_rare', 'ultra_rare', 'secret_rare', 'other',
  // 影之诗 CP05 碧蓝幻想联动稀有度（与 LG 同档，独立代号）
  'GBF'
];
const RARITIES_COMMON = ['common', 'uncommon', 'rare', 'super_rare', 'ultra_rare', 'secret_rare', 'other'];

// 卡牌成色枚举（历史数据兼容字段，界面不再展示）
const CARD_CONDITIONS = ['mint', 'near_mint', 'excellent', 'good', 'fair', 'poor'];

// 交易类型（TradeListing / Shop / Inventory）
const TRADE_TYPES = ['sell', 'buy', 'trade'];

// 通用审批状态（Team 系列用 approved，Friendship 等用 accepted，此处分别定义避免混淆）
const APPROVAL_STATES = ['pending', 'approved', 'rejected'];
const INVITE_STATES = ['pending', 'accepted', 'rejected', 'expired'];

// 签约状态（Team / Shop）
const SIGNING_STATES = ['pending', 'active', 'rejected', 'expired', 'terminated', 'terminating', 'renewing'];
const SPONSORSHIP_TYPES = ['cash', 'product', 'service', 'mixed'];

// 货币类型（PlatformStoreItem / PlatformStoreRedemption）
const CURRENCY_TYPES = ['points', 'coins'];

// 用户角色
const USER_ROLES = ['user', 'admin', 'superadmin'];

// 暂时隐藏的游戏 IP（与前端 VITE_HIDDEN_GAMES 保持一致），默认隐藏数码宝贝/宝可梦
const HIDDEN_GAMES = String(process.env.HIDDEN_GAMES ?? 'digimon,pokemon')
  .split(',')
  .map(g => g.trim())
  .filter(Boolean);

const isGameVisible = (gameType) => !gameType || !HIDDEN_GAMES.includes(gameType);

// 影之诗进化对决：联动主战判定与「同一 IP 多盒」映射
// 主战者 setName 以 CP/CSD/DSD/ETD 开头即为联动主战，其余（BP/SD 等）为职业主战
const SVE_LINKAGE_PREFIXES = ['CP', 'CSD', 'DSD', 'ETD'];

// 同一联动 IP 可互通的卡盒集合（按实际联动企划归类；setName 精确匹配）
// ECP 系列为对应 CP 盒的补强盒（不含主战者），归入同一 IP 供主卡组/进化卡组使用
// 未列入映射的联动盒按「自身单独一盒」处理（即只能用同 setName 的卡）
const SVE_LINKAGE_IP_SETS = {
  '赛马娘': ['CP01', 'CSD01', 'ECP01'],
  '偶像大师': ['CP02', 'CSD02a', 'CSD02b', 'CSD02c', 'ECP02'],
  '卡片战斗先导者': ['CP03', 'CSD03a', 'CSD03b'],
  '公主连结': ['CP04'],
  '碧蓝幻想': ['CP05'],
};

// 联动 IP 同时作为卡组职业选项；选择后由卡盒集合约束，不按基础职业过滤
const SVE_LINKAGE_PROFESSIONS = Object.keys(SVE_LINKAGE_IP_SETS);

// 判断 setName 是否属于联动主战
const isSveLinkageSet = (setName = '') => {
  const s = String(setName || '');
  return SVE_LINKAGE_PREFIXES.some(p => s.startsWith(p));
};

// 取某联动盒所属 IP 的全部可用卡盒（同一 IP 多个盒互通；未映射则只返回自身）
const getSveLinkageSets = (setName = '') => {
  const s = String(setName || '');
  for (const [ip, sets] of Object.entries(SVE_LINKAGE_IP_SETS)) {
    if (sets.includes(s)) return [...sets];
  }
  return s ? [s] : [];
};

module.exports = {
  GAME_TYPES,
  ADMIN_ONLY_GAMES,
  ADMIN_GAME_TYPES,
  isAdminRole,
  hasAdminOnlyGame,
  isGameAllowedForUser,
  buildAdminOnlyGameExclusion,
  HIDDEN_GAMES,
  isGameVisible,
  CARD_PROPERTIES,
  SVE_CARD_TYPES,
  DIGIMON_CARD_TYPES,
  POKEMON_CARD_TYPES,
  ALL_CARD_TYPE_PROPERTIES,
  SYSTEM_CARD_TYPES,
  RARITIES,
  RARITIES_COMMON,
  CARD_CONDITIONS,
  TRADE_TYPES,
  APPROVAL_STATES,
  INVITE_STATES,
  SIGNING_STATES,
  SPONSORSHIP_TYPES,
  CURRENCY_TYPES,
  USER_ROLES,
  SVE_LINKAGE_PREFIXES,
  SVE_LINKAGE_IP_SETS,
  SVE_LINKAGE_PROFESSIONS,
  isSveLinkageSet,
  getSveLinkageSets
};
