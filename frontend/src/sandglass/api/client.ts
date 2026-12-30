/**
 * 星图工作台 API 客户端（已并入官网统一账号体系）
 * - 直接复用官网 localStorage.token（与 AuthContext / lib/api 一致，无需重复登录）
 * - 仅访问合并后的 /api/snapshot 与 /api/files，鉴权沿用官网 JWT
 */

const TOKEN_KEY = 'token';
const API_BASE = '/api';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
}

export interface SnapshotResponse {
  workspaceId: string;
  snapshot: unknown | null;
  revision: number;
  updatedAt: string | null;
}

export function getToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

/** 从官网 /auth/me 资料映射为工作台用户对象 */
export function mapOfficialUser(raw: {
  _id?: string;
  id?: string;
  email?: string;
  username?: string;
  name?: string;
  role?: string;
}): AuthUser {
  return {
    id: raw._id || raw.id || '',
    email: raw.email || '',
    name: raw.username || raw.name || '',
    role: raw.role || 'user',
  };
}

export function getUser(): AuthUser | null {
  try {
    const raw = window.localStorage.getItem('user');
    if (!raw) return null;
    return mapOfficialUser(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function setUser(user: AuthUser | null): void {
  try {
    if (user) window.localStorage.setItem('user', JSON.stringify(user));
    else window.localStorage.removeItem('user');
  } catch {
    /* ignore */
  }
}

function redirectToOfficialLogin(): void {
  if (typeof window === 'undefined') return;
  window.location.assign(`/business-login?next=${encodeURIComponent('/sandglass')}`);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const resp = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (resp.status === 401) {
    setToken(null);
    redirectToOfficialLogin();
    throw new Error('登录已过期，请重新登录');
  }
  const body = (await resp.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!resp.ok) {
    throw new Error(body.error || body.message || `请求失败 (${resp.status})`);
  }
  return body as T;
}

/** 官网统一登录页负责注册/登录，工作台不再自带账号表单 */
export async function apiLogin(): Promise<never> {
  redirectToOfficialLogin();
  throw new Error('请使用官网账号登录');
}

export async function apiRegister(): Promise<never> {
  redirectToOfficialLogin();
  throw new Error('请前往官网注册账号');
}

/** 登出：清除官网登录态并回官网首页 */
export function apiLogout(): void {
  setToken(null);
  try {
    localStorage.removeItem('user');
  } catch {
    /* ignore */
  }
  if (typeof window !== 'undefined') window.location.assign('/');
}

/** 读取快照 */
export async function apiGetSnapshot(workspaceId = 'default'): Promise<SnapshotResponse> {
  return request<SnapshotResponse>(`/snapshot?workspace=${encodeURIComponent(workspaceId)}`);
}

/** 写入快照 */
export async function apiPutSnapshot(data: unknown, revision: number, workspaceId = 'default'): Promise<SnapshotResponse> {
  return request<SnapshotResponse>('/snapshot', {
    method: 'PUT',
    body: JSON.stringify({ data, revision, workspaceId }),
  });
}

/** 上传文件，返回 fileId / url */
export async function apiUploadFile(file: File): Promise<{ fileId: string; url: string; mimeType: string }> {
  const token = getToken();
  const form = new FormData();
  form.append('file', file);
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const resp = await fetch(`${API_BASE}/files/upload`, { method: 'POST', headers, body: form });
  if (resp.status === 401) {
    setToken(null);
    redirectToOfficialLogin();
    throw new Error('登录已过期，请重新登录');
  }
  const body = (await resp.json().catch(() => ({}))) as { error?: string; fileId?: string; url?: string; mimeType?: string };
  if (!resp.ok) throw new Error(body.error || '上传失败');
  return { fileId: body.fileId!, url: body.url!, mimeType: body.mimeType || '' };
}

/** 获取文件访问 URL（带 token 的下载地址，Markdown <img> 使用） */
export function fileUrl(fileId: string): string {
  const token = getToken();
  return `${API_BASE}/files/${fileId}${token ? `?token=${encodeURIComponent(token)}` : ''}`;
}
