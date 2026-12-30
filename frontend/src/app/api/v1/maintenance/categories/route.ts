import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { mapCategoryRow } from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const search = req.nextUrl.searchParams.get('search')?.trim().toLowerCase() ?? '';
  const db = getDb();

  const params: Array<string | number> = [auth.workspaceId];
  let where = 'c.workspace_id = ?';
  if (search) {
    where += ' AND (LOWER(c.name) LIKE ? OR LOWER(COALESCE(c.description, \'\')) LIKE ?)';
    params.push(`%${search}%`, `%${search}%`);
  }

  const rows = db
    .prepare(`
      SELECT c.*,
             COUNT(s.id) AS sparepart_count,
             COALESCE(SUM(s.current_stock), 0) AS total_quantity
      FROM maintenance_categories c
      LEFT JOIN spareparts s ON s.category_id = c.id
      WHERE ${where}
      GROUP BY c.id
      ORDER BY c.name ASC
    `)
    .all(...params) as Array<Record<string, unknown>>;

  return ok(rows.map(mapCategoryRow));
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as {
    name?: unknown;
    icon?: unknown;
    color?: unknown;
    description?: unknown;
  } | null;

  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const icon = typeof body?.icon === 'string' && body.icon.trim() ? body.icon.trim() : 'package';
  const color = typeof body?.color === 'string' && body.color.trim() ? body.color.trim() : '#1B1E17';
  const description = typeof body?.description === 'string' ? body.description.trim() : null;

  if (name.length < 2 || name.length > 80) {
    return fail('Category name must be between 2 and 80 characters.', 400);
  }

  const db = getDb();
  const now = new Date().toISOString();

  try {
    const res = db
      .prepare(`
        INSERT INTO maintenance_categories (workspace_id, name, icon, color, description, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(auth.workspaceId, name, icon, color, description || null, now, now);

    const created = db
      .prepare(
        'SELECT c.*, 0 AS sparepart_count, 0 AS total_quantity FROM maintenance_categories c WHERE c.id = ?'
      )
      .get(Number(res.lastInsertRowid)) as Record<string, unknown>;

    return ok(mapCategoryRow(created), 'Category created', 201);
  } catch {
    return fail('A maintenance category with this name already exists.', 409);
  }
}
