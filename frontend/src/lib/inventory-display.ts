// 库存卡片的统一展示逻辑：IP / 类型 / 稀有度 / 颜色 / 背景渐变。
// 卡册页、战队库存页、捐赠对话框共用同一套映射，避免各处显示漂移。

export interface DisplayableCard {
  gameType?: string | string[]
  rarity?: string
  originalRarity?: string
  itemType?: string
}

export const GAME_TYPES = [
  { id: 'rune', name: '符文战场', color: 'bg-red' },
  { id: 'shadowverse-evolve', name: '影之诗进化对决', color: 'bg-purple' },
  // 管理员专属品类，卡册页按角色过滤后才渲染入口
  { id: 'material', name: '物料', color: 'bg-amber-600' },
]

export const ITEM_TYPE_MAP: Record<string, string> = {
  'card': '卡牌',
  '卡牌': '卡牌',
  'booster': '补充包',
  '补充包': '补充包',
  'accessory': '周边',
  '周边': '周边',
  'material': '物料',
  '物料': '物料',
  'FollowerEvo': '随从·进化',
  'FollowerToken': '随从·代币',
  'SpellToken': '法术·代币',
  'Leader': '主战者',
  'Other': '其他',
  'AmuletToken': '护符·代币',
  'FollowerAdv': '随从·上级',
  'SpellEvo': '进化点',
  'SpellAdv': '法术·上级',
  'AmuletEvo': '护符·进化',
}

export const RARITY_MAP: Record<string, string> = {
  'N': '普通',
  'N_FOIL': '普通（闪）',
  'U': '不凡',
  'U_FOIL': '不凡（闪）',
  'R': '稀有',
  'E': '史诗',
  'AA': '异画',
  'AA_SIGN': '异画（签字）',
  'AA_ULTIMATE': '异画（终极超编）',
  'common': '普通',
  'uncommon': '不凡',
  'rare': '稀有',
  'super_rare': '超级稀有',
  'ultra_rare': '超稀有',
  'secret_rare': '秘稀有',
  'other': '其他',
}

export const GAME_TYPE_MAP: Record<string, { name: string; color: string }> = {
  'rune': { name: '符文战场', color: 'bg-red-600' },
  'shadowverse-evolve': { name: '影之诗进化对决', color: 'bg-purple-600' },
  'material': { name: '物料', color: 'bg-amber-600' },
}

export const COLOR_IDENTITY_MAP: Record<string, { name: string; color: string }> = {
  'red': { name: '红', color: 'bg-red-500' },
  'blue': { name: '蓝', color: 'bg-blue-500' },
  'yellow': { name: '黄', color: 'bg-yellow-500' },
  'green': { name: '绿', color: 'bg-green-500' },
  'purple': { name: '紫', color: 'bg-purple-500' },
  'orange': { name: '橙', color: 'bg-orange-500' },
  'colorless': { name: '无色', color: 'bg-gray-500' },
}

// 获取游戏类型数组（支持新旧数据格式）
export const getGameTypes = (gameType: string | string[] | undefined): string[] => {
  if (!gameType) return []
  if (Array.isArray(gameType)) return gameType
  return [gameType]
}

// 单个稀有度码 → 中文名（用于筛选项等只要文本的场合）
export const getRarityLabel = (rarity?: string): string => (rarity ? RARITY_MAP[rarity] || rarity : '')

// 稀有度展示：影之诗卡优先用原始稀有度，'-'/空时回退到 rarity
export const getRarityDisplay = (item: DisplayableCard): string => {
  const rarity = item.rarity || ''
  const original = item.originalRarity
  if (getGameTypes(item.gameType).includes('shadowverse-evolve') && original && original !== '-') {
    return original
  }
  const key = original && original !== '-' ? original : rarity
  return RARITY_MAP[key] || key
}

// 稀有度色块（用于申请列表等紧凑位置的字母图标）
export const getRarityColor = (rarity?: string): string => {
  switch (rarity) {
    case 'N': case 'common': return 'bg-gray-500'
    case 'U': case 'uncommon': return 'bg-green-500'
    case 'R': case 'rare': return 'bg-blue-500'
    case 'E': case 'super_rare': return 'bg-purple-500'
    case 'AA': case 'ultra_rare': return 'bg-red-500'
    case 'secret_rare': return 'bg-yellow-500'
    default: return 'bg-gray-500'
  }
}

// 稀有度角标样式（与卡册页一致：UR 实心 / SR 次要 / 其余描边）
export const getRarityBadgeVariant = (
  rarity?: string,
): 'default' | 'secondary' | 'outline' => {
  if (rarity === 'UR') return 'default'
  if (rarity === 'SR') return 'secondary'
  return 'outline'
}

export const getItemTypeDisplay = (type?: string): string => (type ? ITEM_TYPE_MAP[type] || type : '')

// 卡图区域背景渐变
export const getBackgroundGradient = (gameType: string | string[] | undefined) => {
  const types = getGameTypes(gameType)
  if (types.length === 0) return 'from-primary/10 to-accent/10'
  const firstType = types[0]
  if (firstType === 'rune') return 'from-red-500/10 to-red-300/10'
  if (firstType === 'shadowverse-evolve') return 'from-purple-500/10 to-purple-300/10'
  return 'from-primary/10 to-accent/10'
}
