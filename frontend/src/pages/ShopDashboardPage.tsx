import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ArrowLeft, TrendingUp, ShoppingCart, Package, Users, Calendar, BarChart, TrendingDown, Store, Globe, Zap, LayoutDashboard, Plus, Minus, BookOpen, Download } from 'lucide-react';
import { toast } from 'sonner';
import { shopService, Shop, ShopType } from '@/services/api';
import { formatCurrency } from '@/lib/utils';
import { formatShopSchedule } from '@/lib/shopHours';
import { BarChart as ReBarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from 'recharts';
import { useAuth } from '@/contexts/AuthContext';
import { useState, useEffect, useMemo } from 'react';
import { OrderDialog } from '@/components/shops/OrderDialog';
import { AvatarDisplay } from '@/components/common/AvatarDisplay';
import { ProxiedCardImage } from '@/components/ProxiedCardImage';
import { getShopItemName, getShopItemImage, getShopItemCardNumber, isCustomShopItem } from '@/lib/shopItem';

const getShopTypeLabel = (type: ShopType) => {
  const labels = {
    physical: '线下店铺',
    online: '线上店铺',
    virtual: '虚拟店铺'
  }
  return labels[type]
}

const getShopTypeIcon = (type: ShopType) => {
  switch (type) {
    case 'physical':
      return <Store className="w-8 h-8 text-primary" />
    case 'online':
      return <Globe className="w-8 h-8 text-blue-500" />
    case 'virtual':
      return <Zap className="w-8 h-8 text-purple-500" />
    default:
      return <Store className="w-8 h-8 text-primary" />
  }
}

const getShopTypeBadgeColor = (type: ShopType) => {
  const colors = {
    physical: 'bg-blue-100 text-blue-800',
    online: 'bg-green-100 text-green-800',
    virtual: 'bg-purple-100 text-purple-800'
  }
  return colors[type]
}

interface OrderItem {
  shelfItem: any;
  quantity: number;
}

const SALE_TYPE_LABEL: Record<string, string> = {
  sell: '销售',
  buy: '采购',
  trade: '交换'
};

const escapeCsvCell = (value: any) => {
  const raw = String(value ?? '');
  // 中和 Excel/CSV 公式注入
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function ShopDashboardPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [orderDialogOpen, setOrderDialogOpen] = useState(false);
  const [orderItems, setOrderItems] = useState<OrderItem[]>([]);
  const [activeShelfId, setActiveShelfId] = useState<string | null>(null);
  const [salesDialogOpen, setSalesDialogOpen] = useState(false);
  const [financeDialogOpen, setFinanceDialogOpen] = useState(false);
  const [salesTypeFilter, setSalesTypeFilter] = useState('all');
  
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';

  const addToOrderFromCard = (item: any) => {
    const existingIndex = orderItems.findIndex(
      orderItem => orderItem.shelfItem.inventoryItem._id === item.inventoryItem._id
    );
    
    if (existingIndex >= 0) {
      const newItems = [...orderItems];
      if (newItems[existingIndex].quantity < item.quantity) {
        newItems[existingIndex].quantity += 1;
        setOrderItems(newItems);
      }
    } else {
      setOrderItems([...orderItems, { shelfItem: item, quantity: 1 }]);
    }
  };

  const { data: shopData, isLoading } = useQuery({
    queryKey: ['shop', id],
    queryFn: () => shopService.getById(id!),
  });

  const { data: shelvesData } = useQuery({
    queryKey: ['shopShelves', id],
    queryFn: () => shopService.getShelves(id!),
    enabled: !!id && !isAdmin, // 只在非管理员时获取货架
  });

  const { data: dashboardData } = useQuery({
    queryKey: ['shopDashboard', id],
    queryFn: () => shopService.getDashboard(id!),
    enabled: isAdmin, // 只在管理员时获取看板
  });

  const { data: salesRecordsData, isLoading: salesLoading } = useQuery({
    queryKey: ['shopSales', id],
    queryFn: () => shopService.getSales(id!),
    enabled: isAdmin && (salesDialogOpen || financeDialogOpen),
  });

  const shop: Shop = shopData?.data || {} as Shop;
  // 店主页填的网址可能带 javascript: 等危险协议，渲染前做白名单校验；非法值只显示纯文本。
  const safeWebsite = useMemo(() => {
    const raw = shop?.contactInfo?.website;
    if (!raw) return null;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
    } catch {
      return null;
    }
  }, [shop?.contactInfo?.website]);
  
  // 自动设置第一个货架为激活状态
  useEffect(() => {
    if (shelvesData?.data?.length > 0 && !activeShelfId) {
      setActiveShelfId(shelvesData.data[0]._id);
    }
  }, [shelvesData, activeShelfId]);

  const dashboard = dashboardData?.data || {};
  const salesData: Array<{ name: string; value: number }> = dashboard.salesData || [];
  const categoryData: Array<{ name: string; value: number; color: string }> = dashboard.categoryData || [];
  const recentOrders: Array<{ id: string; customer: string; amount: number; date: string; status: string }> =
    dashboard.recentOrders || [];
  const allSalesRecords: any[] = salesRecordsData?.data || [];
  const filteredSalesRecords = salesTypeFilter === 'all'
    ? allSalesRecords
    : allSalesRecords.filter((record) => record.saleType === salesTypeFilter);

  const exportSalesCsv = () => {
    const header = ['时间', '类型', '顾客', '数量', '金额', '备注'];
    const rows = filteredSalesRecords.map((record) => [
      record.soldAt ? new Date(record.soldAt).toLocaleString('zh-CN') : '',
      SALE_TYPE_LABEL[record.saleType] || record.saleType || '',
      record.customerName || '散客',
      record.quantity ?? '',
      record.totalPrice ?? 0,
      record.notes || ''
    ]);
    const csv = '\uFEFF' + [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${shop.name || '店铺'}-销售记录.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success('财务报表已导出');
  };

  const renderSalesTable = (records: any[]) => {
    if (salesLoading) {
      return <div className="flex justify-center py-10"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" /></div>;
    }
    if (records.length === 0) {
      return <p className="text-sm text-muted-foreground text-center py-10">暂无符合条件的销售记录</p>;
    }
    return (
      <div className="max-h-[45vh] overflow-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 sticky top-0">
            <tr>
              <th className="text-left p-2.5 font-medium">时间</th>
              <th className="text-left p-2.5 font-medium">类型</th>
              <th className="text-left p-2.5 font-medium">顾客</th>
              <th className="text-right p-2.5 font-medium">数量</th>
              <th className="text-right p-2.5 font-medium">金额</th>
              <th className="text-left p-2.5 font-medium">备注</th>
            </tr>
          </thead>
          <tbody>
            {records.map((record, index) => (
              <tr key={record._id || index} className="border-t">
                <td className="p-2.5 whitespace-nowrap">{record.soldAt ? new Date(record.soldAt).toLocaleString('zh-CN') : '-'}</td>
                <td className="p-2.5">
                  <Badge variant={record.saleType === 'sell' ? 'success' : 'secondary'}>
                    {SALE_TYPE_LABEL[record.saleType] || record.saleType || '未知'}
                  </Badge>
                </td>
                <td className="p-2.5">{record.customerName || '散客'}</td>
                <td className="p-2.5 text-right">{record.quantity ?? 0}</td>
                <td className="p-2.5 text-right font-medium">{formatCurrency(record.totalPrice || 0)}</td>
                <td className="p-2.5 text-muted-foreground">{record.notes || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[600px]">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary" />
      </div>
    );
  }

  if (!id || !shopData?.data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[600px]">
        <Package className="w-16 h-16 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">店铺不存在或已被删除</p>
        <Button onClick={() => navigate('/shops')} className="mt-4">
          <ArrowLeft className="w-4 h-4 mr-2" />
          返回店铺列表
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 店铺封面和头部 */}
      {shop.coverImage && (
        <div className="h-48 rounded-lg bg-cover bg-center" style={{ backgroundImage: `url(${shop.coverImage})` }} />
      )}
      
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button variant="outline" onClick={() => navigate('/shops')}>
            <ArrowLeft className="w-4 h-4 mr-2" />
            返回
          </Button>
          <div className="flex items-center gap-4">
            <AvatarDisplay
              src={shop.logo}
              alt={shop.name}
              className="w-16 h-16 bg-primary/10"
            >
              {getShopTypeIcon(shop.type || 'physical')}
            </AvatarDisplay>
            <div>
              <h1 className="text-3xl font-bold flex items-center gap-2">
                {shop.name}
                <Badge className={`px-3 py-1 ${getShopTypeBadgeColor(shop.type || 'physical')}`}>
                  {getShopTypeLabel(shop.type || 'physical')}
                </Badge>
              </h1>
              {/* 地址信息只在线下店铺和虚拟店铺显示 */}
              {(shop.type !== 'online') && (
                (shop.location?.province || shop.location?.city || shop.location?.address) && (
                  <p className="text-muted-foreground">
                    {[
                      shop.location?.province,
                      shop.location?.city,
                      shop.location?.address
                    ].filter(Boolean).join(' ')}
                    {shop.location?.postalCode && <span className="ml-1">({shop.location.postalCode})</span>}
                  </p>
                )
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => navigate(`/shops/${id}/decks`)}>
            <BookOpen className="w-4 h-4 mr-2" />
            共享卡组
          </Button>
          <Badge className="px-3 py-1" style={{ background: 'hsl(35 90% 55% / 0.2)', color: 'hsl(35 90% 70%)' }}>
            营业中
          </Badge>
        </div>
      </div>

      {/* 店铺描述和信息 - 所有用户都可以看 */}
      <div className="grid gap-4 md:grid-cols-2">
        {shop.description && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-lg">关于我们</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-muted-foreground">{shop.description}</p>
            </CardContent>
          </Card>
        )}
        
        {/* 联系信息 - 线上店铺和虚拟店铺显示 */}
        {shop.type !== 'online' && (shop.contactInfo?.phone || shop.contactInfo?.email || shop.contactInfo?.website || 
          shop.contactInfo?.socialMedia?.wechat || shop.contactInfo?.socialMedia?.qq) && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-lg">联系方式</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {shop.contactInfo?.phone && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <span className="font-medium">电话:</span> {shop.contactInfo.phone}
                </div>
              )}
              {shop.contactInfo?.email && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <span className="font-medium">邮箱:</span> {shop.contactInfo.email}
                </div>
              )}
              {shop.contactInfo?.website && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <span className="font-medium">网站:</span> {safeWebsite
                    ? <a href={safeWebsite} className="text-primary hover:underline" target="_blank" rel="noopener noreferrer">{shop.contactInfo.website}</a>
                    : <span title="网站地址无效">{shop.contactInfo.website}</span>}
                </div>
              )}
              {shop.contactInfo?.socialMedia?.wechat && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <span className="font-medium">微信:</span> {shop.contactInfo.socialMedia.wechat}
                </div>
              )}
              {shop.contactInfo?.socialMedia?.qq && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <span className="font-medium">QQ:</span> {shop.contactInfo.socialMedia.qq}
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
      
      {/* 营业时间只在线下店铺显示 */}
      {shop.type === 'physical' && (shop.businessHours?.openTime || shop.businessHours?.closeTime) && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-lg">营业时间</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5" />
                <span>{shop.businessHours.openTime} - {shop.businessHours.closeTime}</span>
              </div>
              {formatShopSchedule(shop.businessHours.workdays) && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Calendar className="w-4 h-4" />
                  <span>营业日: {formatShopSchedule(shop.businessHours.workdays)}</span>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 管理员专属内容 */}
      {isAdmin ? (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">今日销售额</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-end justify-between">
                  <div className="text-2xl font-bold" style={{ color: 'hsl(35 90% 65%)' }}>
                    {formatCurrency(dashboardData?.data?.todaySales || 0)}
                  </div>
                  <div className="flex items-center gap-1 text-green-600 text-sm">
                    <TrendingUp className="w-4 h-4" />
                    +18%
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">本月销售额</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-end justify-between">
                  <div className="text-2xl font-bold">
                    {formatCurrency(dashboardData?.data?.monthlySales || 0)}
                  </div>
                  <div className="flex items-center gap-1 text-green-600 text-sm">
                    <TrendingUp className="w-4 h-4" />
                    +12%
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">订单数量</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-end justify-between">
                  <div className="text-2xl font-bold">
                    {dashboardData?.data?.transactionCount || 0}
                  </div>
                  <div className="flex items-center gap-1 text-green-600 text-sm">
                    <TrendingUp className="w-4 h-4" />
                    +8%
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">库存预警</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-end justify-between">
                  <div className="text-2xl font-bold text-amber-500">
                    {dashboardData?.data?.lowStockCount || 0}
                  </div>
                  <div className="flex items-center gap-1 text-amber-600 text-sm">
                    <TrendingDown className="w-4 h-4" />
                    需补货
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>销售趋势</CardTitle>
                <CardDescription>本周每日销售额</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <ReBarChart data={salesData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" />
                    <YAxis stroke="hsl(var(--muted-foreground))" />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))' }}
                      formatter={(value: number) => formatCurrency(value)}
                    />
                    <Bar 
                      dataKey="value" 
                      fill="hsl(35 90% 55%)" 
                      radius={[4, 4, 0, 0]}
                    />
                  </ReBarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>销售分类</CardTitle>
                <CardDescription>各类别销售占比</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <PieChart>
                    <Pie
                      data={categoryData}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={100}
                      paddingAngle={5}
                      dataKey="value"
                    >
                      {categoryData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value: number) => `${value}%`} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle>最近订单</CardTitle>
                    <CardDescription>最近 5 条销售记录</CardDescription>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => setSalesDialogOpen(true)}>查看全部</Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {recentOrders.map((order) => (
                    <div key={order.id} className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                      <div className="flex items-center gap-4">
                        <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                          <ShoppingCart className="w-5 h-5 text-primary" />
                        </div>
                        <div>
                          <p className="font-medium">{order.id}</p>
                          <p className="text-sm text-muted-foreground">顾客: {order.customer}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <p className="font-medium">{formatCurrency(order.amount)}</p>
                          <p className="text-sm text-muted-foreground">{order.date}</p>
                        </div>
                        <Badge variant={order.status === 'sell' ? 'success' : 'secondary'}>
                          {SALE_TYPE_LABEL[order.status] || order.status || '处理中'}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>快速操作</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <Button
                  variant="outline"
                  className="w-full h-auto py-3"
                  style={{ borderColor: 'hsl(30 25% 30%)' }}
                  onClick={() => navigate(`/shops/${id}/management?tab=inventory&action=add`)}
                >
                  <Package className="w-4 h-4 mr-2" />
                  添加商品
                </Button>
                <Button
                  variant="outline"
                  className="w-full h-auto py-3"
                  style={{ borderColor: 'hsl(30 25% 30%)' }}
                  onClick={() => navigate(`/shops/${id}/management?tab=employees`)}
                >
                  <Users className="w-4 h-4 mr-2" />
                  管理员工
                </Button>
                <Button
                  variant="outline"
                  className="w-full h-auto py-3"
                  style={{ borderColor: 'hsl(30 25% 30%)' }}
                  onClick={() => navigate(`/shops/${id}/management?action=business-hours`)}
                >
                  <Calendar className="w-4 h-4 mr-2" />
                  设置营业时间
                </Button>
                <Button
                  variant="outline"
                  className="w-full h-auto py-3"
                  style={{ borderColor: 'hsl(30 25% 30%)' }}
                  onClick={() => setFinanceDialogOpen(true)}
                >
                  <BarChart className="w-4 h-4 mr-2" />
                  财务报表
                </Button>
              </CardContent>
            </Card>
          </div>
        </>
      ) : (
        // 普通用户看到的货架展示
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-bold">店铺货架</h2>
            <Button onClick={() => setOrderDialogOpen(true)}>
              <ShoppingCart className="w-4 h-4 mr-2" />
              订购商品
              {orderItems.length > 0 && (
                <Badge className="ml-2 bg-white text-primary">{orderItems.reduce((sum, item) => sum + item.quantity, 0)}</Badge>
              )}
            </Button>
          </div>
          
          {shelvesData?.data?.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center">
                <LayoutDashboard className="w-16 h-16 text-muted-foreground mx-auto mb-4" />
                <p className="text-muted-foreground">暂无货架</p>
              </CardContent>
            </Card>
          ) : (
            <>
              {/* 货架页签 */}
              <div className="flex gap-2 border-b overflow-x-auto pb-1">
                {shelvesData?.data?.map((shelf: any) => (
                  <Button
                    key={shelf._id}
                    variant={activeShelfId === shelf._id ? 'default' : 'ghost'}
                    onClick={() => setActiveShelfId(shelf._id)}
                    className="whitespace-nowrap"
                  >
                    <LayoutDashboard className="w-4 h-4 mr-2" />
                    {shelf.name}
                  </Button>
                ))}
              </div>

              {/* 当前货架内容 */}
              {shelvesData?.data?.map((shelf: any) => {
                if (shelf._id !== activeShelfId) return null;
                
                return (
                  <div key={shelf._id}>
                    {shelf.description && (
                      <p className="text-muted-foreground mb-4">{shelf.description}</p>
                    )}
                    
                    {shelf.items?.length === 0 ? (
                      <Card>
                        <CardContent className="py-12 text-center">
                          <LayoutDashboard className="w-16 h-16 text-muted-foreground mx-auto mb-4" />
                          <p className="text-muted-foreground">货架暂无商品</p>
                        </CardContent>
                      </Card>
                    ) : (
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {shelf.items.map((item: any) => {
                          const inOrder = orderItems.some(
                            orderItem => orderItem.shelfItem.inventoryItem._id === item.inventoryItem._id
                          );
                          const orderItem = orderItems.find(
                            orderItem => orderItem.shelfItem.inventoryItem._id === item.inventoryItem._id
                          );
                          
                          return (
                            <Card key={item._id} className="border-2 hover:border-primary transition-colors">
                              <CardContent className="p-4">
                                <div className="flex items-start gap-4">
                                  <div className="w-20 h-28 shrink-0 rounded-md border bg-muted/30 overflow-hidden">
                                    <ProxiedCardImage
                                      src={getShopItemImage(item.inventoryItem)}
                                      alt={getShopItemName(item.inventoryItem)}
                                      wrapperClassName="w-full h-full"
                                    />
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="space-y-1 min-w-0">
                                        <p className="font-medium break-words">{getShopItemName(item.inventoryItem)}</p>
                                        {getShopItemCardNumber(item.inventoryItem) && (
                                          <p className="text-xs text-muted-foreground">编号: {getShopItemCardNumber(item.inventoryItem)}</p>
                                        )}
                                        {isCustomShopItem(item.inventoryItem) && item.inventoryItem?.customItem?.category && (
                                          <Badge variant="outline" className="text-xs">{item.inventoryItem.customItem.category}</Badge>
                                        )}
                                        <p className="text-sm text-muted-foreground">
                                          数量: {item.quantity}{isCustomShopItem(item.inventoryItem) && item.inventoryItem?.customItem?.unit ? ` ${item.inventoryItem.customItem.unit}` : ''}
                                        </p>
                                      </div>
                                      <div className="text-right flex flex-col items-end gap-2 shrink-0">
                                        <p className="text-lg font-bold text-primary">
                                          {formatCurrency(item.inventoryItem?.price)}
                                        </p>
                                        <div className="flex items-center gap-1">
                                          {inOrder ? (
                                            <>
                                              <Button
                                                size="sm"
                                                variant="outline"
                                                onClick={() => {
                                                  const newItems = [...orderItems];
                                                  const index = newItems.findIndex(
                                                    i => i.shelfItem.inventoryItem._id === item.inventoryItem._id
                                                  );
                                                  if (index >= 0) {
                                                    if (newItems[index].quantity > 1) {
                                                      newItems[index].quantity -= 1;
                                                    } else {
                                                      newItems.splice(index, 1);
                                                    }
                                                    setOrderItems(newItems);
                                                  }
                                                }}
                                                className="h-8 w-8 p-0"
                                              >
                                                <Minus className="w-3 h-3" />
                                              </Button>
                                              <Button
                                                size="sm"
                                                onClick={() => addToOrderFromCard(item)}
                                                disabled={item.quantity <= 0 || (orderItem?.quantity || 0) >= item.quantity}
                                                className="px-3"
                                              >
                                                <span className="flex items-center gap-1">
                                                  <Plus className="w-3 h-3" />
                                                  {orderItem?.quantity || 0}
                                                </span>
                                              </Button>
                                            </>
                                          ) : (
                                            <Button
                                              size="sm"
                                              onClick={() => addToOrderFromCard(item)}
                                              disabled={item.quantity <= 0}
                                            >
                                              <Plus className="w-4 h-4" />
                                            </Button>
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </CardContent>
                            </Card>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
      
      {/* 全部销售记录 */}
      <Dialog open={salesDialogOpen} onOpenChange={setSalesDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>全部销售记录</DialogTitle>
            <DialogDescription>店铺历史销售、采购与交换明细，共 {allSalesRecords.length} 条</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1">
              {[['all', '全部'], ['sell', '销售'], ['buy', '采购'], ['trade', '交换']].map(([value, label]) => (
                <Button
                  key={value}
                  variant={salesTypeFilter === value ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setSalesTypeFilter(value)}
                >
                  {label}
                </Button>
              ))}
            </div>
            <Button variant="outline" size="sm" onClick={exportSalesCsv} disabled={filteredSalesRecords.length === 0}>
              <Download className="w-4 h-4 mr-1.5" />
              导出 CSV
            </Button>
          </div>
          {renderSalesTable(filteredSalesRecords)}
        </DialogContent>
      </Dialog>

      {/* 财务报表 */}
      <Dialog open={financeDialogOpen} onOpenChange={setFinanceDialogOpen}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>财务报表</DialogTitle>
            <DialogDescription>{shop.name} 的经营汇总与销售明细</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 grid-cols-2 md:grid-cols-3">
            <Card>
              <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">今日销售额</CardTitle></CardHeader>
              <CardContent className="text-xl font-bold">{formatCurrency(dashboardData?.data?.todaySales || 0)}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">本月销售额</CardTitle></CardHeader>
              <CardContent className="text-xl font-bold">{formatCurrency(dashboardData?.data?.monthlySales || 0)}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">累计收入</CardTitle></CardHeader>
              <CardContent className="text-xl font-bold text-green-600">
                {formatCurrency(dashboard.financialStats?.totalRevenue || 0)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">累计支出</CardTitle></CardHeader>
              <CardContent className="text-xl font-bold text-amber-600">
                {formatCurrency(dashboard.financialStats?.totalExpenses || 0)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">净利润</CardTitle></CardHeader>
              <CardContent className="text-xl font-bold">
                {formatCurrency((dashboard.financialStats?.totalRevenue || 0) - (dashboard.financialStats?.totalExpenses || 0))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1"><CardTitle className="text-xs text-muted-foreground">本月交易笔数</CardTitle></CardHeader>
              <CardContent className="text-xl font-bold">{dashboardData?.data?.transactionCount || 0}</CardContent>
            </Card>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">近 7 日销售趋势</CardTitle></CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={180}>
                  <ReBarChart data={salesData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" />
                    <YAxis stroke="hsl(var(--muted-foreground))" />
                    <Tooltip formatter={(value: number) => formatCurrency(value)} />
                    <Bar dataKey="value" fill="hsl(35 90% 55%)" radius={[4, 4, 0, 0]} />
                  </ReBarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">交易类型占比</CardTitle></CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={180}>
                  <PieChart>
                    <Pie data={categoryData} cx="50%" cy="50%" innerRadius={40} outerRadius={70} paddingAngle={5} dataKey="value">
                      {categoryData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value: number) => `${value}%`} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">最近销售明细（最多 10 条）</h3>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={exportSalesCsv} disabled={filteredSalesRecords.length === 0}>
                  <Download className="w-4 h-4 mr-1.5" />
                  导出 CSV
                </Button>
                <Button variant="outline" size="sm" onClick={() => { setFinanceDialogOpen(false); setSalesDialogOpen(true); }}>
                  查看全部记录
                </Button>
              </div>
            </div>
            {renderSalesTable(allSalesRecords.slice(0, 10))}
          </div>
        </DialogContent>
      </Dialog>

      <OrderDialog
        open={orderDialogOpen}
        onOpenChange={setOrderDialogOpen}
        shopId={id || ''}
        shopName={shop.name}
        shelves={shelvesData?.data || []}
        initialOrderItems={orderItems}
        onOrderItemsChange={setOrderItems}
      />
    </div>
  );
}
