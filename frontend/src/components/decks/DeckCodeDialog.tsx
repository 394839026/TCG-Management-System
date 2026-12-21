import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ClipboardCopy, Check, Download, Upload, Loader2, AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { deckService } from '@/services/api'

type Mode = 'export' | 'import'
type ParsedInfo = {
  deck: Record<string, any>
  resolvedCards: number
  missingCards: string[]
  totalCards: number
}

const SLOT_LABELS: Record<string, string> = {
  legend: '主战/传奇',
  mainDeck: '主卡组',
  sideDeck: '备牌/进化',
  battlefield: '战场',
  runes: '符文',
  tokens: 'TOKEN'
}
const GAME_LABELS: Record<string, string> = {
  'shadowverse-evolve': '影之诗进化对决',
  rune: '符文战场',
  digimon: '数码宝贝',
  pokemon: '宝可梦'
}

interface DeckCodeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: Mode
  deckId?: string
  deckName?: string
  onImported?: () => void
}

/**
 * 卡组码导出/导入对话框。
 * - export：拉取卡组码并一键复制。
 * - import：粘贴卡组码 → 解析预览 → 确认创建为新的卡组/构筑。
 */
export function DeckCodeDialog({
  open,
  onOpenChange,
  mode,
  deckId,
  deckName,
  onImported
}: DeckCodeDialogProps) {
  const queryClient = useQueryClient()
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)
  const [rawInput, setRawInput] = useState('')
  const [parsed, setParsed] = useState<ParsedInfo | null>(null)
  const [nameOverride, setNameOverride] = useState('')

  useEffect(() => {
    if (!open) return
    setCopied(false)
    setParsed(null)
    setRawInput('')
    setNameOverride('')
    if (mode === 'export') {
      setCode('')
      setLoading(true)
      deckService.getCode(deckId!)
        .then((res) => setCode(res.data?.code || ''))
        .catch((err: any) => toast.error(err?.response?.data?.message || err?.message || '导出失败'))
        .finally(() => setLoading(false))
    }
  }, [open, mode, deckId])

  const createMutation = useMutation({
    mutationFn: (data: Record<string, any>) => deckService.create(data as any),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['decks'] })
      queryClient.invalidateQueries({ queryKey: ['decks', 'borrowed'] })
      toast.success('卡组已从卡组码导入')
      onOpenChange(false)
      onImported?.()
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.message || err?.message || '导入失败，请检查卡组是否符合同名卡数等构筑规则')
    }
  })

  const handleCopy = async () => {
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      toast.success('卡组码已复制')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('复制失败，请手动选择文本复制')
    }
  }

  const handleParse = async () => {
    if (!rawInput.trim()) { toast.error('请先粘贴卡组码'); return }
    setLoading(true)
    setParsed(null)
    try {
      const res = await deckService.parseCode(rawInput.trim())
      setParsed(res.data)
      setNameOverride(res.data.deck?.name || '')
      if (res.data.missingCards?.length) {
        toast.warning(`有 ${res.data.missingCards.length} 张卡未在卡池中找到，将被忽略`)
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || '卡组码解析失败')
    } finally {
      setLoading(false)
    }
  }

  const handleConfirmImport = () => {
    if (!parsed) return
    const deck = { ...parsed.deck }
    if (nameOverride.trim()) deck.name = nameOverride.trim()
    // 导入为蓝图，不扣减库存；是否公开保持默认私有
    createMutation.mutate({ ...deck, builtFromInventory: false, isPublic: false })
  }

  const slotSummary = parsed
    ? Object.entries(parsed.deck)
        .filter(([key, value]) => SLOT_LABELS[key] && Array.isArray(value) && (value as any[]).length)
        .map(([key, value]) => `${SLOT_LABELS[key]} ${(value as any[]).reduce((s: number, c: any) => s + (Number(c.quantity) || 0), 0)} 张`)
    : []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {mode === 'export'
              ? <><Download className="h-5 w-5 text-emerald-500" />导出卡组码</>
              : <><Upload className="h-5 w-5 text-emerald-500" />导入卡组码</>}
          </DialogTitle>
          <DialogDescription>
            {mode === 'export'
              ? `复制下方卡组码发给他人，对方粘贴即可还原「${deckName || '该卡组'}」。`
              : '粘贴他人分享的卡组码，核对后即可生成一份属于自己的卡组。'}
          </DialogDescription>
        </DialogHeader>

        {mode === 'export' ? (
          <div className="space-y-3">
            <Label htmlFor="deck-code-output">卡组码</Label>
            <textarea
              id="deck-code-output"
              value={code}
              readOnly
              onFocus={(e) => e.target.select()}
              placeholder={loading ? '正在生成…' : ''}
              className="w-full h-28 resize-none rounded-md border border-input bg-muted/40 p-3 text-xs font-mono break-all"
            />
            <p className="text-xs text-muted-foreground">包含卡组名称、游戏、定位与各分区卡牌，可直接整段复制。</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="deck-code-input">粘贴卡组码</Label>
              <textarea
                id="deck-code-input"
                value={rawInput}
                onChange={(e) => { setRawInput(e.target.value); setParsed(null) }}
                placeholder="TCG1:..."
                className="w-full h-24 resize-none rounded-md border border-input bg-background p-3 text-xs font-mono break-all"
              />
            </div>
            <Button variant="outline" onClick={handleParse} disabled={loading || !rawInput.trim()} className="w-full">
              {loading ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <ClipboardCopy className="h-4 w-4 mr-1" />}
              {loading ? '解析中…' : '解析卡组码'}
            </Button>

            {parsed && (
              <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                <div className="space-y-1.5">
                  <Label htmlFor="deck-name-override">卡组名称</Label>
                  <Input
                    id="deck-name-override"
                    value={nameOverride}
                    onChange={(e) => setNameOverride(e.target.value)}
                    maxLength={100}
                  />
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <span className="rounded bg-primary/10 px-2 py-0.5">{GAME_LABELS[parsed.deck.game] || parsed.deck.game}</span>
                  <span className="rounded bg-primary/10 px-2 py-0.5">{parsed.deck.type === 'building' ? '构筑' : '卡组'}</span>
                  <span className="rounded bg-primary/10 px-2 py-0.5">共 {parsed.resolvedCards} 种 / {parsed.totalCards} 张</span>
                </div>
                <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-1">
                  {slotSummary.map((s) => <span key={s}>{s}</span>)}
                </div>
                {parsed.missingCards?.length > 0 && (
                  <div className="flex gap-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>未在卡池中找到：{parsed.missingCards.slice(0, 8).join('、')}{parsed.missingCards.length > 8 ? ' 等' : ''}（将忽略）</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>取消</Button>
          {mode === 'export' ? (
            <Button onClick={handleCopy} disabled={!code || loading}>
              {copied ? <Check className="h-4 w-4 mr-1" /> : <ClipboardCopy className="h-4 w-4 mr-1" />}
              {copied ? '已复制' : '复制卡组码'}
            </Button>
          ) : (
            <Button onClick={handleConfirmImport} disabled={!parsed || createMutation.isPending}>
              {createMutation.isPending ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Upload className="h-4 w-4 mr-1" />}
              {createMutation.isPending ? '导入中…' : '确认导入'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
