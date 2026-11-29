import React, { createContext, useContext, ReactNode } from 'react'
import { useResponsive, ResponsiveConfig, Breakpoint } from '@/hooks/useResponsive'

const ResponsiveContext = createContext<ResponsiveConfig | null>(null)

export function ResponsiveProvider({ children }: { children: ReactNode }) {
  const responsiveConfig = useResponsive()
  
  return (
    <ResponsiveContext.Provider value={responsiveConfig}>
      {children}
    </ResponsiveContext.Provider>
  )
}

export function useResponsiveContext(): ResponsiveConfig {
  const context = useContext(ResponsiveContext)
  if (!context) {
    throw new Error('useResponsiveContext must be used within ResponsiveProvider')
  }
  return context
}

// 响应式组件包装器
interface ResponsiveWrapperProps {
  children: ReactNode
  showOn?: Breakpoint[]
  hideOn?: Breakpoint[]
  className?: string
}

export function ResponsiveWrapper({ 
  children, 
  showOn = ['mobile', 'tablet', 'desktop'],
  hideOn = [],
  className = '' 
}: ResponsiveWrapperProps) {
  const { breakpoint } = useResponsiveContext()
  
  if (showOn.length > 0 && !showOn.includes(breakpoint)) {
    return null
  }
  
  if (hideOn.includes(breakpoint)) {
    return null
  }
  
  return <div className={className}>{children}</div>
}

// 条件渲染组件
interface ShowOnMobileProps {
  children: ReactNode
  className?: string
}

export function ShowOnMobile({ children, className = '' }: ShowOnMobileProps) {
  const { isMobile } = useResponsiveContext()
  if (!isMobile) return null
  return <div className={className}>{children}</div>
}

interface ShowOnTabletProps {
  children: ReactNode
  className?: string
}

export function ShowOnTablet({ children, className = '' }: ShowOnTabletProps) {
  const { isTablet } = useResponsiveContext()
  if (!isTablet) return null
  return <div className={className}>{children}</div>
}

interface ShowOnDesktopProps {
  children: ReactNode
  className?: string
}

export function ShowOnDesktop({ children, className = '' }: ShowOnDesktopProps) {
  const { isDesktop } = useResponsiveContext()
  if (!isDesktop) return null
  return <div className={className}>{children}</div>
}

interface HideOnMobileProps {
  children: ReactNode
  className?: string
}

export function HideOnMobile({ children, className = '' }: HideOnMobileProps) {
  const { isMobile } = useResponsiveContext()
  if (isMobile) return null
  return <div className={className}>{children}</div>
}

interface HideOnTabletProps {
  children: ReactNode
  className?: string
}

export function HideOnTablet({ children, className = '' }: HideOnTabletProps) {
  const { isTablet } = useResponsiveContext()
  if (isTablet) return null
  return <div className={className}>{children}</div>
}

interface HideOnDesktopProps {
  children: ReactNode
  className?: string
}

export function HideOnDesktop({ children, className = '' }: HideOnDesktopProps) {
  const { isDesktop } = useResponsiveContext()
  if (isDesktop) return null
  return <div className={className}>{children}</div>
}
