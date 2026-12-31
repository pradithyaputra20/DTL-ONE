import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { listMaintenanceTransactions, mapSparepartRow, roundQty } from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid sparepart ID.', 400);

  const db = await getDb();
  const row = await db.get(`
      SELECT s.*, c.name AS category_name, c.icon AS category_icon, c.color AS category_color
      FROM spareparts s
      JOIN maintenance_categories c ON c.id = s.category_id
      WHERE s.id = ? AND s.workspace_id = ?
    `, id, auth.workspaceId) as Record<string, unknown> | undefined;

  if (!row) return fail('Sparepart not found.', 404);

  const sparepart = mapSparepartRow(row);
  const { transactions } = await listMaintenanceTransactions(db, auth.workspaceId, {
    search: sparepart.name,
    limit: 20,
  });

  return ok({
    sparepart,
    recentHistory: transactions.filter((t) => t.items.some((i) => i.sparepartId === id)),
  });
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid sparepart ID.', 400);

  const body = (await req.json().catch(() => null)) as {
    name?: unknown;
    icon?: unknown;
    categoryId?: unknown;
    itemType?: unknown;
    unit?: unknown;
    minStock?: unknown;
    description?: unknown;
  } | null;

  const db = await getDb();
  const existing = await db.get('SELECT * FROM spareparts WHERE id = ? AND workspace_id = ?', id, auth.workspaceId) as Record<string, unknown> | undefined;
  if (!existing) return fail('Sparepart not found.', 404);

  const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : String(existing.name);
  const icon =
    body?.icon === undefined
      ? (existing.icon ? String(existing.icon) : null)
      : typeof body.icon === 'string' && body.icon.trim()
        ? body.icon.trim().slice(0, 64)
        : null;
  const categoryId =
    body?.categoryId !== undefined ? Number(body.categoryId) : Number(existing.category_id);
  const itemType =
    body?.itemType === 'liquid' || body?.itemType === 'solid' || body?.itemType === 'other'
      ? body.itemType
      : String(existing.item_type);
  const unit = typeof body?.unit === 'string' && body.unit.trim() ? body.unit.trim() : String(existing.unit);
  const minStock =
    body?.minStock !== undefined ? roundQty(Math.max(0, Number(body.minStock))) : Number(existing.min_stock);
  const description =
    body?.description === undefined
      ? existing.description
        ? String(existing.description)
        : null
      : typeof body.description === 'string'
        ? body.description.trim() || null
        : null;

  const catCheck = await db.get('SELECT id FROM maintenance_categories WHERE id = ? AND workspace_id = ?', categoryId, auth.workspaceId);
  if (!catCheck) return fail('Selected category was not found.', 404);

  await db.run(`
    UPDATE spareparts
    SET name = ?, icon = ?, category_id = ?, item_type = ?, unit = ?, min_stock = ?, description = ?, updated_at = ?
    WHERE id = ? AND workspace_id = ?
  `, name, icon, categoryId, itemType, unit, minStock, description, new Date().toISOString(), id, auth.workspaceId);

  const updated = await db.get(`
      SELECT s.*, c.name AS category_name, c.icon AS category_icon, c.color AS category_color
      FROM spareparts s
      JOIN maintenance_categories c ON c.id = s.category_id
      WHERE s.id = ?
    `, id) as Record<string, unknown>;

  return ok(mapSparepartRow(updated), 'Sparepart updated');
}

export const PUT = PATCH;

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid sparepart ID.', 400);

  const db = await getDb();
  const existing = await db.get('SELECT id FROM spareparts WHERE id = ? AND workspace_id = ?', id, auth.workspaceId);
  if (!existing) return fail('Sparepart not found.', 404);

  await db.run('DELETE FROM spareparts WHERE id = ? AND workspace_id = ?', id, auth.workspaceId);
  return ok({ deleted: true }, 'Sparepart deleted');
}
