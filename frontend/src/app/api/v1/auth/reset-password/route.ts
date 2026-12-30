import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/http';
import { validatePasswordRules } from '@/lib/auth/accountValidation';
import { hashActionToken } from '@/lib/auth/tokens';
import { hashPassword } from '@/lib/auth/password';
import { destroyAllUserSessions } from '@/lib/auth/session';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      token?: unknown;
      password?: unknown;
      confirmPassword?: unknown;
    } | null;

    const token = typeof body?.token === 'string' ? body.token.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const confirmPassword =
      typeof body?.confirmPassword === 'string' ? body.confirmPassword : password;

    if (!token) {
      return fail('Reset token is missing or invalid.', 400);
    }

    const passwordErr = validatePasswordRules(password);
    if (passwordErr) {
      return fail(passwordErr, 400, { password: [passwordErr] });
    }
    if (password !== confirmPassword) {
      return fail('Password confirmation does not match.', 400, {
        confirmPassword: ['Passwords do not match.'],
      });
    }

    const db = getDb();
    const tokenHash = hashActionToken(token);
    const user = db
      .prepare('SELECT id, reset_expires_at FROM users WHERE reset_token_hash = ?')
      .get(tokenHash) as { id: number; reset_expires_at: string | null } | undefined;

    if (!user) {
      return fail('This password reset link is invalid or has already been used.', 400);
    }
    if (user.reset_expires_at && new Date(user.reset_expires_at).getTime() <= Date.now()) {
      return fail('This password reset link has expired. Please request a new one.', 410);
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE users
      SET password_hash = ?,
          reset_token_hash = NULL,
          reset_expires_at = NULL,
          updated_at = ?
      WHERE id = ?
    `).run(hashPassword(password), now, user.id);

    destroyAllUserSessions(Number(user.id), db);

    return ok({ reset: true }, 'Password updated successfully. Please sign in with your new password.');
  } catch (err) {
    console.error('POST /api/v1/auth/reset-password error:', err);
    return fail('Unable to reset password right now.', 500);
  }
}
