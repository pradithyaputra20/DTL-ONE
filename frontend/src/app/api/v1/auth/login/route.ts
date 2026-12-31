import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/http';
import { verifyPassword } from '@/lib/auth/password';
import { getHomePathForRole } from '@/lib/auth/roles';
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
  role: string;
  role_approval_status: string | null;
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

    const usernameWithSuffix = rawIdentifier.includes('@')
      ? rawIdentifier
      : `${rawIdentifier}@dtl.id`;

    const db = await getDb();
    const userRow = await db.get<UserAuthRow>(
      `
        SELECT id, email, password_hash, role, role_approval_status, status, email_verified_at
        FROM users
        WHERE LOWER(email) = ? OR LOWER(username) = ? OR LOWER(username) = ?
      `,
      rawIdentifier,
      rawIdentifier,
      usernameWithSuffix
    );

    if (!userRow || userRow.status !== 'active' || !verifyPassword(password, userRow.password_hash)) {
      if (!userRow) {
        const pending = await db.get<{ email: string; password_hash: string }>(
          `
            SELECT email, password_hash
            FROM pending_registrations
            WHERE LOWER(email) = ? OR LOWER(username) = ? OR LOWER(username) = ?
          `,
          rawIdentifier,
          rawIdentifier,
          usernameWithSuffix
        );
        if (pending && verifyPassword(password, pending.password_hash)) {
          return fail(
            'Your registration is pending 6-digit email OTP verification. Please complete OTP verification on the Sign Up page first.',
            403,
            { email: [pending.email], code: ['OTP_PENDING'] }
          );
        }
      }
      return fail('Invalid account credentials', 401);
    }

    if (!userRow.email_verified_at) {
      return fail(
        'Your email address has not been verified yet. Please verify your email before signing in.',
        403,
        { email: [userRow.email], code: ['EMAIL_NOT_VERIFIED'] }
      );
    }

    if (userRow.role_approval_status === 'pending') {
      return fail(
        'Your account is awaiting Super Admin authorization before you can sign in.',
        403,
        { email: [userRow.email], code: ['APPROVAL_PENDING'] }
      );
    }

    if (userRow.role_approval_status === 'rejected') {
      return fail(
        'Your account authorization request was declined by Super Admin.',
        403,
        { email: [userRow.email], code: ['APPROVAL_REJECTED'] }
      );
    }

    const userId = Number(userRow.id);
    const now = new Date().toISOString();
    await db.run('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?', now, now, userId);

    const { token, expiresAt } = await createSession(userId, undefined, db, { rememberMe });
    const sessionUser = await loadUserWithWorkspaces(userId, null, db);
    if (!sessionUser) {
      return fail('Failed to load account profile', 500);
    }

    const redirectTo = getHomePathForRole(sessionUser.role);
    const response = ok({ ...sessionUser, redirectTo }, 'Signed in');
    response.cookies.set(SESSION_COOKIE_NAME, token, cookieOptions(expiresAt));
    return response;
  } catch (err) {
    console.error('POST /api/v1/auth/login error:', err);
    return fail('Unable to sign in right now', 500);
  }
}
