/** 轻量 className 拼接（不引入 clsx 依赖，需要时可替换为项目已有的 cn 工具） */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}
