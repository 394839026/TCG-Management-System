import { isWindows } from './system';
import { Channel, invoke } from '@tauri-apps/api/core';
import { desktopBridge } from './desktop';

// 官网托管沉星 Windows 桌面端安装包与更新清单；安装由 Rust 侧下载并校验 SHA256。
export const APP_VERSION = __APP_VERSION__;
export const RELEASES_URL = 'http://124.221.208.31/app-download';
const LATEST_API = 'http://124.221.208.31/downloads/latest.json';

const LAST_CHECK_KEY = 'starAtlas.update.lastCheck';
const SKIPPED_KEY = 'starAtlas.update.skipped';
/** 自动检查的最短间隔；手动检查不受限 */
const AUTO_INTERVAL_MS = 20 * 60 * 60 * 1000;

export interface UpdateInfo {
  version: string;
  url: string;
  canInstall: boolean;
  publishedAt: string | null;
  /** 发布说明的前几行，去掉 Markdown 标记 */
  summary: string;
}

const parse = (v: string) =>
  v
    .trim()
    .replace(/^v/i, '')
    .split(/[-+]/)[0]
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);

/** a > b 返回正数，相等 0，a < b 负数；忽略开头的 v 和预发布后缀 */
export function compareVersions(a: string, b: string): number {
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function summarizeNotes(body: string | null | undefined, maxLines = 3): string {
  if (!body) return '';
  return body
    .split('\n')
    .map((l) => l.replace(/^#+\s*|^[-*]\s+|\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim())
    .filter(Boolean)
    .slice(0, maxLines)
    .join('\n');
}

export type UpdateCheckResult =
  | { status: 'available'; info: UpdateInfo }
  | { status: 'latest'; latest: string }
  | { status: 'error' | 'unavailable'; message: string };

export async function fetchLatestRelease(current = APP_VERSION): Promise<UpdateCheckResult> {
  const unavailable = (): UpdateCheckResult => {
    localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
    return { status: 'unavailable', message: '当前正式发布未提供适用的 Windows x64 更新包' };
  };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(LATEST_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', signal: controller.signal });
    if (res.status === 404) return { status: 'latest', latest: current };
    if (!res.ok) return { status: 'error', message: `官网更新服务返回 ${res.status}` };
    const data = (await res.json()) as {
      version?: string; publishedAt?: string | null; notes?: string | null;
      windows?: { url?: string; sha256?: string };
    };
    const tag = data.version ?? '';
    if (!/^v?\d+\.\d+\.\d+$/.test(tag)) {
      return { status: 'error', message: '未找到有效的正式版本，请稍后重试' };
    }
    const version = tag.replace(/^v/i, '');
    const canInstall = supportsAppUpdate();
    if (isWindows) {
      if (!canInstall) return unavailable();
      if (!await invoke<boolean>('windows_update_matches', { version })) return unavailable();
    }
    localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
    if (compareVersions(version, current) <= 0) return { status: 'latest', latest: version };
    return {
      status: 'available',
      info: {
        version,
        url: RELEASES_URL,
        canInstall,
        publishedAt: data.publishedAt ?? null,
        summary: summarizeNotes(data.notes),
      },
    };
  } catch {
    return { status: 'error', message: '连不上官网更新服务，稍后再试' };
  } finally {
    clearTimeout(timeout);
  }
}

export function supportsAppUpdate() {
  return desktopBridge.isDesktop() && !import.meta.env.DEV;
}

export async function installRelease(version: string, onProgress: (percent: number) => void) {
  const progress = new Channel<number>();
  progress.onmessage = onProgress;
  await invoke('install_update', { version, progress });
}

export const finishWindowsUpdate = (version: string) => invoke<void>('finish_windows_update', { version });
export const restartAfterUpdate = () => invoke<void>('restart_after_update');

export function shouldAutoCheck(now = Date.now()): boolean {
  const last = Number(localStorage.getItem(LAST_CHECK_KEY) || 0);
  return now - last >= AUTO_INTERVAL_MS;
}

export const skippedVersion = () => localStorage.getItem(SKIPPED_KEY);
export const skipVersion = (v: string) => localStorage.setItem(SKIPPED_KEY, v);
