/**
 * 移动端图片压缩：把拍照/相册图片压成可放进 JSON 请求体的 data URL。
 * 后端 /api/bounties/:id/submit 的 express.json 上限为 2MB，且最多 5 张凭证，
 * 因此单张需控制在 300KB 以内（5 张约 1.5MB，留有余量）。
 */
export async function compressImageToDataUrl(
  file: File,
  maxEdge = 1280,
  maxBytes = 300 * 1024,
): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件')
  if (file.size > 20 * 1024 * 1024) throw new Error('原图不能超过 20 MB')

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('图片读取失败'))
      el.src = objectUrl
    })

    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight))
    const width = Math.max(1, Math.round(img.naturalWidth * scale))
    const height = Math.max(1, Math.round(img.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('浏览器不支持图片压缩')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)

    // 逐级降质，必要时再缩小尺寸，直到满足体积上限
    let edge = maxEdge
    for (let round = 0; round < 4; round++) {
      for (const quality of [0.78, 0.62, 0.48, 0.36]) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality)
        if (dataUrl.length <= maxBytes * 1.34) return dataUrl // base64 膨胀系数约 4/3
      }
      edge = Math.round(edge * 0.75)
      const nextScale = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight))
      canvas.width = Math.max(1, Math.round(img.naturalWidth * nextScale))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * nextScale))
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    }
    return canvas.toDataURL('image/jpeg', 0.3)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
