import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Search, Store } from 'lucide-react'
import { EmptyState, ErrorState, ListSkeleton, MButton, SubHeader } from '@/components/mobile'
import { shopService, type Shop } from '@/services/api'
import { formatShopSchedule } from '@/lib/shopHours'

const TYPE_LABEL: Record<string, string> = { physical: '实体店', online: '线上店', both: '线上线下' }

export default function MobileShops() {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const query = useQuery({ queryKey: ['shops'], queryFn: () => shopService.getAll({ limit: 100 }) })
  const shops: Shop[] = query.data?.data || []
  const visible = shops.filter((s) => !search || (s.name || '').includes(search))

  return (
    <div className="px-4 pb-8 pt-[calc(14px+env(safe-area-inset-top))]">
      <SubHeader title="店铺" onBack={() => history.back()} />
      <div className="mb-3 flex h-[44px] items-center gap-2 rounded-[13px] border border-m-line bg-m-surface2 px-3">
        <Search className="h-4 w-4 flex-none text-m-text3" aria-hidden="true" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索店铺名称" className="min-w-0 flex-1 bg-transparent text-m-sm outline-none" />
      </div>

      {query.isLoading ? <ListSkeleton count={3} withAvatar={false} /> : query.isError && visible.length === 0 ? (
        <ErrorState message="店铺列表没能加载出来" onRetry={query.refetch} />
      ) : visible.length === 0 ? (
        <EmptyState icon={Store} title="暂无店铺" description={search ? '换个关键词试试。' : '开店后可在这里浏览店铺信息。'} />
      ) : (
        <div className="space-y-2.5">
          {visible.map((s) => {
            const id = String(s._id)
            const hours = s.businessHours
            return (
              <div key={id} className="rounded-m-md border border-m-line bg-m-surface p-3.5">
                <div className="flex items-start gap-3">
                  <div className="grid h-12 w-12 flex-none place-items-center overflow-hidden rounded-[14px] border border-m-line bg-m-surface2 text-m-brand">
                    {s.logo ? <img src={s.logo} alt="" className="h-full w-full object-cover" /> : <Store className="h-5 w-5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="min-w-0 truncate text-m-sm font-bold">{s.name}</p>
                      <span className="flex-none rounded-md bg-m-brand/15 px-1.5 py-0.5 text-m-2xs text-m-brand">{TYPE_LABEL[s.type] || s.type}</span>
                    </div>
                    {s.description ? <p className="mt-1 line-clamp-2 text-m-xs text-m-text3">{s.description}</p> : null}
                    <p className="mt-1.5 text-m-2xs text-m-text3 tabular-nums">
                      {s.shelves?.length || 0} 货架 · {s.employees?.length || 0} 员工 · {hours?.openTime || '—'}-{hours?.closeTime || '—'}
                    </p>
                    {formatShopSchedule(hours?.workdays) ? (
                      <p className="mt-1 text-m-2xs text-m-text3">营业日：{formatShopSchedule(hours?.workdays)}</p>
                    ) : null}
                  </div>
                </div>
                <div className="mt-3 flex gap-2">
                  <MButton size="sm" className="flex-1" onClick={() => navigate(`/m/shops/${id}/dashboard`)}>店铺看板</MButton>
                  <MButton size="sm" variant="ghost" className="flex-1" onClick={() => navigate(`/m/shops/${id}/decks`)}>共享卡组</MButton>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
