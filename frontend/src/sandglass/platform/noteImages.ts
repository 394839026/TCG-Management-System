import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../data/repository';
import { apiUploadFile, fileUrl, getToken } from '../api/client';

export async function saveNoteImage(file: File) {
  if (file.size > 16 * 1024 * 1024) throw 'tooLarge';
  if (isTauriRuntime()) {
    return invoke<string>('save_note_image', await file.arrayBuffer());
  }
  // 网页版：上传到后端存储，返回 fileId 作为引用 hash
  const res = await apiUploadFile(file);
  return res.fileId;
}

export async function readNoteImage(hash: string) {
  if (isTauriRuntime()) {
    const bytes = await invoke<ArrayBuffer>('read_note_image', { hash });
    const first = new Uint8Array(bytes)[0];
    const type = first === 0x89 ? 'image/png' : first === 0xff ? 'image/jpeg' : 'image/webp';
    return new Blob([bytes], { type });
  }
  // 网页版：从后端下载
  const url = fileUrl(hash);
  const resp = await fetch(url, {
    headers: getToken() ? { Authorization: `Bearer ${getToken()}` } : {},
  });
  if (!resp.ok) throw new Error('图片加载失败');
  return await resp.blob();
}
