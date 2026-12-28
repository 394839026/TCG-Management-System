import { useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { shopService } from '@/services/api'
import MobileDesktopGuide from './MobileDesktopGuide'

export default function MobileShopManagement() {
  const { id = '' } = useParams()
  const inventoryQuery = useQuery({ queryKey: ['shopInventoryStats', id], queryFn: () => shopService.getInventoryStats(id), enabled: Boolean(id) })
  const employeesQuery = useQuery({ queryKey: ['shopEmployees', id], queryFn: () => shopService.getEmployees(id), enabled: Boolean(id) })
  const shelvesQuery = useQuery({ queryKey: ['shopShelves', id], queryFn: () => shopService.getShelves(id), enabled: Boolean(id) })

  const stats = [
    { label: '库存条目', value: inventoryQuery.data?.data?.totalItems ?? inventoryQuery.data?.data?.total ?? inventoryQuery.data?.data?.count ?? '—' },
    { label: '员工', value: employeesQuery.data?.data?.length ?? '—' },
    { label: '货架', value: shelvesQuery.data?.data?.length ?? '—' },
  ]

  return (
    <MobileDesktopGuide
      title="店铺管理"
      description="库存批量上架、员工权限、货架陈列与销售审核请在电脑端管理控制台操作。"
      desktopPath={`/shops/${id}/management`}
      note="手机端仅展示数量速览；审核类操作与文件上传请复制链接到电脑打开。"
      stats={stats}
    />
  )
}
