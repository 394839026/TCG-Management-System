import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { proxiedImageUrl } from '@/lib/image'
import { useQuery, useMutation } from '@tanstack/react-query'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Search, PackageCheck, ArrowLeft, Clock, Phone, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import {
  consignmentService,
  type Consignment,
  type ConsignmentItem,
} from '@/services/api'

type ClaimItem = ConsignmentItem & { remaining: number }
type ClaimDetail = Omit<Consignment, 'items'> & { items: ClaimItem[] }

const STATUS_LABELS: Record<string, string> = {
  pending: '待转交', partial: '部分转交', completed: '已转交', cancelled: '已取消', expired: '已过期',
}

const sourceLabel = (source?: string) =>
  source === 'inventory' ? '卡册' : source === 'deck' ? '卡组' : '手动'

function countdown(expiresAt?: string | null) {
  if (!expiresAt) return { expired: false, text: '-' }
  const diff = new Date(expiresAt).getTime() - Date.now()
  if (diff <= 0) return { expired: true, text: '已过期' }
  const days = Math.floor(diff / 86400000)
  const hours = Math.floor((diff % 86400000) / 3600000)
  return { expired: false, text: `剩余 ${days} 天 ${hours} 小时` }
}

export function PickupPage() {
  const { code: urlCode } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin'

  const [inputCode, setInputCode] = useState((urlCode || '').toUpperCase())
  const [queryCode, setQueryCode] = useState(urlCode || '')
  const [lines, setLines] = useState<Record<string, number>>({})
  const [contact, setContact] = useState('')
  const [recipientName, setRecipientName] = useState('')

  const detailQuery = useQuery({
    queryKey: ['pickupDetail', queryCode],
    queryFn: () => consignmentService.getByCode(queryCode),
    enabled: !!queryCode,
    retry: false,
  })

  const detail = detailQuery.data?.data as ClaimDetail | undefined

  // 查询成功后初始化可领取数量，并带出清单上的联系方式
  useEffect(() => {
    if (!detail) return
    const initial: Record<string, number> = {}
    detail.items.forEach((i) => {
      if (i.remaining > 0) initial[i._id || ''] = i.remaining
    })
    setLines(initial)
    setContact(detail.contact || '')
  }, [detail])

  const pickupMutation = useMutation({
    mutationFn: () => consignmentService.pickup({
      code: queryCode.toUpperCase(),
      items: Object.entries(lines).filter(([, q]) => q > 0).map(([itemId, quantity]) => ({ itemId, quantity })),
      contact: contact.trim() || undefined,
      note: recipientName.trim() ? `领取人：${recipientName.trim()}` : undefined,
    }),
    onSuccess: () => {
      toast.success('领取成功，物品已到账')
      detailQuery.refetch()
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || '领取失败'),
  })

  const doSearch = () => {
    const code = inputCode.trim().toUpperCase()
    if (!code) { toast.error('请输入寄存码'); return }
    setQueryCode(code)
    navigate(`/pickup/${code}`, { replace: true })
  }

  const selected = Object.entries(lines).filter(([, q]) => q > 0)
  const expired = detail ? countdown(detail.expiresAt).expired : false

  return (
    <div className="max-w-3xl mx-auto space-y-6 py-4">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={() => navigate('/consignments')}>
          <ArrowLeft className="w-4 h-4 mr-1" />返回寄存转交
        </Button>
      </div>

      <div>
        <h1 className="text-3xl font-bold">凭码领取</h1>
        <p className="text-muted-foreground mt-1">扫描寄存二维码或输入寄存码，领取寄存物品</p>
      </div>

      <Card>
        <CardContent className="p-4 flex flex-wrap gap-2">
          <Input
            className="flex-1 min-w-[200px] font-mono tracking-widest uppercase"
            placeholder="输入寄存码（如 AB3D5K7M）"
            value={inputCode}
            onChange={(e) => setInputCode(e.target.value.toUpperCase())}
            onKeyDown={(e) => { if (e.key === 'Enter') doSearch() }}
          />
          <Button onClick={doSearch} disabled={detailQuery.isFetching}>
            <Search className="w-4 h-4 mr-2" />查询
          </Button>
        </CardContent>
      </Card>

      {detailQuery.isFetching && (
        <Card><CardContent className="py-12 text-center text-muted-foreground">查询中…</CardContent></Card>
      )}

      {detailQuery.isError && !detailQuery.isFetching && (
        <Card><CardContent className="py-12 text-center text-destructive">
          {(detailQuery.error as any)?.response?.data?.message || '未找到该寄存码对应的清单'}
        </CardContent></Card>
      )}

      {detail && !detailQuery.isFetching && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 flex-wrap">
                清单 {detail.consignmentNumber}
                <Badge variant={detail.status === 'expired' ? 'destructive' : 'default'}>
                  {STATUS_LABELS[detail.status] || detail.status}
                </Badge>
              </CardTitle>
              <CardDescription className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
                <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" />寄存码 {detail.pickupCode}</span>
                <span className={expired ? 'text-destructive' : ''}>{countdown(detail.expiresAt).text}</span>
                {detail.contact && <span className="inline-flex items-center gap-1"><Phone className="w-3.5 h-3.5" />联系方式：{detail.contact}</span>}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {detail.items.map((item) => (
                <div key={item._id} className="flex items-center gap-3 p-2 border rounded-md">
                  {item.images?.[0] && <img src={proxiedImageUrl(item.images[0], 'micro')} alt="" className="w-10 h-10 object-cover rounded" />}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{item.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {sourceLabel(item.source)} · 可领 {item.remaining} / {item.quantity}
                      {item.itemNo ? ` · ${item.itemNo}` : ''}
                    </div>
                  </div>
                  <Input
                    type="number"
                    min={0}
                    max={item.remaining}
                    className="w-20"
                    disabled={item.remaining <= 0}
                    value={lines[item._id || ''] ?? 0}
                    onChange={(e) => setLines(prev => ({ ...prev, [item._id || '']: Number(e.target.value) }))}
                  />
                </div>
              ))}
            </CardContent>
          </Card>

          {isAdmin && (
            <Card>
              <CardContent className="p-4">
                <div className="grid gap-2">
                  <Label htmlFor="recipientName">代领人姓名（可选）</Label>
                  <Input
                    id="recipientName"
                    placeholder="管理员代领时记录实际领取人（系统内领取无需填写）"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">管理员凭码领取时，物品默认过户到当前登录账号；如需记录线下领取人请填写姓名。</p>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="p-4">
              <div className="grid gap-2">
                <Label htmlFor="pickupContact">联系方式（可选）</Label>
                <Input
                  id="pickupContact"
                  placeholder="领取人联系方式，便于寄存人联系"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                />
              </div>
            </CardContent>
          </Card>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => navigate('/consignments')}>取消</Button>
            <Button
              variant="premium"
              disabled={selected.length === 0 || pickupMutation.isPending || expired}
              onClick={() => pickupMutation.mutate()}
            >
              <PackageCheck className="w-4 h-4 mr-2" />
              {pickupMutation.isPending ? '领取中…' : expired ? '已过期不可领取' : `确认领取${selected.length ? `（${selected.length} 种）` : ''}`}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

export default PickupPage
