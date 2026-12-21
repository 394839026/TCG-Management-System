import { useRef, useState } from 'react'
import { ScanLine, Upload, Loader2, Check, ImageIcon, RotateCcw, AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'
import { recognitionService, type RecognizedCandidate } from '@/services/recognition'

interface CardRecognitionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title?: string
  description?: string
  confirmText?: string
  /** 是否允许多选（卡组截图导入用） */
  multiSelect?: boolean
  /** 限制识别的 IP */
  gameType?: string
  /** 确认选中候选后的回调 */
  onConfirm: (candidates: RecognizedCandidate[]) => void
}

const GAME_LABELS: Record<string, string> = {
  'shadowverse-evolve': '影之诗',
  rune: '符文战场'
}

/**
 * 通用卡牌图片识别弹窗，四个场景共用：
 * 上传/预览 → 识别（OCR+图像比对）→ 候选列表 → 选中确认。
 */
export function CardRecognitionDialog({
  open,
  onOpenChange,
  title = '识别卡牌',
  description = '上传卡牌图片或截图，自动识别是哪张卡',
  confirmText = '确认选择',
  multiSelect = false,
  gameType,
  onConfirm
}: CardRecognitionDialogProps) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [selectedGame, setSelectedGame] = useState(gameType || '')
  const [preview, setPreview] = useState('')
  const [candidates, setCandidates] = useState<RecognizedCandidate[]>([])
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [recognizing, setRecognizing] = useState(false)
  const [ocrText, setOcrText] = useState('')

  const reset = () => {
    setPreview('')
    setCandidates([])
    setSelected(new Set())
    setOcrText('')
    if (fileRef.current) fileRef.current.value = ''
  }

  const handleClose = (v: boolean) => {
    if (!v) reset()
    onOpenChange(v)
  }

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    setCandidates([])
    setSelected(new Set())
    setOcrText('')
    if (!file) { setPreview(''); return }
    if (!file.type.startsWith('image/')) { toast.error('请选择图片文件'); return }
    const reader = new FileReader()
    reader.onload = () => setPreview(String(reader.result))
    reader.readAsDataURL(file)
  }

  const runIdentify = async () => {
    const file = fileRef.current?.files?.[0]
    if (!file) { toast.error('请先上传卡牌图片'); return }
    setRecognizing(true)
    setCandidates([])
    setSelected(new Set())
    try {
      const result = await recognitionService.identify(file, { topN: multiSelect ? 20 : 8, gameType: selectedGame || gameType || undefined })
      setCandidates(result.candidates)
      setOcrText(result.meta?.ocrText || '')
      if (!result.candidates.length) {
        toast.warning('未能识别到卡牌，请尝试更清晰的卡图')
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || '识别失败，请重试')
    } finally {
      setRecognizing(false)
    }
  }

  const toggleSelect = (index: number) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (multiSelect) {
        if (next.has(index)) next.delete(index)
        else next.add(index)
      } else {
        next.clear()
        next.add(index)
      }
      return next
    })
  }

  const handleConfirm = () => {
    if (!selected.size) { toast.error('请先选择识别结果'); return }
    const picked = [...selected].map((i) => candidates[i]).filter(Boolean)
    onConfirm(picked)
    handleClose(false)
  }

  // 按卡名去重展示（OCR 常把同一张卡的不同版本都匹配出来）
  const deduped = candidates.filter((c, i) =>
    candidates.findIndex((x) => x.itemName === c.itemName && x.itemNo === c.itemNo) === i
  )
  const topScore = deduped[0]?.score ?? 0
  // 0.85 以下视为低置信：翻拍/异画/反光卡图的结构相似度会掉进噪声区，
  // 此时候选只是「色调相近」的近似结果，不可当作确切识别。
  const lowConfidence = deduped.length > 0 && topScore < 0.85
  const scoreColor = (score: number) =>
    score >= 0.9 ? 'text-emerald-600' : score >= 0.8 ? 'text-amber-600' : 'text-muted-foreground'

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-3xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanLine className="h-5 w-5 text-emerald-500" />{title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* 左侧：上传预览 */}
          <div className="space-y-3">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFile}
            />
            <div
              className="border-2 border-dashed rounded-lg min-h-[220px] flex items-center justify-center bg-muted/30 cursor-pointer overflow-hidden"
              onClick={() => fileRef.current?.click()}
            >
              {preview ? (
                <img src={preview} alt="预览" className="max-h-[280px] w-full object-contain" />
              ) : (
                <div className="text-center text-muted-foreground p-6">
                  <ImageIcon className="h-10 w-10 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">点击上传卡牌图片</p>
                  <p className="text-xs mt-1">支持拍照、截图、卡图</p>
                </div>
              )}
            </div>
            {!gameType && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                识别范围
                <select
                  value={selectedGame}
                  onChange={(e) => { setSelectedGame(e.target.value); setCandidates([]); setSelected(new Set()) }}
                  className="flex-1 h-9 rounded-md border border-input bg-background px-2 text-sm"
                >
                  <option value="">自动识别（全部 IP）</option>
                  <option value="shadowverse-evolve">影之诗</option>
                  <option value="rune">符文战场</option>
                </select>
              </label>
            )}
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => fileRef.current?.click()}
              >
                <Upload className="h-4 w-4 mr-1" />选择图片
              </Button>
              <Button
                className="flex-1"
                disabled={!preview || recognizing}
                onClick={runIdentify}
              >
                {recognizing ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <ScanLine className="h-4 w-4 mr-1" />}
                {recognizing ? '识别中…' : '开始识别'}
              </Button>
            </div>
            {ocrText && (
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">查看识别到的文字</summary>
                <p className="mt-1 whitespace-pre-wrap break-all max-h-24 overflow-y-auto">{ocrText}</p>
              </details>
            )}
          </div>

          {/* 右侧：候选列表 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">识别结果</p>
              {candidates.length > 0 && (
                <span className="text-xs text-muted-foreground">{deduped.length} 张候选</span>
              )}
            </div>
            {deduped.length === 0 ? (
              <div className="border rounded-lg min-h-[220px] flex items-center justify-center text-sm text-muted-foreground">
                {recognizing ? '正在识别，请稍候…' : '识别结果将显示在这里'}
              </div>
            ) : (
              <div className="space-y-2">
                {lowConfidence && (
                  <div className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-medium">置信度较低，结果仅供参考</p>
                      <p className="mt-0.5 leading-relaxed">
                        翻拍、异画或带反光的卡图容易匹配到同色系的其他卡。建议在「识别范围」选定具体 IP
                        （如影之诗 / 符文战场），或改用清晰正面的官方卡图再次识别，并核对卡名后再确认。
                      </p>
                    </div>
                  </div>
                )}
                <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                {deduped.map((c) => {
                  const originalIndex = candidates.indexOf(c)
                  const isSelected = selected.has(originalIndex)
                  return (
                    <button
                      key={`${c.itemNo}-${c.itemName}-${originalIndex}`}
                      type="button"
                      onClick={() => toggleSelect(originalIndex)}
                      className={`w-full flex items-center gap-3 p-2 rounded-lg border text-left transition-colors ${
                        isSelected ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'
                      }`}
                    >
                      <div className="w-11 h-16 shrink-0 rounded bg-muted overflow-hidden">
                        {c.imageUrl ? (
                          <ProxiedCardImage src={c.imageUrl} alt={c.itemName} wrapperClassName="h-full w-full" className="h-full w-full object-cover" />
                        ) : null}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-medium truncate">{c.itemName}</span>
                          {isSelected && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <Badge variant="outline" className="text-[10px] px-1 py-0">
                            {GAME_LABELS[c.gameType?.[0]] || c.gameType?.[0] || '卡牌'}
                          </Badge>
                          {c.originalRarity && (
                            <Badge variant="secondary" className="text-[10px] px-1 py-0">{c.originalRarity}</Badge>
                          )}
                          <span className="text-[11px] text-muted-foreground truncate">{c.itemNo}</span>
                        </div>
                      </div>
                      <span className={`text-xs font-medium shrink-0 ${scoreColor(c.score)}`}>
                        {Math.round(c.score * 100)}%
                      </span>
                    </button>
                  )
                })}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t">
          <Button variant="ghost" onClick={() => handleClose(false)}>
            <RotateCcw className="h-4 w-4 mr-1" />取消
          </Button>
          <Button disabled={!selected.size} onClick={handleConfirm}>
            <Check className="h-4 w-4 mr-1" />{confirmText}{selected.size > 1 ? ` (${selected.size})` : ''}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
