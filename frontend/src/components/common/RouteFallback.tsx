// 路由级加载兜底：统一 Suspense / 鉴权加载态，避免各处重复 inline spinner
interface RouteFallbackProps {
  /** 是否铺满视口高度，路由级 Suspense 使用 */
  fullScreen?: boolean
  size?: 'md' | 'lg'
  label?: string
}

export function RouteFallback({
  fullScreen = true,
  size = 'md',
  label = '页面加载中…',
}: RouteFallbackProps) {
  // 写成字面量，确保 Tailwind JIT 能扫描到
  const spinnerSize = size === 'lg' ? 'h-12 w-12' : 'h-10 w-10'

  return (
    <div
      className={`flex items-center justify-center ${fullScreen ? 'min-h-screen' : 'min-h-[60vh]'}`}
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-col items-center gap-3">
        <div className={`animate-spin rounded-full border-b-2 border-primary ${spinnerSize}`} />
        <span className="text-sm text-gray-500">{label}</span>
      </div>
    </div>
  )
}

export default RouteFallback
