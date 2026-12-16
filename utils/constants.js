/**
 * 共享业务枚举常量
 * 集中管理跨模型重复的字面量，新增品类时只需改一处。
 * 注意：修改枚举会影响所有引用模型的校验，请保持向后兼容（只增不删）。
 */

// 游戏类型（CardType / Deck / Inventory）
const GAME_TYPES = ['rune', 'digimon', 'pokemon', 'shadowverse-evolve'];

// 卡牌属性（CardType / Inventory）
const CARD_PROPERTIES = ['传奇', '英雄', '专属', '单位', '装备', '法术', '战场', '指示物', '符文'];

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
const SIGNING_STATES = ['active', 'expired', 'terminated'];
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
  HIDDEN_GAMES,
  isGameVisible,
  CARD_PROPERTIES,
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
