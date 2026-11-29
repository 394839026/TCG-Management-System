/**
 * 系统诊断工具：检测真实后端服务（8000）与前端开发服务（3001）的状态
 * 用法：node diagnose.js
 */
const http = require('http');

console.log('\n=== TCG 系统诊断工具 ===\n');

function probe(port, path, method = 'GET', body = null) {
  return new Promise((resolve) => {
    const postData = body ? JSON.stringify(body) : null;
    const options = {
      hostname: 'localhost',
      port,
      path,
      method,
      headers: postData
        ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(postData) }
        : {}
    };
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, data }));
    });
    req.on('error', (err) => resolve({ error: err.message }));
    req.setTimeout(3000, () => { req.destroy(); resolve({ error: '请求超时' }); });
    if (postData) req.write(postData);
    req.end();
  });
}

async function main() {
  console.log('1. 检查后端服务（:8000）...');
  const backend = await probe(8000, '/');
  if (backend.error) {
    console.log(`   ✗ 后端未响应: ${backend.error}`);
    console.log('   提示: 请先运行 npm start，并确认 MongoDB 与 .env 已配置\n');
  } else {
    console.log(`   ✓ 后端响应: HTTP ${backend.status}\n`);
  }

  console.log('2. 检查认证 API（POST /api/auth/login）...');
  const login = await probe(8000, '/api/auth/login', 'POST', { email: '__diagnose__@invalid', password: 'x' });
  if (login.error) {
    console.log(`   ✗ API 未响应: ${login.error}\n`);
  } else if (login.status === 400 || login.status === 401) {
    console.log(`   ✓ API 正常响应（HTTP ${login.status}，预期内的认证失败）\n`);
  } else {
    console.log(`   ⚠ API 响应异常: HTTP ${login.status} ${login.data.slice(0, 100)}\n`);
  }

  console.log('3. 检查前端开发服务（:3001）...');
  const frontend = await probe(3001, '/');
  if (frontend.error) {
    console.log(`   ✗ 前端未运行: ${frontend.error}`);
    console.log('   提示: cd frontend && npm run dev\n');
  } else {
    console.log(`   ✓ 前端响应: HTTP ${frontend.status}\n`);
  }

  console.log('=== 诊断完成 ===');
}

main();
