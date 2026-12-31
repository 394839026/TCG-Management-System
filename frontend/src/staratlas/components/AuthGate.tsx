import { useEffect, useState } from 'react';
import { apiLoginWithPassword, apiLogout, getUser, setToken, setUser } from '../api/client';
import {
  clearSyncChoice,
  getSyncChoice,
  syncDownloadToLocal,
  syncUploadToCloud,
} from '../api/desktopSync';
import { isDesktopRuntime, resolveApiBase } from '../../lib/desktopRuntime';
import type { AuthUser } from '../api/client';

/**
 * 并入官网后的账号条：
 * - 网页版：由 StarAtlasPage 统一校验登录态，这里仅展示账号信息与官网入口
 * - 桌面端：未登录可离线使用本机 SQLite；登录后由用户选择上传/拉取完成云端同步
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const desktop = isDesktopRuntime();
  const user = getUser();
  return (
    <>
      {children}
      {desktop ? <DesktopAccountBar initialUser={user} /> : <AccountBar user={user} />}
    </>
  );
}

function AccountBar({ user }: { user: AuthUser | null }) {
  return (
    <div
      className="fixed bottom-3 right-3 z-[80] flex items-center gap-2 rounded-[var(--radius-md)] px-3 py-1.5 text-xs"
      style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--hairline-strong)',
        boxShadow: 'var(--shadow-card)',
        color: 'var(--ink-secondary)',
      }}
    >
      <span>{user?.name || user?.email || '官网账号'}</span>
      <a href="/account" className="underline hover:text-[var(--ink-primary)]">用户中心</a>
      <a href="/" className="underline hover:text-[var(--ink-primary)]">返回官网</a>
      <button type="button" onClick={() => apiLogout()} className="underline hover:text-[var(--ink-primary)]">退出</button>
    </div>
  );
}

type DesktopDialog = 'none' | 'login' | 'sync';

function DesktopAccountBar({ initialUser }: { initialUser: AuthUser | null }) {
  const [user, setCurrentUser] = useState<AuthUser | null>(initialUser);
  const [dialog, setDialog] = useState<DesktopDialog>('none');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onLoginRequired = () => {
      if (!getUser()) setDialog('login');
    };
    window.addEventListener('staratlas:login-required', onLoginRequired);
    return () => window.removeEventListener('staratlas:login-required', onLoginRequired);
  }, []);

  const doLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const loggedIn = await apiLoginWithPassword(email.trim(), password);
      setCurrentUser(loggedIn);
      setPassword('');
      // 同步官网 axios 内存 token，避免桌面端其它接口仍带旧凭据
      try {
        const { setApiToken } = await import('../../lib/api');
        setApiToken(localStorage.getItem('token'));
      } catch { /* ignore */ }
      setDialog(getSyncChoice() ? 'none' : 'sync');
      if (getSyncChoice()) window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
    } finally {
      setBusy(false);
    }
  };

  const doSync = async (direction: 'upload' | 'download' | 'skip') => {
    setBusy(true);
    setError('');
    try {
      if (direction === 'upload') await syncUploadToCloud();
      else if (direction === 'download') await syncDownloadToLocal();
      else clearSyncChoice();
      setDialog('none');
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : '同步失败');
      setBusy(false);
    }
  };

  const doLogout = () => {
    apiLogout();
    setCurrentUser(null);
    clearSyncChoice();
    window.location.reload();
  };

  const panelStyle = {
    background: 'var(--bg-surface)',
    border: '1px solid var(--hairline-strong)',
    boxShadow: 'var(--shadow-card)',
    color: 'var(--ink-primary)',
  };

  return (
    <>
      <div
        className="fixed bottom-3 right-3 z-[80] flex items-center gap-2 rounded-[var(--radius-md)] px-3 py-1.5 text-xs"
        style={panelStyle}
      >
        <span className={user ? '' : 'opacity-70'}>
          {user ? `${user.name || user.email} · 已登录` : '离线模式 · 数据保存在本机'}
        </span>
        {user ? (
          <>
            <button
              type="button"
              onClick={() => { setError(''); setDialog('sync'); }}
              className="underline hover:opacity-80"
            >
              同步
            </button>
            <button type="button" onClick={doLogout} className="underline hover:opacity-80">退出</button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => { setError(''); setDialog('login'); }}
            className="underline hover:opacity-80"
          >
            登录并同步
          </button>
        )}
      </div>

      {dialog !== 'none' && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center px-4"
          style={{ background: 'rgba(5, 8, 18, 0.68)', backdropFilter: 'blur(4px)' }}
        >
          <div className="w-full max-w-sm rounded-[var(--radius-lg)] p-6" style={panelStyle}>
            {dialog === 'login' ? (
              <form onSubmit={doLogin} className="space-y-4">
                <div>
                  <h3 className="text-base font-semibold">登录官网账号</h3>
                  <p className="mt-1 text-xs opacity-70">登录后可与网页端同步；不登录也可继续离线使用本机数据。</p>
                </div>
                <div className="space-y-2">
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="邮箱"
                    className="w-full rounded-[var(--radius-sm)] px-3 py-2 text-sm outline-none"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--hairline-strong)', color: 'var(--ink-primary)' }}
                  />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="密码"
                    className="w-full rounded-[var(--radius-sm)] px-3 py-2 text-sm outline-none"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--hairline-strong)', color: 'var(--ink-primary)' }}
                  />
                </div>
                {error && <p className="text-xs text-rose-400">{error}</p>}
                <div className="flex items-center justify-end gap-2">
                  <button type="button" onClick={() => setDialog('none')} className="px-3 py-2 text-xs opacity-70 hover:opacity-100">稍后</button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-[var(--radius-btn)] px-4 py-2 text-xs font-semibold disabled:opacity-50"
                    style={{ background: 'var(--accent)', color: 'var(--ink-on-accent)' }}
                  >
                    {busy ? '登录中…' : '登录'}
                  </button>
                </div>
                <p className="text-[11px] opacity-60">服务地址：{resolveApiBase()}</p>
              </form>
            ) : (
              <div className="space-y-4">
                <div>
                  <h3 className="text-base font-semibold">选择同步方式</h3>
                  <p className="mt-1 text-xs opacity-70">本机数据与云端数据可能不同，请选择保留哪一份，避免覆盖丢失。</p>
                </div>
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void doSync('upload')}
                    className="w-full rounded-[var(--radius-sm)] px-3 py-3 text-left text-xs transition hover:opacity-90 disabled:opacity-50"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--accent)' }}
                  >
                    <div className="font-semibold">上传本地覆盖云端</div>
                    <div className="mt-1 opacity-70">把本机离线期间的数据同步到网页端</div>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void doSync('download')}
                    className="w-full rounded-[var(--radius-sm)] px-3 py-3 text-left text-xs transition hover:opacity-90 disabled:opacity-50"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--hairline-strong)' }}
                  >
                    <div className="font-semibold">拉取云端覆盖本地</div>
                    <div className="mt-1 opacity-70">以网页端最新数据为准，覆盖本机数据</div>
                  </button>
                </div>
                {error && <p className="text-xs text-rose-400">{error}</p>}
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void doSync('skip')}
                    className="px-3 py-2 text-xs opacity-70 hover:opacity-100"
                  >
                    暂不同步
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
