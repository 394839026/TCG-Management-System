import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Star } from 'lucide-react'
import { tradeService } from '@/services/api'
import { toast } from 'sonner'

interface ReviewDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  listingId: string
  itemName: string
  role: 'seller' | 'buyer'
  counterpartName?: string
}

// 买家评卖家的维度 vs 卖家评买家的维度
const ASPECTS_BUY_TO_SELLER = [
  { key: 'descriptionMatch', label: '描述相符' },
  { key: 'shippingSpeed', label: '发货速度' },
  { key: 'communication', label: '沟通态度' },
]
const ASPECTS_SELLER_TO_BUYER = [
  { key: 'paymentPromptness', label: '付款爽快' },
  { key: 'communication', label: '沟通态度' },
]

const RATING_HINTS = ['很不满意', '不满意', '一般', '满意', '非常满意']

export function ReviewDialog({ open, onOpenChange, listingId, itemName, role, counterpartName }: ReviewDialogProps) {
  const [rating, setRating] = useState(0)
  const [hover, setHover] = useState(0)
  const [comment, setComment] = useState('')
  const [aspects, setAspects] = useState<Record<string, number>>({})

  const queryClient = useQueryClient()
  const aspectsDef = role === 'buyer' ? ASPECTS_BUY_TO_SELLER : ASPECTS_SELLER_TO_BUYER

  const mutation = useMutation({
    mutationFn: () => tradeService.submitReview(listingId, {
      rating,
      aspects,
      comment: comment.trim()
    }),
    onSuccess: () => {
      toast.success('评价成功，感谢你的反馈')
      queryClient.invalidateQueries({ queryKey: ['myTradeListings'] })
      queryClient.invalidateQueries({ queryKey: ['pendingReviews'] })
      queryClient.invalidateQueries({ queryKey: ['listings'] })
      reset()
      onOpenChange(false)
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || '评价失败，请重试')
    }
  })

  const reset = () => {
    setRating(0)
    setHover(0)
    setComment('')
    setAspects({})
  }

  const handleOpenChange = (next: boolean) => {
    if (!next) reset()
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>为这次交易评价</DialogTitle>
          <DialogDescription>
            「{itemName}」· {counterpartName ? `对象：${counterpartName}` : (role === 'buyer' ? '卖家' : '买家')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          <div className="space-y-2">
            <Label>总体评分 <span className="text-destructive">*</span></Label>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map(star => (
                <button
                  key={star}
                  type="button"
                  onMouseEnter={() => setHover(star)}
                  onMouseLeave={() => setHover(0)}
                  onClick={() => setRating(star)}
                  className="p-1 transition-transform hover:scale-110"
                  aria-label={`${star} 星`}
                >
                  <Star
                    className={`h-7 w-7 ${star <= (hover || rating) ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/40'}`}
                  />
                </button>
              ))}
              <span className="ml-2 text-sm text-muted-foreground">
                {rating ? RATING_HINTS[rating - 1] : '点击星星评分'}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            {aspectsDef.map(aspect => (
              <div key={aspect.key} className="flex items-center justify-between">
                <span className="text-sm">{aspect.label}</span>
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map(star => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setAspects(prev => ({ ...prev, [aspect.key]: star }))}
                      aria-label={`${aspect.label} ${star} 星`}
                    >
                      <Star
                        className={`h-4 w-4 ${star <= (aspects[aspect.key] || 0) ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/40'}`}
                      />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <Label htmlFor="review-comment">留言（选填）</Label>
            <Textarea
              id="review-comment"
              value={comment}
              onChange={e => setComment(e.target.value)}
              placeholder="说说这次交易的体验，帮其他玩家参考…"
              maxLength={500}
              rows={3}
            />
            <p className="text-xs text-muted-foreground text-right">{comment.length}/500</p>
          </div>

          <p className="text-xs text-muted-foreground">评价提交后不可修改或删除，请如实填写。</p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={mutation.isPending}>
            取消
          </Button>
          <Button onClick={() => mutation.mutate()} disabled={rating === 0 || mutation.isPending}>
            {mutation.isPending ? '提交中…' : '提交评价'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
