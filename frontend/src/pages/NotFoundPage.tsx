import { Link, useLocation } from 'react-router-dom'

// 桌面端 404：未知路径不再静默重定向到仪表盘，给出明确出口
export default function NotFoundPage() {
  const { pathname } = useLocation()
  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4">
      <div className="max-w-md text-center">
        <div className="text-5xl font-extrabold text-muted-foreground/40">404</div>
        <h1 className="mt-3 text-2xl font-bold">这个页面不存在</h1>
        <p className="mt-2 text-sm text-muted-foreground break-all">
          链接可能已经失效，或者地址输错了：{pathname}
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <Link to="/dashboard" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
            回首页
          </Link>
          <Link to="/inventory" className="rounded-lg border px-4 py-2 text-sm font-semibold">
            去卡册
          </Link>
        </div>
      </div>
    </div>
  )
}
