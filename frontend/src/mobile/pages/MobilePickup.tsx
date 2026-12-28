import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calendar, Clock, Minus, Package, Plus, Search, User } from 'lucide-react'
import { toast } from 'sonner'
import {
  ConfirmSheet,
  EmptyState,
  ErrorState,
  MButton,
  Skeleton,
  StickyBar,
  SubHeader,
} from '@/components/mobile'
import { consignmentService, type ConsignmentItem } from '@/services/api'
import { useMobileFooter } from '@/mobile/footer'
import { useMobileTheme } from '@/mobile/theme'

type ClaimItem = ConsignmentItem & { remaining: number }

function countdown(expiresAt?: string): { expired: boolean; text: string } {
  if (!expiresAt) return { expired: false, text: '有效期以寄存人设置为准' }
  const ms = new Date(expiresAt).getTime() - Date.now()
  if (Number.isNaN(ms)) return { expired: false, text: '有效期未知' }
  if (ms <= 0) return { expired: true, text: '已过期' }
  const days = Math.floor(ms / 86_400_000)
  const hours = Math.floor((ms % 86_400_000) / 3_600_000)
  return { expired: false, text: `剩余 ${days} 天 ${hours} 小时` }
}

/** 后端原始报错不直接展示：转成用户能看懂的话 + 下一步 */
function friendlyError(message: string): { title: string; desc: string; expired: boolean } {
  if (/过期|expired/i.test(message)) {
    return { title: '这张寄存码已过期', desc: '物品已退回原主卡册，请联系寄存人重新寄存。', expired: true }
  }
  if (/权限|接收人|无权|forbidden/i.test(message)) {
    return { title: '这张清单指定了其他接收人', desc: '请确认寄存码是否正确，或联系寄存人修改接收人。', expired: false }
  }
  if (/不存在|not found|无效/i.test(message)) {
    return { title: '没找到这张寄存清单', desc: '请检查寄存码是否输错，或联系寄存人确认。', expired: false }
  }
  return { title: '暂时查不到这张清单', desc: '网络可能不太稳定，点一下重新加载试试。', expired: false }
}

export default function MobilePickup() {
  const { code: urlCode } = useParams<{ code?: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const theme = useMobileTheme()

  const [inputCode, setInputCode] = useState((urlCode || '').toUpperCase())
  const [lines, setLines] = useState<Record<string, number>>({})
  const [contact, setContact] = useState('')
  const [recipientName, setRecipientName] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)

  const code = urlCode || ''
  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate('/m/me', { replace: true }))

  const detailQuery = useQuery({
    queryKey: ['pickupDetail', code],
    queryFn: () => consignmentService.getByCode(code),
    enabled: Boolean(code),
    retry: false,
  })

  const detail = detailQuery.data?.data
  const items: ClaimItem[] = detail?.items || []
  const timer = countdown(detail?.expiresAt)

  useEffect(() => {
    if (!detail) return
    const initial: Record<string, number> = {}
    items.forEach((i) => { if (i.remaining > 0) initial[i._id || ''] = i.remaining })
    setLines(initial)
    setContact(detail.contact || '')
  }, [detail])

  const pickupMutation = useMutation({
    mutationFn: () => consignmentService.pickup({
      code: code.toUpperCase(),
      items: Object.entries(lines).filter(([, q]) => q > 0).map(([itemId, quantity]) => ({ itemId, quantity })),
      contact: contact.trim() || undefined,
      note: recipientName.trim() ? `领取人：${recipientName.trim()}` : undefined,
    }),
    onSuccess: () => {
      toast.success('领取成功，物品已到账')
      queryClient.invalidateQueries({ queryKey: ['inventory'] })
      queryClient.invalidateQueries({ queryKey: ['consignments'] })
      detailQuery.refetch()
      setConfirmOpen(false)
    },
    onError: (err: unknown) => {
      const e = err as { response?: { data?: { message?: string } }; message?: string }
      toast.error(e?.response?.data?.message || e?.message || '领取失败，请稍后重试')
    },
  })

  const doSearch = () => {
    const value = inputCode.trim().toUpperCase()
    if (!value) { toast.error('请输入寄存码'); return }
    setLines({})
    navigate(`/m/pickup/${value}`, { replace: true })
  }

  const selected = Object.entries(lines).filter(([, q]) => q > 0)
  const selectedCount = selected.reduce((s, [, q]) => s + q, 0)
  const err = detailQuery.error as unknown as { response?: { data?: { message?: string } }; message?: string }
  const errorText = err?.response?.data?.message || err?.message || ''
  const friendly = friendlyError(errorText)
  const noMore = Boolean(detail && (timer.expired || detail.status === 'completed' || detail.status === 'expired'))

  useMobileFooter(() => (code && detail && !noMore && items.length > 0 ? (
    <StickyBar className="!pb-[calc(12px+var(--m-safe-bottom))]">
      <MButton block disabled={selectedCount === 0 || pickupMutation.isPending} onClick={() => setConfirmOpen(true)}>
        {pickupMutation.isPending ? '领取中…' : `确认领取${selectedCount ? `（${selectedCount} 张）` : ''}`}
      </MButton>
    </StickyBar>
  ) : null), [code, detail, noMore, items.length, selectedCount, pickupMutation.isPending])

  return (
    <div className="px-4 pb-6 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="凭码领取" onBack={goBack} />

      {/* 输入寄存码 */}
      <div className="mb-4 rounded-m-md border border-m-line bg-m-surface p-3.5">
        <label htmlFor="pickup-code" className="mb-1.5 block text-m-sm font-semibold">寄存码</label>
        <div className="flex gap-2">
          <input
            id="pickup-code"
            value={inputCode}
            onChange={(e) => setInputCode(e.target.value.toUpperCase())}
            onKeyDown={(e) => { if (e.key === 'Enter') doSearch() }}
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="输入 8 位寄存码"
            className="h-[46px] min-w-0 flex-1 rounded-[12px] border border-m-line bg-m-surface2 px-3.5 font-mono text-m-sm uppercase tracking-widest text-m-text outline-none focus:border-m-brand/70 placeholder:tracking-normal placeholder:font-sans"
          />
          <MButton onClick={doSearch} disabled={detailQuery.isFetching} className="flex-none px-4">
            <Search className="h-4 w-4" />查询
          </MButton>
        </div>
        {code ? (
          <button type="button" onClick={() => { setInputCode(''); navigate('/m/pickup', { replace: true }) }} className="mt-2 min-h-[36px] text-m-xs text-m-brand">
            重新输入
          </button>
        ) : (
          <p className="mt-2 text-m-2xs text-m-text3">由寄存人提供，8 位字母或数字。</p>
        )}
      </div>

      {/* 查询结果 */}
      {!code ? (
        <EmptyState icon={Package} title="输入寄存码开始领取" description="扫描二维码或输入寄存人给的 8 位码，查到清单后选择要领的物品。" />
      ) : detailQuery.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-[110px] w-full rounded-m-md" />
          <Skeleton className="h-[70px] w-full rounded-m-md" />
          <Skeleton className="h-[70px] w-full rounded-m-md" />
        </div>
      ) : detailQuery.isError ? (
        <div className="rounded-m-md border border-m-line bg-m-surface">
          <ErrorState title={friendly.title} message={friendly.desc} onRetry={detailQuery.refetch} />
        </div>
      ) : !detail ? null : (
        <div className="space-y-3.5">
          {/* 清单卡 */}
          <section className="rounded-m-md border border-m-line bg-m-surface p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="min-w-0 truncate text-m-sm font-extrabold">{detail.depositorName || '寄存人'} 的寄存清单</p>
              <span className="flex-none rounded-md bg-m-surface3 px-1.5 py-0.5 text-m-2xs text-m-text2">{detail.status === 'partial' ? '部分领取' : detail.status === 'completed' ? '已领完' : '可领取'}</span>
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-m-xs text-m-text2"><User className="h-3.5 w-3.5 flex-none" aria-hidden="true" />寄存码 <span className="font-mono font-bold tracking-widest">{code}</span></p>
            <p className={`mt-1.5 flex items-center gap-1.5 text-m-xs ${timer.expired ? 'text-m-danger' : 'text-m-text3'}`}>
              {timer.expired ? <Clock className="h-3.5 w-3.5 flex-none" aria-hidden="true" /> : <Calendar className="h-3.5 w-3.5 flex-none" aria-hidden="true" />}
              {timer.text}
            </p>
            {noMore ? (
              <p className="mt-2.5 rounded-[10px] bg-m-surface2 p-2.5 text-m-xs text-m-text2">
                {detail.status === 'completed' ? '物品已全部领取' : timer.expired ? '寄存码已过期，物品已退回原主卡册。需要物品请联系寄存人重新寄存。' : '这张清单目前不可领取。'}
              </p>
            ) : null}
          </section>

          {/* 物品列表 */}
          {items.length === 0 ? (
            <EmptyState title="清单里没有物品" description="请确认寄存码是否正确。" />
          ) : (
            <section className="overflow-hidden rounded-m-md border border-m-line bg-m-surface">
              {items.map((item, idx) => {
                const remaining = Number(item.remaining ?? 0)
                const chosen = lines[item._id || ''] || 0
                return (
                  <div key={item._id || idx} className={`flex items-center gap-3 border-b border-m-line px-3.5 py-3 last:border-b-0 ${remaining <= 0 ? 'opacity-60' : ''}`}>
                    <span className="grid h-10 w-10 flex-none place-items-center rounded-[11px] bg-m-brand/15 text-m-brand"><Package className="h-5 w-5" aria-hidden="true" /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-m-sm font-bold">{item.name}</p>
                      <p className="mt-0.5 text-m-2xs text-m-text3 tabular-nums">可领 {remaining} 张{item.itemNo ? ` · ${item.itemNo}` : ''}</p>
                    </div>
                    {remaining > 0 && !noMore ? (
                      <div className="flex flex-none items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`减少 ${item.name} 数量`}
                          disabled={chosen <= 0}
                          onClick={() => setLines((p) => ({ ...p, [item._id || '']: Math.max(0, chosen - 1) }))}
                          className="grid h-11 w-11 place-items-center rounded-[11px] border border-m-line bg-m-surface2 disabled:opacity-40"
                        ><Minus className="h-4 w-4" /></button>
                        <span className="w-6 text-center text-m-base font-extrabold tabular-nums">{chosen}</span>
                        <button
                          type="button"
                          aria-label={`增加 ${item.name} 数量`}
                          disabled={chosen >= remaining}
                          onClick={() => setLines((p) => ({ ...p, [item._id || '']: Math.min(remaining, chosen + 1) }))}
                          className="grid h-11 w-11 place-items-center rounded-[11px] border border-m-line bg-m-surface2 disabled:opacity-40"
                        ><Plus className="h-4 w-4" /></button>
                      </div>
                    ) : (
                      <span className="flex-none text-m-xs text-m-text3">{remaining <= 0 ? '已领完' : '不可领取'}</span>
                    )}
                  </div>
                )
              })}
            </section>
          )}

          {!noMore && items.length > 0 ? (
            <>
              <section className="space-y-3 rounded-m-md border border-m-line bg-m-surface p-3.5">
                <div>
                  <label htmlFor="pickup-contact" className="mb-1.5 block text-m-sm font-semibold">联系方式 <span className="text-m-2xs font-normal text-m-text3">（可选）</span></label>
                  <input
                    id="pickup-contact"
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder="方便寄存人联系你"
                    className="h-[46px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3.5 text-m-sm outline-none focus:border-m-brand/70"
                  />
                </div>
                <div>
                  <label htmlFor="pickup-recipient" className="mb-1.5 block text-m-sm font-semibold">领取人姓名 <span className="text-m-2xs font-normal text-m-text3">（可选）</span></label>
                  <input
                    id="pickup-recipient"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="写上名字方便寄存人核对"
                    className="h-[46px] w-full rounded-[12px] border border-m-line bg-m-surface2 px-3.5 text-m-sm outline-none focus:border-m-brand/70"
                  />
                </div>
                <div className="flex gap-2">
                  <MButton size="sm" variant="ghost" onClick={() => setLines(Object.fromEntries(items.map((i) => [i._id || '', Number(i.remaining ?? 0)])))}>全选</MButton>
                  <MButton size="sm" variant="ghost" onClick={() => setLines({})}>清空</MButton>
                </div>
              </section>
            </>
          ) : null}
        </div>
      )}

      <ConfirmSheet
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        theme={theme}
        title={`确认领取这 ${selectedCount} 件物品？`}
        description={selected.map(([id, q]) => `${items.find((i) => i._id === id)?.name || '物品'} ×${q}`).join('、')}
        confirmText="确认领取"
        loading={pickupMutation.isPending}
        onConfirm={() => pickupMutation.mutate()}
      />
    </div>
  )
}
