import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Camera,
  CameraOff,
  Check,
  ImagePlus,
  Loader2,
  PackagePlus,
  RotateCcw,
  ScanLine,
  Trash2,
  Upload,
  X,
  AlertTriangle,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ProxiedCardImage } from '@/components/ProxiedCardImage'
import { recognitionService, type RecognizedCandidate } from '@/services/recognition'
import { inventoryService } from '@/services/inventory'

interface CameraRecognitionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 限制识别范围（默认跟随卡册当前 IP 筛选） */
  gameType?: string
  /** 入库成功后回调，用于刷新卡册缓存 */
  onDone?: () => void
}

interface QueueItem {
  id: string
  photoUrl: string
  candidates: RecognizedCandidate[]
  selectedIndex: number
  quantity: number
  status: 'recognizing' | 'ready' | 'failed'
  error?: string
  /** 已先返回图像候选，正在后台用完整 OCR 精修 */
  refining?: boolean
}

const GAME_LABELS: Record<string, string> = {
  'shadowverse-evolve': '影之诗',
  rune: '符文战场',
}

const scoreColor = (score: number) =>
  score >= 0.9 ? 'text-emerald-600' : score >= 0.8 ? 'text-amber-600' : 'text-muted-foreground'

interface CameraDevice {
  deviceId: string
  label: string
  isExternal: boolean
}

/** 桌面端启发式识别 USB 外接摄像头 / 采集卡，便于默认优先选中 */
function isExternalCamera(label: string): boolean {
  const l = label.toLowerCase()
  if (!l || /integrated|built[- ]?in|内置|facetime/.test(l)) return false
  return /usb|external|外接|capture|采集|hdmi|uvc|v4l2|elogia|c920|brio|logitech|obs|virtual|droidcam|camlink|sony|akaso|snapcamera/i.test(l)
}

function dedupeCandidates(list: RecognizedCandidate[]): RecognizedCandidate[] {
  return list
    .filter(c => !!c.inventoryId)
    .filter((c, i, arr) =>
      arr.findIndex(x => x.itemName === c.itemName && x.itemNo === c.itemNo && x.gameType?.[0] === c.gameType?.[0]) === i
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
}

function makeThumb(file: File): Promise<string> {
  return new Promise(resolve => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => resolve('')
    reader.readAsDataURL(file)
  })
}

/**
 * 摄像头快速识别入库（仅管理员开放，与 /api/recognition/identify 权限一致）：
 * - 快速识别：实时取景 → 拍照自动识别 → 核对候选后一键入库
 * - 批量入库：连续拍照/选图 → 逐张识别入队 → 同卡自动合并数量 → 一键批量入库
 * HTTP 环境下浏览器禁用摄像头时自动降级为上传图片识别。
 */
export function CameraRecognitionDialog({
  open,
  onOpenChange,
  gameType,
  onDone,
}: CameraRecognitionDialogProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const photoSeq = useRef(0)
  const autoRunningRef = useRef(false)
  const autoBusyRef = useRef(false)
  const stableKeyRef = useRef('')
  const stableCountRef = useRef(0)
  const lastQueuedKeyRef = useRef('')
  const emptyCountRef = useRef(0)

  const [mode, setMode] = useState<'quick' | 'batch'>('quick')
  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'active' | 'unavailable'>('idle')
  const [cameraError, setCameraError] = useState('')
  const [autoRecognize, setAutoRecognize] = useState(false)
  const [autoHint, setAutoHint] = useState('')
  const [devices, setDevices] = useState<CameraDevice[]>([])
  const [selectedDeviceId, setSelectedDeviceId] = useState('')
  const [quickItem, setQuickItem] = useState<QueueItem | null>(null)
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [recognizingCount, setRecognizingCount] = useState(0)
  const [submitting, setSubmitting] = useState(false)

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) videoRef.current.srcObject = null
    setCameraState('idle')
  }, [])

  const refreshDevices = useCallback(async (): Promise<CameraDevice[]> => {
    if (!navigator.mediaDevices?.enumerateDevices) return []
    try {
      const list = await navigator.mediaDevices.enumerateDevices()
      const cams = list
        .filter(d => d.kind === 'videoinput')
        .map((d, i) => ({
          deviceId: d.deviceId,
          label: d.label || `摄像头 ${i + 1}`,
          isExternal: isExternalCamera(d.label),
        }))
      setDevices(cams)
      return cams
    } catch {
      return []
    }
  }, [])

  const openStream = (deviceId?: string) =>
    navigator.mediaDevices!.getUserMedia({
      video: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    })

  const startCamera = useCallback(async (deviceId?: string) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState('unavailable')
      setCameraError('当前访问环境不支持摄像头：浏览器仅允许 HTTPS 或 localhost 调用摄像头（含 USB 外接摄像头）。可暂用「上传图片识别」，或等 HTTPS 生效后开启。')
      return
    }
    setCameraState('starting')
    setCameraError('')
    try {
      // 未指定设备时先枚举，桌面端优先挑选 USB 外接摄像头 / 采集卡
      const cams = deviceId ? [] : await refreshDevices()
      const preferredId = deviceId || cams.find(c => c.isExternal)?.deviceId || ''
      let stream: MediaStream
      try {
        stream = await openStream(preferredId || undefined)
      } catch (err: any) {
        // 指定设备不可用（被占用/已拔插）时回退到系统默认摄像头
        if (preferredId && (err?.name === 'OverconstrainedError' || err?.name === 'NotFoundError')) {
          stream = await openStream(undefined)
        } else {
          throw err
        }
      }
      stopCamera()
      streamRef.current = stream
      const activeId = stream.getVideoTracks()[0]?.getSettings?.().deviceId
      if (activeId) setSelectedDeviceId(activeId)
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => {})
      }
      setCameraState('active')
      // 取景元素在 active 后才可见，再兜底绑定一次流并播放
      requestAnimationFrame(() => {
        if (videoRef.current && streamRef.current) {
          if (videoRef.current.srcObject !== streamRef.current) {
            videoRef.current.srcObject = streamRef.current
          }
          videoRef.current.play().catch(() => {})
        }
      })
      // 授权完成后设备名称才可见，刷新下拉列表
      await refreshDevices()
    } catch (err: any) {
      const name = err?.name || ''
      const msg =
        name === 'NotAllowedError' || name === 'PermissionDeniedError'
          ? '摄像头权限被拒绝，请在浏览器地址栏允许摄像头权限，或改用「上传图片识别」'
          : name === 'NotFoundError' || name === 'DevicesNotFoundError'
            ? '未检测到可用摄像头，请确认外接摄像头已连接并被系统识别，或改用「上传图片识别」'
            : name === 'NotReadableError'
              ? '摄像头正被其他程序占用，请关闭占用该设备的软件后重试'
              : `无法启动摄像头（${name || '未知错误'}），可改用「上传图片识别」`
      setCameraState('unavailable')
      setCameraError(msg)
    }
  }, [refreshDevices, stopCamera])

  useEffect(() => {
    if (open) {
      startCamera()
    } else {
      stopCamera()
      setQuickItem(null)
      setQueue([])
      setCameraError('')
      setDevices([])
      setSelectedDeviceId('')
      setAutoRecognize(false)
      setAutoHint('')
      autoRunningRef.current = false
      autoBusyRef.current = false
      stableKeyRef.current = ''
      stableCountRef.current = 0
      lastQueuedKeyRef.current = ''
      emptyCountRef.current = 0
    }
    return () => stopCamera()
  }, [open, startCamera, stopCamera])

  // 外接摄像头热插拔：刷新设备列表并提示切换
  useEffect(() => {
    if (!open || !navigator.mediaDevices?.addEventListener) return
    const onDeviceChange = async () => {
      const cams = await refreshDevices()
      if (!cams.length && streamRef.current) {
        stopCamera()
        toast.warning('摄像头已断开，请重新连接后开启')
      } else if (streamRef.current) {
        toast.info('检测到摄像头设备变化，可在「摄像头设备」中切换')
      }
    }
    navigator.mediaDevices.addEventListener('devicechange', onDeviceChange)
    return () => navigator.mediaDevices.removeEventListener('devicechange', onDeviceChange)
  }, [open, refreshDevices, stopCamera])

  const recognizeFile = useCallback(async (file: File): Promise<{ candidates: RecognizedCandidate[]; provisional: boolean }> => {
    // fast=1：图像达到阈值立即出候选（约 0.3~0.8s）；provisional 表示中等置信、后台再 OCR 精修
    const result = await recognitionService.identify(file, {
      topN: 6,
      gameType: gameType || undefined,
      fast: true,
    })
    return {
      candidates: dedupeCandidates(result?.candidates || []),
      provisional: !!result?.meta?.provisional,
    }
  }, [gameType])

  /** 后台用完整 OCR 精修 provisional 候选；用户已切换/移除该条目时不覆盖 */
  const refineItem = useCallback(async (file: File, id: string) => {
    const clearRefining = (it: QueueItem): QueueItem =>
      it.id === id ? { ...it, refining: false } : it
    try {
      const result = await recognitionService.identify(file, {
        topN: 6,
        gameType: gameType || undefined,
      })
      const refined = dedupeCandidates(result?.candidates || [])
      if (!refined.length) {
        setQuickItem(prev => (prev ? clearRefining(prev) : prev))
        setQueue(prev => prev.map(clearRefining))
        return
      }
      const patch = (it: QueueItem): QueueItem => {
        if (it.id !== id || !it.refining) return it
        // 保留用户已改的数量；仅替换候选并回到最佳候选
        return { ...it, candidates: refined, selectedIndex: 0, refining: false }
      }
      setQuickItem(prev => (prev ? patch(prev) : prev))
      setQueue(prev => prev.map(patch))
    } catch {
      setQuickItem(prev => (prev ? clearRefining(prev) : prev))
      setQueue(prev => prev.map(clearRefining))
    }
  }, [gameType])

  /** 从实时视频流抓一帧并压缩为 JPEG，供拍照与实时自动识别共用 */
  const grabFrame = useCallback(async (maxSide: number, quality: number, prefix: string): Promise<File | null> => {
    const video = videoRef.current
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!blob) return null
    return new File([blob], `${prefix}-${Date.now()}.jpg`, { type: 'image/jpeg' })
  }, [])

  const processFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片文件')
      return
    }
    if (file.size > 8 * 1024 * 1024) {
      toast.error('图片不能超过 8MB')
      return
    }
    const id = `${Date.now()}-${++photoSeq.current}`
    const photoUrl = await makeThumb(file)
    const item: QueueItem = { id, photoUrl, candidates: [], selectedIndex: 0, quantity: 1, status: 'recognizing' }
    if (mode === 'quick') setQuickItem(item)
    else setQueue(prev => [...prev, item])

    setRecognizingCount(n => n + 1)
    try {
      const { candidates, provisional } = await recognizeFile(file)
      const needsRefine = candidates.length > 0 && provisional
      const ready: QueueItem = {
        ...item,
        candidates,
        selectedIndex: 0,
        status: candidates.length ? 'ready' : 'failed',
        error: candidates.length ? undefined : '未识别到可入库的卡牌，请换一张更清晰的卡图',
        refining: needsRefine,
      }
      if (mode === 'quick') {
        setQuickItem(prev => (prev?.id === id ? ready : prev))
      } else {
        setQueue(prev => prev.map(q => (q.id === id ? ready : q)))
      }
      // 中等置信先出候选，后台继续用完整 OCR 精修（不阻塞界面）
      if (needsRefine) refineItem(file, id)
      if (!candidates.length) toast.warning('未识别到可入库的卡牌，请重新拍摄或上传')
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || '识别失败'
      const failed: QueueItem = { ...item, status: 'failed', error: message }
      if (mode === 'quick') setQuickItem(prev => (prev?.id === id ? failed : prev))
      else setQueue(prev => prev.map(q => (q.id === id ? failed : q)))
      toast.error(message)
    } finally {
      setRecognizingCount(n => Math.max(0, n - 1))
    }
  }

  const capture = async () => {
    const file = await grabFrame(1280, 0.86, 'camera')
    if (!file) { toast.error('摄像头尚未就绪或抓拍失败，请稍候再试'); return }
    await processFile(file)
  }

  // 实时自动识别：无需按快门，节流抽帧 + 连续两次一致才确认 + 同卡去重
  useEffect(() => {
    if (!open || !autoRecognize || cameraState !== 'active' || submitting) {
      autoRunningRef.current = false
      if (!submitting) setAutoHint('')
      return
    }
    autoRunningRef.current = true
    stableKeyRef.current = ''
    stableCountRef.current = 0
    emptyCountRef.current = 0
    setAutoHint('实时识别已开启，将镜头对准卡牌即可')

    const sleep = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms))
    const loop = async () => {
      while (autoRunningRef.current) {
        await sleep(lastQueuedKeyRef.current ? 2000 : 800)
        if (!autoRunningRef.current || autoBusyRef.current || !videoRef.current) continue
        autoBusyRef.current = true
        try {
          const file = await grabFrame(800, 0.7, 'auto')
          if (!file) continue
          const { candidates, provisional } = await recognizeFile(file)
          const best = candidates[0]
          const key = best?.inventoryId || ''
          if (!key) {
            emptyCountRef.current++
            stableKeyRef.current = ''
            stableCountRef.current = 0
            if (emptyCountRef.current >= 3) {
              lastQueuedKeyRef.current = ''
              setAutoHint('未识别到卡牌，请调整角度或距离')
            }
            continue
          }
          emptyCountRef.current = 0
          if (stableKeyRef.current === key) stableCountRef.current++
          else {
            stableKeyRef.current = key
            stableCountRef.current = 1
          }
          setAutoHint(`识别中：${best.itemName}（${Math.round(best.score * 100)}%）`)
          // 同一张卡连续 2 次稳定命中且置信度达标，才自动加入结果/队列
          if (stableCountRef.current >= 2 && best.score >= 0.82 && key !== lastQueuedKeyRef.current) {
            lastQueuedKeyRef.current = key
            const photoUrl = await makeThumb(file)
            const item: QueueItem = {
              id: `${Date.now()}-${++photoSeq.current}`,
              photoUrl,
              candidates,
              selectedIndex: 0,
              quantity: 1,
              status: 'ready',
              refining: provisional,
            }
            if (mode === 'quick') setQuickItem(item)
            else setQueue(prev => [...prev, item])
            // provisional 结果后台继续 OCR 精修，不阻塞实时取景
            if (provisional) refineItem(file, item.id)
            toast.success(`自动识别：${best.itemName}`)
            setAutoHint(`已识别「${best.itemName}」，移开后可识别下一张`)
          }
        } catch (err: any) {
          setAutoHint(err?.response?.data?.message || '实时识别请求失败，稍后重试')
        } finally {
          autoBusyRef.current = false
        }
      }
    }
    loop()
    return () => {
      autoRunningRef.current = false
    }
  }, [open, autoRecognize, cameraState, mode, submitting, grabFrame, recognizeFile, refineItem])

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (!files.length) return
    // 串行识别，避免并发请求压满识别服务
    ;(async () => {
      for (const file of files) {
        await processFile(file)
      }
    })()
  }

  const updateItem = (id: string, patch: Partial<QueueItem>) => {
    if (mode === 'quick') {
      setQuickItem(prev => (prev && prev.id === id ? { ...prev, ...patch } : prev))
    } else {
      setQueue(prev => prev.map(q => (q.id === id ? { ...q, ...patch } : q)))
    }
  }

  const inventoryItems = (items: QueueItem[]) =>
    items.filter(it => it.status === 'ready' && it.candidates[it.selectedIndex]?.inventoryId)

  const commitItems = async (items: QueueItem[]) => {
    const valid = inventoryItems(items)
    if (!valid.length) { toast.error('请先选择可入库的识别结果'); return }
    // 相同卡牌合并数量后一次累加，减少请求并避免并发覆盖
    const grouped = new Map<string, { name: string; qty: number }>()
    for (const it of valid) {
      const c = it.candidates[it.selectedIndex]
      const qty = Math.min(999, Math.max(1, Number(it.quantity) || 1))
      const prev = grouped.get(c.inventoryId!)
      if (prev) prev.qty += qty
      else grouped.set(c.inventoryId!, { name: c.itemName, qty })
    }
    setSubmitting(true)
    let successKinds = 0
    let successQty = 0
    const failedNames: string[] = []
    const successIds = new Set<string>()
    for (const [inventoryId, { name, qty }] of grouped) {
      try {
        await inventoryService.incrementUserInventory(inventoryId, qty)
        successKinds++
        successQty += qty
        successIds.add(inventoryId)
      } catch (err: any) {
        failedNames.push(name)
        console.error('批量入库失败:', name, err)
      }
    }
    setSubmitting(false)
    if (successKinds) {
      toast.success(`已入库 ${successKinds} 种，共 ${successQty} 张`)
      onDone?.()
    }
    if (failedNames.length) {
      toast.error(`以下卡牌入库失败：${failedNames.slice(0, 3).join('、')}${failedNames.length > 3 ? ' 等' : ''}`)
    }
    // 只移除入库成功的卡牌条目，失败项保留便于重试
    const isSuccess = (it: QueueItem) => {
      const c = it.candidates[it.selectedIndex]
      return !!c?.inventoryId && successIds.has(c.inventoryId)
    }
    if (mode === 'quick') {
      setQuickItem(prev => (prev && isSuccess(prev) ? null : prev))
    } else {
      setQueue(prev => prev.filter(it => !isSuccess(it)))
    }
  }

  const selectedCandidate = (it: QueueItem) => it.candidates[it.selectedIndex]
  const readyQueue = inventoryItems(queue)
  const queuedQty = readyQueue.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0)

  const renderCandidatePicker = (it: QueueItem, compact = false) => {
    const current = selectedCandidate(it)
    return (
      <div className="space-y-2">
        {current && (
          <div className="flex items-center gap-3 rounded-lg border border-primary/40 bg-primary/5 p-2">
            <div className="w-12 h-16 shrink-0 rounded bg-muted overflow-hidden">
              {current.imageUrl && (
                <ProxiedCardImage src={current.imageUrl} alt={current.itemName} wrapperClassName="h-full w-full" className="h-full w-full object-cover" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm font-semibold truncate">{current.itemName}</span>
                {compact && <Check className="h-3.5 w-3.5 text-primary" />}
              </div>
              <div className="flex items-center gap-1 mt-1 flex-wrap">
                <Badge variant="outline" className="text-[10px] px-1 py-0">
                  {GAME_LABELS[current.gameType?.[0]] || current.gameType?.[0] || '卡牌'}
                </Badge>
                <span className="text-[11px] text-muted-foreground truncate">{current.itemNo}</span>
                <span className={`text-[11px] font-medium ${scoreColor(current.score)}`}>
                  {Math.round(current.score * 100)}%
                </span>
              </div>
            </div>
          </div>
        )}
        {it.refining && (
          <div className="flex items-center gap-1.5 text-[11px] text-sky-600 dark:text-sky-400">
            <Loader2 className="h-3 w-3 animate-spin" />
            已先返回图像候选，正在进一步 OCR 确认…
          </div>
        )}
        {it.candidates.length > 1 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-muted-foreground shrink-0">换候选：</span>
            {it.candidates.map((c, idx) => (
              <button
                key={`${c.inventoryId}-${idx}`}
                type="button"
                onClick={() => updateItem(it.id, { selectedIndex: idx, refining: false })}
                className={`px-2 py-0.5 rounded border text-[11px] transition-colors ${
                  idx === it.selectedIndex
                    ? 'border-primary bg-primary/10 text-primary font-medium'
                    : 'border-border text-muted-foreground hover:bg-muted'
                }`}
              >
                {c.itemName}
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Camera className="h-5 w-5 text-emerald-500" />
            摄像头快速识别入库
          </DialogTitle>
          <DialogDescription>
            支持电脑外接 USB 摄像头与设备切换；对准实体卡拍摄，自动识别并核对后加入电子卡册，可连续拍摄批量入库。
          </DialogDescription>
        </DialogHeader>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple={mode === 'batch'}
          className="hidden"
          onChange={handleUpload}
        />

        <Tabs value={mode} onValueChange={v => setMode(v as 'quick' | 'batch')}>
          <TabsList className="grid grid-cols-2 w-full">
            <TabsTrigger value="quick" className="gap-1.5">
              <ScanLine className="h-4 w-4" />快速识别
            </TabsTrigger>
            <TabsTrigger value="batch" className="gap-1.5">
              <PackagePlus className="h-4 w-4" />批量入库
              {queue.length > 0 && <Badge variant="secondary" className="ml-1 text-[10px] px-1 py-0">{queue.length}</Badge>}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* 左侧：取景框 / 操作区 */}
          <div className="space-y-3">
            <div className="relative rounded-lg bg-black overflow-hidden min-h-[240px] flex items-center justify-center border">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={cameraState === 'active' ? 'w-full max-h-[340px] object-contain' : 'hidden'}
              />
              {cameraState !== 'active' && (
                <div className="text-center text-muted-foreground p-6 space-y-2">
                  {cameraState === 'starting' ? (
                    <>
                      <Loader2 className="h-9 w-9 mx-auto animate-spin text-emerald-500" />
                      <p className="text-sm">正在启动摄像头…</p>
                    </>
                  ) : (
                    <>
                      <CameraOff className="h-9 w-9 mx-auto opacity-50" />
                      <p className="text-sm">摄像头未开启</p>
                      <p className="text-xs">可点击「开启摄像头」或右侧「上传图片识别」</p>
                    </>
                  )}
                </div>
              )}
              {cameraState === 'active' && (
                <div className="pointer-events-none absolute inset-4 border-2 border-dashed border-emerald-400/70 rounded-md" />
              )}
              {cameraState === 'active' && autoRecognize && (
                <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-1 text-[11px] text-emerald-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  实时识别中
                </div>
              )}
            </div>

            {cameraError && (
              <div className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <p className="leading-relaxed">{cameraError}</p>
              </div>
            )}

            {devices.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground shrink-0">摄像头设备</span>
                <select
                  value={selectedDeviceId}
                  onChange={e => {
                    const id = e.target.value
                    setSelectedDeviceId(id)
                    startCamera(id)
                  }}
                  className="flex-1 min-w-0 h-8 rounded-md border border-input bg-background px-2 text-xs"
                >
                  {devices.map(d => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}{d.isExternal ? '（外接）' : ''}
                    </option>
                  ))}
                </select>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-xs"
                  onClick={() => refreshDevices()}
                  title="刷新摄像头列表"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </Button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-medium">
                  <ScanLine className="h-3.5 w-3.5 text-emerald-500" />
                  实时自动识别（免拍照）
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                  {autoHint || '开启后镜头对准卡牌自动识别，无需按快门'}
                </p>
              </div>
              <Switch
                checked={autoRecognize}
                onCheckedChange={v => {
                  if (v && cameraState !== 'active') {
                    toast.info('请先开启摄像头')
                    return
                  }
                  setAutoRecognize(v)
                }}
                disabled={cameraState !== 'active'}
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {cameraState === 'active' ? (
                <Button className="flex-1" onClick={capture} disabled={recognizingCount > 0 || submitting}>
                  {recognizingCount > 0 ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Camera className="h-4 w-4 mr-1" />}
                  {recognizingCount > 0 ? '识别中…' : autoRecognize ? '手动拍一张' : mode === 'batch' ? '拍一张并加入队列' : '拍照识别'}
                </Button>
              ) : (
                <Button className="flex-1" onClick={() => startCamera()} disabled={cameraState === 'starting'}>
                  {cameraState === 'starting' ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Camera className="h-4 w-4 mr-1" />}
                  开启摄像头
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => fileRef.current?.click()}
                disabled={submitting}
              >
                <Upload className="h-4 w-4 mr-1" />
                {mode === 'batch' ? '选图加入队列' : '上传图片识别'}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              识别范围：{gameType ? '当前卡册 IP 筛选' : '全部 IP'} · 单次图片不超过 8MB · 仅管理员可用
            </p>
          </div>

          {/* 右侧：识别结果 / 批量队列 */}
          <div className="space-y-2">
            {mode === 'quick' ? (
              <>
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">识别结果</p>
                  {quickItem && <span className="text-xs text-muted-foreground">可切换候选再入库</span>}
                </div>
                {!quickItem ? (
                  <div className="border rounded-lg min-h-[240px] flex items-center justify-center text-sm text-muted-foreground text-center p-4">
                    拍摄或上传一张卡牌图片，识别结果将显示在这里
                  </div>
                ) : quickItem.status === 'recognizing' ? (
                  <div className="border rounded-lg min-h-[240px] flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-7 w-7 animate-spin text-emerald-500" />
                    正在识别卡牌…
                  </div>
                ) : quickItem.status === 'failed' ? (
                  <div className="border rounded-lg min-h-[240px] flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground text-center p-4">
                    <AlertTriangle className="h-7 w-7 text-amber-500" />
                    <p>{quickItem.error || '识别失败'}</p>
                    <Button variant="outline" size="sm" onClick={() => setQuickItem(null)}>
                      <RotateCcw className="h-3.5 w-3.5 mr-1" />重新拍摄
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center gap-3">
                      {quickItem.photoUrl && (
                        <img src={quickItem.photoUrl} alt="拍摄画面" className="w-20 h-24 object-cover rounded border" />
                      )}
                      <div className="flex-1 min-w-0">{renderCandidatePicker(quickItem)}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm shrink-0">入库数量</span>
                      <Input
                        type="number"
                        min={1}
                        max={999}
                        className="w-24 h-8"
                        value={quickItem.quantity}
                        onChange={e => updateItem(quickItem.id, { quantity: Math.min(999, Math.max(1, Number(e.target.value) || 1)) })}
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button className="flex-1" onClick={() => commitItems([quickItem])} disabled={submitting}>
                        {submitting ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Check className="h-4 w-4 mr-1" />}
                        确认入库
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => {
                          setQueue(prev => [...prev, quickItem])
                          setQuickItem(null)
                          setMode('batch')
                        }}
                      >
                        <ImagePlus className="h-4 w-4 mr-1" />加入队列
                      </Button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">待入库队列</p>
                  <span className="text-xs text-muted-foreground">
                    {queue.length} 张 · 合计 {queuedQty} 张（同卡自动合并）
                  </span>
                </div>
                {queue.length === 0 ? (
                  <div className="border rounded-lg min-h-[240px] flex items-center justify-center text-sm text-muted-foreground text-center p-4">
                    连续拍照或选择多张图片，识别结果会自动加入这里
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1">
                    {queue.map(it => (
                      <div key={it.id} className="rounded-lg border p-2 space-y-2">
                        <div className="flex items-start gap-2">
                          {it.photoUrl && (
                            <img src={it.photoUrl} alt="拍摄画面" className="w-12 h-16 object-cover rounded border shrink-0" />
                          )}
                          <div className="flex-1 min-w-0">
                            {it.status === 'recognizing' ? (
                              <div className="flex items-center gap-2 text-xs text-muted-foreground py-3">
                                <Loader2 className="h-4 w-4 animate-spin" />识别中…
                              </div>
                            ) : it.status === 'failed' ? (
                              <p className="text-xs text-amber-600 py-2">{it.error || '识别失败'}</p>
                            ) : (
                              renderCandidatePicker(it, true)
                            )}
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 shrink-0"
                            onClick={() => setQueue(prev => prev.filter(q => q.id !== it.id))}
                            title="移除"
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                        {it.status === 'ready' && (
                          <div className="flex items-center gap-2 pl-14">
                            <span className="text-xs text-muted-foreground">数量</span>
                            <Input
                              type="number"
                              min={1}
                              max={999}
                              className="w-20 h-7 text-xs"
                              value={it.quantity}
                              onChange={e => updateItem(it.id, { quantity: Math.min(999, Math.max(1, Number(e.target.value) || 1)) })}
                            />
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs text-muted-foreground ml-auto"
                              onClick={() => setQueue(prev => prev.filter(q => q.id !== it.id))}
                            >
                              <Trash2 className="h-3 w-3 mr-1" />移除
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2 pt-1">
                  <Button
                    className="flex-1"
                    disabled={!readyQueue.length || submitting || recognizingCount > 0}
                    onClick={() => commitItems(queue)}
                  >
                    {submitting ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <PackagePlus className="h-4 w-4 mr-1" />}
                    一键批量入库{readyQueue.length > 0 ? ` (${readyQueue.length})` : ''}
                  </Button>
                  {queue.length > 0 && (
                    <Button variant="ghost" size="sm" onClick={() => setQueue([])} disabled={submitting}>
                      清空队列
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
