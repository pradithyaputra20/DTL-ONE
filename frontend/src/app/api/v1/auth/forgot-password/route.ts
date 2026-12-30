import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api/http';
import { generateActionToken } from '@/lib/auth/tokens';
import { getDb } from '@/lib/db/client';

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

  const db = getDb();
  const userRow = db
    .prepare('SELECT id, email, status FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?')
    .get(raw, raw) as { id: number; email: string; status: string } | undefined;

  let resetPreviewUrl: string | undefined;

  if (userRow && userRow.status === 'active') {
    const { raw: token, hash } = generateActionToken();
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const now = new Date().toISOString();
    db.prepare(
      'UPDATE users SET reset_token_hash = ?, reset_expires_at = ?, updated_at = ? WHERE id = ?'
    ).run(hash, expiresAt, now, userRow.id);

    // Expose preview link only when running without SMTP in local/dev/test mode.
    if (process.env.NODE_ENV !== 'production' || process.env.DTL_ENABLE_LOCAL_SEED === 'true') {
      resetPreviewUrl = `/reset-password?token=${encodeURIComponent(token)}`;
    }
  }

  // Always return a generic message to avoid account enumeration.
  return ok(
    { requested: true, ...(resetPreviewUrl ? { resetPreviewUrl } : {}) },
    'If an account exists for that identifier, password reset instructions have been queued.'
  );
}
