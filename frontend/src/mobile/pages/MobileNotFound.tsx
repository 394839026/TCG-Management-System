import { Link } from 'react-router-dom'

// /m 下的未知路径：给回首页的出口，不再静默重定向
export default function MobileNotFound() {
  return (
    <div className="flex min-h-[70dvh] flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-m-xl font-extrabold">这个页面不存在</h1>
      <p className="max-w-[280px] text-m-sm leading-relaxed text-m-text3">链接可能已经失效，或者地址输错了。</p>
      <Link
        to="/m"
        className="m-press inline-flex h-[46px] items-center justify-center rounded-[15px] bg-m-brand px-5 text-[15px] font-bold text-white shadow-m-primary"
      >
        回首页
      </Link>
    </div>
  )
}
