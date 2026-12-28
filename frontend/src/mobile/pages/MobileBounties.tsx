import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera, Check, Gift, Trash2, Trophy } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, ListSkeleton, MButton, Segmented, Sheet, SubHeader } from '@/components/mobile'
import { bountyService, type Bounty } from '@/services/api'
import { compressImageToDataUrl } from '@/mobile/lib/compressImage'
import { useMobileTheme } from '@/mobile/theme'

type Tab = 'available' | 'active' | 'completed' | 'published'
const TABS: Array<{ value: Tab; label: string }> = [
  { value: 'available', label: '可接取' },
  { value: 'active', label: '进行中' },
  { value: 'completed', label: '已完成' },
  { value: 'published', label: '我发布的' },
]

function rewardLine(b: Bounty): string {
  const p: string[] = []
  if (b.rewards?.exp) p.push(`经验 +${b.rewards.exp}`)
  if (b.rewards?.points) p.push(`积分 +${b.rewards.points}`)
  if (b.rewards?.coins) p.push(`星币 +${b.rewards.coins}`)
  if (b.escrow?.amount) p.push(`${b.escrow.currency === 'points' ? '积分' : '星币'} ${b.escrow.amount}`)
  return p.join(' · ') || '详见悬赏说明'
}

export default function MobileBounties() {
  const theme = useMobileTheme()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<Tab>('available')
  const [proofTarget, setProofTarget] = useState<Bounty | null>(null)
  const [proofNote, setProofNote] = useState('')
  const [proofImages, setProofImages] = useState('')
  const [proofDataUrls, setProofDataUrls] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const query = useQuery({ queryKey: ['bounties'], queryFn: () => bountyService.getBounties() })
  const publishedQuery = useQuery({
    queryKey: ['bounties', 'published'],
    queryFn: () => bountyService.getPublishedBounties(),
    enabled: tab === 'published',
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['bounties'] })
    queryClient.invalidateQueries({ queryKey: ['tasks'] })
  }

  const acceptMutation = useMutation({
    mutationFn: (b: Bounty) => bountyService.acceptBounty(b._id, b.userShares?.find((s) => s.status === 'available')?.itemIndex),
    onSuccess: () => { invalidate(); toast.success('接取成功') },
    onError: (e: unknown) => toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || '接取失败'),
  })
  const claimMutation = useMutation({
    mutationFn: (id: string) => bountyService.claimReward(id),
    onSuccess: () => { invalidate(); toast.success('奖励已领取') },
    onError: (e: unknown) => toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || '领取失败'),
  })
  const proofMutation = useMutation({
    mutationFn: () => bountyService.submitProof(proofTarget!._id, {
      note: proofNote.trim(),
      proofImages: [
        ...proofDataUrls,
        ...proofImages.split(/[\n,，]/).map((s) => s.trim()).filter(Boolean),
      ].slice(0, 5),
    }),
    onSuccess: () => {
      setProofTarget(null); setProofNote(''); setProofImages(''); setProofDataUrls([])
      invalidate(); toast.success('凭证已提交，等待确认')
    },
    onError: (e: unknown) => toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || '提交失败'),
  })

  const pickProofFiles = async (files?: FileList | null) => {
    if (!files?.length) return
    const room = 5 - proofDataUrls.length
    if (room <= 0) { toast.error('最多上传 5 张凭证图片'); return }
    setUploading(true)
    try {
      const picked: string[] = []
      for (const file of Array.from(files).slice(0, room)) {
        picked.push(await compressImageToDataUrl(file))
      }
      setProofDataUrls((prev) => [...prev, ...picked].slice(0, 5))
      toast.success(`已添加 ${picked.length} 张凭证图片`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '图片处理失败')
    } finally {
      setUploading(false)
    }
  }

  const all: Bounty[] = query.data?.data || []
  const statusOf = (b: Bounty) => b.userProgress?.status || ''
  const available = all.filter((b) => !b.userShares?.length && ['', 'available', 'rejected'].includes(statusOf(b)))
  const active = all.filter((b) => ['accepted', 'in-progress', 'submitted'].includes(statusOf(b)) || b.userShares?.some((s) => ['accepted', 'in-progress', 'submitted'].includes(s.status)))
  const completed = all.filter((b) => statusOf(b) === 'completed' || b.userShares?.some((s) => s.status === 'completed'))
  const published: Bounty[] = publishedQuery.data?.data || []

  const list = tab === 'available' ? available : tab === 'active' ? active : tab === 'completed' ? completed : published
  const loading = tab === 'published' ? publishedQuery.isLoading : query.isLoading
  const error = tab === 'published' ? publishedQuery.isError : query.isError
  const refetch = tab === 'published' ? publishedQuery.refetch : query.refetch

  return (
    <div className="px-4 pb-8 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="悬赏令" onBack={() => history.back()} />
      <Segmented<Tab> ariaLabel="悬赏状态" value={tab} onChange={setTab} options={TABS} />

      {loading ? <ListSkeleton count={4} /> : error ? (
        <ErrorState message="悬赏列表没能加载出来" onRetry={refetch} />
      ) : list.length === 0 ? (
        <EmptyState icon={Trophy} title="这里还没有悬赏" description={tab === 'published' ? '发布悬赏请到电脑端操作。' : '换个状态看看，或稍后再来。'} />
      ) : (
        <div className="space-y-2.5">
          {list.map((b) => {
            const st = statusOf(b)
            const canSubmit = ['buyout', 'consign'].includes(b.type || '') && ['accepted', 'rejected'].includes(st)
            const canClaim = st === 'completed'
            return (
              <div key={b._id} className="rounded-m-md border border-m-line bg-m-surface p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 text-m-sm font-bold">{b.title}</p>
                  <span className="flex-none rounded-md bg-m-brand/15 px-1.5 py-0.5 text-m-2xs font-semibold text-m-brand">
                    {tab === 'published' ? '已发布' : st === 'accepted' ? '已接取' : st === 'submitted' ? '待确认' : st === 'completed' ? '已完成' : '可接取'}
                  </span>
                </div>
                {b.description ? <p className="mt-1.5 line-clamp-2 text-m-xs text-m-text3">{b.description}</p> : null}
                <p className="mt-2 flex items-center gap-1 text-m-2xs text-m-gold">
                  <Gift className="h-3.5 w-3.5 flex-none" aria-hidden="true" />
                  <span className="truncate">{rewardLine(b)}</span>
                </p>
                {(b.target?.value || 0) > 0 ? (
                  <p className="mt-1 text-m-2xs text-m-text3 tabular-nums">
                    进度 {b.userProgress?.progress || 0}/{b.target.value}
                  </p>
                ) : null}
                {tab !== 'published' ? (
                  <div className="mt-2.5 flex gap-2">
                    {tab === 'available' ? (
                      <MButton size="sm" block disabled={acceptMutation.isPending} onClick={() => acceptMutation.mutate(b)}>接取悬赏</MButton>
                    ) : canClaim ? (
                      <MButton size="sm" block disabled={claimMutation.isPending} onClick={() => claimMutation.mutate(b._id)}>
                        <Check className="h-3.5 w-3.5" />领取奖励
                      </MButton>
                    ) : canSubmit ? (
                      <MButton size="sm" block onClick={() => { setProofTarget(b); setProofNote(''); setProofImages('') }}>提交凭证</MButton>
                    ) : (
                      <span className="text-m-2xs text-m-text3">{st === 'submitted' ? '等待发布者确认' : '完成后可领取奖励'}</span>
                    )}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}

      <Sheet
        open={Boolean(proofTarget)}
        onClose={() => setProofTarget(null)}
        theme={theme}
        title="提交悬赏凭证"
        description={proofTarget?.title}
        footer={
          <MButton block disabled={(!proofNote.trim() && !proofDataUrls.length && !proofImages.trim()) || uploading || proofMutation.isPending} onClick={() => proofMutation.mutate()}>
            {proofMutation.isPending ? '提交中…' : '提交凭证'}
          </MButton>
        }
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="bounty-proof-note" className="mb-1.5 block text-m-xs font-semibold">完成说明</label>
            <textarea id="bounty-proof-note" value={proofNote} onChange={(e) => setProofNote(e.target.value)} rows={3} placeholder="描述完成情况或交易细节" className="w-full rounded-[12px] border border-m-line bg-m-surface2 p-3 text-m-sm outline-none" />
          </div>
          <div>
            <p className="mb-1.5 text-m-xs font-semibold">凭证照片（最多 5 张）</p>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => { void pickProofFiles(e.target.files); e.target.value = '' }}
            />
            <div className="flex flex-wrap gap-2">
              {proofDataUrls.map((url, i) => (
                <div key={i} className="relative h-20 w-20 overflow-hidden rounded-[10px] border border-m-line bg-m-surface2">
                  <img src={url} alt={`凭证 ${i + 1}`} className="h-full w-full object-cover" />
                  <button
                    type="button"
                    aria-label={`删除凭证 ${i + 1}`}
                    onClick={() => setProofDataUrls((prev) => prev.filter((_, j) => j !== i))}
                    className="absolute right-0.5 top-0.5 grid h-6 w-6 place-items-center rounded-full bg-black/60 text-white"
                  ><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
              {proofDataUrls.length < 5 ? (
                <button
                  type="button"
                  aria-label="添加凭证照片"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  className="grid h-20 w-20 place-items-center rounded-[10px] border border-dashed border-m-line2 bg-m-surface2 text-m-text3 disabled:opacity-50"
                >
                  <Camera className="h-5 w-5" />
                </button>
              ) : null}
            </div>
            <p className="mt-1 text-m-2xs text-m-text3">{uploading ? '正在压缩图片…' : '自动压缩后随凭证提交，单张约 300 KB 以内。'}</p>
          </div>
          <div>
            <label htmlFor="bounty-proof-images" className="mb-1.5 block text-m-xs font-semibold">或填图片地址（可选）</label>
            <input id="bounty-proof-images" value={proofImages} onChange={(e) => setProofImages(e.target.value)} placeholder="多个链接用逗号分隔" className="h-[46px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3 text-m-sm outline-none" />
          </div>
        </div>
      </Sheet>
    </div>
  )
}
