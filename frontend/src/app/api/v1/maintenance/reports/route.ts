import { NextRequest } from 'next/server';
import { ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { getMaintenanceReport } from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const sp = req.nextUrl.searchParams;
  const gRaw = sp.get('granularity');
  const granularity =
    gRaw === 'daily' || gRaw === 'weekly' || gRaw === 'monthly' || gRaw === 'custom'
      ? gRaw
      : 'monthly';

  const db = await getDb();
  const report = await getMaintenanceReport(db, auth.workspaceId, {
    granularity,
    startDate: sp.get('startDate') ?? undefined,
    endDate: sp.get('endDate') ?? undefined,
    type: sp.get('type') ?? undefined,
    vehicleId: sp.get('vehicleId') ? Number(sp.get('vehicleId')) : undefined,
  });

  return ok(report);
}
