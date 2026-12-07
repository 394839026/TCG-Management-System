import type { SveLeader } from '@/services/inventory'

/**
 * 影之诗主战者 OCR 识别（tesseract.js，中文语言包本地化到 /tessdata）。
 * 识别上传图片中的主战者卡名，与库中 129 张主战者卡做模糊匹配。
 * worker 使用模块级单例，避免每次重新加载 15MB 语言包。
 */

export interface OcrMatch {
  leader: SveLeader
  score: number // 0~1，卡名匹配度
}

type TesseractWorker = Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>

let workerPromise: Promise<TesseractWorker> | null = null

/** 获取（或首次创建）OCR worker，配置全部走本地静态资源 */
async function getWorker(onProgress?: (p: number, status: string) => void): Promise<TesseractWorker> {
  if (!workerPromise) {
    workerPromise = import('tesseract.js').then(({ createWorker }) =>
      createWorker('eng+chi_sim', 1, {
        workerPath: '/tessdata/worker.min.js',
        corePath: '/tessdata/',
        langPath: '/tessdata/',
        gzip: true,
        cacheMethod: 'write',
        logger: (m) => {
          if (m.status && typeof m.progress === 'number') onProgress?.(m.progress, m.status)
        },
      })
    ).catch((err) => {
      workerPromise = null // 失败后允许重试
      throw err
    })
  }
  return workerPromise
}

/** 释放 worker（可选，页面卸载时调用） */
export async function terminateOcrWorker() {
  if (workerPromise) {
    try { (await workerPromise).terminate() } catch { /* ignore */ }
    workerPromise = null
  }
}

/**
 * 图像预处理：放大 + 灰度 + 提升对比度，让卡名文字更清晰。
 * OCR 对低分辨率文字识别率差，放大到宽度至少 1200px。
 */
async function preprocess(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('读取上传图片失败'))
    reader.readAsDataURL(file)
  })
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = () => reject(new Error('图片解码失败'))
    i.src = dataUrl
  })

  const targetW = Math.max(1200, img.width)
  const scale = targetW / img.width
  const canvas = document.createElement('canvas')
  canvas.width = targetW
  canvas.height = Math.round(img.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) return dataUrl
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

  // 灰度 + 自动对比度拉伸（基于直方图 2%~98% 分位）
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const d = imageData.data
  const gray = new Uint8ClampedArray(canvas.width * canvas.height)
  const hist = new Uint32Array(256)
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2])
    gray[p] = g
    hist[g]++
  }
  const total = gray.length
  let acc = 0, lo = 0, hi = 255
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= total * 0.02) { lo = i; break } }
  acc = 0
  for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc >= total * 0.02) { hi = i; break } }
  const range = Math.max(1, hi - lo)
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const v = Math.max(0, Math.min(255, Math.round((gray[p] - lo) / range * 255)))
    d[i] = d[i + 1] = d[i + 2] = v
  }
  ctx.putImageData(imageData, 0, 0)
  return canvas.toDataURL('image/png')
}

/**
 * 裁剪图片底部 30% 区域并放大，用于识别印刷体卡号。
 */
async function cropBottomRegion(file: File): Promise<string | null> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('读取失败'))
    reader.readAsDataURL(file)
  })
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = () => reject(new Error('解码失败'))
    i.src = dataUrl
  })
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  const cropTop = Math.floor(h * 0.7)
  const cropH = h - cropTop
  const canvas = document.createElement('canvas')
  const scale = Math.max(2, 1600 / w)
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(cropH * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, cropTop, w, cropH, 0, 0, canvas.width, canvas.height)
  // 灰度 + 二值化增强小字
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const d = imageData.data
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    const v = g > 175 ? 255 : 0
    d[i] = d[i + 1] = d[i + 2] = v
  }
  ctx.putImageData(imageData, 0, 0)
  return canvas.toDataURL('image/png')
}

/**
 * 清洗 OCR 文本：去除换行/空格/常见噪声符号，统一括号与全角字符。
 */
function normalize(text: string): string {
  return text
    .replace(/[\s\r\n\t]/g, '')
    .replace(/[\[\]【】()（）]/g, '')
    .replace(/[！!]/g, '!')
    .replace(/[？?]/g, '?')
    .replace(/[：:]/g, ':')
    .replace(/[·・]/g, '·')
    .toLowerCase()
}

/**
 * 从 OCR 文本中提取卡号并精确匹配。
 * 卡号（如 CP01-LD01 / BP04-LDs01）是印刷体小字，OCR 识别率最高，是最可靠的匹配键。
 * 返回匹配到的候选或 null。
 */
function matchByCardNo(text: string, leaders: SveLeader[]): OcrMatch | null {
  // 卡号正则：字母数字盒号-编号，容错空格/全角/O/0 混淆
  const candidates = text.match(/[A-Za-z]{2,4}\s*\d{0,2}\s*[-—–]\s*[A-Za-z]{1,3}\s*\d{1,3}/gi) || []
  const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')
  for (const raw of candidates) {
    const q = clean(raw)
    if (q.length < 4) continue
    for (const leader of leaders) {
      const no = clean(leader.itemNo)
      // 精确或高度相似（卡号被 OCR 误读 1~2 字符时）
      if (no === q) return { leader, score: 1 }
      const maxLen = Math.max(no.length, q.length, 1)
      if (editDistanceFast(no, q) <= 1 && maxLen >= 5) return { leader, score: 0.92 }
    }
  }
  return null
}

/** 轻量编辑距离（仅用于卡号短串） */
function editDistanceFast(a: string, b: string): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > 2) return 99
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[b.length]
}

/** 编辑距离（Levenshtein），用于卡名模糊匹配 */
function editDistance(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let prev = new Array(b.length + 1)
  for (let j = 0; j <= b.length; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array(b.length + 1)
    cur[0] = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
    }
    prev = cur
  }
  return prev[b.length]
}

/**
 * 把 OCR 出的文本与卡库匹配，返回按匹配度排序的候选。
 * 使用多级策略：完全包含 > 双向包含 > 编辑距离相似度。
 */
export function matchByOcrText(text: string, leaders: SveLeader[], topN = 6): OcrMatch[] {
  const q = normalize(text)
  if (!q) return []
  const scored: OcrMatch[] = []
  for (const leader of leaders) {
    const name = normalize(leader.itemName)
    const no = normalize(leader.itemNo)
    let score = 0
    if (q === name || q === no) score = 1
    else if (name && q.includes(name)) score = 0.95 // OCR 文本里完整包含卡名
    else if (q && name.includes(q)) score = 0.9      // 卡名包含 OCR 文本（OCR 缺字）
    else {
      // 取较长文本，算编辑距离相似度
      const maxLen = Math.max(q.length, name.length, 1)
      score = Math.max(0, 1 - editDistance(q, name) / maxLen) * 0.85
      // 编号匹配（如 bp01ld01）
      const noScore = no && (q.includes(no) || no.includes(q)) ? 0.9 : 0
      score = Math.max(score, noScore)
    }
    if (score > 0.25) scored.push({ leader, score })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, topN)
}

/** 对上传图片执行 OCR，返回匹配到的主战者候选 */
export async function recognizeByOcr(
  file: File,
  leaders: SveLeader[],
  topN = 6,
  onProgress?: (p: number, status: string) => void,
): Promise<{ rawText: string; matches: OcrMatch[] }> {
  const processed = await preprocess(file)
  const worker = await getWorker(onProgress)
  const { data } = await worker.recognize(processed)
  let rawText = String(data?.text || '')

  // 二次识别：裁剪底部区域（卡号/印刷信息通常在此），放大后单独 OCR。
  // 卡图上的卡名是艺术字难识别，但底部卡号是印刷体，识别率高得多。
  try {
    const bottom = await cropBottomRegion(file)
    if (bottom) {
      const { data: d2 } = await worker.recognize(bottom)
      const bottomText = String(d2?.text || '')
      if (bottomText) rawText = `${rawText}\n${bottomText}`
    }
  } catch { /* 底部识别失败不影响主流程 */ }

  const matches = matchByOcrText(rawText, leaders, topN)

  // 卡号精确匹配优先级最高，命中则置顶
  const noMatch = matchByCardNo(rawText, leaders)
  if (noMatch) {
    const idx = matches.findIndex(m => m.leader.itemNo === noMatch.leader.itemNo)
    if (idx >= 0) matches[idx] = noMatch
    else matches.unshift(noMatch)
    matches.sort((a, b) => b.score - a.score)
    return { rawText, matches: matches.slice(0, topN) }
  }
  return { rawText, matches }
}
