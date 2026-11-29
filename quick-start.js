/**
 * 快速启动器：启动真正的后端服务（server.js，端口 8000）
 * 前置条件：MongoDB 已运行、根目录 .env 已配置 MONGODB_URI 与 JWT_SECRET
 * 若只想无数据库演示，请使用 npm run demo（内存版，端口 3000）
 */
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8000;

console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('  TCG 卡牌综合管理系统 - 快速启动');
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

function checkServer() {
  return new Promise((resolve) => {
    const req = http.request({
      hostname: 'localhost',
      port: PORT,
      path: '/',
      method: 'GET',
      timeout: 2000
    }, (res) => {
      res.resume();
      resolve(true);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.end();
  });
}

async function start() {
  if (!fs.existsSync(path.join(__dirname, '.env'))) {
    console.log('⚠️  未检测到 .env 文件，请先在根目录创建并配置：');
    console.log('   MONGODB_URI=mongodb://localhost:27017/tcg_card_system');
    console.log('   JWT_SECRET=<随机强密钥>\n');
  }

  console.log('🔍 检查服务器状态...\n');
  if (await checkServer()) {
    console.log(`⚠️  服务器已在端口 ${PORT} 运行中`);
    console.log(`   访问地址: http://localhost:${PORT}\n`);
    return;
  }

  console.log(`✓ 服务器未运行，正在启动 server.js（端口 ${PORT}）...\n`);
  const server = spawn('node', ['server.js'], {
    stdio: 'inherit',
    shell: true,
    cwd: __dirname
  });

  server.on('error', (err) => console.error('✗ 启动失败:', err.message));
  server.on('exit', (code) => {
    if (code !== 0) console.log(`\n✗ 服务器退出，代码: ${code}`);
  });

  setTimeout(async () => {
    const ok = await checkServer();
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(ok ? '  ✓ 服务器启动成功！' : '  ⚠️  服务器可能仍在启动中，请查看上方日志');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
    console.log(`📍 后端地址: http://localhost:${PORT}`);
    console.log('📍 前端开发: cd frontend && npm run dev（http://localhost:3001）\n');
  }, 2500);
}

start();
