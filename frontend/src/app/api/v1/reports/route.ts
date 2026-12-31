import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin } from '@/lib/api/http';
import { getFinancialReport } from '@/lib/finance/reports';
import type { PeriodGranularity } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_GRANULARITIES = new Set<PeriodGranularity>(['week', 'month', 'year', 'custom']);

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const sp = req.nextUrl.searchParams;
  const rawGranularity = (sp.get('granularity') ?? 'month') as PeriodGranularity;
  const granularity: PeriodGranularity = VALID_GRANULARITIES.has(rawGranularity) ? rawGranularity : 'month';
  const month = sp.get('month') ?? undefined;
  const start = sp.get('start') ?? undefined;
  const end = sp.get('end') ?? undefined;

  if (granularity === 'custom' && start && end) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) {
      return fail('Invalid custom date range (use YYYY-MM-DD)', 400);
    }
  }

  const report = await getFinancialReport(auth.workspaceId, granularity, month, start, end);
  return ok(report);
}
