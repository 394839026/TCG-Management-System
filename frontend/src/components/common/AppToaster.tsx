import { useEffect, useState } from 'react'
import { Toaster } from 'sonner'

/**
 * 全局轻提示：桌面保持右上角；窄屏（< 768）改到底部居中并抬高 96px，避免被 TabBar 盖住。
 * 对应 README 对接点「sonner 位置改到底部 Tab 之上」。
 */
export function AppToaster() {
  const [narrow, setNarrow] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false,
  )

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)')
    const onChange = () => setNarrow(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  return narrow ? (
    <Toaster position="bottom-center" offset={96} richColors />
  ) : (
    <Toaster position="top-right" richColors />
  )
}
