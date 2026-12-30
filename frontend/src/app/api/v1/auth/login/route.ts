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
  email: string;
  password_hash: string;
  status: string;
  email_verified_at: string | null;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      email?: unknown;
      identifier?: unknown;
      password?: unknown;
      rememberMe?: unknown;
    } | null;

    const rawIdentifier =
      typeof body?.identifier === 'string'
        ? body.identifier.trim().toLowerCase()
        : typeof body?.email === 'string'
          ? body.email.trim().toLowerCase()
          : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const rememberMe = body?.rememberMe === true;

    if (!rawIdentifier || !password) {
      return fail('Email or account username and password are required', 400);
    }

    const db = getDb();
    const userRow = db
      .prepare(
        'SELECT id, email, password_hash, status, email_verified_at FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?'
      )
      .get(rawIdentifier, rawIdentifier) as UserAuthRow | undefined;

    if (!userRow || userRow.status !== 'active' || !verifyPassword(password, userRow.password_hash)) {
      return fail('Invalid account credentials', 401);
    }

    if (!userRow.email_verified_at) {
      return fail(
        'Your email address has not been verified yet. Please verify your email before signing in.',
        403,
        { email: [userRow.email], code: ['EMAIL_NOT_VERIFIED'] }
      );
    }

    const userId = Number(userRow.id);
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(now, now, userId);

    const { token, expiresAt } = createSession(userId, undefined, db, { rememberMe });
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
