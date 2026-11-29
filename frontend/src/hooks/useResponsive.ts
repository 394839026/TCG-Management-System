import { useState, useEffect } from 'react'

export type Breakpoint = 'mobile' | 'tablet' | 'desktop'

export interface ResponsiveConfig {
  breakpoint: Breakpoint
  isMobile: boolean
  isTablet: boolean
  isDesktop: boolean
  width: number
  sidebarCollapsed: boolean
  setSidebarCollapsed: (collapsed: boolean) => void
}

const BREAKPOINTS = {
  mobile: 640,
  tablet: 1024,
}

export function useResponsive(): ResponsiveConfig {
  const [width, setWidth] = useState(
    typeof window !== 'undefined' ? window.innerWidth : 1200
  )
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

  useEffect(() => {
    const handleResize = () => {
      setWidth(window.innerWidth)
      
      // 根据屏幕宽度自动调整侧边栏状态
      if (window.innerWidth < BREAKPOINTS.tablet) {
        setSidebarCollapsed(true)
      }
    }

    // 初始检查
    handleResize()

    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  const breakpoint: Breakpoint = 
    width < BREAKPOINTS.mobile ? 'mobile' :
    width < BREAKPOINTS.tablet ? 'tablet' : 
    'desktop'

  return {
    breakpoint,
    isMobile: breakpoint === 'mobile',
    isTablet: breakpoint === 'tablet',
    isDesktop: breakpoint === 'desktop',
    width,
    sidebarCollapsed,
    setSidebarCollapsed,
  }
}

// 断点常量
export const BREAKPOINT_VALUES = {
  MOBILE: BREAKPOINTS.mobile,
  TABLET: BREAKPOINTS.tablet,
  DESKTOP: 1280,
}
