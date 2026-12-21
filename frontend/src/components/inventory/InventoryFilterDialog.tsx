import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { inventoryService } from '@/services/inventory';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Filter, X } from 'lucide-react';
import { canViewGameType } from '@/config/features';

export interface FilterState {
  gameType: string;
  rarity: string[];
  itemType: string[];
  priceMin: string;
  priceMax: string;
  version: string;
  cardProperty: string[];
  colorIdentity: string[];
  profession: string[];
  setName: string;
  rarityCode: string[];
  manaCost: string[];
}

interface InventoryFilterDialogProps {
  onFilter: (filters: FilterState) => void;
  currentFilters: FilterState;
  selectedGame?: string;
  isAdmin?: boolean;
}

// 符文战场的稀有度
const runeRarityOptions = [
  { value: 'N', label: '普通' },
  { value: 'N_FOIL', label: '普通（闪）' },
  { value: 'U', label: '不凡' },
  { value: 'U_FOIL', label: '不凡（闪）' },
  { value: 'R', label: '稀有' },
  { value: 'E', label: '史诗' },
  { value: 'AA', label: '异画' },
  { value: 'AA_SIGN', label: '异画（签字）' },
  { value: 'AA_ULTIMATE', label: '异画（终极超编）' },
];

// 通用的英文稀有度（数码宝贝、宝可梦等）
const universalRarityOptions = [
  { value: 'common', label: '普通' },
  { value: 'uncommon', label: '不凡' },
  { value: 'rare', label: '稀有' },
  { value: 'super_rare', label: '超稀有' },
  { value: 'ultra_rare', label: '极稀有' },
  { value: 'secret_rare', label: '秘稀有' },
];

// 影之诗进化对决稀有度（保留原始英文代号）
const sveRarityOptions = [
  { value: 'BR', label: 'BR' }, { value: 'SR', label: 'SR' }, { value: 'GR', label: 'GR' },
  { value: 'LG', label: 'LG' }, { value: 'GBF', label: 'GBF' }, { value: 'UR', label: 'UR' }, { value: 'SL', label: 'SL' },
  { value: 'SP', label: 'SP' }, { value: 'PR', label: 'PR' }, { value: 'SSP', label: 'SSP' },
];

// 其他稀有度
const otherRarityOptions = [
  { value: 'other', label: '其他' },
];
const gameOptions = [
  { value: '', label: '全部 IP' },
  { value: 'rune', label: '符文战场' },
  { value: 'shadowverse-evolve', label: '影之诗进化对决' },
  { value: 'digimon', label: '数码宝贝' },
  { value: 'pokemon', label: '宝可梦' },
  { value: 'material', label: '物料' },
];

// 符文战场弹数简称对应的中文系列名
const VERSION_LABELS: Record<string, string> = {
  OGN: '起源',
  SFD: '铸魂淬炼',
  UNL: '破限',
  VEN: '化神争锋',
  RAD: '辉耀群星',
  OGS: '起源·试炼之地',
  ARC: '双城之战主题礼盒',
  FND: '超前试玩',
  KDA: 'KDA礼盒',
  T1A: 'T1玩家礼盒',
  T1S: 'T1签名礼盒',
  SGN: '花园礼盒',
  W26: '26年冠军礼盒',
};

const baseTypeOptions = [
  { value: 'card', label: '卡牌' },
  { value: 'booster', label: '补充包' },
  { value: 'accessory', label: '周边' },
];

// 影之诗进化对决专属类型，其他 IP 下不应出现
const sveTypeOptions = [
  { value: '随从', label: '随从' },
  { value: '法术', label: '法术' },
  { value: '护符', label: '护符' },
  { value: '随从·进化', label: '随从·进化' },
  { value: '随从·代币', label: '随从·代币' },
  { value: '法术·代币', label: '法术·代币' },
  { value: '主战者', label: '主战者' },
  { value: '其他', label: '其他' },
  { value: '护符·代币', label: '护符·代币' },
  { value: '随从·上级', label: '随从·上级' },
  { value: '进化点', label: '进化点' },
  { value: '法术·上级', label: '法术·上级' },
  { value: '护符·进化', label: '护符·进化' },
];

const getTypeOptionsForGame = (game?: string) => {
  if (game === 'shadowverse-evolve' || !game) return [...baseTypeOptions, ...sveTypeOptions];
  return baseTypeOptions;
};

const cardPropertyOptions = [
  { value: '传奇', label: '传奇' },
  { value: '英雄', label: '英雄' },
  { value: '专属', label: '专属' },
  { value: '单位', label: '单位' },
  { value: '装备', label: '装备' },
  { value: '法术', label: '法术' },
  { value: '战场', label: '战场' },
  { value: '指示物', label: '指示物' },
  { value: '符文', label: '符文' },
];

const professionOptions = ['龙族', '皇家', '妖精', '巫师', '梦魇', '主教', '中立'];
// 联动 IP 作为职业筛选的扩展项：按同一 IP 的卡盒聚合筛选（与后端 SVE_LINKAGE_IP_SETS 一致）
const linkageProfessionOptions = ['赛马娘', '偶像大师', '卡片战斗先导者', '公主连结', '碧蓝幻想'];

// 费用档位：与构筑费用曲线一致，7+ 覆盖所有更高费用；未标注单独成档
const manaCostOptions = [
  { value: '0', label: '0 费' },
  { value: '1', label: '1 费' },
  { value: '2', label: '2 费' },
  { value: '3', label: '3 费' },
  { value: '4', label: '4 费' },
  { value: '5', label: '5 费' },
  { value: '6', label: '6 费' },
  { value: '7+', label: '7+ 费' },
  { value: 'unspecified', label: '未标注' },
];

const colorIdentityOptions = [
  { value: 'red', label: '红', color: 'bg-red-500' },
  { value: 'blue', label: '蓝', color: 'bg-blue-500' },
  { value: 'yellow', label: '黄', color: 'bg-yellow-500' },
  { value: 'green', label: '绿', color: 'bg-green-500' },
  { value: 'purple', label: '紫', color: 'bg-purple-500' },
  { value: 'orange', label: '橙', color: 'bg-orange-500' },
  { value: 'colorless', label: '无色', color: 'bg-gray-400' },
];

export function InventoryFilterDialog({ onFilter, currentFilters, selectedGame, isAdmin }: InventoryFilterDialogProps) {
  const [filters, setFilters] = useState<FilterState>(currentFilters);
  const activeGame = selectedGame || filters.gameType || '';
  const typeOptions = getTypeOptionsForGame(activeGame);
  // 物料仅管理员可见；隐藏 IP 沿用统一配置
  const visibleGameOptions = gameOptions.filter(option =>
    canViewGameType(option.value, isAdmin ? 'admin' : 'user')
  );

  const { data: setsData } = useQuery({
    queryKey: ['inventorySets', activeGame],
    queryFn: () => inventoryService.getSets({ gameType: activeGame }),
    enabled: activeGame === 'shadowverse-evolve',
  });
  const setOptions = setsData?.data || [];

  const { data: versionsData } = useQuery({
    queryKey: ['inventoryVersions', activeGame],
    queryFn: () => inventoryService.getVersions({ gameType: 'rune' }),
    enabled: activeGame === 'rune',
  });
  const versionOptions = (versionsData?.data || []).map(code => ({
    value: code,
    label: `${code} · ${VERSION_LABELS[code] || code}`,
  }));

  // 当选择的游戏改变时，清除不相关的筛选
  useEffect(() => {
    setFilters(prev => ({
      ...prev,
      gameType: selectedGame || '',
      setName: '',
      rarityCode: [],
      rarity: prev.rarity.filter(r => getRarityOptionsForGame(selectedGame || '').includes(r)),
    }));
  }, [selectedGame]);

  // 切换 IP 后移除不属于该 IP 的卡牌类型筛选
  useEffect(() => {
    const allowed = new Set(getTypeOptionsForGame(activeGame).map(option => option.value));
    setFilters(prev => {
      const nextItemTypes = prev.itemType.filter(value => allowed.has(value));
      const isSve = activeGame === 'shadowverse-evolve';
      const nextColor = isSve ? [] : prev.colorIdentity;
      const nextProfession = isSve ? prev.profession : [];
      if (nextItemTypes.length === prev.itemType.length &&
          nextColor.length === prev.colorIdentity.length &&
          nextProfession.length === prev.profession.length) return prev;
      return { ...prev, itemType: nextItemTypes, colorIdentity: nextColor, profession: nextProfession };
    });
  }, [activeGame]);

  // 根据选择的游戏获取对应的稀有度值列表
  const getRarityOptionsForGame = (game?: string) => {
    if (game === 'rune') {
      return runeRarityOptions.map(r => r.value).concat(otherRarityOptions.map(r => r.value));
    } else if (game === 'shadowverse-evolve') {
      return sveRarityOptions.map(r => r.value).concat(otherRarityOptions.map(r => r.value));
    } else {
      return [...runeRarityOptions, ...sveRarityOptions, ...universalRarityOptions, ...otherRarityOptions].map(r => r.value);
    }
  };

  // 根据选择的游戏获取对应的稀有度选项
  const getRarityOptions = () => {
    if (activeGame === 'rune') {
      return [...runeRarityOptions, ...otherRarityOptions];
    } else if (activeGame === 'shadowverse-evolve') {
      return [...sveRarityOptions, ...otherRarityOptions];
    } else {
      // 没有选择 IP 时显示所有选项
      return [...runeRarityOptions, ...sveRarityOptions, ...universalRarityOptions, ...otherRarityOptions];
    }
  };

  const toggleOption = (category: 'rarity' | 'rarityCode' | 'itemType' | 'cardProperty' | 'colorIdentity' | 'profession' | 'manaCost', value: string) => {
    setFilters(prev => ({
      ...prev,
      [category]: prev[category].includes(value)
        ? prev[category].filter((v: string) => v !== value)
        : [...prev[category], value]
    }));
  };

  const handleReset = () => {
    const emptyFilters = {
      gameType: selectedGame || '',
      rarity: [],
      itemType: [],
      priceMin: '',
      priceMax: '',
      version: '',
      cardProperty: [],
      colorIdentity: [],
      profession: [],
      setName: '',
      rarityCode: [],
      manaCost: [],
    };
    setFilters(emptyFilters);
    onFilter(emptyFilters);
  };

  const handleApply = () => {
    onFilter(filters);
  };

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Filter className="w-4 h-4 mr-2" />
          筛选
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>高级筛选</DialogTitle>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto py-4 pr-1">
          {/* IP 选择：全部页签下可指定具体 IP */}
          {!selectedGame && (
            <div>
              <h4 className="font-medium mb-3">IP / 游戏</h4>
              <div className="flex flex-wrap gap-2">
                {visibleGameOptions.map((game) => (
                  <label
                    key={game.value || 'all'}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                      activeGame === game.value ? 'bg-primary text-white' : 'bg-muted hover:bg-muted/80'
                    }`}
                  >
                    <Checkbox
                      checked={activeGame === game.value}
                      onChange={() => setFilters(prev => ({ ...prev, gameType: game.value, setName: '', rarity: [], rarityCode: [], colorIdentity: [], profession: [] }))}
                      className="sr-only"
                    />
                    {game.label}
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* 稀有度 */}
          <div>
            <h4 className="font-medium mb-3">稀有度 {activeGame && `- ${activeGame === 'rune' ? '符文战场' : activeGame === 'shadowverse-evolve' ? '影之诗进化对决' : activeGame}`}</h4>
            <div className="flex flex-wrap gap-2">
              {getRarityOptions().map((rarity) => {
                const isSve = activeGame === 'shadowverse-evolve' && sveRarityOptions.some(r => r.value === rarity.value);
                const active = isSve ? filters.rarityCode.includes(rarity.value) : filters.rarity.includes(rarity.value);
                return (
                  <label
                    key={rarity.value}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                      active ? 'bg-primary text-white' : 'bg-muted hover:bg-muted/80'
                    }`}
                  >
                    <Checkbox
                      checked={active}
                      onChange={() => toggleOption(isSve ? 'rarityCode' : 'rarity', rarity.value)}
                      className="sr-only"
                    />
                    {rarity.label}
                  </label>
                );
              })}
            </div>
          </div>

          {/* 卡牌类型 */}
          <div>
            <h4 className="font-medium mb-3">卡牌类型</h4>
            <div className="flex flex-wrap gap-2">
              {typeOptions.map((type) => (
                <label
                  key={type.value}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                    filters.itemType.includes(type.value)
                      ? 'bg-primary text-white'
                      : 'bg-muted hover:bg-muted/80'
                  }`}
                >
                  <Checkbox
                    checked={filters.itemType.includes(type.value)}
                    onChange={() => toggleOption('itemType', type.value)}
                    className="sr-only"
                  />
                  {type.label}
                </label>
              ))}
            </div>
          </div>

          {/* 费用筛选：全部 IP 通用，按 0-6 / 7+ / 未标注 分档 */}
          <div>
            <h4 className="font-medium mb-3">费用</h4>
            <div className="flex flex-wrap gap-2">
              {manaCostOptions.map((cost) => (
                <label
                  key={cost.value}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                    filters.manaCost.includes(cost.value)
                      ? 'bg-primary text-white'
                      : 'bg-muted hover:bg-muted/80'
                  }`}
                >
                  <Checkbox
                    checked={filters.manaCost.includes(cost.value)}
                    onChange={() => toggleOption('manaCost', cost.value)}
                    className="sr-only"
                  />
                  {cost.label}
                </label>
              ))}
            </div>
          </div>

          {/* 版本筛选（仅符文战场） */}
          {activeGame === 'rune' && (
            <div>
              <h4 className="font-medium mb-3">弹数</h4>
              <div className="flex flex-wrap gap-2">
                <label
                  key="all"
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                    !filters.version
                      ? 'bg-primary text-white'
                      : 'bg-muted hover:bg-muted/80'
                  }`}
                >
                  <Checkbox
                    checked={!filters.version}
                    onChange={() => setFilters(prev => ({ ...prev, version: '' }))}
                    className="sr-only"
                  />
                  全部版本
                </label>
                {versionOptions.map((version) => (
                  <label
                    key={version.value}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                      filters.version === version.value
                        ? 'bg-primary text-white'
                        : 'bg-muted hover:bg-muted/80'
                    }`}
                  >
                    <Checkbox
                      checked={filters.version === version.value}
                      onChange={() => setFilters(prev => ({ ...prev, version: filters.version === version.value ? '' : version.value }))}
                      className="sr-only"
                    />
                    {version.label}
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* 卡盒筛选（仅影之诗进化对决） */}
          {activeGame === 'shadowverse-evolve' && (
            <div>
              <h4 className="font-medium mb-3">卡盒 / 系列</h4>
              <div className="flex flex-wrap gap-2">
                <label
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                    !filters.setName ? 'bg-primary text-white' : 'bg-muted hover:bg-muted/80'
                  }`}
                >
                  <Checkbox
                    checked={!filters.setName}
                    onChange={() => setFilters(prev => ({ ...prev, setName: '' }))}
                    className="sr-only"
                  />
                  全部卡盒
                </label>
                {setOptions.map((set) => (
                  <label
                    key={set}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                      filters.setName === set ? 'bg-primary text-white' : 'bg-muted hover:bg-muted/80'
                    }`}
                  >
                    <Checkbox
                      checked={filters.setName === set}
                      onChange={() => setFilters(prev => ({ ...prev, setName: prev.setName === set ? '' : set }))}
                      className="sr-only"
                    />
                    {set}
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* 卡牌属性筛选（仅符文战场） */}
          {activeGame === 'rune' && (
            <div>
              <h4 className="font-medium mb-3">卡牌属性</h4>
              <div className="flex flex-wrap gap-2">
                {cardPropertyOptions.map((property) => (
                  <label
                    key={property.value}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                      filters.cardProperty.includes(property.value)
                        ? 'bg-primary text-white'
                        : 'bg-muted hover:bg-muted/80'
                    }`}
                  >
                    <Checkbox
                      checked={filters.cardProperty.includes(property.value)}
                      onChange={() => toggleOption('cardProperty', property.value)}
                      className="sr-only"
                    />
                    {property.label}
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* 色组筛选：符文战场等有色组的 IP */}
          {activeGame && activeGame !== 'shadowverse-evolve' && (
            <div>
              <h4 className="font-medium mb-3">色组</h4>
              <div className="flex flex-wrap gap-2">
                {colorIdentityOptions.map((color) => (
                  <label
                    key={color.value}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                      filters.colorIdentity.includes(color.value)
                        ? `${color.color} text-white`
                        : 'bg-muted hover:bg-muted/80'
                    }`}
                  >
                    <Checkbox
                      checked={filters.colorIdentity.includes(color.value)}
                      onChange={() => toggleOption('colorIdentity', color.value)}
                      className="sr-only"
                    />
                    {color.label}
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* 职业筛选：影之诗进化对决没有色组；联动 IP 作为扩展项按卡盒聚合 */}
          {activeGame === 'shadowverse-evolve' && (
            <div className="space-y-4">
              <div>
                <h4 className="font-medium mb-3">职业</h4>
                <div className="flex flex-wrap gap-2">
                  {professionOptions.map((profession) => (
                    <label
                      key={profession}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                        filters.profession.includes(profession)
                          ? 'bg-primary text-white'
                          : 'bg-muted hover:bg-muted/80'
                      }`}
                    >
                      <Checkbox
                        checked={filters.profession.includes(profession)}
                        onChange={() => toggleOption('profession', profession)}
                        className="sr-only"
                      />
                      {profession}
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <h4 className="font-medium mb-3 flex items-center gap-2">
                  联动 IP
                  <span className="text-xs font-normal text-muted-foreground">按对应卡盒整体筛选</span>
                </h4>
                <div className="flex flex-wrap gap-2">
                  {linkageProfessionOptions.map((profession) => (
                    <label
                      key={profession}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors border ${
                        filters.profession.includes(profession)
                          ? 'bg-primary text-white border-primary'
                          : 'bg-muted hover:bg-muted/80 border-transparent'
                      }`}
                    >
                      <Checkbox
                        checked={filters.profession.includes(profession)}
                        onChange={() => toggleOption('profession', profession)}
                        className="sr-only"
                      />
                      {profession}
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 价格范围 */}
          <div>
            <h4 className="font-medium mb-3">价格范围</h4>
            <div className="flex items-center gap-4">
              <div className="flex-1">
                <label className="text-xs text-muted-foreground mb-1 block">最低价格</label>
                <Input
                  type="number"
                  placeholder="¥0"
                  value={filters.priceMin}
                  onChange={(e) => setFilters(prev => ({ ...prev, priceMin: e.target.value }))}
                />
              </div>
              <span className="text-muted-foreground">—</span>
              <div className="flex-1">
                <label className="text-xs text-muted-foreground mb-1 block">最高价格</label>
                <Input
                  type="number"
                  placeholder="¥99999"
                  value={filters.priceMax}
                  onChange={(e) => setFilters(prev => ({ ...prev, priceMax: e.target.value }))}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex gap-3 border-t pt-4">
          <Button variant="outline" className="flex-1" onClick={handleReset}>
            重置
          </Button>
          <Button className="flex-1" onClick={handleApply}>
            应用筛选
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
