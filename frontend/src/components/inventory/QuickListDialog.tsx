import { useState, useEffect } from 'react'
import { proxiedImageUrl } from '@/lib/image'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Minus, Plus, Store, AlertTriangle } from 'lucide-react'
import { tradeService } from '@/services/api'
import type { InventoryItem } from '@/services/inventory'
import { formatCurrency } from '@/lib/utils'
import { toast } from 'sonner'

interface QuickListDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  item: InventoryItem | null
  /** 当前可用于上架的数量（已扣除卡组/挂单占用） */
  available: number
}

/**
 * 电子卡册「快速上架」：把自有卡牌一键挂到星网交易市场（出售）。
 * 复用 tradeService.create，后端会自动从电子卡册扣减对应数量。
 */
export function QuickListDialog({ open, onOpenChange, item, available }: QuickListDialogProps) {
  const queryClient = useQueryClient()
  const [price, setPrice] = useState('')
  const [quantity, setQuantity] = useState(1)

  // 每次打开或切换卡牌时重置表单
  useEffect(() => {
    if (open) {
      setPrice('')
      setQuantity(1)
    }
  }, [open, item?._id])

  const listMutation = useMutation({
    mutationFn: () => {
      const itemId = item?._id?.toString() || String(item?.id)
      return tradeService.create({
        type: 'sell',
        price: Number(price) || 0,
        items: [{
          item: itemId,
          itemName: item?.itemName || item?.name || '未命名卡牌',
          quantity,
        }],
      })
    },
    onSuccess: () => {
      toast.success('上架成功，卡牌已挂到星网交易市场')
      queryClient.invalidateQueries({ queryKey: ['tradeListings'] })
      queryClient.invalidateQueries({ queryKey: ['tradeUsage'] })
      queryClient.invalidateQueries({ queryKey: ['inventory'], exact: false })
      queryClient.invalidateQueries({ queryKey: ['inventoryStats'] })
      queryClient.invalidateQueries({ queryKey: ['deckUsage'] })
      onOpenChange(false)
    },
    onError: (error: any) => {
      const message = error?.response?.data?.message || error?.message || '上架失败，请重试'
      toast.error(message)
    },
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!item) return
    if (available < 1) {
      toast.error('该卡牌没有可上架的数量')
      return
    }
    if (quantity < 1 || quantity > available) {
      toast.error(`上架数量需在 1 ~ ${available} 之间`)
      return
    }
    if (price === '' || Number(price) < 0 || !Number.isFinite(Number(price))) {
      toast.error('请输入有效的出售价格')
      return
    }
    listMutation.mutate()
  }

  const adjustQuantity = (delta: number) => {
    setQuantity(prev => Math.min(available, Math.max(1, prev + delta)))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Store className="w-5 h-5" />
              快速上架
            </DialogTitle>
            <DialogDescription>
              将卡册中的卡牌挂到星网交易市场出售，上架后会从卡册占用对应数量。
            </DialogDescription>
          </DialogHeader>

          {item && (
            <div className="py-4 space-y-4">
              {/* 卡牌信息 */}
              <div className="flex items-center gap-3 rounded-lg border bg-muted/30 p-3">
                <div className="h-20 w-16 shrink-0 overflow-hidden rounded bg-gradient-to-br from-primary/10 to-accent/10 flex items-center justify-center">
                  {item.images?.[0] ? (
                    <img src={proxiedImageUrl(item.images[0], 'thumb')} alt={item.itemName} className="h-full w-full object-contain" />
                  ) : (
                    <span className="text-3xl opacity-30">🎴</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold truncate">{item.itemName || item.name}</p>
                  <div className="flex flex-wrap items-center gap-1 mt-1">
                    {item.rarity && <Badge variant="outline" className="text-xs">{item.rarity}</Badge>}
                    <Badge variant="secondary" className="text-xs">可用 {available} 张</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    卡册参考价 {formatCurrency(item.userValue ?? item.value)}
                  </p>
                </div>
              </div>

              {available < 1 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  <p className="text-sm">该卡牌可用数量为 0，无法上架。被卡组或挂单占用的数量需先释放。</p>
                </div>
              )}

              {/* 价格 */}
              <div className="grid gap-2">
                <Label htmlFor="quick-list-price">出售价格 (¥) <span className="text-red-500">*</span></Label>
                <Input
                  id="quick-list-price"
                  type="number"
                  min="0"
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="请输入出售价格"
                  autoFocus
                />
              </div>

              {/* 数量 */}
              <div className="grid gap-2">
                <Label>上架数量</Label>
                <div className="flex items-center gap-3">
                  <Button type="button" variant="outline" size="icon" onClick={() => adjustQuantity(-1)} disabled={quantity <= 1}>
                    <Minus className="w-4 h-4" />
                  </Button>
                  <span className="w-12 text-center font-semibold">{quantity}</span>
                  <Button type="button" variant="outline" size="icon" onClick={() => adjustQuantity(1)} disabled={quantity >= available}>
                    <Plus className="w-4 h-4" />
                  </Button>
                  <span className="text-xs text-muted-foreground">最多 {available} 张</span>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg bg-muted/30 p-3 text-sm">
                <span className="text-muted-foreground">预计售价合计</span>
                <span className="font-bold text-primary">{formatCurrency((Number(price) || 0) * quantity)}</span>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={listMutation.isPending}>
              取消
            </Button>
            <Button type="submit" disabled={listMutation.isPending || available < 1}>
              {listMutation.isPending ? '上架中…' : '确认上架'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
