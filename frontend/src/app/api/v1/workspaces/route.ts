import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import type { UserRole, WorkspaceSummary, WorkspaceType } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_TYPES: WorkspaceType[] = ['personal', 'couple', 'business'];

const DEFAULT_CATEGORIES: Array<[string, 'income' | 'expense', 'need' | 'want' | 'savings' | 'income', string, string, number]> = [
  ['Food & Dining', 'expense', 'need', 'restaurant', '#C93B3B', 1],
  ['Equipment', 'expense', 'need', 'laptop_mac', '#1B1E17', 1],
  ['Bills & Transit', 'expense', 'need', 'receipt_long', '#9B6E24', 1],
  ['Software & AI', 'expense', 'want', 'terminal', '#1B1E17', 1],
  ['Health', 'expense', 'need', 'medical_services', '#2E7D42', 0],
  ['Education', 'expense', 'need', 'school', '#1B1E17', 0],
  ['Entertainment', 'expense', 'want', 'movie', '#855C18', 0],
  ['Shopping', 'expense', 'want', 'shopping_bag', '#B93232', 0],
  ['Housing', 'expense', 'need', 'home', '#1B1E17', 0],
  ['Salary', 'income', 'income', 'payments', '#2E7D42', 1],
  ['Project Reimbursement', 'income', 'income', 'account_balance_wallet', '#2E7D42', 1],
  ['Business Income', 'income', 'income', 'storefront', '#2E7D42', 0],
  ['Investment Income', 'income', 'income', 'trending_up', '#2E7D42', 0],
];

function seedDefaultCategories(db: DatabaseSync, workspaceId: number): void {
  const stmt = db.prepare(`
    INSERT INTO transaction_categories (workspace_id, name, type, kind, icon, color, sort_order, is_favorite, is_default)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  DEFAULT_CATEGORIES.forEach(([name, type, kind, icon, color, fav], idx) => {
    stmt.run(workspaceId, name, type, kind, icon, color, idx + 1, fav);
  });
}

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const db = getDb();
  const rows = db
    .prepare(`
      SELECT w.id, w.name, w.type, w.owner_user_id, w.default_currency, m.role
      FROM workspaces w
      JOIN workspace_members m ON m.workspace_id = w.id
      WHERE m.user_id = ? AND m.status = 'active'
      ORDER BY w.id ASC
    `)
    .all(auth.user.id) as Array<Record<string, unknown>>;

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
  const auth = requireAuth(req);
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
    const db = getDb();
    const now = new Date().toISOString();
    let workspaceId = 0;

    db.exec('BEGIN IMMEDIATE');
    try {
      const wsRes = db
        .prepare(`
          INSERT INTO workspaces (public_id, name, type, owner_user_id, default_currency, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
        .run(randomUUID(), name, type, auth.user.id, rawCurrency, now, now);
      workspaceId = Number(wsRes.lastInsertRowid);

      db.prepare(`
        INSERT INTO workspace_members (workspace_id, user_id, role, status, joined_at)
        VALUES (?, ?, 'workspace_owner', 'active', ?)
      `).run(workspaceId, auth.user.id, now);

      seedDefaultCategories(db, workspaceId);
      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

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
