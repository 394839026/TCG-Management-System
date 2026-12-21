/**
 * 构建前清理 dist —— 规避 vite emptyOutDir 调用系统 trash shim 删除旧目录时的超时问题。
 * 本环境的 fs.rmSync / Remove-Item 被安全删除层拦截（spawnSync genie-trash ETIMEDOUT），
 * 因此改用 fs.renameSync 将旧 dist 瞬时移开（同目录原子重命名，不触发删除），让 vite 从空目录构建。
 * 归档目录最多保留最近 1 份用于回滚；更早的产物尝试自动删除，若删除仍被拦截则打印路径提示手动清理，
 * 避免每次构建都新增约 710MB 的 dist.old-* 无限堆积。
 */
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const distDir = path.join(projectRoot, 'dist');
const KEEP_ARCHIVES = 1;

function listArchives() {
  return fs.readdirSync(projectRoot)
    .filter(name => /^(dist\.old-|\.dist-archive-)\d+/.test(name))
    .map(name => path.join(projectRoot, name))
    .filter(p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } })
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
}

function pruneArchives() {
  const archives = listArchives();
  for (const dir of archives.slice(KEEP_ARCHIVES)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(`[clean-dist] 已清理旧归档 ${path.basename(dir)}`);
    } catch (error) {
      console.warn(`[clean-dist] 自动删除 ${path.basename(dir)} 被拦截（${error.message.split('\n')[0]}），请手动清理以释放磁盘`);
    }
  }
  if (archives.length > KEEP_ARCHIVES) {
    console.warn(`[clean-dist] 当前保留 ${archives.length} 个历史归档目录，可在资源管理器中手动删除前端目录下的 dist.old-* / .dist-archive-*`);
  }
}

if (fs.existsSync(distDir)) {
  const stamp = Date.now();
  let archive = path.join(projectRoot, `.dist-archive-${stamp}`);
  if (fs.existsSync(archive)) archive = `${archive}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    fs.renameSync(distDir, archive);
    console.log(`[clean-dist] 已将旧 dist 移至 ${path.basename(archive)}`);
  } catch (error) {
    console.error('[clean-dist] 移走 dist 失败:', error.message);
    process.exit(1);
  }
} else {
  console.log('[clean-dist] dist 目录不存在，跳过清理');
}

pruneArchives();
