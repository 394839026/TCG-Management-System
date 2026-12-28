import { useLocation } from 'react-router-dom'

// C 级页面在 /m 下的统一占位：只给「在电脑上打开」引导，不搬表格与批量操作
export default function MobileDesktopOnly() {
  const { pathname } = useLocation()
  const desktopPath = pathname.replace(/^\/m/, '') || '/dashboard'
  return (
    <div className="m-app flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-m-bg px-6 text-center text-m-text">
      <h1 className="text-m-xl font-extrabold">这个页面请在电脑上使用</h1>
      <p className="max-w-[300px] text-m-sm leading-relaxed text-m-text3">
        数据分析和批量管理需要在更大的屏幕上操作。你可以在电脑浏览器打开同一地址继续。
      </p>
      <a
        href={desktopPath}
        className="m-press inline-flex h-[46px] items-center justify-center rounded-[15px] bg-m-brand px-5 text-[15px] font-bold text-white shadow-m-primary"
      >
        打开电脑版
      </a>
    </div>
  )
}
