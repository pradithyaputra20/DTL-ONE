import { NextRequest } from 'next/server';
import { ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { listMaintenanceTransactions } from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const sp = req.nextUrl.searchParams;
  const page = Math.max(1, Number(sp.get('page') || 1));
  const limit = Math.min(200, Math.max(1, Number(sp.get('limit') || 50)));
  const offset = (page - 1) * limit;

  const db = await getDb();
  const result = await listMaintenanceTransactions(db, auth.workspaceId, {
    search: sp.get('search') ?? undefined,
    type: sp.get('type') ?? undefined,
    categoryId: sp.get('categoryId') ? Number(sp.get('categoryId')) : undefined,
    vehicleId: sp.get('vehicleId') ? Number(sp.get('vehicleId')) : undefined,
    startDate: sp.get('startDate') ?? undefined,
    endDate: sp.get('endDate') ?? undefined,
    limit,
    offset,
  });

  return ok({
    transactions: result.transactions,
    total: result.total,
    page,
    limit,
  });
}
