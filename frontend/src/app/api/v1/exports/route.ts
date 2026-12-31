import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { buildExportFilename, queryExportRows } from '@/lib/finance/exportImport';
import { todayJakartaISO } from '@/lib/finance/money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const db = await getDb();
  const rows = await db.all(`
      SELECT id, format, period_type, start_date, end_date, wallet_id, category_id,
             transaction_type, filename, row_count, status, download_count, created_at
      FROM export_jobs
      WHERE workspace_id = ?
      ORDER BY id DESC
      LIMIT 50
    `, auth.workspaceId) as Array<Record<string, unknown>>;

  const jobs = rows.map((r) => {
    const id = Number(r.id);
    return {
      id,
      format: String(r.format),
      periodType: String(r.period_type),
      startDate: String(r.start_date),
      endDate: String(r.end_date),
      walletId: r.wallet_id ? Number(r.wallet_id) : null,
      categoryId: r.category_id ? Number(r.category_id) : null,
      transactionType: r.transaction_type ? String(r.transaction_type) : null,
      filename: String(r.filename),
      rowCount: Number(r.row_count),
      status: String(r.status),
      downloadCount: Number(r.download_count),
      downloadUrl: `/api/v1/exports/${id}/download`,
      createdAt: String(r.created_at),
    };
  });

  return ok(jobs);
}

interface CreateExportBody {
  format?: 'csv' | 'xlsx';
  periodType?: 'monthly' | 'yearly' | 'custom';
  month?: string;
  year?: string;
  startDate?: string;
  endDate?: string;
  walletId?: number | null;
  categoryId?: number | null;
  transactionType?: string | null;
}

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as CreateExportBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const format: 'csv' | 'xlsx' = body.format === 'xlsx' ? 'xlsx' : 'csv';
  const periodType: 'monthly' | 'yearly' | 'custom' =
    body.periodType === 'yearly' || body.periodType === 'custom' ? body.periodType : 'monthly';

  const today = todayJakartaISO();
  let startDate = '';
  let endDate = '';

  if (periodType === 'monthly') {
    const month = body.month && /^\d{4}-\d{2}$/.test(body.month) ? body.month : today.slice(0, 7);
    const [y, m] = month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    startDate = `${month}-01`;
    endDate = `${month}-${String(lastDay).padStart(2, '0')}`;
  } else if (periodType === 'yearly') {
    const year = body.year && /^\d{4}$/.test(body.year) ? body.year : today.slice(0, 4);
    startDate = `${year}-01-01`;
    endDate = `${year}-12-31`;
  } else {
    startDate = (body.startDate ?? '').slice(0, 10);
    endDate = (body.endDate ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) {
      return fail('Valid startDate and endDate (YYYY-MM-DD) are required for custom exports', 400);
    }
  }

  const walletId = body.walletId && Number(body.walletId) > 0 ? Number(body.walletId) : null;
  const categoryId = body.categoryId && Number(body.categoryId) > 0 ? Number(body.categoryId) : null;
  const transactionType =
    body.transactionType && body.transactionType !== 'all' ? String(body.transactionType) : null;

  const filter = {
    workspaceId: auth.workspaceId,
    format,
    periodType,
    startDate,
    endDate,
    walletId,
    categoryId,
    transactionType,
  };

  const db = await getDb();
  const rows = await queryExportRows(filter, db);
  const filename = buildExportFilename(filter);
  const now = new Date().toISOString();

  const res = await db.run(`
      INSERT INTO export_jobs (
        user_id, workspace_id, format, period_type, start_date, end_date,
        wallet_id, category_id, transaction_type, filename, row_count, status, download_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', 0, ?)
    `, auth.user.id,
      auth.workspaceId,
      format,
      periodType,
      startDate,
      endDate,
      walletId,
      categoryId,
      transactionType,
      filename,
      rows.length,
      now);

  const id = Number(res.lastInsertRowid);
  return ok(
    {
      id,
      filename,
      rowCount: rows.length,
      downloadUrl: `/api/v1/exports/${id}/download`,
    },
    'Export prepared',
    201
  );
}
