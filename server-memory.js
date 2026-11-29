/**
 * 内存版演示服务器（无需 MongoDB）
 * 用于快速演示认证与战队基础流程，数据仅存在于内存中，重启即清空。
 * 端口：3000（与主服务 8000 分离，互不冲突）
 * 启动：npm run demo
 */
const express = require('express');
const cors = require('cors');
const crypto = require('crypto');

const app = express();
const PORT = process.env.DEMO_PORT || 3000;

app.use(cors());
app.use(express.json());

const memoryDB = {
  users: [],
  teams: [],
  tokens: new Map()
};

function generateId() {
  return 'mem-' + Date.now() + '-' + crypto.randomBytes(3).toString('hex');
}

function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

function authGuard(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  const userId = token && memoryDB.tokens.get(token);
  const user = userId && memoryDB.users.find(u => u._id === userId);
  if (!user) {
    return res.status(401).json({ success: false, message: '未授权，请先登录' });
  }
  req.user = user;
  next();
}

app.get('/', (req, res) => {
  res.json({
    name: 'TCG 内存演示服务器',
    note: '数据仅存于内存，重启清空。完整功能请使用 npm start（端口 8000）',
    endpoints: ['POST /api/auth/register', 'POST /api/auth/login', 'GET /api/auth/me', 'GET /api/teams', 'POST /api/teams']
  });
});

app.post('/api/auth/register', (req, res) => {
  const { username, email, password } = req.body || {};
  if (!username || !email || !password) {
    return res.status(400).json({ success: false, message: '用户名、邮箱、密码均为必填' });
  }
  if (memoryDB.users.some(u => u.email === email)) {
    return res.status(400).json({ success: false, message: '邮箱已存在' });
  }
  const user = {
    _id: generateId(),
    username,
    email,
    password: hashPassword(password),
    role: memoryDB.users.length === 0 ? 'superadmin' : 'user',
    level: 1,
    exp: 0,
    points: 0,
    coins: 0,
    createdAt: new Date()
  };
  memoryDB.users.push(user);
  const token = generateId();
  memoryDB.tokens.set(token, user._id);
  const { password: _, ...safeUser } = user;
  res.status(201).json({ success: true, data: { token, user: safeUser } });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const user = memoryDB.users.find(u => u.email === email);
  if (!user || user.password !== hashPassword(password || '')) {
    return res.status(401).json({ success: false, message: '邮箱或密码错误' });
  }
  const token = generateId();
  memoryDB.tokens.set(token, user._id);
  const { password: _, ...safeUser } = user;
  res.json({ success: true, data: { token, user: safeUser } });
});

app.get('/api/auth/me', authGuard, (req, res) => {
  const { password: _, ...safeUser } = req.user;
  res.json({ success: true, data: safeUser });
});

app.get('/api/teams', authGuard, (req, res) => {
  res.json({ success: true, data: memoryDB.teams });
});

app.post('/api/teams', authGuard, (req, res) => {
  const { name, description } = req.body || {};
  if (!name || name.length < 2) {
    return res.status(400).json({ success: false, message: '战队名称至少 2 个字符' });
  }
  const team = {
    _id: generateId(),
    name,
    description: description || '',
    owner: req.user._id,
    members: [],
    createdAt: new Date()
  };
  memoryDB.teams.push(team);
  res.status(201).json({ success: true, data: team });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ success: false, message: '服务器内部错误' });
});

app.listen(PORT, () => {
  console.log(`✅ 内存演示服务器运行于 http://localhost:${PORT}`);
  console.log('   第一个注册的用户自动成为超级管理员');
});
