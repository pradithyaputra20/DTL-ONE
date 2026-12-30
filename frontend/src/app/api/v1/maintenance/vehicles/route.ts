import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { mapVehicleRow, parseReminderDays } from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const search = req.nextUrl.searchParams.get('search')?.trim().toLowerCase() ?? '';
  const db = getDb();

  const params: Array<string | number> = [auth.workspaceId];
  let where = 'v.workspace_id = ?';
  if (search) {
    where +=
      ' AND (LOWER(v.plate_number) LIKE ? OR LOWER(v.name) LIKE ? OR LOWER(v.driver) LIKE ? OR LOWER(v.vehicle_type) LIKE ?)';
    const q = `%${search}%`;
    params.push(q, q, q, q);
  }

  const rows = db
    .prepare(`
      SELECT v.*,
             COUNT(DISTINCT t.id) AS total_maintenance_count,
             COALESCE(SUM(mi.quantity), 0) AS total_quantity_used
      FROM vehicles v
      LEFT JOIN maintenance_transactions t ON t.vehicle_id = v.id AND t.type = 'stock_out'
      LEFT JOIN maintenance_transaction_items mi ON mi.transaction_id = t.id
      WHERE ${where}
      GROUP BY v.id
      ORDER BY v.plate_number ASC
    `)
    .all(...params) as Array<Record<string, unknown>>;

  return ok(rows.map((r) => mapVehicleRow(r)));
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const plateNumber = typeof body?.plateNumber === 'string' ? body.plateNumber.trim().toUpperCase() : '';
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const vehicleType = typeof body?.vehicleType === 'string' ? body.vehicleType.trim() : '';
  const specification = typeof body?.specification === 'string' ? body.specification.trim() || null : null;
  const driver = typeof body?.driver === 'string' ? body.driver.trim() : '';
  const iconType = body?.iconType === 'upload' ? 'upload' : body?.iconType === 'emoji' ? 'emoji' : 'preset';
  const iconValue = typeof body?.iconValue === 'string' && body.iconValue.trim() ? body.iconValue.trim() : 'truck';
  const kirDueDate = typeof body?.kirDueDate === 'string' ? body.kirDueDate.slice(0, 10) : '';
  const stnkDueDate = typeof body?.stnkDueDate === 'string' ? body.stnkDueDate.slice(0, 10) : '';
  const reminderDays = parseReminderDays(body?.reminderDays ?? [30, 14, 7, 1]);
  const description = typeof body?.description === 'string' ? body.description.trim() || null : null;

  if (!plateNumber || plateNumber.length < 3) return fail('Plate number is required.', 400);
  if (!name) return fail('Vehicle name is required.', 400);
  if (!vehicleType) return fail('Vehicle type is required.', 400);
  if (!driver) return fail('Driver name is required.', 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(kirDueDate)) return fail('Valid KIR due date is required.', 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(stnkDueDate)) return fail('Valid STNK due date is required.', 400);

  const db = getDb();
  const now = new Date().toISOString();
  const res = db
    .prepare(`
      INSERT INTO vehicles (
        public_id, workspace_id, plate_number, name, vehicle_type, specification,
        driver, icon_type, icon_value, kir_due_date, stnk_due_date, reminder_days_json,
        description, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      randomUUID(),
      auth.workspaceId,
      plateNumber,
      name,
      vehicleType,
      specification,
      driver,
      iconType,
      iconValue,
      kirDueDate,
      stnkDueDate,
      JSON.stringify(reminderDays),
      description,
      now,
      now
    );

  const created = db
    .prepare('SELECT *, 0 AS total_maintenance_count, 0 AS total_quantity_used FROM vehicles WHERE id = ?')
    .get(Number(res.lastInsertRowid)) as Record<string, unknown>;

  return ok(mapVehicleRow(created), 'Vehicle registered', 201);
}
