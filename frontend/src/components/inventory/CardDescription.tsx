import type { ReactNode } from 'react'

// 符文战场简体卡文里，战力（Might）图标被导出成了占位符 S。
// 只替换独立的 S，避免误伤 Some / cards 等英文单词。
const MIGHT_TOKEN = /(^|[^A-Za-z])S(?![A-Za-z])/g

function MightIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      role="img"
      aria-label="战力"
      className="mx-[1px] inline-block h-[1.05em] w-[1.05em] align-[-0.18em] text-amber-600"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <title>战力（Might）</title>
      <path d="M14.5 3.5h6v6" />
      <path d="M19.5 4.5 10 14" />
      <path d="m8 12 4 4" />
      <path d="M5 15 3 21l6-2" />
    </svg>
  )
}

export function isRiftbound(gameType?: string | string[]): boolean {
  const types = Array.isArray(gameType)
    ? gameType
    : String(gameType || '')
      .split(',')
      .map(type => type.trim())
  return types.includes('rune')
}

export function hasMightToken(description?: string): boolean {
  if (!description) return false
  MIGHT_TOKEN.lastIndex = 0
  return MIGHT_TOKEN.test(description)
}

/** 渲染卡牌效果：符文战场的战力图标占位符 S 显示为图标。 */
export function renderCardDescription(description?: string, gameType?: string | string[]): ReactNode {
  if (!description) return null
  if (!isRiftbound(gameType)) return description

  const parts: ReactNode[] = []
  let last = 0
  MIGHT_TOKEN.lastIndex = 0
  for (const match of description.matchAll(MIGHT_TOKEN)) {
    const prefix = match[1] || ''
    const index = (match.index ?? 0) + prefix.length
    if (index > last) parts.push(description.slice(last, index))
    parts.push(<MightIcon key={index} />)
    last = index + 1
  }
  if (last < description.length) parts.push(description.slice(last))
  return parts
}
