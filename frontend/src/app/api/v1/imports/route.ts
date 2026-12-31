import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { commitImportRows, previewImportRows, type ImportRowPreview } from '@/lib/finance/exportImport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const db = await getDb();
  const rows = await db.all(`
      SELECT id, source_filename, status, total_rows, successful_rows,
             duplicate_rows, failed_rows, errors_json, created_at
      FROM import_jobs
      WHERE workspace_id = ?
      ORDER BY id DESC
      LIMIT 50
    `, auth.workspaceId) as Array<Record<string, unknown>>;

  const jobs = rows.map((r) => {
    let errors: Array<{ row: number; reason: string }> = [];
    if (typeof r.errors_json === 'string' && r.errors_json) {
      try {
        errors = JSON.parse(r.errors_json) as Array<{ row: number; reason: string }>;
      } catch {
        errors = [];
      }
    }
    return {
      id: Number(r.id),
      sourceFilename: String(r.source_filename),
      status: String(r.status),
      totalRows: Number(r.total_rows),
      successfulRows: Number(r.successful_rows),
      duplicateRows: Number(r.duplicate_rows),
      failedRows: Number(r.failed_rows),
      errors,
      createdAt: String(r.created_at),
    };
  });

  return ok(jobs);
}

interface RawImportRow {
  rowIndex?: number;
  date: string;
  type: string;
  description: string;
  amount: string | number;
  walletName?: string;
  wallet?: string;
  categoryName?: string;
  category?: string;
  notes?: string;
  status?: 'valid' | 'duplicate' | 'error';
  reason?: string;
}

interface CommitImportBody {
  sourceFilename?: string;
  defaultWalletId?: number;
  rows?: RawImportRow[];
}

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as CommitImportBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const sourceFilename = (body.sourceFilename ?? 'import.csv').trim();
  const rawRows = Array.isArray(body.rows) ? body.rows : [];
  if (rawRows.length === 0) {
    return fail('No rows provided to import', 400);
  }

  const db = await getDb();
  let defaultWalletId = Number(body.defaultWalletId ?? 0);
  if (!Number.isInteger(defaultWalletId) || defaultWalletId <= 0) {
    const first = await db.get('SELECT id FROM wallets WHERE workspace_id = ? AND is_active = 1 ORDER BY id ASC LIMIT 1', auth.workspaceId) as { id: number } | undefined;
    if (!first) return fail('No active wallet found in workspace', 400);
    defaultWalletId = Number(first.id);
  } else {
    const exists = await db.get('SELECT id FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1', defaultWalletId, auth.workspaceId);
    if (!exists) return fail('Selected default wallet not found in workspace', 404);
  }

  const hasStatuses = rawRows.every(
    (r) => r.status === 'valid' || r.status === 'duplicate' || r.status === 'error'
  );

  const previews: ImportRowPreview[] = hasStatuses
    ? rawRows.map((r, idx) => ({
        rowIndex: r.rowIndex ?? idx + 1,
        date: String(r.date ?? ''),
        type: r.type === 'income' ? 'income' : 'expense',
        description: String(r.description ?? ''),
        amount: Number(r.amount ?? 0),
        walletName: String(r.walletName ?? r.wallet ?? ''),
        categoryName: String(r.categoryName ?? r.category ?? ''),
        notes: String(r.notes ?? ''),
        status: r.status!,
        reason: r.reason,
      }))
    : await previewImportRows(
        auth.workspaceId,
        rawRows.map((r) => ({
          date: String(r.date ?? ''),
          type: String(r.type ?? 'expense'),
          description: String(r.description ?? ''),
          amount: String(r.amount ?? ''),
          wallet: r.wallet ?? r.walletName ?? '',
          category: r.category ?? r.categoryName ?? '',
          notes: r.notes ?? '',
        })),
        defaultWalletId,
        db
      );

  const result = await commitImportRows(
    auth.workspaceId,
    auth.user.id,
    sourceFilename,
    previews,
    defaultWalletId,
    db
  );

  return ok(result, 'Import completed', 201);
}
