import { NextRequest, NextResponse } from 'next/server';
import { fail, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import {
  buildMaintenanceHistoryXlsx,
  buildMaintenanceReportXlsx,
  buildVehicleHistoryXlsx,
} from '@/lib/maintenance/export';
import {
  getMaintenanceReport,
  listMaintenanceTransactions,
  mapVehicleRow,
} from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const sp = req.nextUrl.searchParams;
  const scope = sp.get('scope') ?? 'history';
  const db = await getDb();

  if (scope === 'vehicle') {
    const vehicleId = Number(sp.get('vehicleId'));
    if (!Number.isInteger(vehicleId) || vehicleId <= 0) {
      return fail('Valid vehicleId is required for vehicle export.', 400);
    }
    const vRow = await db.get(`
        SELECT v.*,
               COUNT(DISTINCT t.id) AS total_maintenance_count,
               COALESCE(SUM(mi.quantity), 0) AS total_quantity_used
        FROM vehicles v
        LEFT JOIN maintenance_transactions t ON t.vehicle_id = v.id AND t.type = 'stock_out'
        LEFT JOIN maintenance_transaction_items mi ON mi.transaction_id = t.id
        WHERE v.id = ? AND v.workspace_id = ?
        GROUP BY v.id
      `, vehicleId, auth.workspaceId) as Record<string, unknown> | undefined;
    if (!vRow) return fail('Vehicle not found.', 404);

    const vehicle = mapVehicleRow(vRow);
    const { transactions } = await listMaintenanceTransactions(db, auth.workspaceId, {
      vehicleId,
      type: 'stock_out',
      search: sp.get('search') ?? undefined,
      startDate: sp.get('startDate') ?? undefined,
      endDate: sp.get('endDate') ?? undefined,
      limit: 500,
    });

    const buf = await buildVehicleHistoryXlsx(vehicle, transactions);
    const safePlate = vehicle.plateNumber.replace(/[^a-zA-Z0-9]+/g, '-');
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename="dtl-one-vehicle-${safePlate}-history.xlsx"`,
      },
    });
  }

  if (scope === 'report') {
    const gRaw = sp.get('granularity');
    const granularity =
      gRaw === 'daily' || gRaw === 'weekly' || gRaw === 'monthly' || gRaw === 'custom'
        ? gRaw
        : 'monthly';
    const report = await getMaintenanceReport(db, auth.workspaceId, {
      granularity,
      startDate: sp.get('startDate') ?? undefined,
      endDate: sp.get('endDate') ?? undefined,
      type: sp.get('type') ?? undefined,
      vehicleId: sp.get('vehicleId') ? Number(sp.get('vehicleId')) : undefined,
    });
    const { transactions: reportTransactions } = await listMaintenanceTransactions(db, auth.workspaceId, {
      startDate: report.startDate,
      endDate: report.endDate,
      type: sp.get('type') ?? undefined,
      vehicleId: sp.get('vehicleId') ? Number(sp.get('vehicleId')) : undefined,
      limit: 500,
    });
    const label = `${granularity.toUpperCase()}${sp.get('type') ? ` - ${sp.get('type')}` : ''}`;
    const buf = await buildMaintenanceReportXlsx(report, label, reportTransactions);
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename="dtl-one-maintenance-report-${report.startDate}-to-${report.endDate}.xlsx"`,
      },
    });
  }

  const { transactions } = await listMaintenanceTransactions(db, auth.workspaceId, {
    search: sp.get('search') ?? undefined,
    type: sp.get('type') ?? undefined,
    categoryId: sp.get('categoryId') ? Number(sp.get('categoryId')) : undefined,
    vehicleId: sp.get('vehicleId') ? Number(sp.get('vehicleId')) : undefined,
    startDate: sp.get('startDate') ?? undefined,
    endDate: sp.get('endDate') ?? undefined,
    limit: 500,
  });

  const buf = await buildMaintenanceHistoryXlsx(transactions);
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="dtl-one-maintenance-history-${stamp}.xlsx"`,
    },
  });
}
