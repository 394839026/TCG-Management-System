import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock, MessageCircle, Search, Send, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import {
  CardGridSkeleton,
  CardTile,
  EmptyState,
  ErrorState,
  MButton,
  PermissionDenied,
  Sheet,
  SubHeader,
  type CardRarity,
} from '@/components/mobile'
import { inventoryViewRequestService, messageService, userInventoryService } from '@/services/api'
import { getRarityDisplay } from '@/lib/inventory-display'
import { proxiedImageUrl } from '@/lib/image'
import { useMobileTheme } from '@/mobile/theme'

type TargetItem = {
  _id?: string
  id?: string
  itemName?: string
  name?: string
  rarity?: string
  originalRarity?: string
  images?: string[]
  gameType?: string | string[]
  userQuantity?: number
  quantity?: number
}

function toRarity(item: TargetItem): CardRarity {
  const raw = (item.originalRarity && item.originalRarity !== '-' ? item.originalRarity : item.rarity || '').toUpperCase()
  if (/UR|SECRET|秘稀有/.test(raw)) return 'UR'
  if (/SSR|ULTRA|超稀有/.test(raw)) return 'SSR'
  if (/SR|SUPER|E$|史诗/.test(raw)) return 'SR'
  if (/^R$|RARE|稀有/.test(raw)) return 'R'
  return 'N'
}

export default function MobileUserInventory() {
  const { userId = '' } = useParams<{ userId: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const theme = useMobileTheme()
  const [inputId, setInputId] = useState(userId === 'me' ? '' : userId)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<TargetItem | null>(null)

  const isPlaceholder = userId === 'me'
  const targetId = isPlaceholder ? '' : userId

  const permissionQuery = useQuery({
    queryKey: ['inventoryViewPermission', targetId],
    queryFn: () => inventoryViewRequestService.getPermission(targetId),
    enabled: Boolean(targetId),
  })
  const canView = Boolean(permissionQuery.data?.canView)
  const inventoryQuery = useQuery({
    queryKey: ['userInventoryView', targetId],
    queryFn: () => userInventoryService.getUserInventory(targetId),
    enabled: Boolean(targetId) && canView,
  })

  const requestMutation = useMutation({
    mutationFn: () => inventoryViewRequestService.sendRequest(targetId, '想看看你的卡册'),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['inventoryViewPermission', targetId] }); toast.success('查看申请已发送') },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string } } }
      toast.error(e?.response?.data?.message || '申请失败，请重试')
    },
  })
  const contactMutation = useMutation({
    mutationFn: () => messageService.sendMessage(targetId, `你好，我对你的卡牌【${selected?.itemName || selected?.name || ''}】感兴趣。`),
    onSuccess: () => { setSelected(null); navigate('/m/messages'); toast.success('已发送私信') },
    onError: () => toast.error('发送失败，请重试'),
  })

  const items: TargetItem[] = (inventoryQuery.data?.data || []).filter((i: TargetItem) =>
    !search || (i.itemName || i.name || '').toLowerCase().includes(search.trim().toLowerCase()),
  )

  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="他人卡册" onBack={() => history.back()} />

      {isPlaceholder ? (
        <div className="space-y-3 rounded-m-md border border-m-line bg-m-surface p-4">
          <p className="text-m-sm font-bold">输入对方用户 ID</p>
          <p className="text-m-xs text-m-text3">可在好友资料或对方分享的链接里找到用户 ID。</p>
          <div className="flex gap-2">
            <input value={inputId} onChange={(e) => setInputId(e.target.value)} placeholder="粘贴用户 ID" className="h-[44px] min-w-0 flex-1 rounded-[12px] border border-m-line bg-m-surface2 px-3 text-m-sm outline-none" />
            <MButton size="sm" disabled={!inputId.trim()} onClick={() => navigate(`/m/user-inventory/${inputId.trim()}`)}>查看</MButton>
          </div>
        </div>
      ) : permissionQuery.isLoading ? (
        <CardGridSkeleton count={9} />
      ) : permissionQuery.isError ? (
        <ErrorState message="权限检查失败" onRetry={permissionQuery.refetch} />
      ) : !canView ? (
        <div className="rounded-m-md border border-m-line bg-m-surface">
          <PermissionDenied
            title="暂无查看权限"
            description="对方需要批准你的查看申请后，才能浏览其卡册。"
          />
          <div className="px-6 pb-8 text-center">
            <MButton size="sm" disabled={requestMutation.isPending || Boolean(permissionQuery.data?.permission)} onClick={() => requestMutation.mutate()}>
              <Lock className="h-4 w-4" />
              {permissionQuery.data?.permission ? '申请已发送，等待对方批准' : '申请查看卡册'}
            </MButton>
          </div>
        </div>
      ) : (
        <>
          <div className="mb-3 flex items-center gap-2 rounded-[13px] border border-m-line bg-m-surface2 px-3">
            <UserRound className="h-4 w-4 flex-none text-m-text3" />
            <span className="min-w-0 flex-1 truncate text-m-xs text-m-text2">用户 {targetId.slice(0, 12)}… 的卡册</span>
          </div>
          <div className="mb-3 flex h-[44px] items-center gap-2 rounded-[13px] border border-m-line bg-m-surface2 px-3">
            <Search className="h-4 w-4 flex-none text-m-text3" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索卡牌" className="min-w-0 flex-1 bg-transparent text-m-sm outline-none" />
          </div>
          {inventoryQuery.isLoading ? <CardGridSkeleton count={9} /> : inventoryQuery.isError ? (
            <ErrorState message="卡册没能加载出来" onRetry={inventoryQuery.refetch} />
          ) : items.length === 0 ? (
            <EmptyState title="没有找到卡牌" description={search ? '换个关键词试试。' : '这位玩家的卡册还是空的。'} />
          ) : (
            <div className="grid grid-cols-3 gap-x-2.5 gap-y-[15px]">
              {items.map((item, idx) => (
                <CardTile
                  key={item._id || item.id || idx}
                  name={item.itemName || item.name || '未命名卡牌'}
                  rarity={toRarity(item)}
                  subtitle={getRarityDisplay(item as never)}
                  imageUrl={proxiedImageUrl(item.images?.[0])}
                  count={Number(item.userQuantity ?? item.quantity ?? 0)}
                  onClick={() => setSelected(item)}
                />
              ))}
            </div>
          )}
        </>
      )}

      <Sheet
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        theme={theme}
        title={selected?.itemName || selected?.name || '卡牌详情'}
        description={selected ? getRarityDisplay(selected as never) : ''}
      >
        {selected ? (
          <div className="space-y-3">
            <p className="text-m-xs text-m-text3 tabular-nums">持有 {Number(selected.userQuantity ?? selected.quantity ?? 0)} 张</p>
            <div className="flex gap-2">
              <MButton size="sm" className="flex-1" disabled={contactMutation.isPending} onClick={() => contactMutation.mutate()}><MessageCircle className="h-4 w-4" />联系对方</MButton>
              <MButton size="sm" variant="ghost" className="flex-1" onClick={() => { setSelected(null); navigate('/m/market') }}><Send className="h-4 w-4" />去星网求购</MButton>
            </div>
          </div>
        ) : null}
      </Sheet>
    </div>
  )
}
