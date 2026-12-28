import { useRef, useState } from 'react'
import { Camera, Loader2, Shield, Store, Trash2, User as UserIcon } from 'lucide-react'
import { toast } from 'sonner'
import { avatarService, type AvatarScope } from '@/services/api'

interface AvatarUploaderProps {
  value?: string
  onChange: (url: string) => void
  scope: AvatarScope
  label?: string
  hint?: string
  shape?: 'circle' | 'rounded'
  disabled?: boolean
  /** 业务侧在 onChange 中自动保存时设为 true，避免重复提示“点击保存后生效” */
  autoSave?: boolean
}

const DEFAULT_LABEL: Record<AvatarScope, string> = {
  user: '个人头像',
  shop: '店铺头像',
  team: '战队头像',
}

const PLACEHOLDER_ICON = {
  user: UserIcon,
  shop: Store,
  team: Shield,
}

const ACCEPT_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
const MAX_SIZE = 5 * 1024 * 1024

/**
 * 通用头像上传组件：支持预览、上传（自动压缩为 WebP）与移除。
 * 仅负责产出 URL，实际保存由各业务表单提交完成。
 */
export function AvatarUploader({
  value,
  onChange,
  scope,
  label,
  hint = '支持 JPG / PNG / GIF / WebP，不超过 5MB，自动裁切为 256×256',
  shape = 'circle',
  disabled = false,
  autoSave = false,
}: AvatarUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null)
  const Icon = PLACEHOLDER_ICON[scope]

  const handleSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || uploading) return

    if (!ACCEPT_TYPES.includes(file.type)) {
      toast.error('只支持 JPG、PNG、GIF、WebP 格式的图片')
      return
    }
    if (file.size > MAX_SIZE) {
      toast.error('头像图片不能超过 5MB')
      return
    }

    setUploading(true)
    try {
      const res = await avatarService.upload(file, scope)
      if (res.success && res.data?.url) {
        setBrokenSrc(null)
        onChange(res.data.url)
        toast.success(
          autoSave || scope === 'user'
            ? `${label || DEFAULT_LABEL[scope]}上传成功`
            : `${label || DEFAULT_LABEL[scope]}上传成功，点击「保存」后生效`
        )
      } else {
        toast.error(res.message || '头像上传失败')
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || '头像上传失败，请重试')
    } finally {
      setUploading(false)
    }
  }

  const showImage = !!value && brokenSrc !== value

  return (
    <div className="flex items-center gap-4">
      <div
        className={`relative flex-shrink-0 overflow-hidden border border-border bg-muted/50 flex items-center justify-center ${
          shape === 'circle' ? 'rounded-full' : 'rounded-xl'
        } h-20 w-20`}
      >
        {showImage ? (
          <img
            src={value}
            alt={label || DEFAULT_LABEL[scope]}
            className="h-full w-full object-cover"
            onError={() => setBrokenSrc(value)}
          />
        ) : (
          <Icon className="h-8 w-8 text-muted-foreground" />
        )}
        {uploading && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/70">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1.5 min-w-0">
        <div className="text-sm font-medium">{label || DEFAULT_LABEL[scope]}</div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT_TYPES.join(',')}
            onChange={handleSelect}
            className="hidden"
            disabled={disabled || uploading}
          />
          <button
            type="button"
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent hover:text-accent-foreground disabled:opacity-50 disabled:pointer-events-none"
          >
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
            {uploading ? '上传中...' : value ? '更换头像' : '上传头像'}
          </button>
          {value && (
            <button
              type="button"
              disabled={disabled || uploading}
              onClick={() => { setBrokenSrc(null); onChange('') }}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:text-destructive disabled:opacity-50 disabled:pointer-events-none"
            >
              <Trash2 className="h-3.5 w-3.5" />
              移除
            </button>
          )}
        </div>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  )
}
