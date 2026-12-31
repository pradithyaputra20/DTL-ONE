import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { mapCategoryRow } from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid category ID.', 400);

  const body = (await req.json().catch(() => null)) as {
    name?: unknown;
    icon?: unknown;
    color?: unknown;
    description?: unknown;
  } | null;

  const db = await getDb();
  const existing = await db.get('SELECT * FROM maintenance_categories WHERE id = ? AND workspace_id = ?', id, auth.workspaceId) as Record<string, unknown> | undefined;
  if (!existing) return fail('Category not found.', 404);

  const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : String(existing.name);
  const icon = typeof body?.icon === 'string' && body.icon.trim() ? body.icon.trim() : String(existing.icon);
  const color = typeof body?.color === 'string' && body.color.trim() ? body.color.trim() : String(existing.color);
  const description =
    body?.description === undefined
      ? (existing.description ? String(existing.description) : null)
      : typeof body.description === 'string'
        ? body.description.trim() || null
        : null;

  try {
    await db.run(`
      UPDATE maintenance_categories
      SET name = ?, icon = ?, color = ?, description = ?, updated_at = ?
      WHERE id = ? AND workspace_id = ?
    `, name, icon, color, description, new Date().toISOString(), id, auth.workspaceId);

    const updated = await db.get(`
        SELECT c.*, COUNT(s.id) AS sparepart_count, COALESCE(SUM(s.current_stock), 0) AS total_quantity
        FROM maintenance_categories c
        LEFT JOIN spareparts s ON s.category_id = c.id
        WHERE c.id = ?
        GROUP BY c.id
      `, id) as Record<string, unknown>;

    return ok(mapCategoryRow(updated), 'Category updated');
  } catch {
    return fail('A maintenance category with this name already exists.', 409);
  }
}

export const PUT = PATCH;

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid category ID.', 400);

  const db = await getDb();
  const existing = await db.get('SELECT id FROM maintenance_categories WHERE id = ? AND workspace_id = ?', id, auth.workspaceId);
  if (!existing) return fail('Category not found.', 404);

  const refCount = await db.get('SELECT COUNT(*) AS cnt FROM spareparts WHERE category_id = ? AND workspace_id = ?', id, auth.workspaceId) as { cnt: number };

  if (Number(refCount?.cnt ?? 0) > 0) {
    return fail(
      `Cannot delete category while ${Number(refCount.cnt)} sparepart(s) still use it. Move or remove those spareparts first.`,
      409
    );
  }

  await db.run('DELETE FROM maintenance_categories WHERE id = ? AND workspace_id = ?', id,
    auth.workspaceId);
  return ok({ deleted: true }, 'Category deleted');
}
