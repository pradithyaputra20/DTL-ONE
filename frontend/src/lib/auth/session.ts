import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import {
  getLaravelApiUrl,
  getSessionSecret,
  isExternalLaravelBackendEnabled,
  isServerlessReadOnlyEnv,
  shouldUseSecureCookie,
} from '@/lib/config/runtime';
import { getDb } from '@/lib/db/client';
import type { SessionUser, UserRole, WorkspaceSummary } from '@/types/finance';

export const SESSION_COOKIE_NAME = 'dtl_one_session';
const SESSION_TTL_DAYS = 7;

interface SignedSessionPayload {
  sid: string;
  uid: number;
  email: string;
  wsId: number | null;
  iat: number;
  exp: number;
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function signPayload(payloadB64: string): string {
  return createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
}

function buildSignedSessionToken(payload: SignedSessionPayload): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayload(payloadB64);
  return `v1.${payloadB64}.${sig}`;
}

export function verifySignedSessionToken(token: string): SignedSessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const [, payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return null;

  const expectedSig = signPayload(payloadB64);
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Partial<SignedSessionPayload>;
    if (
      typeof parsed.sid !== 'string' ||
      !Number.isInteger(parsed.uid) ||
      Number(parsed.uid) <= 0 ||
      typeof parsed.email !== 'string' ||
      !parsed.email ||
      typeof parsed.iat !== 'number' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= Date.now()) {
      return null;
    }
    return {
      sid: parsed.sid,
      uid: Number(parsed.uid),
      email: parsed.email,
      wsId: typeof parsed.wsId === 'number' && parsed.wsId > 0 ? parsed.wsId : null,
      iat: parsed.iat,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function createSession(
  userId: number,
  activeWorkspaceId?: number,
  db?: DatabaseSync,
  options?: { rememberMe?: boolean }
): { token: string; expiresAt: string } {
  const database = db ?? getDb();
  const userRow = database
    .prepare('SELECT email FROM users WHERE id = ? AND status = ?')
    .get(userId, 'active') as { email: string } | undefined;
  if (!userRow) {
    throw new Error('Cannot create session for inactive or missing user');
  }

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

  const nowMs = Date.now();
  const ttlDays = options?.rememberMe ? 30 : SESSION_TTL_DAYS;
  const expMs = nowMs + ttlDays * 86400_000;
  const expiresAt = new Date(expMs).toISOString();
  const token = buildSignedSessionToken({
    sid: randomBytes(16).toString('hex'),
    uid: userId,
    email: userRow.email.toLowerCase(),
    wsId: wsId ?? null,
    iat: nowMs,
    exp: expMs,
  });

  database.prepare(`
    INSERT INTO sessions (token_hash, user_id, active_workspace_id, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(hashSessionToken(token), userId, wsId ?? null, expiresAt, new Date(nowMs).toISOString());

  return { token, expiresAt };
}

export function loadUserWithWorkspaces(
  userId: number,
  preferredWorkspaceId: number | null,
  db?: DatabaseSync
): SessionUser | null {
  const database = db ?? getDb();
  const row = database
    .prepare(`
      SELECT u.id, u.name, u.first_name, u.last_name, u.phone, u.username,
             u.email, u.email_verified_at, u.role, u.requested_role, u.role_approval_status, u.status,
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
    firstName: row.first_name ? String(row.first_name) : undefined,
    lastName: row.last_name ? String(row.last_name) : undefined,
    phone: row.phone ? String(row.phone) : null,
    username: row.username ? String(row.username) : null,
    email: String(row.email),
    emailVerified: Boolean(row.email_verified_at),
    role: String(row.role) as UserRole,
    requestedRole: row.requested_role ? String(row.requested_role) : null,
    roleApprovalStatus: (row.role_approval_status as SessionUser['roleApprovalStatus']) ?? 'approved',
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

  if (token.startsWith('v1.')) {
    const payload = verifySignedSessionToken(token);
    if (!payload) return null;

    const sess = database
      .prepare('SELECT active_workspace_id, expires_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as { active_workspace_id: number | null; expires_at: string } | undefined;

    if (sess && new Date(sess.expires_at).getTime() <= Date.now()) {
      return null;
    }

    // In persistent local mode, enforce DB session row existence so logout/revocation is immediate.
    // In ephemeral serverless mode (Vercel /tmp), containers do not share SQLite files, so accept
    // cryptographically verified signed tokens after confirming the user is still active in this container.
    if (!isServerlessReadOnlyEnv() && !sess) {
      return null;
    }

    const userCheck = database
      .prepare('SELECT id, email, status FROM users WHERE id = ?')
      .get(payload.uid) as { id: number; email: string; status: string } | undefined;
    if (!userCheck || userCheck.status !== 'active') return null;
    if (userCheck.email.toLowerCase() !== payload.email.toLowerCase()) return null;

    const preferredWs = sess?.active_workspace_id ?? payload.wsId;
    return loadUserWithWorkspaces(payload.uid, preferredWs, database);
  }

  // Legacy opaque token lookup for existing local sessions.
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
): { ok: boolean; rotatedToken?: string; expiresAt?: string } {
  const database = db ?? getDb();
  const membership = database
    .prepare(`SELECT 1 FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND status = 'active'`)
    .get(workspaceId, userId);
  if (!membership) return { ok: false };

  const oldHash = hashSessionToken(token);
  if (token.startsWith('v1.')) {
    const verified = verifySignedSessionToken(token);
    if (verified && verified.uid === userId) {
      const rotatedToken = buildSignedSessionToken({
        ...verified,
        wsId: workspaceId,
      });
      const expiresAt = new Date(verified.exp).toISOString();
      database.prepare('DELETE FROM sessions WHERE token_hash = ? AND user_id = ?').run(oldHash, userId);
      database.prepare(`
        INSERT OR REPLACE INTO sessions (token_hash, user_id, active_workspace_id, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(hashSessionToken(rotatedToken), userId, workspaceId, expiresAt, new Date().toISOString());
      return { ok: true, rotatedToken, expiresAt };
    }
  }

  database.prepare(`UPDATE sessions SET active_workspace_id = ? WHERE token_hash = ? AND user_id = ?`).run(
    workspaceId,
    oldHash,
    userId
  );
  return { ok: true };
}

export function destroySession(token: string | undefined, db?: DatabaseSync): void {
  if (!token) return;
  const database = db ?? getDb();
  const tokenHash = hashSessionToken(token);
  if (isServerlessReadOnlyEnv() && token.startsWith('v1.')) {
    const verified = verifySignedSessionToken(token);
    if (verified) {
      // Keep a tombstone row so replaying a logged-out signed token is rejected immediately
      // while still allowing valid signed tokens issued by sibling serverless containers.
      database.prepare(`
        INSERT OR REPLACE INTO sessions (token_hash, user_id, active_workspace_id, expires_at, created_at)
        VALUES (?, ?, NULL, ?, ?)
      `).run(tokenHash, verified.uid, new Date(0).toISOString(), new Date().toISOString());
      return;
    }
  }
  database.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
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
  const expires = new Date(expiresAt);
  const maxAge = Math.max(0, Math.floor((expires.getTime() - Date.now()) / 1000));
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: shouldUseSecureCookie(),
    path: '/',
    expires,
    maxAge,
  };
}

export function clearCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: shouldUseSecureCookie(),
    path: '/',
    expires: new Date(0),
    maxAge: 0,
  };
}
