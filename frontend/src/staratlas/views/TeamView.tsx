import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  Link2,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserPlus,
  UsersRound,
  X,
} from 'lucide-react';
import {
  apiAcceptInvite,
  apiCancelInvite,
  apiChangeMemberRole,
  apiCreateTeam,
  apiDeleteTeam,
  apiGetTeam,
  apiInviteUsers,
  apiJoinByCode,
  apiLeaveTeam,
  apiMyInvites,
  apiMyTeams,
  apiRemoveMember,
  apiRejectInvite,
  apiRotateCode,
  apiSearchUsers,
  apiTeamSentInvites,
  apiTransferOwner,
  apiUpdateTeam,
  canManageTeam,
  canWriteWorkspace,
  inviteLink,
  ROLE_HINT,
  ROLE_LABEL,
  teamWorkspaceId,
  type SentInvite,
  type TeamInvite,
  type TeamUser,
  type WorkspaceRole,
  type WorkspaceTeam,
} from '../api/team';
import { apiGetSnapshot, getToken, getUser } from '../api/client';
import { isDesktopRuntime } from '../../lib/desktopRuntime';
import { WORKSPACE_PATH } from '../../lib/officialPaths';
import { useStarAtlasStore } from '../store/useStarAtlasStore';

const ASSIGNABLE: Exclude<WorkspaceRole, 'owner'>[] = ['admin', 'editor', 'viewer'];

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function shortDate(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
}

function panelStyle(): React.CSSProperties {
  return {
    background: 'var(--bg-surface)',
    border: '1px solid var(--hairline-strong)',
    boxShadow: 'var(--shadow-card)',
  };
}

function inputStyle(): React.CSSProperties {
  return {
    background: 'var(--bg-elevated)',
    border: '1px solid var(--hairline-strong)',
    color: 'var(--ink-primary)',
  };
}

function primaryButtonStyle(): React.CSSProperties {
  return { background: 'var(--accent)', color: 'var(--ink-on-accent)' };
}

function Avatar({ user, size = 28 }: { user?: TeamUser | null; size?: number }) {
  const name = user?.username || user?.email || '?';
  return user?.avatar ? (
    <img src={user.avatar} alt={name} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span
      className="flex shrink-0 items-center justify-center rounded-full text-xs font-semibold"
      style={{ width: size, height: size, background: 'var(--bg-elevated)', color: 'var(--ink-primary)', border: '1px solid var(--hairline-strong)' }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function RoleBadge({ role }: { role: WorkspaceRole }) {
  const color = role === 'owner' ? '#d4a24c' : role === 'admin' ? '#7c9cf5' : role === 'editor' ? '#5cbfa3' : 'var(--ink-secondary)';
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
      style={{ color, border: `1px solid ${color}`, opacity: role === 'viewer' ? 0.85 : 1 }}
    >
      {role === 'owner' && <Crown size={10} />}
      {ROLE_LABEL[role]}
    </span>
  );
}

export function TeamView() {
  const workspaceId = useStarAtlasStore((s) => s.workspaceId);
  const workspaceInfo = useStarAtlasStore((s) => s.workspaceInfo);
  const setWorkspace = useStarAtlasStore((s) => s.setWorkspace);
  const remoteRevision = useStarAtlasStore((s) => s.remoteRevision);
  const setRemoteRevision = useStarAtlasStore((s) => s.setRemoteRevision);
  const showToast = useStarAtlasStore((s) => s.showToast);
  const requestConfirm = useStarAtlasStore((s) => s.requestConfirm);
  const projects = useStarAtlasStore((s) => s.projects);
  const tasks = useStarAtlasStore((s) => s.tasks);
  const notes = useStarAtlasStore((s) => s.notes);

  const loggedIn = !!getToken();
  const [teams, setTeams] = useState<WorkspaceTeam[]>([]);
  const [invites, setInvites] = useState<TeamInvite[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sentInvites, setSentInvites] = useState<SentInvite[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [createName, setCreateName] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [inviteCodeHint, setInviteCodeHint] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<TeamUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [inviteRole, setInviteRole] = useState<Exclude<WorkspaceRole, 'owner'>>('editor');
  const [inviteMessage, setInviteMessage] = useState('');
  const [manualIdentifier, setManualIdentifier] = useState('');
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');

  const selected = useMemo(() => teams.find((t) => t.id === selectedId) ?? null, [teams, selectedId]);
  const myRole = selected?.myRole ?? null;
  const isManager = canManageTeam(myRole);
  const isOwner = myRole === 'owner';
  const inTeamWorkspace = workspaceId.startsWith('team:');

  const refresh = useCallback(async (keepSelection = true) => {
    if (!getToken()) return;
    setLoading(true);
    setError('');
    try {
      const [myTeams, myInvites] = await Promise.all([apiMyTeams(), apiMyInvites()]);
      setTeams(myTeams);
      setInvites(myInvites);
      const current = keepSelection ? selectedId : null;
      const nextId = current && myTeams.some((t) => t.id === current) ? current : myTeams[0]?.id ?? null;
      setSelectedId(nextId);
      if (nextId) {
        const team = myTeams.find((t) => t.id === nextId)!;
        setEditName(team.name);
        setEditDesc(team.description);
        if (canManageTeam(team.myRole)) {
          setSentInvites(await apiTeamSentInvites(team.id));
        } else {
          setSentInvites([]);
        }
      } else {
        setSentInvites([]);
      }
    } catch (err) {
      setError(errText(err));
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => { void refresh(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 邀请链接 /staratlas?invite=CODE 自动填入邀请码
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const code = new URLSearchParams(window.location.search).get('invite');
    if (code && /^[A-Za-z0-9]{8}$/.test(code)) {
      setJoinCode(code.toUpperCase());
      setInviteCodeHint('已识别邀请链接，点击「凭邀请码加入」即可进入团队');
    }
  }, []);

  // 站内用户搜索（防抖）
  useEffect(() => {
    const q = searchQuery.trim();
    if (!selected || !isManager || q.length < 2) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      apiSearchUsers(q)
        .then((users) => { if (!cancelled) setSearchResults(users.filter((u) => !selected.members.some((m) => m.user.id === u.id))); })
        .catch(() => { if (!cancelled) setSearchResults([]); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 280);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [searchQuery, selected, isManager]);

  // 团队工作区轮询远端版本，避免多成员静默覆盖
  const baselineRev = useRef<number | null>(null);
  useEffect(() => {
    if (!inTeamWorkspace || !getToken()) {
      baselineRev.current = null;
      setRemoteRevision(null);
      return;
    }
    let cancelled = false;
    const check = async () => {
      try {
        const res = await apiGetSnapshot(workspaceId);
        if (cancelled) return;
        if (baselineRev.current === null) baselineRev.current = res.revision;
        setRemoteRevision(res.revision > baselineRev.current ? res.revision : null);
      } catch { /* 轮询失败不打断使用 */ }
    };
    void check();
    const timer = window.setInterval(() => void check(), 8000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [inTeamWorkspace, workspaceId, setRemoteRevision]);

  const run = async (fn: () => Promise<void>, successMsg?: string) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      if (successMsg) showToast(successMsg);
    } catch (err) {
      setError(errText(err));
      showToast(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const switchTeam = (team: WorkspaceTeam) => {
    setSelectedId(team.id);
    setEditName(team.name);
    setEditDesc(team.description);
    setCopied(null);
    if (canManageTeam(team.myRole)) void apiTeamSentInvites(team.id).then(setSentInvites).catch(() => setSentInvites([]));
    else setSentInvites([]);
  };

  const enterWorkspace = async (team: WorkspaceTeam) => {
    await run(async () => {
      await setWorkspace(teamWorkspaceId(team.id), {
        id: team.id,
        name: team.name,
        myRole: team.myRole || 'viewer',
        memberCount: team.memberCount,
      });
      showToast(`已进入「${team.name}」共享工作区`);
    });
  };

  const leaveWorkspace = async () => {
    await run(async () => {
      await setWorkspace('default', null);
      showToast('已切回个人工作区');
    });
  };

  const reloadWorkspace = async () => {
    if (!workspaceInfo) return;
    await run(async () => {
      await setWorkspace(workspaceId, workspaceInfo, true);
      baselineRev.current = null;
      setRemoteRevision(null);
      showToast('已拉取团队最新共享数据');
    });
  };

  const copyText = async (text: string, kind: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      showToast(kind === 'code' ? '邀请码已复制' : '邀请链接已复制');
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      showToast('复制失败，请手动选中复制');
    }
  };

  const inviteUsers = async (payload: { identifier?: string; userIds?: string[] }) => {
    if (!selected) return;
    await run(async () => {
      const results = await apiInviteUsers(selected.id, {
        ...payload,
        role: inviteRole,
        message: inviteMessage.trim(),
      });
      const ok = results.filter((r) => r.ok).length;
      const failed = results.filter((r) => !r.ok);
      if (ok) showToast(`已向 ${ok} 位用户发送邀请`);
      if (failed.length) setError(failed.map((f) => `${f.identifier}: ${f.error}`).join('；'));
      setSearchQuery('');
      setManualIdentifier('');
      setInviteMessage('');
      setSentInvites(await apiTeamSentInvites(selected.id));
    });
  };

  const requireLogin = () => {
    if (isDesktopRuntime()) {
      window.dispatchEvent(new CustomEvent('staratlas:login-required'));
      showToast('请先登录官网账号后使用团队功能');
    } else {
      window.location.assign(`/business-login?next=${encodeURIComponent(`${WORKSPACE_PATH}?view=team`)}`);
    }
  };

  if (!loggedIn) {
    return (
      <div className="flex flex-col gap-4">
        <div className="rounded-[var(--radius-lg)] p-8 text-center" style={panelStyle()}>
          <UsersRound size={32} className="mx-auto opacity-60" />
          <h2 className="mt-4 text-lg font-semibold">登录官网账号，组建协作团队</h2>
          <p className="mt-2 text-sm opacity-70">
            团队功能需要官网账号才能邀请成员、共享工作区数据。不登录仍可离线使用个人工作台。
          </p>
          <button
            type="button"
            onClick={requireLogin}
            className="mt-5 rounded-[var(--radius-btn)] px-5 py-2 text-sm font-semibold"
            style={primaryButtonStyle()}
          >
            {isDesktopRuntime() ? '登录并同步' : '前往登录'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 当前工作区状态条 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] px-4 py-3" style={panelStyle()}>
        <div className="flex items-center gap-3">
          <UsersRound size={18} style={{ color: 'var(--accent)' }} />
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold">
              {inTeamWorkspace ? `共享工作区 · ${workspaceInfo?.name || workspaceId.slice(5)}` : '个人工作区'}
              {inTeamWorkspace && workspaceInfo && <RoleBadge role={workspaceInfo.myRole} />}
            </div>
            <div className="mt-0.5 text-[11px] opacity-60">
              {inTeamWorkspace
                ? `${workspaceInfo?.memberCount ?? 0} 位成员 · 项目 ${projects.length} / 任务 ${tasks.length} / 笔记 ${notes.length}${canWriteWorkspace(workspaceInfo?.myRole) ? '' : ' · 只读'}`
                : '仅自己可见，团队共享数据不会混入这里'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {inTeamWorkspace && (
            <>
              <button
                type="button"
                onClick={() => void reloadWorkspace()}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-btn)] px-3 py-1.5 text-xs"
                style={inputStyle()}
              >
                <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> 拉取最新
              </button>
              <button
                type="button"
                onClick={() => void leaveWorkspace()}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-btn)] px-3 py-1.5 text-xs"
                style={inputStyle()}
              >
                <ArrowLeft size={13} /> 返回个人
              </button>
            </>
          )}
        </div>
      </div>

      {inTeamWorkspace && remoteRevision !== null && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] px-4 py-2.5 text-xs"
          style={{ ...panelStyle(), borderColor: 'var(--accent)' }}
        >
          <span>团队共享工作区已有其他成员更新，点击拉取最新数据（拉取会覆盖当前未保存改动）。</span>
          <button type="button" onClick={() => void reloadWorkspace()} className="font-semibold underline">
            立即拉取
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] px-4 py-2 text-xs text-rose-400" style={panelStyle()}>
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}><X size={14} /></button>
        </div>
      )}

      {/* 凭邀请码加入 */}
      <div className="rounded-[var(--radius-lg)] p-4" style={panelStyle()}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">凭邀请码 / 邀请链接加入团队</h3>
            <p className="mt-0.5 text-[11px] opacity-60">{inviteCodeHint || '输入团队分享的 8 位邀请码，加入后默认可编辑共享工作区'}</p>
          </div>
          <div className="flex items-center gap-2">
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
              placeholder="8 位邀请码"
              className="w-32 rounded-[var(--radius-sm)] px-3 py-1.5 font-mono text-xs tracking-widest outline-none"
              style={inputStyle()}
            />
            <button
              type="button"
              disabled={busy || joinCode.length !== 8}
              onClick={() => void run(async () => {
                const res = await apiJoinByCode(joinCode);
                setJoinCode('');
                setInviteCodeHint('');
                await refresh(false);
                setSelectedId(res.team.id);
                showToast(res.alreadyMember ? `你已是「${res.team.name}」成员` : `已加入团队「${res.team.name}」`);
              })}
              className="rounded-[var(--radius-btn)] px-4 py-1.5 text-xs font-semibold disabled:opacity-50"
              style={primaryButtonStyle()}
            >
              凭邀请码加入
            </button>
          </div>
        </div>
      </div>

      {/* 收到的定向邀请 */}
      {invites.length > 0 && (
        <div className="rounded-[var(--radius-lg)] p-4" style={panelStyle()}>
          <h3 className="text-sm font-semibold">待处理的团队邀请（{invites.length}）</h3>
          <div className="mt-3 flex flex-col gap-2">
            {invites.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] px-3 py-2.5"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--hairline-strong)' }}
              >
                <div className="flex items-center gap-2.5">
                  <Avatar user={inv.invitedBy} />
                  <div>
                    <div className="text-xs font-semibold">
                      {inv.invitedBy.username || inv.invitedBy.email} 邀请你加入「{inv.team?.name || '团队'}」
                    </div>
                    <div className="mt-0.5 text-[11px] opacity-60">
                      {inv.message || '一起协作工作台项目与任务'} · 加入后角色：{ROLE_LABEL[inv.role]} · {shortDate(inv.createdAt)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(async () => {
                      const team = await apiAcceptInvite(inv.teamId, inv.id);
                      await refresh(false);
                      setSelectedId(team.id);
                      showToast(`已加入「${team.name}」`);
                    })}
                    className="rounded-[var(--radius-btn)] px-3 py-1.5 text-xs font-semibold"
                    style={primaryButtonStyle()}
                  >
                    接受
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(async () => {
                      await apiRejectInvite(inv.teamId, inv.id);
                      await refresh(false);
                    }, '已拒绝邀请')}
                    className="rounded-[var(--radius-btn)] px-3 py-1.5 text-xs"
                    style={inputStyle()}
                  >
                    拒绝
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* 左侧：我的团队 + 创建团队 */}
        <div className="flex flex-col gap-4">
          <div className="rounded-[var(--radius-lg)] p-4" style={panelStyle()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">我的团队</h3>
              <span className="text-[11px] opacity-60">{loading ? '加载中…' : `${teams.length} 个`}</span>
            </div>
            <div className="mt-3 flex flex-col gap-1.5">
              {teams.length === 0 && (
                <div className="py-6 text-center text-xs opacity-60">还没有加入团队，可以创建一个或凭邀请码加入</div>
              )}
              {teams.map((team) => {
                const active = team.id === selectedId;
                return (
                  <button
                    key={team.id}
                    type="button"
                    onClick={() => switchTeam(team)}
                    className="flex w-full items-center justify-between gap-2 rounded-[var(--radius-md)] px-3 py-2.5 text-left text-xs transition"
                    style={{
                      background: active ? 'var(--bg-elevated)' : 'transparent',
                      border: `1px solid ${active ? 'var(--accent)' : 'transparent'}`,
                      color: 'var(--ink-primary)',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{team.name}</div>
                      <div className="mt-0.5 opacity-60">{team.memberCount} 人 · {ROLE_LABEL[team.myRole || 'viewer']}</div>
                    </div>
                    {team.myRole === 'owner' && <Crown size={13} className="shrink-0 opacity-70" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-[var(--radius-lg)] p-4" style={panelStyle()}>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Plus size={14} /> 创建协作团队</h3>
            <div className="mt-3 flex flex-col gap-2">
              <input
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder="团队名称（2-40 字）"
                className="w-full rounded-[var(--radius-sm)] px-3 py-2 text-xs outline-none"
                style={inputStyle()}
              />
              <input
                value={createDesc}
                onChange={(e) => setCreateDesc(e.target.value)}
                placeholder="简介（选填）"
                className="w-full rounded-[var(--radius-sm)] px-3 py-2 text-xs outline-none"
                style={inputStyle()}
              />
              <button
                type="button"
                disabled={busy || createName.trim().length < 2}
                onClick={() => void run(async () => {
                  const team = await apiCreateTeam(createName.trim(), createDesc.trim());
                  setCreateName('');
                  setCreateDesc('');
                  await refresh(false);
                  setSelectedId(team.id);
                  showToast(`团队「${team.name}」已创建`);
                })}
                className="rounded-[var(--radius-btn)] px-3 py-2 text-xs font-semibold disabled:opacity-50"
                style={primaryButtonStyle()}
              >
                {busy ? <Loader2 size={13} className="animate-spin" /> : '创建团队'}
              </button>
            </div>
          </div>
        </div>

        {/* 右侧：团队管理 */}
        <div className="flex flex-col gap-4">
          {!selected ? (
            <div className="rounded-[var(--radius-lg)] p-10 text-center text-xs opacity-60" style={panelStyle()}>
              选择左侧团队或创建一个团队，即可邀请成员并共享工作台数据
            </div>
          ) : (
            <>
              {/* 团队概览与设置 */}
              <div className="rounded-[var(--radius-lg)] p-4" style={panelStyle()}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold">{selected.name}</h2>
                      {selected.myRole && <RoleBadge role={selected.myRole} />}
                    </div>
                    <p className="mt-1 text-xs opacity-60">{selected.description || '暂无简介'} · 创建于 {shortDate(selected.createdAt)}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void enterWorkspace(selected)}
                      className="inline-flex items-center gap-1.5 rounded-[var(--radius-btn)] px-3.5 py-1.5 text-xs font-semibold"
                      style={primaryButtonStyle()}
                    >
                      进入共享工作区
                    </button>
                    {!isOwner && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void run(async () => {
                          const ok = await requestConfirm({
                            title: `退出团队「${selected.name}」？`,
                            message: '退出后将无法访问该团队的共享工作区，个人工作区数据不受影响。',
                            confirmLabel: '退出', danger: true,
                          });
                          if (ok) {
                            await apiLeaveTeam(selected.id);
                            if (workspaceId === teamWorkspaceId(selected.id)) await setWorkspace('default', null);
                            await refresh(false);
                          }
                        })}
                        className="inline-flex items-center gap-1.5 rounded-[var(--radius-btn)] px-3 py-1.5 text-xs"
                        style={inputStyle()}
                      >
                        <LogOut size={13} /> 退出
                      </button>
                    )}
                  </div>
                </div>

                {isManager && (
                  <div className="mt-4 grid gap-2 border-t pt-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" style={{ borderColor: 'var(--hairline-strong)' }}>
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[11px] font-medium opacity-70">团队名称</span>
                      <input value={editName} onChange={(e) => setEditName(e.target.value)} className="rounded-[var(--radius-sm)] px-3 py-1.5 text-xs outline-none" style={inputStyle()} />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[11px] font-medium opacity-70">团队简介</span>
                      <input value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="rounded-[var(--radius-sm)] px-3 py-1.5 text-xs outline-none" style={inputStyle()} />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
                      <label className="flex items-center gap-2 text-xs opacity-80">
                        <input
                          type="checkbox"
                          checked={selected.settings.allowCodeJoin}
                          disabled={busy}
                          onChange={(e) => void run(async () => {
                            const updated = await apiUpdateTeam(selected.id, { allowCodeJoin: e.target.checked });
                            setTeams((prev) => prev.map((t) => t.id === updated.id ? updated : t));
                          }, e.target.checked ? '已开启邀请码加入' : '已关闭邀请码加入')}
                        />
                        允许凭邀请码 / 链接加入
                      </label>
                      <button
                        type="button"
                        disabled={busy || editName.trim().length < 2}
                        onClick={() => void run(async () => {
                          const updated = await apiUpdateTeam(selected.id, { name: editName.trim(), description: editDesc.trim() });
                          setTeams((prev) => prev.map((t) => t.id === updated.id ? updated : t));
                          if (workspaceInfo?.id === updated.id) {
                            await setWorkspace(workspaceId, { ...workspaceInfo, name: updated.name }, true);
                          }
                          showToast('团队信息已更新');
                        })}
                        className="rounded-[var(--radius-btn)] px-3 py-1.5 text-xs font-semibold"
                        style={primaryButtonStyle()}
                      >
                        保存信息
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 邀请成员 */}
              <div className="rounded-[var(--radius-lg)] p-4" style={panelStyle()}>
                <div className="flex items-center gap-1.5">
                  <UserPlus size={15} style={{ color: 'var(--accent)' }} />
                  <h3 className="text-sm font-semibold">邀请成员</h3>
                </div>

                {/* 邀请码与链接 */}
                <div className="mt-3 rounded-[var(--radius-md)] p-3" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--hairline-strong)' }}>
                  <div className="flex items-center gap-2 text-[11px] opacity-70">
                    <Link2 size={12} /> 邀请码 / 分享链接
                    {!selected.settings.allowCodeJoin && <span className="text-amber-400">（已关闭）</span>}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <code className="rounded-[var(--radius-sm)] px-3 py-1.5 font-mono text-sm tracking-[0.2em]" style={{ background: 'var(--bg-surface)', color: 'var(--ink-primary)' }}>
                      {selected.inviteCode}
                    </code>
                    <button type="button" onClick={() => void copyText(selected.inviteCode, 'code')} className="inline-flex items-center gap-1 rounded-[var(--radius-btn)] px-3 py-1.5 text-xs" style={inputStyle()}>
                      {copied === 'code' ? <Check size={13} /> : <Copy size={13} />} 复制邀请码
                    </button>
                    <button type="button" onClick={() => void copyText(inviteLink(selected.inviteCode), 'link')} className="inline-flex items-center gap-1 rounded-[var(--radius-btn)] px-3 py-1.5 text-xs" style={inputStyle()}>
                      {copied === 'link' ? <Check size={13} /> : <Link2 size={13} />} 复制邀请链接
                    </button>
                    {isManager && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void run(async () => {
                          const code = await apiRotateCode(selected.id);
                          setTeams((prev) => prev.map((t) => t.id === selected.id ? { ...t, inviteCode: code } : t));
                          showToast('邀请码已重置，旧链接已失效');
                        })}
                        className="inline-flex items-center gap-1 rounded-[var(--radius-btn)] px-3 py-1.5 text-xs opacity-70 hover:opacity-100"
                        style={inputStyle()}
                      >
                        <RefreshCw size={12} /> 重置
                      </button>
                    )}
                  </div>
                </div>

                {isManager ? (
                  <div className="mt-3 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] opacity-70">邀请角色</span>
                      <select
                        value={inviteRole}
                        onChange={(e) => setInviteRole(e.target.value as Exclude<WorkspaceRole, 'owner'>)}
                        className="rounded-[var(--radius-sm)] px-2 py-1 text-xs outline-none"
                        style={inputStyle()}
                      >
                        {ASSIGNABLE.filter((r) => r !== 'admin' || isOwner).map((r) => (
                          <option key={r} value={r}>{ROLE_LABEL[r]} · {ROLE_HINT[r]}</option>
                        ))}
                      </select>
                    </div>

                    {/* 站内搜索发现 */}
                    <div>
                      <div className="relative">
                        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                        <input
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="搜索站内用户昵称、邮箱或 UID"
                          className="w-full rounded-[var(--radius-sm)] py-2 pl-9 pr-3 text-xs outline-none"
                          style={inputStyle()}
                        />
                      </div>
                      {searchQuery.trim().length >= 2 && (
                        <div className="mt-2 flex max-h-44 flex-col gap-1 overflow-auto" style={panelStyle()}>
                          {searching && <div className="px-3 py-2 text-[11px] opacity-60">搜索中…</div>}
                          {!searching && searchResults.length === 0 && <div className="px-3 py-2 text-[11px] opacity-60">未找到可邀请的用户</div>}
                          {searchResults.map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              disabled={busy}
                              onClick={() => void inviteUsers({ userIds: [u.id] })}
                              className="flex items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:opacity-80"
                            >
                              <div className="flex items-center gap-2">
                                <Avatar user={u} size={24} />
                                <span className="font-medium">{u.username || u.email}</span>
                                <span className="opacity-50">{u.email}</span>
                              </div>
                              <span className="shrink-0 font-semibold" style={{ color: 'var(--accent)' }}>邀请</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 邮箱 / 用户名 / UID 直邀 */}
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={manualIdentifier}
                        onChange={(e) => setManualIdentifier(e.target.value)}
                        placeholder="输入邮箱 / 用户名 / TCG UID 直邀"
                        className="min-w-[220px] flex-1 rounded-[var(--radius-sm)] px-3 py-2 text-xs outline-none"
                        style={inputStyle()}
                      />
                      <input
                        value={inviteMessage}
                        onChange={(e) => setInviteMessage(e.target.value)}
                        placeholder="邀请留言（选填）"
                        className="min-w-[160px] flex-1 rounded-[var(--radius-sm)] px-3 py-2 text-xs outline-none"
                        style={inputStyle()}
                      />
                      <button
                        type="button"
                        disabled={busy || !manualIdentifier.trim()}
                        onClick={() => void inviteUsers({ identifier: manualIdentifier.trim() })}
                        className="rounded-[var(--radius-btn)] px-4 py-2 text-xs font-semibold disabled:opacity-50"
                        style={primaryButtonStyle()}
                      >
                        发送邀请
                      </button>
                    </div>

                    {sentInvites.length > 0 && (
                      <div className="border-t pt-3" style={{ borderColor: 'var(--hairline-strong)' }}>
                        <div className="text-[11px] font-medium opacity-70">已发出的邀请</div>
                        <div className="mt-2 flex flex-col gap-1">
                          {sentInvites.slice(0, 10).map((inv) => (
                            <div key={inv.id} className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2">
                                <Avatar user={inv.invitedUser} size={20} />
                                <span>{inv.invitedUser.username || inv.invitedUser.email}</span>
                                <span className="opacity-50">{ROLE_LABEL[inv.role]} · {shortDate(inv.createdAt)}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="opacity-60">
                                  {inv.status === 'pending' ? '待接受' : inv.status === 'accepted' ? '已加入' : inv.status === 'rejected' ? '已拒绝' : '已撤回'}
                                </span>
                                {inv.status === 'pending' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void run(async () => {
                                      await apiCancelInvite(selected.id, inv.id);
                                      setSentInvites(await apiTeamSentInvites(selected.id));
                                    }, '邀请已撤回')}
                                    className="opacity-60 hover:text-rose-400 hover:opacity-100"
                                  >
                                    <X size={13} />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-3 text-xs opacity-60">只有团队所有者或管理员可以邀请成员；你可以复制上方邀请码分享给他人。</p>
                )}
              </div>

              {/* 成员管理 */}
              <div className="rounded-[var(--radius-lg)] p-4" style={panelStyle()}>
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Shield size={15} /> 团队成员（{selected.members.length}）</h3>
                  {isOwner && (
                    <span className="text-[11px] opacity-60">所有者可转让或解散团队</span>
                  )}
                </div>
                <div className="mt-3 flex flex-col gap-2">
                  {selected.members.map((m) => {
                    const canEditMember = isManager && m.role !== 'owner' && (m.role !== 'admin' || isOwner);
                    return (
                      <div
                        key={m.user.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] px-3 py-2"
                        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--hairline-strong)' }}
                      >
                        <div className="flex items-center gap-2.5">
                          <Avatar user={m.user} />
                          <div>
                            <div className="text-xs font-semibold">{m.user.username || m.user.email}</div>
                            <div className="text-[11px] opacity-55">{m.user.email} · {shortDate(m.joinedAt)} 加入</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {canEditMember ? (
                            <select
                              value={m.role}
                              disabled={busy}
                              onChange={(e) => void run(async () => {
                                const updated = await apiChangeMemberRole(selected.id, m.user.id, e.target.value as Exclude<WorkspaceRole, 'owner'>);
                                setTeams((prev) => prev.map((t) => t.id === updated.id ? updated : t));
                                showToast('成员角色已更新');
                              })}
                              className="rounded-[var(--radius-sm)] px-2 py-1 text-[11px] outline-none"
                              style={inputStyle()}
                            >
                              {ASSIGNABLE.filter((r) => r !== 'admin' || isOwner).map((r) => (
                                <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                              ))}
                            </select>
                          ) : (
                            <RoleBadge role={m.role} />
                          )}
                          {isOwner && m.role !== 'owner' && (
                            <button
                              type="button"
                              disabled={busy}
                              title="转让所有权"
                              onClick={() => void run(async () => {
                                const ok = await requestConfirm({
                                  title: `把团队所有权转让给「${m.user.username || m.user.email}」？`,
                                  message: '转让后你将变为管理员，不能解散团队。',
                                  confirmLabel: '确认转让',
                                });
                                if (!ok) return;
                                const updated = await apiTransferOwner(selected.id, m.user.id);
                                setTeams((prev) => prev.map((t) => t.id === updated.id ? updated : t));
                                showToast('团队所有权已转让');
                              })}
                              className="rounded-[var(--radius-btn)] px-2 py-1 text-[11px] opacity-70 hover:opacity-100"
                              style={inputStyle()}
                            >
                              转让
                            </button>
                          )}
                          {isManager && m.role !== 'owner' && (
                            <button
                              type="button"
                              disabled={busy}
                              title="移除成员"
                              onClick={() => void run(async () => {
                                const ok = await requestConfirm({
                                  title: `移除成员「${m.user.username || m.user.email}」？`,
                                  message: '该成员将无法继续访问团队共享工作区。',
                                  confirmLabel: '移除', danger: true,
                                });
                                if (!ok) return;
                                await apiRemoveMember(selected.id, m.user.id);
                                await refresh();
                                showToast('成员已移除');
                              })}
                              className="rounded-[var(--radius-btn)] p-1.5 opacity-60 hover:text-rose-400 hover:opacity-100"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {isOwner && (
                  <div className="mt-4 border-t pt-3" style={{ borderColor: 'var(--hairline-strong)' }}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(async () => {
                        const ok = await requestConfirm({
                          title: `解散团队「${selected.name}」？`,
                          message: '团队共享工作区与全部邀请记录将被删除，成员的个人工作区不受影响。',
                          confirmLabel: '解散团队', danger: true,
                        });
                        if (!ok) return;
                        await apiDeleteTeam(selected.id);
                        if (workspaceId === teamWorkspaceId(selected.id)) await setWorkspace('default', null);
                        await refresh(false);
                        showToast('团队已解散');
                      })}
                      className="inline-flex items-center gap-1.5 rounded-[var(--radius-btn)] px-3 py-1.5 text-xs text-rose-400"
                      style={inputStyle()}
                    >
                      <Trash2 size={13} /> 解散团队
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
