// 图片自动压缩工具：在上传前用 Canvas 把超大图片压到限制内。
// 仅用于静态图（jpeg/png/webp）；GIF 动图需保留动画，不在此压缩。

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

export interface CompressResult {
  file: File
  originalSize: number
  compressedSize: number
  compressed: boolean
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('图片读取失败'))
    }
    img.src = url
  })
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('图片压缩失败'))),
      type,
      quality,
    )
  })
}

/**
 * 把图片压到 maxBytes 以内。
 * 策略：优先降质量（保留分辨率），质量降到下限仍超大时再按比例缩小尺寸，循环直到达标。
 * 输出统一为 image/jpeg（白底，避免透明通道在 jpeg 下变黑）；png/webp 的透明图会被填白，
 * 这对聊天缩略图可接受。若想保留透明可改输出 webp，但兼容性略差。
 */
export async function compressImageToLimit(
  file: File,
  maxBytes: number = MAX_IMAGE_BYTES,
): Promise<CompressResult> {
  if (file.size <= maxBytes) {
    return { file, originalSize: file.size, compressedSize: file.size, compressed: false }
  }

  const img = await loadImage(file)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('浏览器不支持图片压缩')

  let width = img.naturalWidth
  let height = img.naturalHeight
  let quality = 0.85
  let blob: Blob | null = null

  for (let attempt = 0; attempt < 12; attempt += 1) {
    canvas.width = width
    canvas.height = height
    // jpeg 不支持透明，先铺白底，避免透明区域压成黑块
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)

    blob = await canvasToBlob(canvas, 'image/jpeg', quality)
    if (blob.size <= maxBytes) break

    if (quality > 0.5) {
      quality = Math.max(0.5, quality - 0.1)
    } else {
      // 质量已到底，缩小分辨率再来一轮
      width = Math.max(1, Math.floor(width * 0.85))
      height = Math.max(1, Math.floor(height * 0.85))
    }
  }

  if (!blob || blob.size > maxBytes) {
    throw new Error('图片过大，自动压缩后仍超过 5MB，请手动缩小后再发送')
  }

  const baseName = file.name.replace(/\.[^.]+$/, '') || 'image'
  const compressedFile = new File([blob], `${baseName}.jpg`, {
    type: 'image/jpeg',
    lastModified: Date.now(),
  })

  return {
    file: compressedFile,
    originalSize: file.size,
    compressedSize: blob.size,
    compressed: true,
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}
