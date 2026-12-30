import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { mapSparepartRow, roundQty } from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const search = req.nextUrl.searchParams.get('search')?.trim().toLowerCase() ?? '';
  const categoryId = Number(req.nextUrl.searchParams.get('categoryId') || 0);
  const status = req.nextUrl.searchParams.get('status') ?? '';
  const sortBy = req.nextUrl.searchParams.get('sortBy') ?? 'name';
  const sortDir = req.nextUrl.searchParams.get('sortDir') === 'desc' ? 'DESC' : 'ASC';
  const page = Math.max(1, Number(req.nextUrl.searchParams.get('page') || 1));
  const limit = Math.min(200, Math.max(1, Number(req.nextUrl.searchParams.get('limit') || 50)));

  const where: string[] = ['s.workspace_id = ?'];
  const params: Array<string | number> = [auth.workspaceId];

  if (search) {
    where.push('(LOWER(s.name) LIKE ? OR LOWER(c.name) LIKE ? OR LOWER(COALESCE(s.description, \'\')) LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (Number.isInteger(categoryId) && categoryId > 0) {
    where.push('s.category_id = ?');
    params.push(categoryId);
  }
  if (status === 'out_of_stock') {
    where.push('s.current_stock <= 0');
  } else if (status === 'low_stock') {
    where.push('s.current_stock > 0 AND s.current_stock <= s.min_stock');
  } else if (status === 'normal') {
    where.push('s.current_stock > s.min_stock');
  }

  const orderMap: Record<string, string> = {
    name: 's.name',
    category: 'c.name',
    stock: 's.current_stock',
    minStock: 's.min_stock',
    unit: 's.unit',
    updated: 's.updated_at',
  };
  const orderCol = orderMap[sortBy] ?? 's.name';

  const db = getDb();
  const whereSql = where.join(' AND ');
  const countRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM spareparts s JOIN maintenance_categories c ON c.id = s.category_id WHERE ${whereSql}`
    )
    .get(...params) as { cnt: number };

  const offset = (page - 1) * limit;
  const rows = db
    .prepare(`
      SELECT s.*, c.name AS category_name, c.icon AS category_icon, c.color AS category_color
      FROM spareparts s
      JOIN maintenance_categories c ON c.id = s.category_id
      WHERE ${whereSql}
      ORDER BY ${orderCol} ${sortDir}, s.id ASC
      LIMIT ? OFFSET ?
    `)
    .all(...params, limit, offset) as Array<Record<string, unknown>>;

  return ok({
    items: rows.map(mapSparepartRow),
    total: Number(countRow?.cnt ?? 0),
    page,
    limit,
  });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as {
    name?: unknown;
    icon?: unknown;
    categoryId?: unknown;
    itemType?: unknown;
    unit?: unknown;
    minStock?: unknown;
    initialStock?: unknown;
    description?: unknown;
  } | null;

  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const icon = typeof body?.icon === 'string' && body.icon.trim() ? body.icon.trim().slice(0, 64) : null;
  const categoryId = Number(body?.categoryId);
  const itemType =
    body?.itemType === 'liquid' || body?.itemType === 'other' ? body.itemType : 'solid';
  const unit = typeof body?.unit === 'string' ? body.unit.trim() : '';
  const minStock = roundQty(Math.max(0, Number(body?.minStock ?? 0)));
  const initialStock = roundQty(Math.max(0, Number(body?.initialStock ?? 0)));
  const description = typeof body?.description === 'string' ? body.description.trim() || null : null;

  if (name.length < 2 || name.length > 120) {
    return fail('Sparepart name must be between 2 and 120 characters.', 400);
  }
  if (!Number.isInteger(categoryId) || categoryId <= 0) {
    return fail('Please select a valid sparepart category.', 400);
  }
  if (!unit || unit.length > 24) {
    return fail('Unit (e.g. Liter, Pcs, Kg) is required.', 400);
  }
  if (!Number.isFinite(minStock) || !Number.isFinite(initialStock)) {
    return fail('Stock values must be valid numbers.', 400);
  }

  const db = getDb();
  const cat = db
    .prepare('SELECT id FROM maintenance_categories WHERE id = ? AND workspace_id = ?')
    .get(categoryId, auth.workspaceId);
  if (!cat) {
    return fail('Selected category does not exist in this workspace.', 404);
  }

  const now = new Date().toISOString();
  const res = db
    .prepare(`
      INSERT INTO spareparts (
        public_id, workspace_id, category_id, name, icon, item_type, unit,
        current_stock, min_stock, description, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      randomUUID(),
      auth.workspaceId,
      categoryId,
      name,
      icon,
      itemType,
      unit,
      initialStock,
      minStock,
      description,
      now,
      now
    );

  const created = db
    .prepare(`
      SELECT s.*, c.name AS category_name, c.icon AS category_icon, c.color AS category_color
      FROM spareparts s
      JOIN maintenance_categories c ON c.id = s.category_id
      WHERE s.id = ?
    `)
    .get(Number(res.lastInsertRowid)) as Record<string, unknown>;

  return ok(mapSparepartRow(created), 'Sparepart added', 201);
}
