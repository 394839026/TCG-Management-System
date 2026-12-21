import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import { Copy, Check, Printer, Ticket } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'

/**
 * 寄存码二维码：二维码内容为「领取链接 + 寄存码」，扫码即打开领取页并自动填码；
 * 同时以纯文本展示寄存码，便于手输。二维码仅前端生成，不落库。
 * 支持两种快捷打印：完整领取凭证（二维码 + 取件码）、单独的取件码。
 */
const printStyles = `
.pickup-print-root { display: none; }
@media print {
  @page { size: A4 portrait; margin: 16mm; }
  html, body { background: #fff !important; }
  body * { visibility: hidden !important; }
  .pickup-print-root, .pickup-print-root * { visibility: visible !important; }
  .pickup-print-root {
    display: block !important;
    position: absolute !important;
    left: 0 !important;
    top: 0 !important;
    width: 100% !important;
    z-index: 2147483647 !important;
  }
  .pickup-print-sheet {
    display: flex !important;
    flex-direction: column !important;
    align-items: center !important;
    gap: 14px !important;
    padding: 24px !important;
    color: #111 !important;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif !important;
  }
  .pickup-print-sheet h2 { font-size: 22px !important; margin: 0 !important; }
  .pickup-print-sheet img { width: 300px !important; height: 300px !important; }
  .pickup-print-code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace !important;
    font-size: 38px !important;
    font-weight: 700 !important;
    letter-spacing: 0.18em !important;
  }
  .pickup-print-code-large {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace !important;
    font-size: 72px !important;
    font-weight: 700 !important;
    letter-spacing: 0.2em !important;
    border: 2px dashed #333 !important;
    padding: 24px 32px !important;
    margin: 12px 0 !important;
  }
  .pickup-print-tip { font-size: 14px !important; color: #333 !important; margin: 0 !important; }
  .pickup-print-url {
    font-size: 11px !important;
    color: #666 !important;
    word-break: break-all !important;
    max-width: 420px !important;
    text-align: center !important;
    margin: 0 !important;
  }
}
`

type PrintMode = 'none' | 'voucher' | 'code'

export function PickupQrCode({ code, compact = false }: { code: string; compact?: boolean }) {
  const [dataUrl, setDataUrl] = useState('')
  const [printDataUrl, setPrintDataUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const [printMode, setPrintMode] = useState<PrintMode>('none')

  useEffect(() => {
    if (!code) return
    const pickupUrl = `${window.location.origin}/pickup/${encodeURIComponent(code)}`
    QRCode.toDataURL(pickupUrl, {
      width: compact ? 160 : 240,
      margin: 2,
      color: { dark: '#1f2937', light: '#ffffff' },
    }).then(setDataUrl).catch(() => toast.error('二维码生成失败'))
  }, [code, compact])

  // 打印结束后清理打印区域
  useEffect(() => {
    if (printMode === 'none') return
    const done = () => setPrintMode('none')
    window.addEventListener('afterprint', done)
    return () => window.removeEventListener('afterprint', done)
  }, [printMode])

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error('复制失败，请手动复制')
    }
  }

  // 打印完整领取凭证（二维码 + 取件码）
  const printVoucher = async () => {
    if (!code) return
    try {
      const url = `${window.location.origin}/pickup/${encodeURIComponent(code)}`
      // 打印用高分辨率二维码，放大后仍然清晰
      const hiRes = await QRCode.toDataURL(url, {
        width: 600,
        margin: 2,
        color: { dark: '#000000', light: '#ffffff' },
      })
      setPrintDataUrl(hiRes)
      setPrintMode('voucher')
      window.setTimeout(() => window.print(), 120)
    } catch {
      toast.error('二维码生成失败，无法打印')
    }
  }

  // 单独打印取件码（超大号，便于报码/手输）
  const printCode = () => {
    if (!code) return
    setPrintMode('code')
    window.setTimeout(() => window.print(), 120)
  }

  const pickupUrl = `${window.location.origin}/pickup/${encodeURIComponent(code)}`

  return (
    <div className="flex flex-col items-center gap-3">
      {dataUrl ? (
        <img src={dataUrl} alt="寄存二维码" className={`${compact ? 'w-40 h-40' : 'w-60 h-60'} rounded-lg border bg-white`} />
      ) : (
        <div className={`${compact ? 'w-40 h-40' : 'w-60 h-60'} rounded-lg border bg-muted animate-pulse`} />
      )}
      <div className="flex items-center gap-2">
        <span className="text-xl font-mono font-bold tracking-[0.2em] select-all">{code}</span>
        <Button variant="ghost" size="sm" onClick={copyCode} title="复制寄存码">
          {copied ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
        </Button>
        <Button variant="ghost" size="sm" onClick={printCode} title="打印取件码">
          <Ticket className="w-4 h-4" />
        </Button>
        <Button variant="ghost" size="sm" onClick={printVoucher} title="打印领取凭证（二维码 + 取件码）">
          <Printer className="w-4 h-4" />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground text-center">收件方扫码或输入寄存码即可领取</p>
      {printMode !== 'none' && createPortal(
        <div className="pickup-print-root">
          <style>{printStyles}</style>
          <div className="pickup-print-sheet">
            {printMode === 'voucher' ? (
              <>
                <h2>寄存领取凭证</h2>
                {printDataUrl && <img src={printDataUrl} alt="寄存二维码" />}
                <div className="pickup-print-code">{code}</div>
                <p className="pickup-print-tip">收件方扫码或输入上方寄存码即可领取</p>
                <p className="pickup-print-url">{pickupUrl}</p>
              </>
            ) : (
              <>
                <h2>寄存取件码</h2>
                <div className="pickup-print-code-large">{code}</div>
                <p className="pickup-print-tip">请凭此取件码领取寄存物品</p>
              </>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
