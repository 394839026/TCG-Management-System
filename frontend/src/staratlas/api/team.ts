/**
 * 沉星工作台协作团队 API（复用官网统一登录态与 /api/workspace-teams）
 */
import { apiRequest, type WorkspaceRole } from './client';

export type { WorkspaceRole };

export interface TeamUser {
  id: string;
  username: string;
  email: string;
  avatar: string;
}

export interface TeamMember {
  user: TeamUser;
  role: WorkspaceRole;
  joinedAt: string;
}

export interface WorkspaceTeam {
  id: string;
  name: string;
  description: string;
  owner: TeamUser;
  inviteCode: string;
  settings: { allowCodeJoin: boolean; maxMembers: number };
  createdAt: string;
  updatedAt: string;
  memberCount: number;
  myRole: WorkspaceRole | null;
  members: TeamMember[];
}

export interface TeamInvite {
  id: string;
  teamId: string;
  team: { id: string; name: string; description: string } | null;
  invitedBy: TeamUser;
  message: string;
  role: Exclude<WorkspaceRole, 'owner'>;
  createdAt: string;
}

export interface SentInvite {
  id: string;
  invitedUser: TeamUser;
  invitedBy: TeamUser;
  message: string;
  role: Exclude<WorkspaceRole, 'owner'>;
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled';
  createdAt: string;
  respondedAt?: string | null;
}

export interface InviteResult {
  identifier: string;
  ok: boolean;
  error?: string;
  inviteId?: string;
  user?: TeamUser;
}

function post<T>(path: string, body?: unknown): Promise<T> {
  return apiRequest<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
}

function put<T>(path: string, body?: unknown): Promise<T> {
  return apiRequest<T>(path, { method: 'PUT', body: body === undefined ? undefined : JSON.stringify(body) });
}

function del<T>(path: string): Promise<T> {
  return apiRequest<T>(path, { method: 'DELETE' });
}

export function teamWorkspaceId(teamId: string): string {
  return `team:${teamId}`;
}

export function inviteLink(code: string): string {
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  return `${origin}/staratlas?invite=${encodeURIComponent(code)}`;
}

export async function apiSearchUsers(q: string): Promise<TeamUser[]> {
  const res = await apiRequest<{ users: TeamUser[] }>(`/workspace-teams/users/search?q=${encodeURIComponent(q)}`);
  return res.users || [];
}

export async function apiMyTeams(): Promise<WorkspaceTeam[]> {
  const res = await apiRequest<{ teams: WorkspaceTeam[] }>('/workspace-teams/my');
  return res.teams || [];
}

export async function apiMyInvites(): Promise<TeamInvite[]> {
  const res = await apiRequest<{ invites: TeamInvite[] }>('/workspace-teams/invites');
  return res.invites || [];
}

export async function apiCreateTeam(name: string, description = ''): Promise<WorkspaceTeam> {
  const res = await post<{ team: WorkspaceTeam }>('/workspace-teams', { name, description });
  return res.team;
}

export async function apiGetTeam(id: string): Promise<WorkspaceTeam> {
  const res = await apiRequest<{ team: WorkspaceTeam }>(`/workspace-teams/${encodeURIComponent(id)}`);
  return res.team;
}

export async function apiUpdateTeam(id: string, patch: { name?: string; description?: string; allowCodeJoin?: boolean }): Promise<WorkspaceTeam> {
  const body: Record<string, unknown> = {};
  if (patch.name !== undefined) body.name = patch.name;
  if (patch.description !== undefined) body.description = patch.description;
  if (patch.allowCodeJoin !== undefined) body.settings = { allowCodeJoin: patch.allowCodeJoin };
  const res = await put<{ team: WorkspaceTeam }>(`/workspace-teams/${encodeURIComponent(id)}`, body);
  return res.team;
}

export async function apiDeleteTeam(id: string): Promise<void> {
  await del<{ success: boolean }>(`/workspace-teams/${encodeURIComponent(id)}`);
}

export async function apiJoinByCode(code: string): Promise<{ team: WorkspaceTeam; alreadyMember: boolean }> {
  return post<{ team: WorkspaceTeam; alreadyMember: boolean }>('/workspace-teams/join-by-code', { code });
}

export async function apiTeamSentInvites(id: string): Promise<SentInvite[]> {
  const res = await apiRequest<{ invites: SentInvite[] }>(`/workspace-teams/${encodeURIComponent(id)}/invites`);
  return res.invites || [];
}

export async function apiInviteUsers(
  id: string,
  payload: { identifier?: string; userIds?: string[]; message?: string; role?: Exclude<WorkspaceRole, 'owner'> },
): Promise<InviteResult[]> {
  const res = await post<{ results: InviteResult[] }>(`/workspace-teams/${encodeURIComponent(id)}/invites`, payload);
  return res.results || [];
}

export async function apiCancelInvite(id: string, inviteId: string): Promise<void> {
  await del<{ success: boolean }>(`/workspace-teams/${encodeURIComponent(id)}/invites/${encodeURIComponent(inviteId)}`);
}

export async function apiAcceptInvite(id: string, inviteId: string): Promise<WorkspaceTeam> {
  const res = await post<{ team: WorkspaceTeam }>(`/workspace-teams/${encodeURIComponent(id)}/invites/${encodeURIComponent(inviteId)}/accept`);
  return res.team;
}

export async function apiRejectInvite(id: string, inviteId: string): Promise<void> {
  await post<{ success: boolean }>(`/workspace-teams/${encodeURIComponent(id)}/invites/${encodeURIComponent(inviteId)}/reject`);
}

export async function apiRotateCode(id: string): Promise<string> {
  const res = await post<{ inviteCode: string }>(`/workspace-teams/${encodeURIComponent(id)}/rotate-code`);
  return res.inviteCode;
}

export async function apiChangeMemberRole(id: string, userId: string, role: Exclude<WorkspaceRole, 'owner'>): Promise<WorkspaceTeam> {
  const res = await put<{ team: WorkspaceTeam }>(`/workspace-teams/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}/role`, { role });
  return res.team;
}

export async function apiRemoveMember(id: string, userId: string): Promise<void> {
  await del<{ success: boolean }>(`/workspace-teams/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`);
}

export async function apiLeaveTeam(id: string): Promise<void> {
  await post<{ success: boolean }>(`/workspace-teams/${encodeURIComponent(id)}/leave`);
}

export async function apiTransferOwner(id: string, newOwnerId: string): Promise<WorkspaceTeam> {
  const res = await post<{ team: WorkspaceTeam }>(`/workspace-teams/${encodeURIComponent(id)}/transfer`, { newOwnerId });
  return res.team;
}

export const ROLE_LABEL: Record<WorkspaceRole, string> = {
  owner: '所有者',
  admin: '管理员',
  editor: '可编辑',
  viewer: '只读',
};

export const ROLE_HINT: Record<WorkspaceRole, string> = {
  owner: '管理成员与设置、解散或转让团队，可编辑共享工作区',
  admin: '邀请与管理成员、重置邀请码，可编辑共享工作区',
  editor: '查看与编辑团队共享的项目、任务、笔记等工作区数据',
  viewer: '只能查看团队共享工作区，不能修改数据',
};

export function canManageTeam(role: WorkspaceRole | null | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

export function canWriteWorkspace(role: WorkspaceRole | null | undefined): boolean {
  return role !== null && role !== undefined && role !== 'viewer';
}
