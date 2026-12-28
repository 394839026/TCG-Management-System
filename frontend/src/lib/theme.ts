// 全站主题 store —— 标准风格 / Q版糖果风格 两档切换
// 使用 useSyncExternalStore 让顶栏与设置页共享同一份状态，切换即时同步。

import { useSyncExternalStore } from 'react'

export type ThemeMode = 'classic' | 'guild'

const STORAGE_KEY = 'tcg-theme'
const GUILD_CLASS = 'guild-theme'

// 模块级单例状态：切换时同步写 DOM class 与 localStorage，并通知所有订阅者
let current: ThemeMode = 'classic'
const listeners = new Set<() => void>()

const applyClass = (mode: ThemeMode) => {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.classList.toggle(GUILD_CLASS, mode === 'guild')
  // Lucian 令牌默认跟随 prefers-color-scheme；本项目默认浅色，
  // 显式声明 data-theme 避免系统深色偏好导致配色与语义变量不一致。
  root.setAttribute('data-theme', root.classList.contains('dark') ? 'dark' : 'light')
}

// 入口文件在任何组件挂载前调用，避免刷新时先闪一帧标准风格
export const initTheme = () => {
  let saved: string | null = null
  try {
    saved = localStorage.getItem(STORAGE_KEY)
  } catch {
    // 隐私模式等场景 localStorage 可能不可用，静默降级为标准风格
  }
  current = saved === 'guild' ? 'guild' : 'classic'
  applyClass(current)
}

export const getTheme = (): ThemeMode => current

export const setTheme = (mode: ThemeMode) => {
  if (current === mode) return
  current = mode
  applyClass(mode)
  try {
    localStorage.setItem(STORAGE_KEY, mode)
  } catch {
    // 忽略写入失败
  }
  listeners.forEach((listener) => listener())
}

export const toggleTheme = () => setTheme(current === 'guild' ? 'classic' : 'guild')

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// 供组件读取当前主题；第三参数让 SSR/测试环境也返回稳定快照
export const useTheme = (): ThemeMode =>
  useSyncExternalStore(subscribe, getTheme, getTheme)
