import { NextRequest } from 'next/server';
import { ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { getMaintenanceDashboard } from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const db = getDb();
  const dashboard = getMaintenanceDashboard(db, auth.workspaceId);
  return ok(dashboard);
}
