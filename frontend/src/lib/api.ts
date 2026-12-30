import axios from 'axios';
import { getOfficialLoginUrl, isOfficialPath } from './officialPaths';
import { isDesktopRuntime, resolveApiBase } from './desktopRuntime';

// 网页版使用相对 /api；桌面端加载本地 dist 时指向线上服务
const API_BASE_URL = resolveApiBase();

// 转换深度上限：超出后保持原样引用，避免大卡池响应被无限深递归拖慢
const MAX_CONVERT_DEPTH = 6;

/**
 * Function to convert _id to id in objects.
 * 仅在子树确实需要转换时才克隆对象/数组；WeakSet 记录当前递归栈以阻断循环引用。
 * 保留原有「顶层 / 嵌套 _id → id」行为。
 */
function convertIds<T>(value: T, depth: number, ancestors: WeakSet<object>): T {
  if (value === null || typeof value !== 'object') return value;
  if (depth > MAX_CONVERT_DEPTH) return value;

  const obj = value as Record<string, any>;
  if (ancestors.has(obj)) return value;
  ancestors.add(obj);

  try {
    if (Array.isArray(obj)) {
      let changed = false;
      const next = obj.map(item => {
        const converted = convertIds(item, depth + 1, ancestors);
        if (converted !== item) changed = true;
        return converted;
      });
      // 没有任何元素需要转换时复用原数组，避免大列表全量拷贝
      return (changed ? next : obj) as T;
    }

    const keys = Object.keys(obj);
    // 只有自身含 _id 时才先克隆；后续子字段变化时才惰性克隆
    let clone: Record<string, any> | null = null;
    if (obj._id) clone = { ...obj, id: obj._id };

    for (const key of keys) {
      const current = clone ? clone[key] : obj[key];
      const converted = convertIds(current, depth + 1, ancestors);
      if (converted !== current) {
        if (!clone) clone = { ...obj };
        clone[key] = converted;
      }
    }
    return (clone ?? obj) as T;
  } finally {
    // 只把「祖先」标记为已访问：共享引用（非环）仍可被正常转换
    ancestors.delete(obj);
  }
}

function convertResponseIds<T>(value: T): T {
  return convertIds(value, 0, new WeakSet<object>());
}

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
  },
});

/**
 * 认证 token 的唯一内存来源 + 在途请求治理：
 * - 请求头只从 activeToken 读取，登出时立刻置空，不再从 localStorage 二次读到旧 token
 * - 登出时中止所有在途请求，避免旧 token 继续发往后端
 * - 标记「主动登出」，避免被中止/401 的请求再触发整页跳转干扰 SPA 登出
 */
let activeToken: string | null = (() => {
  try { return localStorage.getItem('token') } catch { return null }
})();
let clearedByLogout = false;
const inFlight = new Set<AbortController>();
const controllerByConfig = new WeakMap<object, AbortController>();

export function setApiToken(token: string | null): void {
  activeToken = token || null;
  clearedByLogout = !activeToken;
  if (activeToken) {
    apiClient.defaults.headers.common.Authorization = `Bearer ${activeToken}`;
  } else {
    delete apiClient.defaults.headers.common.Authorization;
    for (const controller of inFlight) {
      try { controller.abort() } catch { /* 已结束的请求忽略 */ }
    }
    inFlight.clear();
  }
}

export function getApiToken(): string | null {
  return activeToken;
}

export function abortAllInFlightRequests(): void {
  setApiToken(null);
}

function releaseInFlight(config?: object): void {
  if (!config) return;
  const controller = controllerByConfig.get(config);
  if (controller) {
    inFlight.delete(controller);
    controllerByConfig.delete(config);
  }
}

// Request interceptor to add auth token
apiClient.interceptors.request.use(
  (config) => {
    if (activeToken) {
      config.headers.Authorization = `Bearer ${activeToken}`;
    } else {
      delete config.headers.Authorization;
    }

    // 给每个请求挂独立中止器，登出时可一次性掐断所有携带旧 token 的在途请求
    const controller = new AbortController();
    const prevSignal = config.signal;
    if (prevSignal) {
      if (prevSignal.aborted) controller.abort();
      else prevSignal.addEventListener('abort', () => controller.abort(), { once: true });
    }
    config.signal = controller.signal;
    inFlight.add(controller);
    controllerByConfig.set(config, controller);
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor to handle errors and convert _id to id
apiClient.interceptors.response.use(
  (response) => {
    releaseInFlight(response.config);
    const newResponse = { ...response };
    if (newResponse.data) {
      if (newResponse.data.data) {
        newResponse.data.data = convertResponseIds(newResponse.data.data);
      }
    }
    return newResponse;
  },
  (error) => {
    releaseInFlight(error.config);
    const pathname = window.location.pathname;
    const inOfficial = isOfficialPath(pathname);
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      activeToken = null;
      delete apiClient.defaults.headers.common.Authorization;
      // 主动登出时由 SPA 路由跳登录页，避免被中止/401 的旧请求触发整页刷新
      // 桌面端允许离线使用：登录态失效时只清 token，不强制跳转登录页
      if (!clearedByLogout && !isDesktopRuntime()) {
        if (inOfficial) {
          // 官网登录态失效：回官网通用业务登录页，不回退星轨赛博登录页
          window.location.href = getOfficialLoginUrl(pathname + window.location.search + window.location.hash);
        } else if (!pathname.startsWith('/login')) {
          window.location.href = '/login';
        }
      }
    }
    // 已登录但未激活星轨：仅星轨业务路径引导到邀请码激活页；官网侧保留登录态与用户中心不跳转
    if (error.response?.status === 403 && error.response?.data?.code === 'INVITE_REQUIRED') {
      if (!inOfficial && !pathname.startsWith('/activate') && !pathname.startsWith('/login')) {
        window.location.href = `/activate?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
      }
    }

    // 创建一个更友好的错误对象
    const errorMessage =
      error.response?.data?.message ||
      error.response?.statusText ||
      error.message ||
      '请求失败';

    const customError = new Error(errorMessage);
    customError.name = error.name;
    customError.stack = error.stack;

    // 将原始响应添加到错误对象中供调试使用
    (customError as any).response = error.response;
    (customError as any).originalError = error;

    return Promise.reject(customError);
  }
);

export default apiClient;
