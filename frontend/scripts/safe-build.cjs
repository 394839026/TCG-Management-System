/**
 * 无感生产构建：构建到独立暂存目录，先补齐新 assets，再原子替换 index.html。
 * 解决原 prebuild 清空 dist + 复制 708MB 卡图期间入口缺失导致 Nginx 500/白屏的问题。
 *
 * 内置「移动端路由守卫」：构建前校验 /m 源码与 VITE_MOBILE_UI 开关，
 * 构建后校验暂存产物中的 Mobile* chunk，任一缺失即中止发布，防止误覆盖线上移动端路由。
 */
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const FE = path.resolve(__dirname, '..')
const DIST = path.join(FE, 'dist')
const STAGE = path.join(FE, `.dist-stage-${Date.now()}`)
const PUBLIC = path.join(FE, 'public')
const PUBLIC_BAK = path.join(FE, `.public-building-${Date.now()}`)
const MOBILE_MIN_PAGES = 45
// 发布后旧 chunk 的保留时长：兼容尚未刷新的旧页面会话懒加载，避免 404 导致「页面加载失败」
const KEEP_OLD_CHUNK_MS = 24 * 60 * 60 * 1000

function run(cmd, args) {
  execFileSync(cmd, args, {
    cwd: FE,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
}

function isOn(v) {
  return ['true', '1', 'on', 'yes'].includes(String(v ?? '').trim().toLowerCase())
}

/** 构建前守卫：源码、挂载点、开关三者必须齐全 */
function assertMobileRoutes() {
  const required = [
    'src/mobile/MobileEntry.tsx',
    'src/mobile/mobileRoutes.tsx',
    'src/mobile/pages',
    'src/components/mobile',
    'src/App.tsx',
  ]
  for (const rel of required) {
    if (!fs.existsSync(path.join(FE, rel))) {
      throw new Error(`[safe-build] ❌ 移动端路由不完整，缺少 ${rel}；已中止构建，线上版本未受影响`)
    }
  }

  const pages = fs.readdirSync(path.join(FE, 'src/mobile/pages')).filter(f => f.endsWith('.tsx'))
  if (pages.length < MOBILE_MIN_PAGES) {
    throw new Error(
      `[safe-build] ❌ 移动端页面仅 ${pages.length} 个（应 >= ${MOBILE_MIN_PAGES}），疑似源码串版；已中止构建`,
    )
  }

  const appSrc = fs.readFileSync(path.join(FE, 'src/App.tsx'), 'utf8')
  if (!appSrc.includes('MOBILE_UI_ENABLED') || !appSrc.includes('mobileRouteElements')) {
    throw new Error('[safe-build] ❌ App.tsx 未挂载 mobileRouteElements；已中止构建，防止丢失 /m 路由')
  }

  let enabled = isOn(process.env.VITE_MOBILE_UI)
  for (const rel of ['.env.production.local', '.env.production', '.env.local', '.env']) {
    const p = path.join(FE, rel)
    if (!fs.existsSync(p)) continue
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*VITE_MOBILE_UI\s*=\s*(.+?)\s*$/)
      if (m && isOn(m[1])) enabled = true
    }
  }
  if (!enabled) {
    throw new Error('[safe-build] ❌ VITE_MOBILE_UI 未开启（需 true），移动端路由不会被打包；已中止构建')
  }

  console.log(`[safe-build] ✅ 移动端路由守卫通过：${pages.length} 个页面，VITE_MOBILE_UI=true`)
}

/** 构建后守卫：确认暂存产物包含完整移动端 chunk，否则不触碰线上 dist */
function assertMobileChunks(stageDir) {
  const assetsDir = path.join(stageDir, 'assets')
  const assets = fs.readdirSync(assetsDir)
  const mobileChunks = assets.filter(n => /^Mobile[A-Za-z0-9_-]*-[A-Za-z0-9_-]{8}\.js$/.test(n))
  if (mobileChunks.length < MOBILE_MIN_PAGES) {
    throw new Error(
      `[safe-build] ❌ 构建产物仅含 ${mobileChunks.length} 个移动端 chunk（应 >= ${MOBILE_MIN_PAGES}）；已中止发布`,
    )
  }
  for (const key of ['MobileApp-', 'MobileHome-', 'MobileLogin-', 'MobileMe-']) {
    if (!mobileChunks.some(n => n.startsWith(key))) {
      throw new Error(`[safe-build] ❌ 构建产物缺少关键移动端 chunk ${key}*；已中止发布`)
    }
  }
  console.log(`[safe-build] ✅ 产物移动端 chunk 校验通过：${mobileChunks.length} 个`)
}

/** 发布源码一致性守卫：防止旧工作区源码构建后覆盖线上，回退已修复的问题 */
function assertReleaseInvariants() {
  const checks = [
    [
      'src/mobile/MobileEntry.tsx',
      'MOBILE_AUTO_REDIRECT = flagOn(import.meta.env.VITE_MOBILE_AUTO_REDIRECT)',
      '移动端自动跳转必须由环境变量显式开启（默认关闭）',
    ],
    [
      'src/components/layout/Sidebar.tsx',
      'const activeTab = isAdmin && isOnAdminPage ? 1 : 0',
      'Sidebar 必须为路由派生页签',
    ],
    [
      'src/components/common/PageErrorBoundary.tsx',
      'autoReloadOnChunkError',
      '错误边界必须含 chunk 404 自动刷新兜底',
    ],
    [
      'scripts/safe-build.cjs',
      'KEEP_OLD_CHUNK_MS',
      '构建脚本必须保留旧 chunk 24h',
    ],
  ]
  for (const [rel, marker, desc] of checks) {
    const file = path.join(FE, rel)
    if (!fs.existsSync(file) || !fs.readFileSync(file, 'utf8').includes(marker)) {
      throw new Error(
        `[safe-build] ❌ 发布源码守卫失败：${rel} 缺少「${desc}」，疑似旧工作区源码；已中止构建，线上版本未受影响`,
      )
    }
  }
  if (isOn(process.env.VITE_MOBILE_AUTO_REDIRECT)) {
    throw new Error('[safe-build] ❌ VITE_MOBILE_AUTO_REDIRECT 被开启，手机浏览器会跳转 APP /m；已中止构建')
  }
  console.log('[safe-build] ✅ 发布源码一致性守卫通过（不自动跳 /m、Sidebar 路由派生、旧 chunk 保留）')
}

/** 发布基线：供服务器侧 tcg-release-guard 定时校验，防止其他工作区旧 dist 覆盖线上 */
function writeReleaseBaseline() {
  const crypto = require('crypto')
  const md5 = p => crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex')
  const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8')
  const m = html.match(/\/assets\/(index-[A-Za-z0-9_-]+\.js)/)
  if (!m) throw new Error('[safe-build] ❌ 无法从 index.html 解析入口 chunk')
  const entry = m[1]
  const baseline = {
    entry,
    entryMd5: md5(path.join(DIST, 'assets', entry)),
    builtAt: new Date().toISOString(),
    sourceHashes: Object.fromEntries([
      'src/mobile/MobileEntry.tsx',
      'src/components/layout/Sidebar.tsx',
      'src/components/common/PageErrorBoundary.tsx',
      'scripts/safe-build.cjs',
    ].map(rel => [rel, md5(path.join(FE, rel))])),
  }
  fs.writeFileSync(path.join(FE, '.release-baseline.json'), JSON.stringify(baseline, null, 2) + '\n')
  console.log(`[safe-build] ✅ 发布基线已写入 .release-baseline.json（${entry}）`)
}

let publicMoved = false
try {
  console.log('[safe-build] 1/6 移动端路由守卫...')
  assertMobileRoutes()
  assertReleaseInvariants()

  console.log('[safe-build] 2/6 全量类型检查...')
  run('npx', ['tsc', '-p', 'tsconfig.app.json', '--noEmit'])

  // public 仅为构建输入（卡图 708MB），同盘重命名瞬时完成，避免 Vite 复制到暂存目录
  if (fs.existsSync(PUBLIC)) {
    fs.renameSync(PUBLIC, PUBLIC_BAK)
    publicMoved = true
  }

  console.log('[safe-build] 3/6 构建到独立暂存目录（线上 dist 全程保持可用）...')
  run('npx', ['vite', 'build', '--outDir', STAGE, '--emptyOutDir'])
  assertMobileChunks(STAGE)

  console.log('[safe-build] 4/6 新 assets 先就位...')
  const stageAssets = path.join(STAGE, 'assets')
  const distAssets = path.join(DIST, 'assets')
  fs.mkdirSync(distAssets, { recursive: true })
  const newAssets = fs.readdirSync(stageAssets)
  for (const name of newAssets) {
    fs.copyFileSync(path.join(stageAssets, name), path.join(distAssets, name))
  }

  console.log('[safe-build] 5/6 原子替换入口 index.html...')
  const newIndex = path.join(DIST, '.index.html.new')
  fs.copyFileSync(path.join(STAGE, 'index.html'), newIndex)
  const curIndex = path.join(DIST, 'index.html')
  if (fs.existsSync(curIndex)) fs.rmSync(curIndex)
  fs.renameSync(newIndex, curIndex)

  // Windows 环境跳过清理旧 chunk（避免安全删除机制超时）；
  // Linux 生产环境仅清理超过保留期的旧 chunk，避免未刷新的旧页面懒加载时 404
  if (process.platform !== 'win32') {
    console.log('[safe-build] 6/6 清理过期 chunk（保留 24h 内旧产物兼容旧会话）...')
    const keep = new Set(newAssets)
    const now = Date.now()
    let kept = 0
    let removed = 0
    for (const name of fs.readdirSync(distAssets)) {
      if (keep.has(name)) continue
      const file = path.join(distAssets, name)
      try {
        if (now - fs.statSync(file).mtimeMs < KEEP_OLD_CHUNK_MS) {
          kept += 1
          continue
        }
      } catch {
        // 无法读取修改时间时按过期处理
      }
      fs.rmSync(file, { force: true })
      removed += 1
    }
    console.log(`[safe-build] 保留 ${kept} 个近期旧 chunk，清理 ${removed} 个过期 chunk`)
  } else {
    console.log('[safe-build] 6/6 跳过旧 chunk 清理（Windows 环境）')
  }

  // Nginx 开启 open_file_cache（缓存 index.html 120s），替换入口后需热重载确保立即生效
  if (process.platform !== 'win32') {
    try {
      execFileSync('sudo', ['nginx', '-s', 'reload'], { cwd: FE, stdio: 'ignore' })
      console.log('[safe-build] 已热重载 Nginx 以刷新 index.html 缓存')
    } catch {
      console.warn('[safe-build] Nginx 热重载未执行（无 sudo 权限），入口将在 open_file_cache 过期后生效')
    }
    writeReleaseBaseline()
  }

  console.log('[safe-build] ✅ 完成：构建期间无白屏窗口，移动端路由完整保留')
} finally {
  if (publicMoved && fs.existsSync(PUBLIC_BAK)) fs.renameSync(PUBLIC_BAK, PUBLIC)
  fs.rmSync(STAGE, { recursive: true, force: true })
}
