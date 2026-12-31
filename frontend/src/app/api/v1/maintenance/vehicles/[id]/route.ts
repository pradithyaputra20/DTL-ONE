import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import {
  listMaintenanceTransactions,
  mapVehicleRow,
  parseReminderDays,
  roundQty,
} from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid vehicle ID.', 400);

  const db = await getDb();
  const row = await db.get(`
      SELECT v.*,
             COUNT(DISTINCT t.id) AS total_maintenance_count,
             COALESCE(SUM(mi.quantity), 0) AS total_quantity_used
      FROM vehicles v
      LEFT JOIN maintenance_transactions t ON t.vehicle_id = v.id AND t.type = 'stock_out'
      LEFT JOIN maintenance_transaction_items mi ON mi.transaction_id = t.id
      WHERE v.id = ? AND v.workspace_id = ?
      GROUP BY v.id
    `, id, auth.workspaceId) as Record<string, unknown> | undefined;

  if (!row) return fail('Vehicle not found.', 404);

  const vehicle = mapVehicleRow(row);
  const search = req.nextUrl.searchParams.get('search') ?? undefined;
  const startDate = req.nextUrl.searchParams.get('startDate') ?? undefined;
  const endDate = req.nextUrl.searchParams.get('endDate') ?? undefined;

  const { transactions: history } = await listMaintenanceTransactions(db, auth.workspaceId, {
    vehicleId: id,
    type: 'stock_out',
    search,
    startDate,
    endDate,
    limit: 200,
  });

  const { transactions: allHistory } = await listMaintenanceTransactions(db, auth.workspaceId, {
    vehicleId: id,
    type: 'stock_out',
    limit: 500,
  });

  const usageMap = new Map<string, { name: string; unit: string; total: number; count: number }>();
  for (const tx of allHistory) {
    for (const item of tx.items) {
      const key = `${item.sparepartName}::${item.unit}`;
      const existing = usageMap.get(key) ?? {
        name: item.sparepartName,
        unit: item.unit,
        total: 0,
        count: 0,
      };
      existing.total = roundQty(existing.total + item.quantity);
      existing.count += 1;
      usageMap.set(key, existing);
    }
  }

  let mostUsedSparepart: { name: string; total: number; unit: string; count: number } | null = null;
  for (const val of usageMap.values()) {
    if (!mostUsedSparepart || val.count > mostUsedSparepart.count || val.total > mostUsedSparepart.total) {
      mostUsedSparepart = val;
    }
  }

  const lastMaintenanceDate = allHistory[0]
    ? `${allHistory[0].transactionDate} ${allHistory[0].transactionTime}`
    : null;

  return ok({
    vehicle,
    summary: {
      totalMaintenanceTx: allHistory.length,
      uniqueSparepartTypes: usageMap.size,
      totalQuantityUsed: vehicle.totalQuantityUsed,
      mostUsedSparepart,
      lastMaintenanceDate,
      kirStatus: vehicle.kir.status,
      stnkStatus: vehicle.stnk.status,
    },
    history,
  });
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid vehicle ID.', 400);

  const db = await getDb();
  const existing = await db.get('SELECT * FROM vehicles WHERE id = ? AND workspace_id = ?', id, auth.workspaceId) as Record<string, unknown> | undefined;
  if (!existing) return fail('Vehicle not found.', 404);

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const plateNumber =
    typeof body?.plateNumber === 'string' && body.plateNumber.trim()
      ? body.plateNumber.trim().toUpperCase()
      : String(existing.plate_number);
  const name =
    typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : String(existing.name);
  const vehicleType =
    typeof body?.vehicleType === 'string' && body.vehicleType.trim()
      ? body.vehicleType.trim()
      : String(existing.vehicle_type);
  const specification =
    body?.specification === undefined
      ? existing.specification
        ? String(existing.specification)
        : null
      : typeof body.specification === 'string'
        ? body.specification.trim() || null
        : null;
  const driver =
    typeof body?.driver === 'string' && body.driver.trim()
      ? body.driver.trim()
      : String(existing.driver);
  const iconType =
    body?.iconType === 'upload' || body?.iconType === 'emoji' || body?.iconType === 'preset'
      ? body.iconType
      : String(existing.icon_type);
  const iconValue =
    typeof body?.iconValue === 'string' && body.iconValue.trim()
      ? body.iconValue.trim()
      : String(existing.icon_value);
  const kirDueDate =
    typeof body?.kirDueDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(body.kirDueDate)
      ? body.kirDueDate.slice(0, 10)
      : String(existing.kir_due_date);
  const stnkDueDate =
    typeof body?.stnkDueDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(body.stnkDueDate)
      ? body.stnkDueDate.slice(0, 10)
      : String(existing.stnk_due_date);
  const reminderDays =
    body?.reminderDays !== undefined
      ? parseReminderDays(body.reminderDays)
      : parseReminderDays(existing.reminder_days_json);
  const description =
    body?.description === undefined
      ? existing.description
        ? String(existing.description)
        : null
      : typeof body.description === 'string'
        ? body.description.trim() || null
        : null;

  await db.run(`
    UPDATE vehicles
    SET plate_number = ?, name = ?, vehicle_type = ?, specification = ?, driver = ?,
        icon_type = ?, icon_value = ?, kir_due_date = ?, stnk_due_date = ?,
        reminder_days_json = ?, description = ?, updated_at = ?
    WHERE id = ? AND workspace_id = ?
  `, plateNumber,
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
    new Date().toISOString(),
    id,
    auth.workspaceId);

  const updated = await db.get(`
      SELECT v.*,
             COUNT(DISTINCT t.id) AS total_maintenance_count,
             COALESCE(SUM(mi.quantity), 0) AS total_quantity_used
      FROM vehicles v
      LEFT JOIN maintenance_transactions t ON t.vehicle_id = v.id AND t.type = 'stock_out'
      LEFT JOIN maintenance_transaction_items mi ON mi.transaction_id = t.id
      WHERE v.id = ?
      GROUP BY v.id
    `, id) as Record<string, unknown>;

  return ok(mapVehicleRow(updated), 'Vehicle updated');
}

export const PUT = PATCH;

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid vehicle ID.', 400);

  const db = await getDb();
  const existing = await db.get('SELECT id FROM vehicles WHERE id = ? AND workspace_id = ?', id, auth.workspaceId);
  if (!existing) return fail('Vehicle not found.', 404);

  await db.run('DELETE FROM vehicles WHERE id = ? AND workspace_id = ?', id, auth.workspaceId);
  return ok({ deleted: true }, 'Vehicle deleted');
}
