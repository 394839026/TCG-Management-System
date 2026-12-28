import { useState, type ReactNode } from 'react'

interface AvatarDisplayProps {
  src?: string
  alt: string
  children?: ReactNode
  shape?: 'circle' | 'rounded'
  className?: string
  imgClassName?: string
}

/** 头像展示：有图显示图片，未设置或加载失败时回退到自定义占位内容 */
export function AvatarDisplay({
  src,
  alt,
  children,
  shape = 'rounded',
  className = 'h-10 w-10',
  imgClassName = 'h-full w-full object-cover',
}: AvatarDisplayProps) {
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null)
  const radius = shape === 'circle' ? 'rounded-full' : 'rounded-lg'
  const showImage = !!src && brokenSrc !== src

  return (
    <div className={`${radius} overflow-hidden flex items-center justify-center flex-shrink-0 ${className}`}>
      {showImage ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          className={imgClassName}
          onError={() => setBrokenSrc(src || null)}
        />
      ) : (
        children
      )}
    </div>
  )
}
