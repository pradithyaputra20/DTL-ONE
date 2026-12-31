import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { fail, ok, requireAuth, requireSuperAdmin } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { seedWorkspaceStarters } from '@/lib/db/seed';
import type { UserRole, WorkspaceSummary, WorkspaceType } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_TYPES: WorkspaceType[] = ['personal', 'couple', 'business'];

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const db = await getDb();
  const rows =
    auth.user.role === 'super_admin'
      ? await db.all<Record<string, unknown>>(
          `
            SELECT w.id, w.name, w.type, w.owner_user_id, w.default_currency, COALESCE(m.role, 'super_admin') AS role
            FROM workspaces w
            LEFT JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = ? AND m.status = 'active'
            ORDER BY w.id ASC
          `,
          auth.user.id
        )
      : await db.all<Record<string, unknown>>(
          `
            SELECT w.id, w.name, w.type, w.owner_user_id, w.default_currency, m.role
            FROM workspaces w
            JOIN workspace_members m ON m.workspace_id = w.id
            WHERE m.user_id = ? AND m.status = 'active'
            ORDER BY w.id ASC
          `,
          auth.user.id
        );

  const workspaces: WorkspaceSummary[] = rows.map((w) => ({
    id: Number(w.id),
    name: String(w.name),
    type: String(w.type) as WorkspaceType,
    ownerUserId: Number(w.owner_user_id),
    defaultCurrency: String(w.default_currency),
    role: String(w.role) as UserRole,
  }));

  return ok({ workspaces, activeWorkspaceId: auth.workspaceId });
}

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  try {
    const body = (await req.json().catch(() => null)) as {
      name?: unknown;
      type?: unknown;
      defaultCurrency?: unknown;
    } | null;

    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const rawType = typeof body?.type === 'string' ? body.type.trim().toLowerCase() : 'personal';
    const rawCurrency = typeof body?.defaultCurrency === 'string' ? body.defaultCurrency.trim().toUpperCase() : 'IDR';

    if (!name || name.length > 60) {
      return fail('Workspace name must be between 1 and 60 characters', 400);
    }
    if (!VALID_TYPES.includes(rawType as WorkspaceType)) {
      return fail('Invalid workspace type', 400);
    }
    if (!/^[A-Z]{3}$/.test(rawCurrency)) {
      return fail('Currency must be a 3-letter ISO code', 400);
    }

    const type = rawType as WorkspaceType;
    const db = await getDb();
    const now = new Date().toISOString();

    const workspaceId = await db.transaction(async (tx) => {
      const wsRes = await tx.run(
        `
          INSERT INTO workspaces (public_id, name, type, owner_user_id, default_currency, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `,
        randomUUID(),
        name,
        type,
        auth.user.id,
        rawCurrency,
        now,
        now
      );
      const newId = Number(wsRes.lastInsertRowid);

      await tx.run(
        `
          INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at)
          VALUES (?, ?, 'workspace_owner', 'active', ?)
        `,
        newId,
        auth.user.id,
        now
      );

      await seedWorkspaceStarters(tx, newId, rawCurrency, false);
      return newId;
    });

    const created: WorkspaceSummary = {
      id: workspaceId,
      name,
      type,
      ownerUserId: auth.user.id,
      defaultCurrency: rawCurrency,
      role: 'workspace_owner',
    };
    return ok(created, 'Workspace created', 201);
  } catch (err) {
    console.error('POST /api/v1/workspaces error:', err);
    return fail('Failed to create workspace', 500);
  }
}
