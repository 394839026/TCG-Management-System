import { apiLogout, getUser } from '../api/client';

/**
 * 并入官网后的账号条：登录态由 StarAtlasPage 统一校验，
 * 这里只在工作台右下角提供账号信息与返回官网/用户中心/退出入口。
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const user = getUser();
  return (
    <>
      {children}
      <AccountBar user={user} />
    </>
  );
}

function AccountBar({ user }: { user: ReturnType<typeof getUser> }) {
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
