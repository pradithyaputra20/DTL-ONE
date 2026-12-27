import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import type { CategoryRecord } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_KINDS = new Set<string>(['need', 'want', 'savings', 'income']);

function mapCategory(row: Record<string, unknown>): CategoryRecord {
  return {
    id: Number(row.id),
    workspaceId: Number(row.workspace_id),
    name: String(row.name),
    type: String(row.type) as 'income' | 'expense',
    kind: String(row.kind) as CategoryRecord['kind'],
    icon: String(row.icon),
    color: String(row.color),
    parentId: row.parent_id ? Number(row.parent_id) : null,
    sortOrder: Number(row.sort_order),
    isFavorite: Boolean(row.is_favorite),
    isDefault: Boolean(row.is_default),
  };
}

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const rawType = req.nextUrl.searchParams.get('type');
  const db = getDb();

  let rows: Array<Record<string, unknown>>;
  if (rawType === 'income' || rawType === 'expense') {
    rows = db
      .prepare(`
        SELECT * FROM transaction_categories
        WHERE workspace_id = ? AND type = ?
        ORDER BY is_favorite DESC, sort_order ASC, name ASC
      `)
      .all(auth.workspaceId, rawType) as Array<Record<string, unknown>>;
  } else {
    rows = db
      .prepare(`
        SELECT * FROM transaction_categories
        WHERE workspace_id = ?
        ORDER BY type ASC, is_favorite DESC, sort_order ASC, name ASC
      `)
      .all(auth.workspaceId) as Array<Record<string, unknown>>;
  }

  return ok({ categories: rows.map(mapCategory) });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as {
    name?: unknown;
    type?: unknown;
    kind?: unknown;
    icon?: unknown;
    color?: unknown;
    parentId?: unknown;
    sortOrder?: unknown;
    isFavorite?: unknown;
  } | null;

  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const type = body?.type === 'income' || body?.type === 'expense' ? body.type : null;
  const defaultKind = type === 'income' ? 'income' : 'need';
  const rawKind = typeof body?.kind === 'string' ? body.kind.trim() : defaultKind;
  const icon = typeof body?.icon === 'string' && body.icon.trim() ? body.icon.trim().slice(0, 40) : 'category';
  const color = typeof body?.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(body.color.trim())
    ? body.color.trim()
    : '#1B1E17';
  const sortOrder = body?.sortOrder !== undefined && Number.isInteger(Number(body.sortOrder))
    ? Number(body.sortOrder)
    : 50;
  const isFavorite = body?.isFavorite ? 1 : 0;

  if (!name || name.length > 60) {
    return fail('Category name must be between 1 and 60 characters', 400);
  }
  if (!type) {
    return fail("Category type must be 'income' or 'expense'", 400);
  }
  if (!VALID_KINDS.has(rawKind)) {
    return fail('Invalid category kind', 400);
  }

  let parentId: number | null = null;
  const db = getDb();
  if (body?.parentId !== undefined && body?.parentId !== null && body?.parentId !== '') {
    const parsedParent = Number(body.parentId);
    if (!Number.isInteger(parsedParent) || parsedParent <= 0) {
      return fail('Invalid parentId', 400);
    }
    const parentRow = db
      .prepare('SELECT id FROM transaction_categories WHERE id = ? AND workspace_id = ?')
      .get(parsedParent, auth.workspaceId);
    if (!parentRow) return fail('Parent category not found in this workspace', 404);
    parentId = parsedParent;
  }

  const res = db
    .prepare(`
      INSERT INTO transaction_categories (
        workspace_id, name, type, kind, icon, color, parent_id, sort_order, is_favorite, is_default
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `)
    .run(auth.workspaceId, name, type, rawKind, icon, color, parentId, sortOrder, isFavorite);

  const created = db
    .prepare('SELECT * FROM transaction_categories WHERE id = ? AND workspace_id = ?')
    .get(Number(res.lastInsertRowid), auth.workspaceId) as Record<string, unknown>;

  return ok(mapCategory(created), 'Category created', 201);
}
