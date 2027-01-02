import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { readFileSync } from 'node:fs'

const pkgVersion = JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')).version

/**
 * 生产构建按依赖域拆包：
 * - 框架/路由/查询内核独立成块，业务页面更新不会让框架缓存失效
 * - recharts / tesseract / radix / lucide 等重依赖独立成块，避免撑大首屏入口
 * 仅在 build 阶段启用，dev 保持 Vite 默认预构建行为。
 */
function manualChunks(id: string): string | undefined {
  if (!id.includes('node_modules')) return undefined
  // Windows 下 id 可能是反斜杠路径，统一成正斜杠再匹配
  const p = id.replace(/\\/g, '/')

  if (
    p.includes('/node_modules/react/') ||
    p.includes('/node_modules/react-dom/') ||
    p.includes('/node_modules/scheduler/')
  ) return 'vendor-react'

  if (
    p.includes('/node_modules/react-router/') ||
    p.includes('/node_modules/react-router-dom/') ||
    p.includes('/node_modules/@remix-run/router/')
  ) return 'vendor-router'

  if (p.includes('/node_modules/@tanstack/react-query/')) return 'vendor-query'

  if (
    p.includes('/node_modules/recharts/') ||
    p.includes('/node_modules/victory-vendor/') ||
    /\/node_modules\/d3-[^/]+\//.test(p)
  ) return 'vendor-charts'

  if (
    p.includes('/node_modules/tesseract.js/') ||
    p.includes('/node_modules/@tesseract.js-data/')
  ) return 'vendor-ocr'

  if (p.includes('/node_modules/@radix-ui/')) return 'vendor-radix'

  if (p.includes('/node_modules/lucide-react/')) return 'vendor-icons'

  // 星图工作台重依赖独立成块：降低 /staratlas 主 chunk 体积并让这些稳定依赖跨版本复用缓存
  if (
    p.includes('/node_modules/framer-motion/') ||
    p.includes('/node_modules/motion-dom/') ||
    p.includes('/node_modules/motion-utils/')
  ) return 'vendor-sandglass-motion'

  if (p.includes('/node_modules/@dnd-kit/')) return 'vendor-sandglass-dnd'

  if (
    p.includes('/node_modules/@codemirror/') ||
    p.includes('/node_modules/@lezer/')
  ) return 'vendor-sandglass-editor'

  if (
    p.includes('/node_modules/react-markdown/') ||
    p.includes('/node_modules/remark-') ||
    p.includes('/node_modules/rehype-') ||
    p.includes('/node_modules/mdast-util-') ||
    p.includes('/node_modules/hast-util-') ||
    p.includes('/node_modules/unist-util-') ||
    p.includes('/node_modules/unified/') ||
    p.includes('/node_modules/micromark')
  ) return 'vendor-sandglass-markdown'

  if (
    p.includes('/node_modules/react-day-picker/') ||
    p.includes('/node_modules/date-fns/')
  ) return 'vendor-sandglass-date'

  if (p.includes('/node_modules/@tauri-apps/')) return 'vendor-sandglass-tauri'

  return undefined
}

/** 桌面端构建入口隔离：index.html 的脚本改为 desktop-main.tsx，
 *  从依赖图上彻底剔除星轨/后台路由与签到页面，网页版构建不受影响。 */
function desktopEntryPlugin() {
  return {
    name: 'desktop-entry-isolation',
    enforce: 'pre' as const,
    resolveId(source: string) {
      if (source === '/src/main.tsx' || source === './main.tsx' || source === 'src/main.tsx') {
        return path.resolve(__dirname, 'src/desktop-main.tsx')
      }
      return null
    },
    transformIndexHtml(html: string) {
      return html
        .replace(/<title>[\s\S]*?<\/title>/, '<title>沉星 · StarAtlas</title>')
        .replace(
          /<meta name="description" content="[^"]*" \/>/,
          '<meta name="description" content="沉星 · StarAtlas 本地优先项目工作台" />',
        )
        .replace(/\s*<link rel="icon"[^>]*\/>/, '')
    },
  }
}

export default defineConfig(({ command, mode }) => ({
  plugins: [mode === 'desktop' ? desktopEntryPlugin() : null, react()],
  // 桌面端只打包沉星工作台，不复制星轨的卡图库/OCR 语言包等大体积静态资源
  publicDir: mode === 'desktop' ? false : 'public',
  define: {
    __APP_VERSION__: JSON.stringify(pkgVersion),
    // 桌面端运行在 tauri://localhost，无法使用相对 /api；仅在检测到 Tauri 运行时切换为线上绝对地址
    __DESKTOP_API_BASE__: JSON.stringify(process.env.VITE_DESKTOP_API_BASE || 'http://124.221.208.31'),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3001,
    proxy: {
      '/api': {
        // 固定 IPv4：Windows 下 localhost 会优先解析到 ::1，而后端只监听 0.0.0.0(IPv4)，
        // 走 ::1 会导致代理连接超时，表现为页面接口长时间 pending。
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      // 群聊图片等上传文件：后端 express.static 托管在 public 下，dev 环境需转发，
      // 否则前端相对路径 /uploads/... 会命中 Vite 的 SPA 回退，拿到 index.html 而非图片。
      '/uploads': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2022',
    cssCodeSplit: true,
    sourcemap: false, // 生产不产出 sourcemap，减小产物体积并避免源码泄露
    rollupOptions: {
      output: {
        manualChunks: command === 'build' ? manualChunks : undefined,
      },
    },
  },
}))
