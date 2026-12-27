import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import { getLaravelApiUrl, isExternalLaravelBackendEnabled } from '@/lib/config/runtime';
import { getDb } from '@/lib/db/client';
import type { SessionUser, UserRole, WorkspaceSummary } from '@/types/finance';

export const SESSION_COOKIE_NAME = 'dtl_one_session';
const SESSION_TTL_DAYS = 7;

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createSession(
  userId: number,
  activeWorkspaceId?: number,
  db?: DatabaseSync
): { token: string; expiresAt: string } {
  const database = db ?? getDb();
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_DAYS * 86400_000);

  let wsId = activeWorkspaceId;
  if (!wsId) {
    const first = database
      .prepare(`
        SELECT workspace_id FROM workspace_members
        WHERE user_id = ? AND status = 'active'
        ORDER BY workspace_id ASC LIMIT 1
      `)
      .get(userId) as { workspace_id: number } | undefined;
    wsId = first?.workspace_id;
  }

  database.prepare(`
    INSERT INTO sessions (token_hash, user_id, active_workspace_id, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(tokenHash, userId, wsId ?? null, expires.toISOString(), now.toISOString());

  return { token, expiresAt: expires.toISOString() };
}

export function loadUserWithWorkspaces(
  userId: number,
  preferredWorkspaceId: number | null,
  db?: DatabaseSync
): SessionUser | null {
  const database = db ?? getDb();
  const row = database
    .prepare(`
      SELECT u.id, u.name, u.email, u.role, u.status,
             s.default_currency, s.timezone, s.date_format, s.theme, s.hide_balance, s.payday_day
      FROM users u
      LEFT JOIN user_settings s ON s.user_id = u.id
      WHERE u.id = ?
    `)
    .get(userId) as Record<string, unknown> | undefined;

  if (!row || row.status !== 'active') return null;

  const workspaceRows = database
    .prepare(`
      SELECT w.id, w.name, w.type, w.owner_user_id, w.default_currency, m.role
      FROM workspaces w
      JOIN workspace_members m ON m.workspace_id = w.id
      WHERE m.user_id = ? AND m.status = 'active'
      ORDER BY w.id ASC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const workspaces: WorkspaceSummary[] = workspaceRows.map((w) => ({
    id: Number(w.id),
    name: String(w.name),
    type: String(w.type) as WorkspaceSummary['type'],
    ownerUserId: Number(w.owner_user_id),
    defaultCurrency: String(w.default_currency),
    role: String(w.role) as UserRole,
  }));

  const validActive =
    preferredWorkspaceId && workspaces.some((w) => w.id === preferredWorkspaceId)
      ? preferredWorkspaceId
      : workspaces[0]?.id ?? 0;

  return {
    id: Number(row.id),
    name: String(row.name),
    email: String(row.email),
    role: String(row.role) as UserRole,
    status: String(row.status) as 'active' | 'inactive',
    defaultCurrency: String(row.default_currency ?? 'IDR'),
    timezone: String(row.timezone ?? 'Asia/Jakarta'),
    dateFormat: String(row.date_format ?? 'DD/MM/YYYY'),
    theme: row.theme === 'dark' ? 'dark' : 'light',
    hideBalance: Boolean(row.hide_balance),
    paydayDay: Number(row.payday_day ?? 25),
    activeWorkspaceId: validActive,
    workspaces,
  };
}

export function getSessionUserFromToken(
  token: string | undefined,
  db?: DatabaseSync
): SessionUser | null {
  if (!token) return null;
  const database = db ?? getDb();
  const tokenHash = hashSessionToken(token);
  const sess = database
    .prepare(`
      SELECT user_id, active_workspace_id, expires_at
      FROM sessions
      WHERE token_hash = ?
    `)
    .get(tokenHash) as { user_id: number; active_workspace_id: number | null; expires_at: string } | undefined;

  if (!sess) return null;
  if (new Date(sess.expires_at).getTime() <= Date.now()) {
    database.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return loadUserWithWorkspaces(sess.user_id, sess.active_workspace_id, database);
}

export function getSessionUserFromRequest(req: NextRequest): SessionUser | null {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return getSessionUserFromToken(token);
}

export async function getSessionUserServer(): Promise<SessionUser | null> {
  const cookieStore = await cookies();

  if (isExternalLaravelBackendEnabled()) {
    const laravelBase = getLaravelApiUrl();
    const cookieHeader = cookieStore.toString();
    if (!laravelBase || !cookieHeader) return null;
    try {
      const res = await fetch(`${laravelBase}/auth/me`, {
        headers: {
          cookie: cookieHeader,
          accept: 'application/json',
        },
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: SessionUser;
      } | null;
      return payload?.success && payload.data ? payload.data : null;
    } catch {
      return null;
    }
  }

  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return getSessionUserFromToken(token);
}

export function setActiveWorkspaceForToken(
  token: string,
  workspaceId: number,
  userId: number,
  db?: DatabaseSync
): boolean {
  const database = db ?? getDb();
  const membership = database
    .prepare(`SELECT 1 FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND status = 'active'`)
    .get(workspaceId, userId);
  if (!membership) return false;
  database.prepare(`UPDATE sessions SET active_workspace_id = ? WHERE token_hash = ? AND user_id = ?`).run(
    workspaceId,
    hashSessionToken(token),
    userId
  );
  return true;
}

export function destroySession(token: string | undefined, db?: DatabaseSync): void {
  if (!token) return;
  const database = db ?? getDb();
  database.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(token));
}

export function destroyAllUserSessions(userId: number, db?: DatabaseSync): void {
  const database = db ?? getDb();
  database.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

export function assertWorkspaceMember(
  user: SessionUser,
  requestedWorkspaceId?: number | null,
  db?: DatabaseSync
): { workspaceId: number; role: UserRole } | null {
  const database = db ?? getDb();
  const targetId = requestedWorkspaceId && requestedWorkspaceId > 0 ? requestedWorkspaceId : user.activeWorkspaceId;
  const row = database
    .prepare(`SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND status = 'active'`)
    .get(targetId, user.id) as { role: string } | undefined;
  if (!row) return null;
  return { workspaceId: targetId, role: row.role as UserRole };
}

export function cookieOptions(expiresAt: string) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production' && process.env.ALLOW_INSECURE_COOKIE !== 'true',
    path: '/',
    expires: new Date(expiresAt),
  };
}
