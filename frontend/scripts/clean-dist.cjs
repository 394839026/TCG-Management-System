/**
 * 构建前清理 dist —— 规避 vite emptyOutDir 调用系统 trash shim 删除旧目录时的超时问题。
 * 本环境的 fs.rmSync 被安全删除层拦截（spawnSync genie-trash ETIMEDOUT），
 * 因此改用 fs.renameSync 将旧 dist 移开（瞬时完成，不触发删除），让 vite 从空目录构建。
 * 移走的旧目录保留为 dist.old-<时间戳>，不影响构建产物；可按需手动清理。
 */
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const distDir = path.join(projectRoot, 'dist');

if (fs.existsSync(distDir)) {
  const stamp = Date.now();
  let archive = path.join(projectRoot, `dist.old-${stamp}`);
  // 极端情况下同名已存在则追加随机后缀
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
