import { NextRequest, NextResponse } from 'next/server';
import { fail, parseIntId, requireSuperAdmin } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { generateCsvContent, generateXlsxBuffer, queryExportRows } from '@/lib/finance/exportImport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const exportId = parseIntId(rawId);
  if (!exportId) return fail('Invalid export ID', 400);

  const db = await getDb();
  const job = await db.get(`
      SELECT id, workspace_id, format, period_type, start_date, end_date,
             wallet_id, category_id, transaction_type, filename
      FROM export_jobs
      WHERE id = ? AND workspace_id = ?
    `, exportId, auth.workspaceId) as Record<string, unknown> | undefined;

  if (!job) return fail('Export job not found', 404);

  const format: 'csv' | 'xlsx' = job.format === 'xlsx' ? 'xlsx' : 'csv';
  const rows = await queryExportRows(
    {
      workspaceId: auth.workspaceId,
      format,
      periodType: String(job.period_type) as 'monthly' | 'yearly' | 'custom',
      startDate: String(job.start_date),
      endDate: String(job.end_date),
      walletId: job.wallet_id ? Number(job.wallet_id) : null,
      categoryId: job.category_id ? Number(job.category_id) : null,
      transactionType: job.transaction_type ? String(job.transaction_type) : null,
    },
    db
  );

  await db.run('UPDATE export_jobs SET download_count = download_count + 1, row_count = ? WHERE id = ? AND workspace_id = ?', rows.length,
    exportId,
    auth.workspaceId);

  const safeFilename = String(job.filename).replace(/[^A-Za-z0-9._-]/g, '_');

  if (format === 'xlsx') {
    const buffer = await generateXlsxBuffer(rows);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${safeFilename}"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  const csv = generateCsvContent(rows);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${safeFilename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
