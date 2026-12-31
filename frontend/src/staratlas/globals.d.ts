// 星图工作台移植到 React 18 的类型补充
import 'react'

declare global {
  const __APP_VERSION__: string
  const __DESKTOP_API_BASE__: string
}

declare module 'react' {
  interface HTMLAttributes<T> {
    /** React 19 原生支持 inert；React 18 下补充声明以复用既有源码 */
    inert?: boolean | ''
  }
}

declare module 'framer-motion' {
  interface HTMLMotionProps<T> {
    inert?: boolean | ''
  }
}
