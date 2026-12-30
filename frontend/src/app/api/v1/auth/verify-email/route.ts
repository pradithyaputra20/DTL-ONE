import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/http';
import { generateActionToken, hashActionToken } from '@/lib/auth/tokens';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      action?: unknown;
      token?: unknown;
      email?: unknown;
    } | null;

    const db = getDb();

    if (body?.action === 'resend') {
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return fail('Enter a valid email address to resend verification.', 400);
      }

      const user = db
        .prepare('SELECT id, email, email_verified_at FROM users WHERE LOWER(email) = ?')
        .get(email) as { id: number; email: string; email_verified_at: string | null } | undefined;

      if (!user) {
        return ok(
          { sent: true },
          'If an unverified account exists for that email, a fresh verification link has been queued.'
        );
      }
      if (user.email_verified_at) {
        return ok(
          { alreadyVerified: true, status: 'verified' },
          'This email address is already verified. You can sign in now.'
        );
      }

      const { raw: newToken, hash: newHash } = generateActionToken();
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      db.prepare(
        'UPDATE users SET verification_token_hash = ?, verification_expires_at = ?, updated_at = ? WHERE id = ?'
      ).run(newHash, expiresAt, new Date().toISOString(), user.id);

      const verificationPreviewUrl =
        !process.env.SMTP_HOST || process.env.DTL_ENABLE_LOCAL_SEED === 'true'
          ? `/verify-email?token=${encodeURIComponent(newToken)}`
          : undefined;

      return ok(
        { sent: true, verificationPreviewUrl },
        'A fresh verification link has been issued for your account.'
      );
    }

    const token = typeof body?.token === 'string' ? body.token.trim() : '';
    if (!token) {
      return fail('Verification token is required.', 400, { status: ['invalid'] });
    }

    const tokenHash = hashActionToken(token);
    const user = db
      .prepare(
        'SELECT id, email, email_verified_at, verification_expires_at FROM users WHERE verification_token_hash = ?'
      )
      .get(tokenHash) as
      | { id: number; email: string; email_verified_at: string | null; verification_expires_at: string | null }
      | undefined;

    if (!user) {
      return fail('This verification link is invalid or has already been used.', 400, {
        status: ['invalid'],
      });
    }

    if (user.email_verified_at) {
      return ok({ status: 'verified', email: user.email }, 'Email already verified.');
    }

    if (
      user.verification_expires_at &&
      new Date(user.verification_expires_at).getTime() <= Date.now()
    ) {
      return fail('This verification link has expired. Please request a new one.', 410, {
        status: ['expired'],
        email: [user.email],
      });
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE users
      SET email_verified_at = ?,
          verification_token_hash = NULL,
          verification_expires_at = NULL,
          updated_at = ?
      WHERE id = ?
    `).run(now, now, user.id);

    return ok({ status: 'verified', email: user.email }, 'Email verified successfully. You can now sign in.');
  } catch (err) {
    console.error('POST /api/v1/auth/verify-email error:', err);
    return fail('Unable to verify email right now.', 500);
  }
}
