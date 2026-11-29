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
  'common', 'uncommon', 'rare', 'super_rare', 'ultra_rare', 'secret_rare', 'other'
];
const RARITIES_COMMON = ['common', 'uncommon', 'rare', 'super_rare', 'ultra_rare', 'secret_rare', 'other'];

// 品相（Inventory / TradeListing）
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

module.exports = {
  GAME_TYPES,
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
  USER_ROLES
};
