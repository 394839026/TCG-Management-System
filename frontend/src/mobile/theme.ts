// 移动端「界面主题」：深空（dark，默认）/ 晨光（light），独立于桌面「标准 / Q版糖果」风格
// 持久化键 m-theme；通过 useSyncExternalStore 让壳层与设置页同步。

import { useSyncExternalStore } from 'react'

export type MobileTheme = 'dark' | 'light'

const STORAGE_KEY = 'm-theme'
const listeners = new Set<() => void>()

function readStored(): MobileTheme {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

let current: MobileTheme = typeof window !== 'undefined' ? readStored() : 'dark'

export function getMobileTheme(): MobileTheme {
  return current
}

export function setMobileTheme(theme: MobileTheme) {
  current = theme
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // 隐私模式下写入失败：仅本次会话生效
  }
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useMobileTheme(): MobileTheme {
  return useSyncExternalStore(subscribe, getMobileTheme, () => 'dark')
}
