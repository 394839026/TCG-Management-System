/**
 * 用户操作日志（审计日志）自动采集中间件
 * - 挂在所有 /api 路由之前，在 res finish 时读取 req.user（此时 protect 已执行完毕）
 * - 自动记录所有写操作、认证操作、以及 403/500 等异常 GET 访问，无需各业务路由逐一埋点
 * - 请求摘要严格脱敏、截断，异步写入失败不影响主业务响应
 */
const mongoose = require('mongoose');

const SENSITIVE_KEY_RE = /(password|passwd|pwd|token|secret|api[_-]?key|authorization|credential|invite[_-]?code|otp|captcha|cvv|card[_-]?code|signature|private[_-]?key|refresh)/i;
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const EXCLUDED_PREFIXES = [
  '/api/health',
  '/api/events',
  '/api/image-proxy',
  '/api/activity', // 个人动态已有 ActivityLog 模型，避免重复记录
  '/api/snapshot', // 流沙工作台防抖自动保存，高频写入不入审计日志
  '/api/files', // 流沙笔记图片上传/读取，二进制流量不入审计日志
];

const MODULE_LABELS = {
  auth: '认证',
  inventory: '电子卡册',
  'user-inventory': '用户背包',
  teams: '战队',
  'team-inventory': '战队库存',
  'team-decks': '战队卡组',
  'shop-decks': '店铺卡组',
  shops: '店铺',
  orders: '订单',
  decks: '卡组',
  trade: '星网交易',
  analytics: '数据分析',
  friends: '好友',
  activity: '动态',
  favorites: '收藏',
  'level-system': '等级系统',
  notifications: '通知',
  'card-types': '卡片类型',
  'shop-messages': '店铺消息',
  'group-chats': '群聊',
  announcements: '公告',
  'product-releases': '发售日历',
  preorders: '预定接龙',
  tournaments: '赛事',
  tasks: '任务',
  bounties: '悬赏令',
  'platform-store': '兑换中心',
  gacha: '抽卡',
  'gacha-probability': '抽卡概率',
  'gacha-user': '用户抽卡',
  'sve-gacha': '影之诗抽卡',
  'inventory-view-requests': '卡册查看申请',
  music: '音乐',
  backpack: '背包',
  consignments: '寄存转交',
  recognition: '卡图识别',
  avatars: '头像',
  feedback: '意见反馈',
  'operation-logs': '操作日志',
};

const ACTION_KEYWORDS = [
  [/login|signin/i, '登录'],
  [/register|signup/i, '注册'],
  [/logout|signout/i, '退出登录'],
  [/password/i, '修改密码'],
  [/clear/i, '清空'],
  [/approve|accept|agree/i, '审批通过'],
  [/reject|decline|deny/i, '审批拒绝'],
  [/grant|award|issue|reward/i, '发放奖励'],
  [/redeem|exchange/i, '兑换'],
  [/publish|release/i, '发布'],
  [/assign|transfer/i, '转交'],
  [/import/i, '导入'],
  [/export/i, '导出'],
  [/restore|recover/i, '恢复'],
  [/cancel|terminate/i, '取消'],
  [/claim|receive|pickup/i, '领取'],
  [/upload|avatar/i, '上传'],
  [/recognize|recognition/i, '识别入库'],
  [/permission|role/i, '权限变更'],
];

function deriveModule(path) {
  const segments = String(path || '').split('/').filter(Boolean);
  // /api/shops/:shopId/orders -> orders
  if (segments[0] === 'api' && segments[1] === 'shops' && segments[3] === 'orders') return 'orders';
  return segments[0] === 'api' ? (segments[1] || 'other') : (segments[0] || 'other');
}

function describeAction(method, path, mod) {
  const moduleLabel = MODULE_LABELS[mod] || mod;
  if (mod === 'auth') {
    if (/login/i.test(path)) return '用户登录';
    if (/register/i.test(path)) return '用户注册';
    if (/logout/i.test(path)) return '退出登录';
    if (/password/i.test(path)) return '修改密码';
  }
  const hit = ACTION_KEYWORDS.find(([re]) => re.test(path));
  let verb = hit ? hit[1] : '';
  if (!verb) {
    if (method === 'POST') verb = '创建';
    else if (method === 'PUT' || method === 'PATCH') verb = '更新';
    else if (method === 'DELETE') verb = '删除';
    else verb = '访问';
  }
  return `${verb} · ${moduleLabel}`;
}

/** Express 子路由会在 finish 阶段临时改写 req.path，必须在入口固定原始完整路径 */
function getLogPath(req) {
  return String(req.__opLogFullPath || req.path || '').split('?')[0];
}

function isApiPath(req) {
  const path = getLogPath(req);
  if (!path.startsWith('/api/')) return false;
  return !EXCLUDED_PREFIXES.some(prefix => path === prefix || path.startsWith(prefix + '/'));
}

/** 在响应结束时判定：所有写操作 + 认证失败/越权/服务端错误的 GET 访问 */
function shouldCapture(req, statusCode) {
  if (!isApiPath(req)) return false;
  if (WRITE_METHODS.has(req.method)) return true;
  if (req.method === 'GET' && (statusCode === 401 || statusCode === 403 || statusCode >= 500)) return true;
  return false;
}

/**
 * 请求体脱敏与截断：只保留可审计的业务字段，绝不入库密码/令牌/兑换码/大图 base64。
 */
function sanitizePayload(input, depth = 0) {
  if (input === null || input === undefined) return null;
  if (depth >= 3) return '[嵌套已省略]';
  if (typeof input === 'string') {
    if (/^(data:image|base64,)/i.test(input) ||
        (input.length > 400 && /^[A-Za-z0-9+/=_-]+$/.test(input) && /[+/=]/.test(input))) {
      return '[图片/二进制数据]';
    }
    return input.length > 200 ? input.slice(0, 200) + '…(已截断)' : input;
  }
  if (typeof input === 'number' || typeof input === 'boolean') return input;
  if (Array.isArray(input)) {
    const sliced = input.slice(0, 10).map(item => sanitizePayload(item, depth + 1));
    if (input.length > 10) sliced.push(`…(+${input.length - 10}项)`);
    return sliced;
  }
  if (typeof input === 'object') {
    const result = {};
    const keys = Object.keys(input).slice(0, 25);
    for (const key of keys) {
      if (key.startsWith('__') && key.endsWith('__')) continue;
      if (SENSITIVE_KEY_RE.test(key) || key.toLowerCase() === 'code') {
        result[key] = '***';
      } else {
        result[key] = sanitizePayload(input[key], depth + 1);
      }
    }
    if (Object.keys(input).length > 25) result.__truncated = true;
    return result;
  }
  return String(input).slice(0, 100);
}

function buildRequestSummary(req) {
  const body = req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0
    ? sanitizePayload(req.body)
    : null;
  const params = req.params && typeof req.params === 'object' && Object.keys(req.params).length > 0
    ? sanitizePayload(req.params)
    : null;
  const query = req.query && typeof req.query === 'object' && Object.keys(req.query).length > 0
    ? sanitizePayload(req.query)
    : null;
  const summary = {};
  if (body) summary.body = body;
  if (params) summary.params = params;
  if (query) summary.query = query;
  if (Object.keys(summary).length === 0) return null;
  // 兜底长度控制，避免极端大对象入库
  try {
    const text = JSON.stringify(summary);
    return text.length > 4000 ? { truncated: true, preview: text.slice(0, 4000) } : summary;
  } catch {
    return null;
  }
}

let lastLogErrorAt = 0;
let suppressedErrors = 0;

/** 异步写入，绝不阻塞或破坏业务响应 */
async function persistOperationLog(doc) {
  try {
    // 数据库未连接时不写入，避免 bufferCommands 堆积
    if (mongoose.connection.readyState !== 1) return null;
    return await mongoose.model('OperationLog').create(doc);
  } catch (error) {
    const now = Date.now();
    if (now - lastLogErrorAt > 60_000) {
      console.error('[操作日志] 写入失败:', error.message);
      lastLogErrorAt = now;
      suppressedErrors = 0;
    } else {
      suppressedErrors += 1;
    }
    if (suppressedErrors === 10) {
      console.error(`[操作日志] 一分钟内另有 ${suppressedErrors} 条写入失败，已静默`);
    }
    return null;
  }
}

function operationLogMiddleware(req, res, next) {
  req.__opLogFullPath = String(req.originalUrl || req.url || '').split('?')[0];
  if (!isApiPath(req)) return next();

  const startAt = Date.now();
  // 仅对需要记录的请求劫持 res.json，捕获业务层 success:false 的原因
  const originalJson = res.json ? res.json.bind(res) : null;
  if (originalJson) {
    res.json = function (payload) {
      if (payload && typeof payload === 'object') {
        if (payload.success === false) {
          req.__opLogBizFailed = true;
        }
        if (payload.message) {
          req.__opLogMessage = String(payload.message).slice(0, 200);
        }
        // 登录/注册尚未经过 protect，从成功响应中提取用户身份，保证审计日志归属准确
        if (payload.success === true && payload.data && typeof payload.data === 'object' &&
            /^\/api\/auth\/(login|register)(\/|$)/.test(getLogPath(req)) &&
            payload.data._id && payload.data.username) {
          req.__opLogActor = {
            _id: payload.data._id,
            username: String(payload.data.username).slice(0, 100),
            role: String(payload.data.role || '').slice(0, 40),
          };
        }
      }
      return originalJson(payload);
    };
  }

  res.on('finish', () => {
    const statusCode = res.statusCode;
    if (!shouldCapture(req, statusCode)) return;
    const path = getLogPath(req).slice(0, 300);
    const mod = deriveModule(path);
    const method = req.method;
    const actor = req.__opLogActor || req.user;
    const user = actor;
    const role = actor?.role || '';
    const isAdminRole = role === 'admin' || role === 'superadmin';

    let category = 'write';
    if (mod === 'auth') category = 'auth';
    else if (statusCode === 401 || statusCode === 403 || (method === 'GET' && statusCode >= 500)) category = 'security';
    else if (isAdminRole) category = 'admin';

    const bizFailed = Boolean(req.__opLogBizFailed);
    const success = statusCode < 400 && !bizFailed;
    let errorMessage = '';
    if (!success) {
      errorMessage = req.__opLogMessage || (statusCode >= 400 ? `HTTP ${statusCode}` : '业务处理失败');
    }

    const actorName = user?.username
      || (req.body && typeof req.body === 'object' ? String(req.body.username || req.body.email || '').slice(0, 100) : '')
      || '';

    const doc = {
      user: user?._id || null,
      username: actorName,
      userRole: role,
      method,
      path,
      module: mod,
      action: describeAction(method, path, mod),
      category,
      statusCode,
      success,
      durationMs: Math.max(0, Date.now() - startAt),
      ip: String(req.ip || req.socket?.remoteAddress || '').slice(0, 80),
      userAgent: String(req.get('user-agent') || '').slice(0, 300),
      requestSummary: buildRequestSummary(req),
      errorMessage,
    };

    // fire-and-forget：不 await，主响应已经结束
    void persistOperationLog(doc);
  });

  next();
}

module.exports = {
  operationLogMiddleware,
  persistOperationLog,
  sanitizePayload,
  deriveModule,
  describeAction,
  shouldCapture,
  buildRequestSummary,
};
