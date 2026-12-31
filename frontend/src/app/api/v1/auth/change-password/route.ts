import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { validatePasswordRules } from '@/lib/auth/accountValidation';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import { hashSessionToken, SESSION_COOKIE_NAME } from '@/lib/auth/session';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as {
    oldPassword?: unknown;
    newPassword?: unknown;
    confirmNewPassword?: unknown;
  } | null;

  const oldPassword = typeof body?.oldPassword === 'string' ? body.oldPassword : '';
  const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
  const confirmNewPassword =
    typeof body?.confirmNewPassword === 'string' ? body.confirmNewPassword : '';

  if (!oldPassword || !newPassword || !confirmNewPassword) {
    return fail('Old password, new password, and confirmation are required.', 400);
  }

  if (newPassword !== confirmNewPassword) {
    return fail('New password and confirmation do not match.', 400);
  }

  if (newPassword === oldPassword) {
    return fail('New password must be different from old password.', 400);
  }

  const ruleError = validatePasswordRules(newPassword);
  if (ruleError) {
    return fail(ruleError, 400);
  }

  const db = await getDb();
  const userRow = await db.get<{ password_hash: string }>(
    'SELECT password_hash FROM users WHERE id = ?',
    auth.user.id
  );
  if (!userRow || !verifyPassword(oldPassword, userRow.password_hash)) {
    return fail('Old password is incorrect.', 400);
  }

  const now = new Date().toISOString();
  const nextHash = hashPassword(newPassword);
  await db.run(
    'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
    nextHash,
    now,
    auth.user.id
  );

  // Revoke all other active sessions while keeping the current session signed in.
  const currentToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (currentToken) {
    await db.run(
      'DELETE FROM sessions WHERE user_id = ? AND token_hash != ?',
      auth.user.id,
      hashSessionToken(currentToken)
    );
  }

  return ok({ updated: true }, 'Password updated successfully.');
}
