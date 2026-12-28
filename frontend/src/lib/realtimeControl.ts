/**
 * SSE 长连接的全局断开入口（独立模块，避免 useRealtimeSync ↔ AuthContext 循环依赖）。
 * 登出时同步调用，立即中止携带旧 token 的 /api/events 连接，不等 React 下一次渲染。
 */
let disconnectHandler: (() => void) | null = null

export function registerRealtimeDisconnect(fn: (() => void) | null): void {
  disconnectHandler = fn
}

export function disconnectRealtimeSync(): void {
  try {
    disconnectHandler?.()
  } catch {
    /* 已断开的连接忽略 */
  }
}
