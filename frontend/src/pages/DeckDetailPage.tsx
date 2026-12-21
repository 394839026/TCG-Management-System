import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { Heart, Eye, Share2, Copy, Check, ArrowLeft, BookOpen, Users, Edit3, Trash2, Crown, Sparkles, Shield, Sword, Gem, BookOpen as BookIcon, LayoutGrid, List, ClipboardCopy } from 'lucide-react';
import { PieChart, Pie, Cell, ResponsiveContainer, Legend, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid, LabelList } from 'recharts';
import { deckService, Deck } from '@/services/api';
import { toast } from 'sonner';
import { DeckFormDialog } from '@/components/decks/DeckFormDialog';
import { inventoryService, InventoryItem } from '@/services/inventory';
import { ProxiedCardImage } from '@/components/ProxiedCardImage';
import { useAuth } from '@/contexts/AuthContext';
import { renderCardDescription } from '@/components/inventory/CardDescription';
import { DeckFormatToggle } from '@/components/decks/DeckFormatToggle';
import { DeckCodeDialog } from '@/components/decks/DeckCodeDialog';

const GAME_TYPES: Record<string, string> = {
 'rune': '符文战场',
 'shadowverse-evolve': '影之诗进化对决',
 'digimon': '数码宝贝',
 'pokemon': '宝可梦',
};

const FORMAT_TYPES: Record<string, string> = {
  'casual': '休闲',
  'competitive': '竞技',
  'creative': '脑洞',
  'top-deck': '上位构筑',
};

// 符文战场插槽配置
const RUNE_SLOT_CONFIG = {
  legend: { name: '传奇', icon: Crown, color: 'text-yellow-600', bgColor: 'bg-yellow-100' },
  mainDeck: { name: '主卡组', icon: Sparkles, color: 'text-purple-600', bgColor: 'bg-purple-100' },
  sideDeck: { name: '备用卡组', icon: Shield, color: 'text-blue-600', bgColor: 'bg-blue-100' },
  battlefield: { name: '战场', icon: Sword, color: 'text-red-600', bgColor: 'bg-red-100' },
  runes: { name: '符文', icon: Gem, color: 'text-green-600', bgColor: 'bg-green-100' },
  tokens: { name: '指示物', icon: BookIcon, color: 'text-orange-600', bgColor: 'bg-orange-100' },
};

// 稀有度中文映射
const RARITY_MAP: Record<string, string> = {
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
  'ultra_rare': '极稀有',
  'secret_rare': '秘稀有',
};

// 卡牌属性颜色映射
const CARD_PROPERTY_COLORS: Record<string, string> = {
  '专属': '#8B5CF6', // 紫色
  '法术': '#EC4899', // 粉色
  '单位': '#3B82F6', // 蓝色
  '英雄': '#F59E0B', // 橙色
  '装备': '#10B981', // 绿色
  '其他': '#6B7280', // 灰色
};

// 费用曲线配色（低费冷色 → 高费暖色）
const MANA_COLORS: Record<string, string> = {
 '0': '#22D3EE', '1': '#38BDF8', '2': '#818CF8', '3': '#A78BFA',
 '4': '#C084FC', '5': '#E879F9', '6': '#F472B6', '7+': '#FB923C',
};

// 影之诗分区配置：legend=主战者、mainDeck=主卡组、sideDeck=进化卡组、tokens=TOKEN
const SVE_SLOT_CONFIG = {
  legend: { name: '主战者', icon: Crown, color: 'text-amber-600', bgColor: 'bg-amber-100' },
  mainDeck: { name: '主卡组', icon: Sparkles, color: 'text-purple-600', bgColor: 'bg-purple-100' },
  sideDeck: { name: '进化卡组', icon: Shield, color: 'text-blue-600', bgColor: 'bg-blue-100' },
  tokens: { name: 'TOKEN', icon: BookIcon, color: 'text-orange-600', bgColor: 'bg-orange-100' },
} as const;

// 影之诗卡牌类型配色（用于卡牌类型分布饼图）
const SVE_CARD_TYPE_COLORS: Record<string, string> = {
  '主战者': '#F59E0B', // 橙
  '随从': '#3B82F6', // 蓝
  '法术': '#EC4899', // 粉
  '护符': '#10B981', // 绿
  '随从·进化': '#8B5CF6', // 紫
  '护符·进化': '#06B6D4', // 青
  '随从·上级': '#F97316', // 橘
  '法术·上级': '#EAB308', // 黄
  '随从·代币': '#94A3B8', // 灰蓝
  '法术·代币': '#64748B',
  '护符·代币': '#A8A29E',
  '代币': '#94A3B8',
  '进化点': '#14B8A6',
  '其他': '#6B7280',
};

const isSveDeck = (game?: string) => game === 'shadowverse-evolve';

// 稀有度显示：影之诗保留原始稀有度代号（BR/SR/GR/LG/UR/SL/SP/PR/SSP），
// 与卡册页 getRarityDisplayForItem 保持一致；其他游戏走 RARITY_MAP 中文映射。
const getRarityDisplay = (card?: InventoryItem | null): string => {
  if (!card) return '';
  const types = Array.isArray(card.gameType)
    ? card.gameType
    : String(card.gameType || '').split(',').map(t => t.trim());
  if (types.includes('shadowverse-evolve') && card.originalRarity) return card.originalRarity;
  return RARITY_MAP[card.rarity || ''] || card.rarity || '';
};

// 饼图组件
const DeckPieChart = ({ data, title }: { data: { name: string; value: number; color: string }[], title: string }) => {
  const total = data.reduce((sum, d) => sum + d.value, 0);
  
  if (total === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <p>暂无数据</p>
      </div>
    );
  }
  
  return (
    <div className="w-full">
      <h4 className="text-sm font-semibold mb-3 text-center">{title}</h4>
      <ResponsiveContainer width="100%" height={260}>
        <PieChart margin={{ top: 16, right: 8, left: 8, bottom: 4 }}>
          <Pie
            data={data}
            cx="50%"
            cy="46%"
            innerRadius={38}
            outerRadius={66}
            paddingAngle={3}
            dataKey="value"
            label={({ percent }) => `${(percent * 100).toFixed(0)}%`}
            labelLine={{ strokeWidth: 1.5 }}
          >
            {data.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip
            formatter={(value: number, name: string) => [`${value}张 (${((value / total) * 100).toFixed(1)}%)`, name]}
            contentStyle={{
              backgroundColor: '#fff',
              border: '1px solid #e5e7eb',
              borderRadius: '8px',
              padding: '8px 12px',
            }}
          />
          <Legend 
            layout="horizontal"
            align="center"
            verticalAlign="bottom"
            iconType="circle"
            iconSize={10}
            wrapperStyle={{ fontSize: '12px' }}
          />
        </PieChart>
      </ResponsiveContainer>
      {/* 数据标签 */}
      <div className="mt-3 text-center">
        <span className="text-xs text-muted-foreground">
          共 {total} 张
        </span>
      </div>
    </div>
  );
};

export function DeckDetailPage() {
 const { id } = useParams<{ id: string }>();
 const { user } = useAuth();
 const navigate = useNavigate();
 const [copied, setCopied] = useState(false);
const [formOpen, setFormOpen] = useState(false);
const [editingDeck, setEditingDeck] = useState<Deck | null>(null);
const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
const [viewMode, setViewMode] = useState<'card' | 'list'>('card');
const [detailCard, setDetailCard] = useState<InventoryItem | null>(null);
const [codeExportOpen, setCodeExportOpen] = useState(false);
 const queryClient = useQueryClient();
 
 const { data: deckData, isLoading, error } = useQuery({
 queryKey: ['deck', id],
 queryFn: () => deckService.getById(id!),
 // 编辑保存后回到详情页时主动重拉，确保详情与最新保存数据一致
 refetchOnWindowFocus: true,
 staleTime: 0,
 });
 
 // 卡池接口按游戏返回全量卡牌（模板接口只取 2000 条，覆盖不到全部卡牌）
const { data: poolData } = useQuery({
 queryKey: ['deckDetailCardPool', deckData?.data?.game || 'all'],
 queryFn: () => inventoryService.getCardPool({ gameType: deckData?.data?.game || 'all' }),
 enabled: !!deckData?.data?.game,
});
// 全量卡池兜底：卡组可能混有其它游戏的卡，按游戏过滤会解析不到卡名（复制出现乱码）
const { data: allPoolData } = useQuery({
 queryKey: ['deckDetailCardPool', 'all'],
 queryFn: () => inventoryService.getCardPool({ gameType: 'all' }),
 enabled: !!deckData?.data?.game && deckData.data.game !== 'all',
});
const { data: inventoryData } = useQuery({
 queryKey: ['inventoryTemplates'],
 queryFn: () => inventoryService.getAllTemplates({ limit: 2000 }),
});

// 卡池为主（全量），模板补充 value 等字段
const inventory: InventoryItem[] = (() => {
 const byId = new Map<string, any>();
 for (const card of (poolData?.data || []) as any[]) {
   if (card?.id) byId.set(String(card.id), {
     _id: card.id, id: card.id, itemName: card.itemName, rarity: card.rarity,
     cardProperty: card.cardProperty, value: 0, itemType: card.itemType, images: card.images || [],
     originalRarity: card.originalRarity, itemNo: card.itemNo,
     manaCost: card.manaCost, keywords: card.keywords || [], colorIdentity: card.colorIdentity || [],
     tags: card.tags || [], description: card.description || '', runeCardInfo: card.runeCardInfo,
     profession: (card as any).profession, setName: card.setName, version: (card as any).version,
     gameType: (card as any).gameType,
   });
 }
 // 全量卡池兜底：只补充尚未收录的卡牌，不覆盖按游戏查询的精确结果
 for (const card of (allPoolData?.data || []) as any[]) {
   if (!card?.id || byId.has(String(card.id))) continue;
   byId.set(String(card.id), {
     _id: card.id, id: card.id, itemName: card.itemName, rarity: card.rarity,
     cardProperty: card.cardProperty, value: 0, itemType: card.itemType, images: card.images || [],
     originalRarity: card.originalRarity, itemNo: card.itemNo,
     manaCost: card.manaCost, keywords: card.keywords || [], colorIdentity: card.colorIdentity || [],
     tags: card.tags || [], description: card.description || '', runeCardInfo: card.runeCardInfo,
     profession: (card as any).profession, setName: card.setName, version: (card as any).version,
     gameType: (card as any).gameType,
   });
 }
 for (const card of (inventoryData?.data || []) as InventoryItem[]) {
   if (!card?._id) continue;
   const id = String(card._id);
   const prev = byId.get(id) || {};
   byId.set(id, { ...prev, ...card, value: card.value ?? prev.value ?? 0 });
 }
 return [...byId.values()] as InventoryItem[];
})();
const inventoryByName = new Map<string, InventoryItem>();
for (const card of inventory) {
 if (card.itemName && !inventoryByName.has(card.itemName)) inventoryByName.set(card.itemName, card);
}

// 兼容多种卡组数据：字符串 ID（新格式）、对象 { name }（旧格式）、对象 { itemName }（API 直接创建）
// 复制卡组时按卡牌 ID / 卡名 / 编号逐级匹配，避免输出「卡牌 #ID」这类乱码
const resolveCard = (cardRef: any): { name: string; info?: InventoryItem } => {
  if (cardRef && typeof cardRef === 'object') {
    const directName = cardRef.itemName || cardRef.name || '';
    const directNo = cardRef.itemNo || cardRef.cardNumber || '';
    const refId = cardRef._id || cardRef.id;
    const info = (refId ? inventory.find(i => String(i._id) === String(refId)) : undefined)
      || (directName ? inventoryByName.get(directName) : undefined)
      || (directNo ? inventory.find(i => i.itemNo === directNo || i.runeCardInfo?.cardNumber === directNo) : undefined);
    return { name: info?.itemName || directName || (directNo ? String(directNo) : '未知卡牌'), info };
  }
  const id = String(cardRef ?? '');
  const info = inventory.find(i => String(i._id) === id);
  // 即使卡池未覆盖该 ID，也不再输出不可读的 ID 片段
  return { name: info?.itemName || '未知卡牌', info };
};

 const deck: Deck = deckData?.data || {} as Deck;
 
 // 计算卡组类型分布数据
 const mainDeckTypeData = useMemo(() => {
 const typeCounts: Record<string, number> = {};
 const mainDeck = (deck as any).mainDeck || [];
 
 mainDeck.forEach((cardItem: any) => {
 const { info: cardInfo } = resolveCard(cardItem.card);
 const property = cardInfo?.cardProperty || '其他';
 typeCounts[property] = (typeCounts[property] || 0) + cardItem.quantity;
 });
 
 return Object.entries(typeCounts).map(([name, value]) => ({
 name,
 value,
 color: CARD_PROPERTY_COLORS[name] || CARD_PROPERTY_COLORS['其他'],
 }));
 }, [deck, inventory]);
 
 const sideDeckTypeData = useMemo(() => {
 const typeCounts: Record<string, number> = {};
 const sideDeck = (deck as any).sideDeck || [];
 
 sideDeck.forEach((cardItem: any) => {
 const { info: cardInfo } = resolveCard(cardItem.card);
 const property = cardInfo?.cardProperty || '其他';
 typeCounts[property] = (typeCounts[property] || 0) + cardItem.quantity;
 });
 
 return Object.entries(typeCounts).map(([name, value]) => ({
 name,
 value,
 color: CARD_PROPERTY_COLORS[name] || CARD_PROPERTY_COLORS['其他'],
 }));
 }, [deck, inventory]);

 // 主卡组费用曲线：0-6 与 7+ 分桶
 const manaCurveData = useMemo(() => {
 const counts = Array(8).fill(0);
 const mainDeck = (deck as any).mainDeck || [];
 mainDeck.forEach((cardItem: any) => {
   const { info: cardInfo } = resolveCard(cardItem.card);
   const raw = Number(cardInfo?.manaCost ?? 0);
   const bucket = Number.isFinite(raw) && raw >= 0 ? Math.min(Math.floor(raw), 7) : 0;
   counts[bucket] += cardItem.quantity || 0;
 });
 return counts.map((count, i) => { const cost = i === 7 ? '7+' : String(i); return { cost, count, color: MANA_COLORS[cost] }; });
 }, [deck, inventory]);

 // 影之诗卡牌类型分布（仅主卡组，按 itemType 统计；不含主战者/进化卡组/TOKEN）
 const sveCardTypeData = useMemo(() => {
 const typeCounts: Record<string, number> = {};
 const entries = [...((deck as any).mainDeck || [])];
 entries.forEach((cardItem: any) => {
   const { info } = resolveCard(cardItem.card);
   const cardType = info?.itemType || '其他';
   typeCounts[cardType] = (typeCounts[cardType] || 0) + (cardItem.quantity || 0);
 });
 return Object.entries(typeCounts).map(([name, value]) => ({
   name, value, color: SVE_CARD_TYPE_COLORS[name] || '#94A3B8',
 }));
 }, [deck, inventory]);

 // 影之诗卡盒分布
 const sveSetData = useMemo(() => {
 const setCounts: Record<string, number> = {};
 const entries = [
   ...((deck as any).legend || []),
   ...((deck as any).mainDeck || []),
   ...((deck as any).sideDeck || []),
   ...((deck as any).tokens || []),
 ];
 const palette = ['#8B5CF6', '#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#EC4899', '#06B6D4', '#A78BFA'];
 entries.forEach((cardItem: any) => {
   const { info } = resolveCard(cardItem.card);
   const setName = info?.setName || '未知';
   setCounts[setName] = (setCounts[setName] || 0) + (cardItem.quantity || 0);
 });
 return Object.entries(setCounts).map(([name, value], i) => ({
   name, value, color: palette[i % palette.length],
 }));
 }, [deck, inventory]);
 
 const likeMutation = useMutation({
 mutationFn: (liked: boolean) => liked ? deckService.unlike(id!) : deckService.like(id!),
 onSuccess: (_, liked) => {
 queryClient.invalidateQueries({ queryKey: ['deck', id] });
 queryClient.invalidateQueries({ queryKey: ['decks'] });
 toast.success(liked ? '已取消点赞' : '点赞成功');
 },
 });
 const deleteMutation = useMutation({
 mutationFn: () => deckService.delete(id!),
 onSuccess: () => {
 toast.success('卡组已删除');
 navigate('/decks');
 },
 onError: (error: any) => {
 const errorMsg = error.response?.data?.message || '删除失败';
 toast.error(errorMsg);
 },
 });
 const updatePublicMutation = useMutation({
 mutationFn: (isPublic: boolean) => deckService.update(id!, { isPublic }),
 onSuccess: (result: any, isPublic) => {
 queryClient.setQueryData(['deck', id], result);
 queryClient.invalidateQueries({ queryKey: ['deck', id] });
 queryClient.invalidateQueries({ queryKey: ['decks'] });
 // 公共卡组列表必须同步：设为私有后立即失效并从缓存中剔除该卡组
 queryClient.invalidateQueries({ queryKey: ['decks', 'collection', 'public'] });
 if (!isPublic) {
   queryClient.setQueriesData({ queryKey: ['decks', 'collection', 'public'] }, (old: any) => {
     if (!old?.data) return old
     return { ...old, data: old.data.filter((d: any) => String(d._id) !== String(id)) }
   })
 }
 toast.success(isPublic ? '卡组已设为公开' : '卡组已设为私有');
 },
 onError: () => {
 toast.error('更新失败');
 },
 });
 const currentUserId = user?._id || (user as any)?.id;
 const isLiked = (deck.likes || []).some((like: any) => {
   const likeId = typeof like === 'string' ? like : (like?._id || like?.id);
   return likeId && String(likeId) === String(currentUserId);
 });
 const ownerId = (deck.owner as any)?._id || (deck.owner as any)?.id || (typeof deck.owner === 'string' ? deck.owner : '');
 const isOwner = !!ownerId && !!currentUserId && String(ownerId) === String(currentUserId);
 const handleCopyDeck = () => {
 const copyEntries = (deck.cards?.length ? deck.cards : (['legend', 'mainDeck', 'sideDeck', 'battlefield', 'runes', 'tokens'] as const).flatMap(slot => (deck as any)[slot] || [])) as any[];
 const deckText = `${deck.name} (${GAME_TYPES[deck.game] || deck.game} - ${deck.format ? FORMAT_TYPES[deck.format] || deck.format : '无定位'})\n\n卡牌列表:\n${copyEntries.map((c: any) => `${c.quantity}x ${resolveCard(c.card).name}`).join('\n') || '暂无卡牌'}`;
 navigator.clipboard.writeText(deckText);
 setCopied(true);
 setTimeout(() => setCopied(false), 2000);
 toast.success('卡组已复制到剪贴板');
 };
 if (isLoading) {
 return (<div className="flex items-center justify-center min-h-[600px]">
 <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary"/>
 </div>);
 }
 if (error || !deck._id) {
 return (<div className="flex flex-col items-center justify-center min-h-[600px]">
 <BookOpen className="w-16 h-16 text-muted-foreground mb-4"/>
 <p className="text-muted-foreground">卡组不存在或已被删除</p>
 <Button onClick={() => navigate('/decks')} className="mt-4">
 <ArrowLeft className="w-4 h-4 mr-2"/>
 返回卡组列表
 </Button>
 </div>);
 }
 // 统一统计：兼容 cards（旧格式）与分区（新格式）
 const allCardEntries = (deck.cards?.length
   ? deck.cards
   : (['legend', 'mainDeck', 'sideDeck', 'battlefield', 'runes', 'tokens'] as const)
       .flatMap(slot => (deck as any)[slot] || [])) as any[];
 const totalCards = allCardEntries.reduce((sum: number, card: any) => sum + (card.quantity || 0), 0);
 return (<>
 <div className="space-y-6">
 <Button variant="outline" onClick={() => navigate('/decks')}>
 <ArrowLeft className="w-4 h-4 mr-2"/>
 返回卡组列表
 </Button>

 <div className="grid gap-6 lg:grid-cols-3">
 <Card className="lg:col-span-2">
 <CardHeader className="pb-4">
 <div className="flex items-start justify-between">
 <div>
 <div className="flex items-center gap-2 mb-2">
 <Badge variant={deck.isPublic ? 'success' : 'secondary'}>
 {deck.isPublic ? '公开' : '私有'}
 </Badge>
 <Badge variant="outline">{GAME_TYPES[deck.game] || deck.game}</Badge>
 <DeckFormatToggle deckId={deck._id!} format={deck.format} editable={isOwner} className="[&>span]:text-xs" />
 </div>
 <CardTitle className="text-2xl">{deck.name}</CardTitle>
 <CardDescription>{deck.description || '暂无描述'}</CardDescription>
 <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-muted-foreground">
   <span>创建者：{(deck.owner as any)?.username || (typeof deck.owner === 'string' ? '用户 ' + deck.owner.slice(0, 8) : '未知')}</span>
   <span>创建时间：{deck.createdAt ? new Date(deck.createdAt).toLocaleDateString('zh-CN') : '-'}</span>
   <span>最后修改：{deck.updatedAt ? new Date(deck.updatedAt).toLocaleDateString('zh-CN') : '-'}</span>
 </div>
 </div>
 <div className="flex items-center gap-3">
 <button className={`flex items-center gap-2 px-4 py-2 rounded-lg transition-colors ${isLiked ? 'bg-red-50 text-red-500' : 'bg-muted hover:bg-muted/80'}`} onClick={() => likeMutation.mutate(isLiked)}>
 <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`}/>
 <span className="font-medium">{deck.likes?.length || 0}</span>
 </button>
 <button className="flex items-center gap-2 px-4 py-2 rounded-lg bg-muted hover:bg-muted/80 transition-colors">
 <Eye className="w-5 h-5"/>
 <span className="font-medium">0</span>
 </button>
 <Button variant="outline" onClick={handleCopyDeck}>
 {copied ? <Check className="w-4 h-4"/> : <Copy className="w-4 h-4"/>}
 {copied ? '已复制' : '复制卡组'}
 </Button>
 <Button variant="outline" onClick={() => setCodeExportOpen(true)}>
 <ClipboardCopy className="w-4 h-4"/>
 导出码
 </Button>
 <Button variant="outline" onClick={() => {
 const url = window.location.href
 if (navigator.clipboard?.writeText) {
 navigator.clipboard.writeText(url).then(() => toast.success('分享链接已复制')).catch(() => toast.error('复制失败'))
 } else {
 toast.error('当前环境不支持复制链接')
 }
 }}>
 <Share2 className="w-4 h-4"/>
 分享
 </Button>
 </div>
 </div>
 </CardHeader>

 <CardContent>
 <div className="space-y-6">
 <div>
<div className="flex items-center justify-between mb-4">
<h3 className="text-lg font-semibold">卡组构成</h3>
<div className="flex items-center gap-2 bg-muted rounded-lg p-1">
<button
className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
viewMode === 'card'
? 'bg-white shadow-sm text-primary'
: 'text-muted-foreground hover:text-foreground'
}`}
onClick={() => setViewMode('card')}
>
<LayoutGrid className="w-4 h-4 inline mr-1" />
卡片视图
</button>
<button
className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
viewMode === 'list'
? 'bg-white shadow-sm text-primary'
: 'text-muted-foreground hover:text-foreground'
}`}
onClick={() => setViewMode('list')}
>
<List className="w-4 h-4 inline mr-1" />
列表视图
</button>
</div>
</div>

{deck.game === 'rune' ? (
viewMode === 'card' ? (
// 符文战场卡片视图 - 按插槽分组
<div className="space-y-6">
{(['legend', 'mainDeck', 'sideDeck', 'battlefield', 'runes', 'tokens'] as const).map((slot) => {
const slotConfig = RUNE_SLOT_CONFIG[slot];
const cards = (deck as any)[slot] || [];
const Icon = slotConfig.icon;
const totalCount = cards.reduce((sum: number, c: any) => sum + c.quantity, 0);

if (totalCount === 0) return null;

return (
<div key={slot}>
<div className="flex items-center gap-2 mb-3">
<div className={`p-2 rounded-lg ${slotConfig.bgColor}`}>
<Icon className={`w-5 h-5 ${slotConfig.color}`} />
</div>
<h4 className="font-semibold">{slotConfig.name}</h4>
<span className="text-sm text-muted-foreground">({totalCount}张)</span>
</div>
<div className="space-y-2 pl-8">
{cards.map((cardItem: any, index: number) => {
const { name: cardName, info: cardInfo } = resolveCard(cardItem.card);
return (
<div key={`${cardItem.card}-${index}`} className="flex items-center justify-between p-3 rounded-lg bg-muted/50 hover:bg-muted transition-colors">
<div className="flex items-center gap-3">
<button type="button" title="查看卡牌详情" onClick={() => cardInfo && setDetailCard(cardInfo)} className="w-12 h-16 rounded overflow-hidden bg-muted flex items-center justify-center shrink-0 hover:ring-2 hover:ring-primary">
{cardInfo?.images?.[0] ? (
<ProxiedCardImage src={cardInfo.images[0]} alt={cardName} className="h-full w-full" />
) : <span className="text-lg">🎴</span>}
</button>
<div>
<p className="font-medium">{cardName}</p>
<div className="flex items-center gap-2 mt-1">
{cardInfo?.rarity && (
<span className="text-xs px-2 py-0.5 bg-purple-100 text-purple-700 rounded-full">
{RARITY_MAP[cardInfo.rarity] || cardInfo.rarity}
</span>
)}
{cardInfo?.cardProperty && (
<span className={`text-xs px-2 py-0.5 rounded-full ${
cardInfo.cardProperty === '传奇' ? 'bg-yellow-100 text-yellow-700' :
cardInfo.cardProperty === '符文' ? 'bg-green-100 text-green-700' :
cardInfo.cardProperty === '战场' ? 'bg-red-100 text-red-700' :
cardInfo.cardProperty === '指示物' ? 'bg-orange-100 text-orange-700' :
'bg-gray-100 text-gray-700'
}`}>
{cardInfo.cardProperty}
</span>
)}
</div>
</div>
</div>
<div className="flex items-center gap-3">
<span className="font-bold text-lg">{cardItem.quantity}</span>
<span className="text-sm text-muted-foreground">
{cardInfo?.value ? `¥${cardInfo.value.toFixed(0)}` : '-'}
</span>
</div>
</div>
);
})}
</div>
</div>
);
})}
</div>
) : (
// 符文战场列表视图 - 表格形式
<div className="overflow-x-auto">
<table className="w-full text-sm">
<thead>
<tr className="border-b border-muted">
<th className="text-left py-3 px-4 font-semibold">卡图</th>
<th className="text-left py-3 px-4 font-semibold">卡牌名称</th>
<th className="text-left py-3 px-4 font-semibold">稀有度</th>
<th className="text-left py-3 px-4 font-semibold">属性</th>
<th className="text-left py-3 px-4 font-semibold">插槽</th>
<th className="text-right py-3 px-4 font-semibold">数量</th>
<th className="text-right py-3 px-4 font-semibold">价格</th>
</tr>
</thead>
<tbody>
{(['legend', 'mainDeck', 'sideDeck', 'battlefield', 'runes', 'tokens'] as const).flatMap((slot) => {
const cards = (deck as any)[slot] || [];
return cards.map((cardItem: any, index: number) => {
const { name: cardName, info: cardInfo } = resolveCard(cardItem.card);
return (
<tr key={`${slot}-${cardItem.card}-${index}`} className="border-b border-muted/50 hover:bg-muted/30">
<td className="py-2 px-2">
<button type="button" title="查看卡牌详情" onClick={() => cardInfo && setDetailCard(cardInfo)} className="block hover:opacity-80">
{cardInfo?.images?.[0] ? (
<ProxiedCardImage src={cardInfo.images[0]} alt={cardName} wrapperClassName="h-14 w-10" className="h-14 w-10 rounded" />
) : <span className="text-lg">🎴</span>}
</button>
</td>
<td className="py-3 px-4 font-medium">{cardName}</td>
<td className="py-3 px-4">
{cardInfo?.rarity ? (
<span className="text-xs px-2 py-0.5 bg-purple-100 text-purple-700 rounded-full">
{RARITY_MAP[cardInfo.rarity] || cardInfo.rarity}
</span>
) : '-'}
</td>
<td className="py-3 px-4">
{cardInfo?.cardProperty ? (
<span className={`text-xs px-2 py-0.5 rounded-full ${
cardInfo.cardProperty === '传奇' ? 'bg-yellow-100 text-yellow-700' :
cardInfo.cardProperty === '符文' ? 'bg-green-100 text-green-700' :
cardInfo.cardProperty === '战场' ? 'bg-red-100 text-red-700' :
cardInfo.cardProperty === '指示物' ? 'bg-orange-100 text-orange-700' :
'bg-gray-100 text-gray-700'
}`}>
{cardInfo.cardProperty}
</span>
) : '-'}
</td>
<td className="py-3 px-4">{RUNE_SLOT_CONFIG[slot]?.name || slot}</td>
<td className="py-3 px-4 text-right font-bold">{cardItem.quantity}</td>
<td className="py-3 px-4 text-right">
{cardInfo?.value ? `¥${cardInfo.value.toFixed(0)}` : '-'}
</td>
</tr>
);
});
})}
</tbody>
</table>
</div>
)
) : isSveDeck(deck.game) ? (
  viewMode === 'card' ? (
  // 影之诗卡片视图 - 按主战者/主卡组/进化卡组/TOKEN 分区
  <div className="space-y-6">
  {(['legend', 'mainDeck', 'sideDeck', 'tokens'] as const).map((slot) => {
  const slotConfig = SVE_SLOT_CONFIG[slot];
  const cards = (deck as any)[slot] || [];
  const Icon = slotConfig.icon;
  const totalCount = cards.reduce((sum: number, c: any) => sum + (c.quantity || 0), 0);
  if (totalCount === 0) return null;
  return (
  <div key={slot}>
  <div className="flex items-center gap-2 mb-3">
  <div className={`p-2 rounded-lg ${slotConfig.bgColor}`}>
  <Icon className={`w-5 h-5 ${slotConfig.color}`} />
  </div>
  <h4 className="font-semibold">{slotConfig.name}</h4>
  <span className="text-sm text-muted-foreground">({totalCount}张)</span>
  </div>
  <div className="space-y-2 pl-8">
  {cards.map((cardItem: any, index: number) => {
  const { name: cardName, info: cardInfo } = resolveCard(cardItem.card);
  return (
  <div key={`${cardItem.card}-${index}`} className="flex items-center justify-between p-3 rounded-lg bg-muted/50 hover:bg-muted transition-colors">
  <div className="flex items-center gap-3">
  <button type="button" title="查看卡牌详情" onClick={() => cardInfo && setDetailCard(cardInfo)} className="w-12 h-16 rounded overflow-hidden bg-muted flex items-center justify-center shrink-0 hover:ring-2 hover:ring-primary">
  {cardInfo?.images?.[0] ? (
<ProxiedCardImage src={cardInfo.images[0]} alt={cardName} className="h-full w-full" />
  ) : <span className="text-lg">🎴</span>}
  </button>
  <div>
  <p className="font-medium">{cardName}</p>
  <div className="flex flex-wrap items-center gap-2 mt-1">
  {cardInfo && getRarityDisplay(cardInfo) && (
  <span className="text-xs px-2 py-0.5 bg-purple-100 text-purple-700 rounded-full">{getRarityDisplay(cardInfo)}</span>
  )}
  {cardInfo?.profession && (
  <span className="text-xs px-2 py-0.5 bg-blue-100 text-blue-700 rounded-full">{cardInfo.profession}</span>
  )}
  {cardInfo?.cardProperty && (
  <span className="text-xs px-2 py-0.5 bg-gray-100 text-gray-700 rounded-full">{cardInfo.cardProperty}</span>
  )}
  {cardInfo?.setName && (
  <span className="text-xs px-2 py-0.5 bg-green-100 text-green-700 rounded-full">{cardInfo.setName}</span>
  )}
  </div>
  </div>
  </div>
  <div className="flex items-center gap-3">
  <span className="text-xs text-muted-foreground">费用 {cardInfo?.manaCost ?? 0}</span>
  <span className="font-bold text-lg">{cardItem.quantity}</span>
  </div>
  </div>
  );
  })}
  </div>
  </div>
  );
  })}
  </div>
  ) : (
  // 影之诗列表视图 - 表格形式
  <div className="overflow-x-auto">
  <table className="w-full text-sm">
  <thead>
  <tr className="border-b border-muted">
  <th className="text-left py-3 px-4 font-semibold">卡图</th>
  <th className="text-left py-3 px-4 font-semibold">卡牌名称</th>
  <th className="text-left py-3 px-4 font-semibold">稀有度</th>
  <th className="text-left py-3 px-4 font-semibold">职业</th>
  <th className="text-left py-3 px-4 font-semibold">卡盒</th>
  <th className="text-right py-3 px-4 font-semibold">费用</th>
  <th className="text-left py-3 px-4 font-semibold">分区</th>
  <th className="text-right py-3 px-4 font-semibold">数量</th>
  </tr>
  </thead>
  <tbody>
  {(['legend', 'mainDeck', 'sideDeck', 'tokens'] as const).flatMap((slot) => {
  const cards = (deck as any)[slot] || [];
  return cards.map((cardItem: any, index: number) => {
  const { name: cardName, info: cardInfo } = resolveCard(cardItem.card);
  return (
  <tr key={`${slot}-${cardItem.card}-${index}`} className="border-b border-muted/50 hover:bg-muted/30">
  <td className="py-2 px-2">
  <button type="button" title="查看卡牌详情" onClick={() => cardInfo && setDetailCard(cardInfo)} className="block hover:opacity-80">
  {cardInfo?.images?.[0] ? (
  <ProxiedCardImage src={cardInfo.images[0]} alt={cardName} wrapperClassName="h-14 w-10" className="h-14 w-10 rounded" />
  ) : <span className="text-lg">🎴</span>}
  </button>
  </td>
  <td className="py-3 px-4 font-medium">{cardName}</td>
  <td className="py-3 px-4">{getRarityDisplay(cardInfo) || '-'}</td>
  <td className="py-3 px-4">{cardInfo?.profession || '-'}</td>
  <td className="py-3 px-4">{cardInfo?.setName || '-'}</td>
  <td className="py-3 px-4 text-right">{cardInfo?.manaCost ?? 0}</td>
  <td className="py-3 px-4">{SVE_SLOT_CONFIG[slot]?.name || slot}</td>
  <td className="py-3 px-4 text-right font-bold">{cardItem.quantity}</td>
  </tr>
  );
  });
  })}
  </tbody>
  </table>
  </div>
  )
) : (
 // 其他游戏显示旧格式：优先 deck.cards，其次按分区汇总
 (deck.cards?.length
   ? deck.cards
   : (['legend', 'mainDeck', 'sideDeck', 'battlefield', 'runes', 'tokens'] as const)
       .flatMap(slot => (deck as any)[slot] || [])
 ).length > 0 ? (
 <div className="space-y-2">
 {(deck.cards?.length
   ? deck.cards
   : (['legend', 'mainDeck', 'sideDeck', 'battlefield', 'runes', 'tokens'] as const)
       .flatMap(slot => (deck as any)[slot] || [])
 ).map((card: any, index: number) => {
 const { name: cardName, info: cardInfo } = resolveCard(card.card);
 return (
 <div key={index} className="flex items-center justify-between p-3 rounded-lg bg-muted/50 hover:bg-muted transition-colors">
 <div className="flex items-center gap-3">
 <button type="button" title="查看卡牌详情" onClick={() => cardInfo && setDetailCard(cardInfo)} className="w-12 h-16 rounded overflow-hidden bg-muted flex items-center justify-center shrink-0 hover:ring-2 hover:ring-primary">
 {cardInfo?.images?.[0] ? (
 <ProxiedCardImage src={cardInfo.images[0]} alt={cardName} className="h-full w-full" />
 ) : <span className="text-lg">🎴</span>}
 </button>
 <div>
 <p className="font-medium">{cardName}</p>
 <p className="text-sm text-muted-foreground">数量: {card.quantity}</p>
 </div>
 </div>
 <span className="text-sm text-muted-foreground">
 {cardInfo?.value ? `¥${cardInfo.value.toFixed(0)}` : '-'}
 </span>
 </div>
 );
 })}
 </div>
 ) : (
 <div className="text-center py-8 text-muted-foreground">
 卡组中暂无卡牌
 </div>
 )
 )}
 </div>

 {/* 计算符文战场卡组的统计数据 */}
 {deck.game === 'rune' ? (
 <div className="grid grid-cols-2 gap-4">
 <div className="p-4 rounded-lg bg-muted/50">
 <p className="text-sm text-muted-foreground mb-1">卡牌总数</p>
 <p className="text-2xl font-bold">{totalCards} 张</p>
 </div>
 <div className="p-4 rounded-lg bg-muted/50">
 <p className="text-sm text-muted-foreground mb-1">卡牌种类</p>
 <p className="text-2xl font-bold">{
 ((deck as any).legend?.length || 0) +
 ((deck as any).mainDeck?.length || 0) +
 ((deck as any).sideDeck?.length || 0) +
 ((deck as any).battlefield?.length || 0) +
 ((deck as any).runes?.length || 0) +
 ((deck as any).tokens?.length || 0)
 } 种</p>
 </div>
 </div>
 ) : (
 <div className="grid grid-cols-2 gap-4">
 <div className="p-4 rounded-lg bg-muted/50">
 <p className="text-sm text-muted-foreground mb-1">卡牌总数</p>
 <p className="text-2xl font-bold">{totalCards} 张</p>
 </div>
 <div className="p-4 rounded-lg bg-muted/50">
 <p className="text-sm text-muted-foreground mb-1">卡牌种类</p>
 <p className="text-2xl font-bold">{allCardEntries.length} 种</p>
 </div>
 </div>
 )}
 </div>
 </CardContent>
 </Card>
 
 {/* 符文战场饼图分析 */}
 {deck.game === 'rune' && (
 <Card className="lg:col-span-2">
 <CardContent className="p-6">
 <h3 className="text-lg font-semibold mb-6 text-center">卡组类型分布</h3>
 <div className="grid grid-cols-2 gap-4">
 <div className="flex justify-center">
 <div className="w-full max-w-sm">
 <DeckPieChart data={mainDeckTypeData} title="主卡组" />
 </div>
 </div>
 <div className="flex justify-center">
 <div className="w-full max-w-sm">
 <DeckPieChart data={sideDeckTypeData} title="备用卡组" />
 </div>
 </div>
 </div>
 </CardContent>
 </Card>
 )}

 {deck.game === 'rune' && (
 <Card className="lg:col-span-2">
 <CardContent className="p-6">
 <h3 className="text-lg font-semibold mb-4 text-center">主卡组费用分析</h3>
 <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
 <div>
 <h4 className="text-sm font-medium mb-2 text-center text-muted-foreground">费用曲线</h4>
 <ResponsiveContainer width="100%" height={240}>
 <BarChart data={manaCurveData} margin={{ top: 24, right: 8, left: -24, bottom: 4 }} barCategoryGap="28%">
 <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
 <XAxis dataKey="cost" tick={{ fontSize: 12, fill: '#6B7280' }} axisLine={{ stroke: '#E5E7EB' }} tickLine={false} />
 <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#6B7280' }} axisLine={false} tickLine={false} />
 <Tooltip
 cursor={{ fill: 'rgba(139,92,246,0.08)' }}
 formatter={(value: number) => [`${value} 张`, '数量']}
 contentStyle={{ backgroundColor: '#fff', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '8px 12px' }}
 />
 <Bar dataKey="count" radius={[6, 6, 2, 2]}>
 {manaCurveData.map((entry) => <Cell key={entry.cost} fill={entry.color} />)}
 <LabelList dataKey="count" position="top" style={{ fontSize: 11, fill: '#6B7280' }} />
 </Bar>
 </BarChart>
 </ResponsiveContainer>
 </div>
 <div>
 <DeckPieChart
 data={manaCurveData.filter(d => d.count > 0).map(d => ({ name: `${d.cost} 费`, value: d.count, color: d.color }))}
 title="费用占比"
 />
 </div>
 </div>
 </CardContent>
 </Card>
 )}

 {/* 影之诗卡组分析 */}
 {isSveDeck(deck.game) && (
 <Card className="lg:col-span-2">
 <CardContent className="p-6">
 <h3 className="text-lg font-semibold mb-6 text-center">卡组分析</h3>
 <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
 <div className="flex justify-center">
 <div className="w-full max-w-sm">
 <DeckPieChart data={sveCardTypeData} title="卡牌类型分布" />
 </div>
 </div>
 <div className="flex justify-center">
 <div className="w-full max-w-sm">
 <DeckPieChart data={sveSetData} title="卡盒分布" />
 </div>
 </div>
 </div>
 <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
 <div>
 <h4 className="text-sm font-medium mb-2 text-center text-muted-foreground">主卡组费用（PP）曲线</h4>
 <ResponsiveContainer width="100%" height={240}>
 <BarChart data={manaCurveData} margin={{ top: 24, right: 8, left: -24, bottom: 4 }} barCategoryGap="28%">
 <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
 <XAxis dataKey="cost" tick={{ fontSize: 12, fill: '#6B7280' }} axisLine={{ stroke: '#E5E7EB' }} tickLine={false} />
 <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#6B7280' }} axisLine={false} tickLine={false} />
 <Tooltip
 cursor={{ fill: 'rgba(139,92,246,0.08)' }}
 formatter={(value: number) => [`${value} 张`, '数量']}
 contentStyle={{ backgroundColor: '#fff', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '8px 12px' }}
 />
 <Bar dataKey="count" radius={[6, 6, 2, 2]}>
 {manaCurveData.map((entry) => <Cell key={entry.cost} fill={entry.color} />)}
 <LabelList dataKey="count" position="top" style={{ fontSize: 11, fill: '#6B7280' }} />
 </Bar>
 </BarChart>
 </ResponsiveContainer>
 </div>
 <div className="flex justify-center">
 <div className="w-full max-w-sm">
 <DeckPieChart
 data={manaCurveData.filter(d => d.count > 0).map(d => ({ name: `${d.cost} 费`, value: d.count, color: d.color }))}
 title="费用（PP）占比"
 />
 </div>
 </div>
 </div>
 </CardContent>
 </Card>
 )}

 <Card>
 <CardHeader>
 <CardTitle className="text-lg">快速操作</CardTitle>
 </CardHeader>
 <CardContent className="space-y-2">
 <Button variant="outline" className="w-full" onClick={() => { setEditingDeck(deck); setFormOpen(true); }}>
 <Edit3 className="w-4 h-4 mr-2"/>
 编辑卡组
 </Button>
 <div className="flex items-center justify-between py-2">
 <div className="flex items-center gap-2">
 <Users className="w-4 h-4 text-muted-foreground" />
 <span>公开状态</span>
 </div>
 <Switch
 checked={deck.isPublic || false}
 onCheckedChange={(checked) => updatePublicMutation.mutate(checked)}
 disabled={updatePublicMutation.isPending}
 />
 </div>
 <Button variant="outline" className="w-full" onClick={handleCopyDeck}>
 <Copy className="w-4 h-4 mr-2"/>
 复制卡组
 </Button>
 <Button variant="destructive" className="w-full" onClick={() => setDeleteDialogOpen(true)}>
 <Trash2 className="w-4 h-4 mr-2"/>
 删除卡组
 </Button>
 </CardContent>
 </Card>
 </div>
 </div>

 <DeckFormDialog 
 open={formOpen} 
 onOpenChange={setFormOpen} 
 deck={editingDeck} 
 />

 <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
 <DialogContent>
 <DialogHeader>
 <DialogTitle>确认删除</DialogTitle>
 <DialogDescription>
 您确定要删除这个卡组吗？此操作无法撤销。
 </DialogDescription>
 </DialogHeader>
 <DialogFooter>
 <Button 
 variant="outline" 
 onClick={() => setDeleteDialogOpen(false)}
 disabled={deleteMutation.isPending}
 >
 取消
 </Button>
 <Button 
 variant="destructive" 
 onClick={() => deleteMutation.mutate()}
 disabled={deleteMutation.isPending}
 >
 {deleteMutation.isPending ? '删除中...' : '删除'}
 </Button>
 </DialogFooter>
 </DialogContent>
 </Dialog>

 {detailCard && (
 <Dialog open onOpenChange={(open) => { if (!open) setDetailCard(null) }}>
 <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
 <DialogHeader>
 <DialogTitle className="flex items-center gap-2 flex-wrap">
 {detailCard.itemName || '未命名卡牌'}
 {detailCard.runeCardInfo?.cardNumber && <Badge variant="outline">{detailCard.runeCardInfo.cardNumber}</Badge>}
 {isSveDeck(deck.game) && detailCard.itemNo && <Badge variant="outline">{detailCard.itemNo}</Badge>}
 </DialogTitle>
 <DialogDescription>卡牌效果与详细信息</DialogDescription>
 </DialogHeader>
 <div className="grid gap-6 md:grid-cols-[220px_1fr]">
 <div className="flex items-start justify-center rounded-lg bg-muted/40 p-3">
 {detailCard.images?.[0] ? (
 <div className="max-h-[55vh] w-full">
 <ProxiedCardImage src={detailCard.images[0]} alt={detailCard.itemName} className="rounded-lg" />
 </div>
 ) : <div className="flex h-64 w-full items-center justify-center text-6xl opacity-20">🎴</div>}
 </div>
 <div className="space-y-4">
 <div className="flex flex-wrap gap-2">
 {getRarityDisplay(detailCard) && <Badge variant="secondary">稀有度 {getRarityDisplay(detailCard)}</Badge>}
 {detailCard.itemType && <Badge>{detailCard.itemType}</Badge>}
 {detailCard.cardProperty && <Badge variant="outline">{detailCard.cardProperty}</Badge>}
 {detailCard.profession && <Badge variant="outline">{detailCard.profession}</Badge>}
 <Badge variant="outline">费用 {detailCard.manaCost ?? 0}</Badge>
 </div>
 <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
 <div><span className="text-muted-foreground">编号：</span>{detailCard.itemNo || '-'}</div>
 <div><span className="text-muted-foreground">卡牌类型：</span>{detailCard.itemType || '-'}</div>
 <div><span className="text-muted-foreground">所属卡盒：</span>{detailCard.setName || '-'}</div>
 {isSveDeck(deck.game) ? (
 <>
 <div><span className="text-muted-foreground">职业：</span>{detailCard.profession || '-'}</div>
 <div><span className="text-muted-foreground">属性：</span>{detailCard.cardProperty || '-'}</div>
 <div><span className="text-muted-foreground">稀有度：</span>{getRarityDisplay(detailCard) || '-'}</div>
 </>
 ) : (
 <>
 <div><span className="text-muted-foreground">版本：</span>{detailCard.runeCardInfo?.version || '-'}</div>
 <div><span className="text-muted-foreground">稀有度：</span>{detailCard.originalRarity || detailCard.rarity || '-'}</div>
 <div><span className="text-muted-foreground">色组：</span>{(detailCard.colorIdentity || []).join('、') || '-'}</div>
 </>
 )}
 </div>
 {detailCard.keywords && detailCard.keywords.length > 0 && (
 <div className="text-sm"><span className="text-muted-foreground">关键词：</span>{detailCard.keywords.join('、')}</div>
 )}
 {detailCard.tags && detailCard.tags.length > 0 && (
 <div className="text-sm"><span className="text-muted-foreground">标签：</span>{detailCard.tags.join('、')}</div>
 )}
 <div>
 <h4 className="mb-2 text-sm font-semibold">卡牌效果 / 描述</h4>
 <div className="whitespace-pre-wrap rounded-lg border bg-muted/30 p-4 text-sm leading-relaxed">
 {detailCard.description ? renderCardDescription(detailCard.description, detailCard.gameType || deck.game) : '暂无效果描述'}
 </div>
 </div>
 </div>
 </div>
 </DialogContent>
 </Dialog>
 )}

 {codeExportOpen && (
 <DeckCodeDialog
 open={codeExportOpen}
 onOpenChange={setCodeExportOpen}
 mode="export"
 deckId={id}
 deckName={deck.name}
 />
 )}
 </>);
}

