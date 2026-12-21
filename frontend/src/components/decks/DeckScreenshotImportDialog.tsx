import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ScanLine, Upload, Loader2, ImageIcon, Trash2, Check, AlertTriangle, Grid2X2, FileText } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'
import { recognitionService, type RecognizedCandidate } from '@/services/recognition'
import { deckService } from '@/services/api'

type ImportCard = RecognizedCandidate & {
  occurrences: number
  selected: boolean
  quantity: number
  confidence?: number
  lowConfidence?: boolean
}

interface DeckScreenshotImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultGame?: string
}

/**
 * 卡组截图批量导入：上传构筑截图 → OCR 批量识别卡牌 → 人工校对（勾选/数量）→ 生成卡组。
 * 导入的卡组作为构筑蓝图（builtFromInventory=false），不占用库存。
 */
export function DeckScreenshotImportDialog({
  open,
  onOpenChange,
  defaultGame = 'shadowverse-evolve'
}: DeckScreenshotImportDialogProps) {
  const queryClient = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState('')
  const [game, setGame] = useState(defaultGame)
  const [deckName, setDeckName] = useState('')
  const [cards, setCards] = useState<ImportCard[]>([])
  const [recognizing, setRecognizing] = useState(false)
  const [ocrText, setOcrText] = useState('')
  const [detectMode, setDetectMode] = useState<'grid' | 'ocr' | ''>('')
  const [gridInfo, setGridInfo] = useState<{ cols: number; rows: number; cells: number } | null>(null)

  const createMutation = useMutation({
    mutationFn: (data: any) => deckService.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['decks'] })
      queryClient.invalidateQueries({ queryKey: ['decks', 'building'] })
      toast.success('卡组已从截图导入')
      handleClose(false)
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.message || err?.message || '导入失败')
    }
  })

  const reset = () => {
    setPreview('')
    setCards([])
    setDeckName('')
    setOcrText('')
    setDetectMode('')
    setGridInfo(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  const handleClose = (v: boolean) => {
    if (!v) reset()
    onOpenChange(v)
  }

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    setCards([])
    setOcrText('')
    setDetectMode('')
    setGridInfo(null)
    if (!file) { setPreview(''); return }
    if (!file.type.startsWith('image/')) { toast.error('请选择图片文件'); return }
    const reader = new FileReader()
    reader.onload = () => setPreview(String(reader.result))
    reader.readAsDataURL(file)
  }

  const runIdentify = async () => {
    const file = fileRef.current?.files?.[0]
    if (!file) { toast.error('请先上传构筑截图'); return }
    setRecognizing(true)
    setCards([])
    try {
      const result = await recognitionService.identifyBatch(file, { gameType: game })
      const list: ImportCard[] = (result.cards || []).map((c) => ({
        ...c,
        selected: true,
        quantity: c.count || c.occurrences || 1,
        confidence: c.confidence ?? c.score,
        lowConfidence: c.lowConfidence ?? false
      }))
      setCards(list)
      setOcrText(result.ocrText || '')
      setDetectMode(result.meta?.mode || 'ocr')
      setGridInfo(result.meta?.grid || null)
      if (!list.length) toast.warning('未识别到卡牌，请确认截图清晰并选择了正确的 IP')
      else {
        const modeText = result.meta?.mode === 'grid' ? '卡图网格识别' : '文字识别'
        toast.success(`识别到 ${list.length} 种卡牌（${modeText}），请核对数量`)
        if (!deckName) setDeckName(`截图导入卡组 ${new Date().toLocaleDateString('zh-CN')}`)
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || '识别失败')
    } finally {
      setRecognizing(false)
    }
  }

  const updateCard = (index: number, patch: Partial<ImportCard>) => {
    setCards((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)))
  }

  const handleImport = () => {
    const selected = cards.filter((c) => c.selected && c.quantity > 0)
    if (!selected.length) { toast.error('请至少选择一张卡牌'); return }
    if (!deckName.trim()) { toast.error('请填写卡组名称'); return }
    // 按分区映射：主战者→legend，其余→mainDeck
    const legend = selected
      .filter((c) => c.itemType === '主战者')
      .map((c) => ({ card: c.inventoryId, quantity: c.quantity, slot: 'legend' }))
    const mainDeck = selected
      .filter((c) => c.itemType !== '主战者')
      .map((c) => ({ card: c.inventoryId, quantity: c.quantity, slot: 'mainDeck' }))
    createMutation.mutate({
      name: deckName.trim(),
      game,
      type: 'building',
      isPublic: false,
      builtFromInventory: false,
      legend,
      mainDeck,
      sideDeck: [],
      battlefield: [],
      runes: [],
      tokens: [],
      description: `由构筑截图识别导入，共 ${selected.length} 种卡牌，请人工校对数量`
    })
  }

  const selectedCount = cards.filter((c) => c.selected && c.quantity > 0).length

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanLine className="h-5 w-5 text-emerald-500" />卡组截图导入
          </DialogTitle>
          <DialogDescription>上传官方构筑截图（卡图网格或文字清单），自动识别卡牌后人工校对数量，生成卡组</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-3">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFile}
            />
            <div
              className="border-2 border-dashed rounded-lg min-h-[180px] flex items-center justify-center bg-muted/30 cursor-pointer overflow-hidden"
              onClick={() => fileRef.current?.click()}
            >
              {preview ? (
                <img src={preview} alt="截图预览" className="max-h-[240px] w-full object-contain" />
              ) : (
                <div className="text-center text-muted-foreground p-6">
                  <ImageIcon className="h-10 w-10 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">点击上传构筑截图</p>
                  <p className="text-xs mt-1">支持游戏内构筑界面截图</p>
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label>所属 IP</Label>
                <Select value={game} onValueChange={setGame}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="shadowverse-evolve">影之诗进化对决</SelectItem>
                    <SelectItem value="rune">符文战场</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>卡组名称</Label>
                <Input value={deckName} onChange={(e) => setDeckName(e.target.value)} placeholder="导入后的卡组名" />
              </div>
            </div>
            <Button className="w-full" disabled={!preview || recognizing} onClick={runIdentify}>
              {recognizing ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <ScanLine className="h-4 w-4 mr-1" />}
              {recognizing ? '识别中…' : '开始识别'}
            </Button>
            {ocrText && (
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">查看识别到的文字</summary>
                <p className="mt-1 whitespace-pre-wrap break-all max-h-20 overflow-y-auto">{ocrText}</p>
              </details>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">识别到的卡牌（{selectedCount} 种已选）</p>
              {cards.length > 0 && (
                <Button variant="ghost" size="sm" onClick={() => setCards((prev) => prev.map((c) => ({ ...c, selected: !c.selected })))}>
                  {cards.every((c) => c.selected) ? '取消全选' : '全选'}
                </Button>
              )}
            </div>
            {detectMode && cards.length > 0 && (
              <div className={`flex items-center gap-1.5 text-xs px-2 py-1.5 rounded ${detectMode === 'grid' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-blue-500/10 text-blue-600'}`}>
                {detectMode === 'grid' ? <Grid2X2 className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
                {detectMode === 'grid'
                  ? `卡图网格识别 · 检测 ${gridInfo?.cols || 0}列×${gridInfo?.rows || 0}行 / ${gridInfo?.cells || 0} 格`
                  : '文字清单识别'}
                {cards.some((c) => c.lowConfidence) && (
                  <span className="ml-auto flex items-center gap-1 text-amber-600">
                    <AlertTriangle className="h-3.5 w-3.5" />{cards.filter((c) => c.lowConfidence).length} 张需重点核对
                  </span>
                )}
              </div>
            )}
            {cards.length === 0 ? (
              <div className="border rounded-lg min-h-[180px] flex items-center justify-center text-sm text-muted-foreground">
                {recognizing ? '正在识别卡牌…' : '识别结果将显示在这里'}
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-1">
                {cards.map((c, i) => (
                  <div key={`${c.itemNo}-${i}`} className={`flex items-center gap-2 p-1.5 rounded-lg border ${
                    c.lowConfidence
                      ? 'border-amber-500/70 bg-amber-500/5'
                      : c.selected ? 'border-primary/50 bg-primary/5' : 'opacity-60'
                  }`}>
                    <input
                      type="checkbox"
                      checked={c.selected}
                      onChange={(e) => updateCard(i, { selected: e.target.checked })}
                      className="h-4 w-4 shrink-0"
                    />
                    <div className="w-9 h-12 shrink-0 rounded bg-muted overflow-hidden">
                      {c.imageUrl && (
                        <ProxiedCardImage src={c.imageUrl} alt={c.itemName} wrapperClassName="h-full w-full" className="h-full w-full object-cover" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm truncate flex items-center gap-1">
                        {c.lowConfidence && <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
                        <span className="truncate">{c.itemName}</span>
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {c.itemNo}
                        {c.confidence !== undefined && (
                          <span className={c.lowConfidence ? 'text-amber-600' : 'text-emerald-600'}>
                            {' · 匹配度 '}{(c.confidence * 100).toFixed(0)}%
                          </span>
                        )}
                      </div>
                    </div>
                    <Input
                      type="number"
                      min="1"
                      max="99"
                      value={c.quantity}
                      onChange={(e) => updateCard(i, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                      className="w-14 h-8 shrink-0"
                      title="数量"
                    />
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0 shrink-0" onClick={() => setCards((prev) => prev.filter((_, idx) => idx !== i))}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t">
          <Button variant="ghost" onClick={() => handleClose(false)}>取消</Button>
          <Button disabled={!cards.length || selectedCount === 0 || !deckName.trim() || createMutation.isPending} onClick={handleImport}>
            {createMutation.isPending ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Check className="h-4 w-4 mr-1" />}
            导入为卡组
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
