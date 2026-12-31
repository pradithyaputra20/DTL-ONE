import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/http';
import { generateActionToken } from '@/lib/auth/tokens';
import { getDb } from '@/lib/db/client';
import { getEmailConfigStatus, sendPasswordResetEmail } from '@/lib/mail/mailer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as {
    email?: unknown;
    identifier?: unknown;
  } | null;
  const raw =
    typeof body?.identifier === 'string'
      ? body.identifier.trim().toLowerCase()
      : typeof body?.email === 'string'
        ? body.email.trim().toLowerCase()
        : '';

  if (!raw || raw.length < 3) {
    return fail('Enter a valid email address or @DTL.Id username.', 400, {
      email: ['Please enter a valid email address or @DTL.Id username.'],
    });
  }

  const usernameWithSuffix = raw.includes('@') ? raw : `${raw}@dtl.id`;
  const db = await getDb();
  const userRow = await db.get<{ id: number; email: string; status: string }>(
    'SELECT id, email, status FROM users WHERE LOWER(email) = ? OR LOWER(username) = ? OR LOWER(username) = ?',
    raw,
    raw,
    usernameWithSuffix
  );

  let resetPreviewUrl: string | undefined;

  if (userRow && userRow.status === 'active') {
    const { raw: token, hash } = generateActionToken();
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const now = new Date().toISOString();
    await db.run(
      'UPDATE users SET reset_token_hash = ?, reset_expires_at = ?, updated_at = ? WHERE id = ?',
      hash,
      expiresAt,
      now,
      userRow.id
    );

    const resetPath = `/reset-password?token=${encodeURIComponent(token)}`;
    const resetUrl = `${req.nextUrl.origin}${resetPath}`;
    const mailCfg = getEmailConfigStatus();

    if (mailCfg.configured) {
      try {
        await sendPasswordResetEmail({ to: userRow.email, resetUrl });
      } catch (err) {
        console.error('Password reset email error:', err);
      }
    } else if (process.env.NODE_ENV !== 'production' || process.env.DTL_ENABLE_LOCAL_SEED === 'true') {
      resetPreviewUrl = resetPath;
    }
  }

  // Always return a generic message to avoid account enumeration.
  return ok(
    { requested: true, ...(resetPreviewUrl ? { resetPreviewUrl } : {}) },
    'If an account exists for that identifier, password reset instructions have been sent.'
  );
}
