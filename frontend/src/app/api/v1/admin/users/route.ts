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
    .prepare(`
      SELECT id, name, username, email, phone, role, requested_role, role_approval_status,
             email_verified_at, status, created_at
      FROM users
      ORDER BY
        CASE WHEN role_approval_status = 'pending' THEN 0 ELSE 1 END,
        id DESC
    `)
    .all() as Array<Record<string, unknown>>;

  return ok(
    rows.map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      username: r.username ? String(r.username) : null,
      email: String(r.email),
      phone: r.phone ? String(r.phone) : null,
      role: String(r.role),
      requestedRole: r.requested_role ? String(r.requested_role) : null,
      roleApprovalStatus: String(r.role_approval_status ?? 'approved'),
      emailVerified: Boolean(r.email_verified_at),
      status: String(r.status),
      createdAt: String(r.created_at),
    }))
  );
}

export async function PATCH(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;
  if (auth.user.role !== 'super_admin') {
    return fail('Super Admin access required.', 403);
  }

  const body = (await req.json().catch(() => null)) as {
    userId?: unknown;
    decision?: unknown;
    role?: unknown;
  } | null;

  const userId = Number(body?.userId);
  if (!Number.isInteger(userId) || userId <= 0) {
    return fail('Valid userId is required.', 400);
  }
  if (userId === auth.user.id && body?.role && body.role !== 'super_admin') {
    return fail('You cannot remove your own Super Admin role.', 400);
  }

  const db = getDb();
  const target = db
    .prepare('SELECT id, role, requested_role FROM users WHERE id = ?')
    .get(userId) as { id: number; role: string; requested_role: string | null } | undefined;
  if (!target) {
    return fail('User not found.', 404);
  }

  const now = new Date().toISOString();
  if (body?.decision === 'approve_super_admin') {
    db.prepare(
      "UPDATE users SET role = 'super_admin', role_approval_status = 'approved', updated_at = ? WHERE id = ?"
    ).run(now, userId);
    return ok({ userId, role: 'super_admin', roleApprovalStatus: 'approved' }, 'Super Admin role approved.');
  }

  if (body?.decision === 'reject_super_admin') {
    db.prepare(
      "UPDATE users SET role = 'admin', role_approval_status = 'rejected', updated_at = ? WHERE id = ?"
    ).run(now, userId);
    return ok({ userId, role: 'admin', roleApprovalStatus: 'rejected' }, 'Super Admin request declined.');
  }

  if (body?.role === 'super_admin' || body?.role === 'admin' || body?.role === 'user') {
    db.prepare(
      "UPDATE users SET role = ?, role_approval_status = 'approved', updated_at = ? WHERE id = ?"
    ).run(body.role, now, userId);
    return ok({ userId, role: body.role, roleApprovalStatus: 'approved' }, 'User role updated.');
  }

  return fail('No valid update action supplied.', 400);
}
