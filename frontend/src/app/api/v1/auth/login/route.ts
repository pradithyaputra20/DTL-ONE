import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/http';
import { verifyPassword } from '@/lib/auth/password';
import {
  cookieOptions,
  createSession,
  loadUserWithWorkspaces,
  SESSION_COOKIE_NAME,
} from '@/lib/auth/session';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface UserAuthRow {
  id: number;
  password_hash: string;
  status: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as { email?: unknown; password?: unknown } | null;
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!email || !password) {
      return fail('Email and password are required', 400);
    }

    const db = getDb();
    const userRow = db
      .prepare('SELECT id, password_hash, status FROM users WHERE email = ?')
      .get(email) as UserAuthRow | undefined;

    if (!userRow || userRow.status !== 'active' || !verifyPassword(password, userRow.password_hash)) {
      return fail('Invalid email or password', 401);
    }

    const userId = Number(userRow.id);
    db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      new Date().toISOString(),
      userId
    );

    const { token, expiresAt } = createSession(userId, undefined, db);
    const sessionUser = loadUserWithWorkspaces(userId, null, db);
    if (!sessionUser) {
      return fail('Failed to load account profile', 500);
    }

    const response = ok(sessionUser, 'Signed in');
    response.cookies.set(SESSION_COOKIE_NAME, token, cookieOptions(expiresAt));
    return response;
  } catch (err) {
    console.error('POST /api/v1/auth/login error:', err);
    return fail('Unable to sign in right now', 500);
  }
}
