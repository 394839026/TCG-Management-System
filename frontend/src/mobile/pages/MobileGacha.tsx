import { Smartphone } from 'lucide-react'
import { SubHeader } from '@/components/mobile'

const PUBLIC_URL = (import.meta.env.VITE_PUBLIC_URL as string | undefined)?.replace(/\/$/, '') || ''
const GACHA_URL = `${PUBLIC_URL}/sve-gacha/index.html`

export default function MobileGacha() {
  return (
    <div className="flex h-[100dvh] flex-col px-4 pt-[calc(14px+env(safe-area-inset-top))]">
      <div className="flex-none">
        <SubHeader title="抽卡模拟器" onBack={() => history.back()} />
        <div className="mb-2 flex items-center gap-2 rounded-[13px] border border-m-line bg-m-surface2 px-3 py-2 text-m-2xs text-m-text3">
          <Smartphone className="h-3.5 w-3.5 flex-none text-m-brand" aria-hidden="true" />
          <span>建议横屏体验；模拟抽卡不消耗账号星币。</span>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden rounded-m-md border border-m-line bg-m-surface">
        <iframe
          title="抽卡模拟器"
          src={GACHA_URL}
          className="h-full w-full border-0"
          allow="fullscreen"
        />
      </div>
    </div>
  )
}
