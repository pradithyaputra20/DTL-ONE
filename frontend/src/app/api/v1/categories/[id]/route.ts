import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireSuperAdmin } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import type { CategoryRecord } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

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

export async function PUT(req: NextRequest, context: RouteContext) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const catId = parseIntId(id);
  if (!catId) return fail('Invalid category id', 400);

  const db = await getDb();
  const existing = await db.get('SELECT * FROM transaction_categories WHERE id = ? AND workspace_id = ?', catId, auth.workspaceId) as Record<string, unknown> | undefined;

  if (!existing) return fail('Category not found', 404);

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

  const name = body?.name !== undefined
    ? (typeof body.name === 'string' ? body.name.trim() : '')
    : String(existing.name);
  if (!name || name.length > 60) {
    return fail('Category name must be between 1 and 60 characters', 400);
  }

  const type = body?.type !== undefined
    ? (body.type === 'income' || body.type === 'expense' ? body.type : null)
    : (String(existing.type) as 'income' | 'expense');
  if (!type) return fail("Category type must be 'income' or 'expense'", 400);

  const kind = body?.kind !== undefined
    ? (typeof body.kind === 'string' && VALID_KINDS.has(body.kind.trim()) ? body.kind.trim() : null)
    : String(existing.kind);
  if (!kind) return fail('Invalid category kind', 400);

  const icon = body?.icon !== undefined
    ? (typeof body.icon === 'string' && body.icon.trim() ? body.icon.trim().slice(0, 40) : String(existing.icon))
    : String(existing.icon);

  const color = body?.color !== undefined
    ? (typeof body.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(body.color.trim()) ? body.color.trim() : String(existing.color))
    : String(existing.color);

  let parentId: number | null = existing.parent_id ? Number(existing.parent_id) : null;
  if (body?.parentId !== undefined) {
    if (body.parentId === null || body.parentId === '') {
      parentId = null;
    } else {
      const parsedParent = Number(body.parentId);
      if (!Number.isInteger(parsedParent) || parsedParent <= 0 || parsedParent === catId) {
        return fail('Invalid parentId', 400);
      }
      const parentRow = await db.get('SELECT id FROM transaction_categories WHERE id = ? AND workspace_id = ?', parsedParent, auth.workspaceId);
      if (!parentRow) return fail('Parent category not found in this workspace', 404);
      parentId = parsedParent;
    }
  }

  const sortOrder = body?.sortOrder !== undefined && Number.isInteger(Number(body.sortOrder))
    ? Number(body.sortOrder)
    : Number(existing.sort_order);

  const isFavorite = body?.isFavorite !== undefined
    ? (body.isFavorite ? 1 : 0)
    : Number(existing.is_favorite);

  await db.run(`
    UPDATE transaction_categories
    SET name = ?, type = ?, kind = ?, icon = ?, color = ?, parent_id = ?, sort_order = ?, is_favorite = ?
    WHERE id = ? AND workspace_id = ?
  `, name, type, kind, icon, color, parentId, sortOrder, isFavorite, catId, auth.workspaceId);

  const updated = await db.get('SELECT * FROM transaction_categories WHERE id = ? AND workspace_id = ?', catId, auth.workspaceId) as Record<string, unknown>;

  return ok(mapCategory(updated), 'Category updated');
}

export const PATCH = PUT;

export async function DELETE(req: NextRequest, context: RouteContext) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const catId = parseIntId(id);
  if (!catId) return fail('Invalid category id', 400);

  const db = await getDb();
  const res = await db.run('DELETE FROM transaction_categories WHERE id = ? AND workspace_id = ?', catId, auth.workspaceId);

  if (Number(res.changes) === 0) {
    return fail('Category not found', 404);
  }

  return ok({ id: catId, deleted: true }, 'Category deleted');
}
