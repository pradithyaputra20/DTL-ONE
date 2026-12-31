import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import {
  getLaravelApiUrl,
  getSessionSecret,
  isExternalLaravelBackendEnabled,
  isServerlessReadOnlyEnv,
  shouldUseSecureCookie,
} from '@/lib/config/runtime';
import { getDb, type DbClient } from '@/lib/db/client';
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

export async function createSession(
  userId: number,
  activeWorkspaceId?: number,
  db?: DbClient,
  options?: { rememberMe?: boolean }
): Promise<{ token: string; expiresAt: string }> {
  const database = db ?? (await getDb());
  const userRow = await database.get<{ email: string; role: string }>(
    'SELECT email, role FROM users WHERE id = ? AND status = ?',
    userId,
    'active'
  );
  if (!userRow) {
    throw new Error('Cannot create session for inactive or missing user');
  }

  let wsId = activeWorkspaceId;
  if (!wsId) {
    const first = await database.get<{ workspace_id: number }>(
      `
        SELECT workspace_id FROM workspace_members
        WHERE user_id = ? AND status = 'active'
        ORDER BY workspace_id ASC LIMIT 1
      `,
      userId
    );
    wsId = first?.workspace_id;
    if (!wsId && userRow.role === 'super_admin') {
      const anyWs = await database.get<{ workspace_id: number }>(
        'SELECT id AS workspace_id FROM workspaces ORDER BY id ASC LIMIT 1'
      );
      wsId = anyWs?.workspace_id;
    }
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

  await database.run(
    `
      INSERT INTO sessions (token_hash, user_id, active_workspace_id, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?)
    `,
    hashSessionToken(token),
    userId,
    wsId ?? null,
    expiresAt,
    new Date(nowMs).toISOString()
  );

  return { token, expiresAt };
}

export async function loadUserWithWorkspaces(
  userId: number,
  preferredWorkspaceId: number | null,
  db?: DbClient
): Promise<SessionUser | null> {
  const database = db ?? (await getDb());
  const row = await database.get<Record<string, unknown>>(
    `
      SELECT u.id, u.name, u.first_name, u.last_name, u.phone, u.username,
             u.email, u.email_verified_at, u.role, u.requested_role, u.role_approval_status, u.status,
             s.default_currency, s.timezone, s.date_format, s.language, s.theme, s.hide_balance, s.payday_day
      FROM users u
      LEFT JOIN user_settings s ON s.user_id = u.id
      WHERE u.id = ?
    `,
    userId
  );

  if (!row || row.status !== 'active') return null;
  // Unapproved or rejected Admin accounts cannot hold an active session.
  if (row.role === 'admin' && row.role_approval_status && row.role_approval_status !== 'approved') {
    return null;
  }

  const workspaceRows =
    row.role === 'super_admin'
      ? await database.all<Record<string, unknown>>(
          `
            SELECT w.id, w.name, w.type, w.owner_user_id, w.default_currency, COALESCE(m.role, 'super_admin') AS role
            FROM workspaces w
            LEFT JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = ? AND m.status = 'active'
            ORDER BY w.id ASC
          `,
          userId
        )
      : await database.all<Record<string, unknown>>(
          `
            SELECT w.id, w.name, w.type, w.owner_user_id, w.default_currency, m.role
            FROM workspaces w
            JOIN workspace_members m ON m.workspace_id = w.id
            WHERE m.user_id = ? AND m.status = 'active'
            ORDER BY w.id ASC
          `,
          userId
        );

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
    language: row.language === 'id' ? 'id' : 'en',
    theme: row.theme === 'dark' ? 'dark' : 'light',
    hideBalance: Boolean(row.hide_balance),
    paydayDay: Number(row.payday_day ?? 25),
    activeWorkspaceId: validActive,
    workspaces,
  };
}

export async function getSessionUserFromToken(
  token: string | undefined,
  db?: DbClient
): Promise<SessionUser | null> {
  if (!token) return null;
  const database = db ?? (await getDb());
  const tokenHash = hashSessionToken(token);

  if (token.startsWith('v1.')) {
    const payload = verifySignedSessionToken(token);
    if (!payload) return null;

    const sess = await database.get<{ active_workspace_id: number | null; expires_at: string }>(
      'SELECT active_workspace_id, expires_at FROM sessions WHERE token_hash = ?',
      tokenHash
    );

    if (sess && new Date(sess.expires_at).getTime() <= Date.now()) {
      return null;
    }

    // With shared Turso or persistent local DB, enforce session row existence so logout/revocation is immediate.
    // Only ephemeral serverless /tmp fallback trusts signed tokens without a local row.
    const mustVerifySessionRow = database.isRemote || !isServerlessReadOnlyEnv();
    if (mustVerifySessionRow && !sess) {
      return null;
    }

    const userCheck = await database.get<{ id: number; email: string; status: string }>(
      'SELECT id, email, status FROM users WHERE id = ?',
      payload.uid
    );
    if (!userCheck || userCheck.status !== 'active') return null;
    if (userCheck.email.toLowerCase() !== payload.email.toLowerCase()) return null;

    const preferredWs = sess?.active_workspace_id ?? payload.wsId;
    return loadUserWithWorkspaces(payload.uid, preferredWs, database);
  }

  // Legacy opaque token lookup for existing local sessions.
  const sess = await database.get<{ user_id: number; active_workspace_id: number | null; expires_at: string }>(
    `
      SELECT user_id, active_workspace_id, expires_at
      FROM sessions
      WHERE token_hash = ?
    `,
    tokenHash
  );

  if (!sess) return null;
  if (new Date(sess.expires_at).getTime() <= Date.now()) {
    await database.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
    return null;
  }
  return loadUserWithWorkspaces(sess.user_id, sess.active_workspace_id, database);
}

export async function getSessionUserFromRequest(req: NextRequest): Promise<SessionUser | null> {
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

export async function setActiveWorkspaceForToken(
  token: string,
  workspaceId: number,
  userId: number,
  db?: DbClient
): Promise<{ ok: boolean; rotatedToken?: string; expiresAt?: string }> {
  const database = db ?? (await getDb());
  const userRow = await database.get<{ role: string }>(
    "SELECT role FROM users WHERE id = ? AND status = 'active'",
    userId
  );
  if (userRow?.role === 'super_admin') {
    const exists = await database.get('SELECT 1 FROM workspaces WHERE id = ?', workspaceId);
    if (!exists) return { ok: false };
  } else {
    const membership = await database.get(
      `SELECT 1 FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND status = 'active'`,
      workspaceId,
      userId
    );
    if (!membership) return { ok: false };
  }

  const oldHash = hashSessionToken(token);
  if (token.startsWith('v1.')) {
    const verified = verifySignedSessionToken(token);
    if (verified && verified.uid === userId) {
      const rotatedToken = buildSignedSessionToken({
        ...verified,
        wsId: workspaceId,
      });
      const expiresAt = new Date(verified.exp).toISOString();
      await database.run('DELETE FROM sessions WHERE token_hash = ? AND user_id = ?', oldHash, userId);
      await database.run(
        `
          INSERT OR REPLACE INTO sessions (token_hash, user_id, active_workspace_id, expires_at, created_at)
          VALUES (?, ?, ?, ?, ?)
        `,
        hashSessionToken(rotatedToken),
        userId,
        workspaceId,
        expiresAt,
        new Date().toISOString()
      );
      return { ok: true, rotatedToken, expiresAt };
    }
  }

  await database.run(
    `UPDATE sessions SET active_workspace_id = ? WHERE token_hash = ? AND user_id = ?`,
    workspaceId,
    oldHash,
    userId
  );
  return { ok: true };
}

export async function destroySession(token: string | undefined, db?: DbClient): Promise<void> {
  if (!token) return;
  const database = db ?? (await getDb());
  const tokenHash = hashSessionToken(token);
  if (isServerlessReadOnlyEnv() && !database.isRemote && token.startsWith('v1.')) {
    const verified = verifySignedSessionToken(token);
    if (verified) {
      // Keep a tombstone row in ephemeral /tmp mode so replaying a logged-out signed token is rejected.
      await database.run(
        `
          INSERT OR REPLACE INTO sessions (token_hash, user_id, active_workspace_id, expires_at, created_at)
          VALUES (?, ?, NULL, ?, ?)
        `,
        tokenHash,
        verified.uid,
        new Date(0).toISOString(),
        new Date().toISOString()
      );
      return;
    }
  }
  await database.run('DELETE FROM sessions WHERE token_hash = ?', tokenHash);
}

export async function destroyAllUserSessions(userId: number, db?: DbClient): Promise<void> {
  const database = db ?? (await getDb());
  await database.run('DELETE FROM sessions WHERE user_id = ?', userId);
}

export async function assertWorkspaceMember(
  user: SessionUser,
  requestedWorkspaceId?: number | null,
  db?: DbClient
): Promise<{ workspaceId: number; role: UserRole } | null> {
  const database = db ?? (await getDb());
  const targetId = requestedWorkspaceId && requestedWorkspaceId > 0 ? requestedWorkspaceId : user.activeWorkspaceId;
  if (user.role === 'super_admin') {
    if (targetId > 0) {
      const ws = await database.get<{ id: number }>('SELECT id FROM workspaces WHERE id = ?', targetId);
      if (ws) return { workspaceId: Number(ws.id), role: 'super_admin' };
    }
    const first = await database.get<{ id: number }>('SELECT id FROM workspaces ORDER BY id ASC LIMIT 1');
    if (first) return { workspaceId: Number(first.id), role: 'super_admin' };
    return null;
  }
  const row = await database.get<{ role: string }>(
    `SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ? AND status = 'active'`,
    targetId,
    user.id
  );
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
