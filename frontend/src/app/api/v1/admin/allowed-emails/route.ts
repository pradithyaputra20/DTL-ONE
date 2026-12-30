import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;
  if (auth.user.role !== 'super_admin') {
    return fail('Super Admin access required.', 403);
  }

  const db = getDb();
  const rows = db
    .prepare(
      'SELECT id, email, invitation_status, invited_role, expires_at, created_at FROM allowed_emails ORDER BY id DESC'
    )
    .all() as Array<Record<string, unknown>>;

  return ok(
    rows.map((r) => ({
      id: Number(r.id),
      email: String(r.email),
      invitationStatus: String(r.invitation_status),
      invitedRole: String(r.invited_role ?? 'admin'),
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      createdAt: String(r.created_at),
    }))
  );
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;
  if (auth.user.role !== 'super_admin') {
    return fail('Super Admin access required.', 403);
  }

  const body = (await req.json().catch(() => null)) as {
    email?: unknown;
    invitedRole?: unknown;
  } | null;
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const invitedRole = body?.invitedRole === 'super_admin' ? 'super_admin' : 'admin';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return fail('Enter a valid email address.', 400);
  }

  const db = getDb();
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 90 * 86_400_000).toISOString();

  try {
    const res = db
      .prepare(`
        INSERT INTO allowed_emails (email, invitation_status, invited_role, invited_by, expires_at, created_at)
        VALUES (?, 'invited', ?, ?, ?, ?)
      `)
      .run(email, invitedRole, auth.user.id, expiresAt, now);

    return ok(
      {
        id: Number(res.lastInsertRowid),
        email,
        invitationStatus: 'invited',
        invitedRole,
        expiresAt,
        createdAt: now,
      },
      'Invitation added to allowlist',
      201
    );
  } catch {
    return fail('This email is already on the allowlist.', 409);
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;
  if (auth.user.role !== 'super_admin') {
    return fail('Super Admin access required.', 403);
  }

  const idParam = Number(req.nextUrl.searchParams.get('id'));
  if (!Number.isInteger(idParam) || idParam <= 0) {
    return fail('Valid allowlist id is required.', 400);
  }

  const db = getDb();
  db.prepare('DELETE FROM allowed_emails WHERE id = ?').run(idParam);
  return ok({ deleted: true }, 'Email removed from allowlist');
}
