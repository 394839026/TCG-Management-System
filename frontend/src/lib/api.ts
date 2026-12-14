import axios from 'axios';

// 使用相对路径，让Vite代理生效
const API_BASE_URL = '/api';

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

// Request interceptor to add auth token
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor to handle errors and convert _id to id
apiClient.interceptors.response.use(
  (response) => {
    const newResponse = { ...response };
    if (newResponse.data) {
      if (newResponse.data.data) {
        newResponse.data.data = convertResponseIds(newResponse.data.data);
      }
    }
    return newResponse;
  },
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      // 已在登录页时不再跳转，避免 401 → /login → 401 的循环
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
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
