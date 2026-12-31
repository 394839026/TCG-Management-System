/**
 * 桌面端本地 SQLite 与官网云端快照的手动同步。
 * 未登录：数据默认保存在客户端本机 SQLite（%APPDATA%/com.xingchen.staratlas/staratlas.db）。
 * 登录后：由用户选择「上传本地覆盖云端」或「拉取云端覆盖本地」，避免静默丢数据。
 */
import { invoke } from '@tauri-apps/api/core';
import { apiGetSnapshot, apiPutSnapshot } from './client';

const UPSERT_SQL = `INSERT INTO starAtlas_kv (key, value, updated_at)
  VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;

export type SyncDirection = 'upload' | 'download' | 'skip';

const CHOICE_KEY = 'staratlas.desktop.syncChoice';

export function getSyncChoice(): SyncDirection | null {
  try {
    const value = localStorage.getItem(CHOICE_KEY);
    return value === 'upload' || value === 'download' || value === 'skip' ? value : null;
  } catch {
    return null;
  }
}

export function setSyncChoice(choice: SyncDirection): void {
  try { localStorage.setItem(CHOICE_KEY, choice); } catch { /* ignore */ }
}

export function clearSyncChoice(): void {
  try { localStorage.removeItem(CHOICE_KEY); } catch { /* ignore */ }
}

export async function readLocalSnapshot(): Promise<string | null> {
  return invoke<string | null>('read_local_snapshot');
}

export async function writeLocalSnapshot(raw: string): Promise<void> {
  await invoke('execute_transaction', {
    statements: [{ sql: UPSERT_SQL, params: ['snapshot', raw, Date.now()] }],
  });
}

/** 把本机 SQLite 快照上传并覆盖当前账号的云端快照 */
export async function syncUploadToCloud(): Promise<boolean> {
  const raw = await readLocalSnapshot();
  if (!raw) return false;
  const data = JSON.parse(raw) as unknown;
  await apiPutSnapshot(data, 0);
  setSyncChoice('upload');
  return true;
}

/** 把当前账号的云端快照拉取到本机 SQLite */
export async function syncDownloadToLocal(): Promise<boolean> {
  const remote = await apiGetSnapshot();
  if (!remote.snapshot) return false;
  await writeLocalSnapshot(JSON.stringify(remote.snapshot));
  setSyncChoice('download');
  return true;
}
