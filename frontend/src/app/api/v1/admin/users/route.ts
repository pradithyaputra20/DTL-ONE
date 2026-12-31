import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { destroyAllUserSessions } from '@/lib/auth/session';
import { getDb } from '@/lib/db/client';
import { seedWorkspaceStarters } from '@/lib/db/seed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;
  if (auth.user.role !== 'super_admin') {
    return fail('Super Admin access required.', 403);
  }

  const db = await getDb();
  const rows = await db.all<Record<string, unknown>>(
    `
      SELECT id, name, username, email, phone, role, requested_role, role_approval_status,
             email_verified_at, status, created_at
      FROM users
      ORDER BY
        CASE WHEN role_approval_status = 'pending' THEN 0 ELSE 1 END,
        id DESC
    `
  );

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
  const auth = await requireAuth(req);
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

  const db = await getDb();
  const target = await db.get<{ id: number; role: string; requested_role: string | null }>(
    'SELECT id, role, requested_role FROM users WHERE id = ?',
    userId
  );
  if (!target) {
    return fail('User not found.', 404);
  }

  const now = new Date().toISOString();

  if (body?.decision === 'approve_admin') {
    await db.transaction(async (tx) => {
      await tx.run(
        "UPDATE users SET role = 'admin', role_approval_status = 'approved', updated_at = ? WHERE id = ?",
        now,
        userId
      );
      await tx.run(
        `
          INSERT OR IGNORE INTO workspace_members (workspace_id, user_id, role, status, joined_at)
          VALUES (?, ?, 'admin', 'active', ?)
        `,
        auth.workspaceId,
        userId,
        now
      );
    });
    return ok(
      { userId, role: 'admin', roleApprovalStatus: 'approved', workspaceId: auth.workspaceId },
      'Admin account authorized for Maintenance Center.'
    );
  }

  if (body?.decision === 'reject_admin') {
    await db.run(
      "UPDATE users SET role = 'admin', role_approval_status = 'rejected', updated_at = ? WHERE id = ?",
      now,
      userId
    );
    await destroyAllUserSessions(userId, db);
    return ok({ userId, role: 'admin', roleApprovalStatus: 'rejected' }, 'Admin request declined.');
  }

  if (body?.decision === 'approve_super_admin') {
    await db.transaction(async (tx) => {
      await tx.run(
        "UPDATE users SET role = 'super_admin', role_approval_status = 'approved', updated_at = ? WHERE id = ?",
        now,
        userId
      );
      const existingWs = await tx.get(
        "SELECT 1 FROM workspace_members WHERE user_id = ? AND status = 'active' LIMIT 1",
        userId
      );
      if (!existingWs) {
        const wsRes = await tx.run(
          `
            INSERT INTO workspaces (public_id, name, type, owner_user_id, default_currency, created_at, updated_at)
            VALUES (?, 'Personal', 'personal', ?, 'IDR', ?, ?)
          `,
          randomUUID(),
          userId,
          now,
          now
        );
        const wsId = Number(wsRes.lastInsertRowid);
        await tx.run(
          `
            INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at)
            VALUES (?, ?, 'workspace_owner', 'active', ?)
          `,
          wsId,
          userId,
          now
        );
        await seedWorkspaceStarters(tx, wsId, 'IDR', true);
      }
    });
    return ok({ userId, role: 'super_admin', roleApprovalStatus: 'approved' }, 'Super Admin role approved.');
  }

  if (body?.decision === 'reject_super_admin') {
    await db.run(
      "UPDATE users SET role = 'admin', role_approval_status = 'rejected', updated_at = ? WHERE id = ?",
      now,
      userId
    );
    await destroyAllUserSessions(userId, db);
    return ok({ userId, role: 'admin', roleApprovalStatus: 'rejected' }, 'Super Admin request declined.');
  }

  if (body?.role === 'super_admin' || body?.role === 'admin' || body?.role === 'user') {
    await db.run(
      "UPDATE users SET role = ?, role_approval_status = 'approved', updated_at = ? WHERE id = ?",
      body.role,
      now,
      userId
    );
    if (body.role === 'admin') {
      await db.run(
        `
          INSERT OR IGNORE INTO workspace_members (workspace_id, user_id, role, status, joined_at)
          VALUES (?, ?, 'admin', 'active', ?)
        `,
        auth.workspaceId,
        userId,
        now
      );
    }
    return ok({ userId, role: body.role, roleApprovalStatus: 'approved' }, 'User role updated.');
  }

  return fail('No valid update action supplied.', 400);
}
