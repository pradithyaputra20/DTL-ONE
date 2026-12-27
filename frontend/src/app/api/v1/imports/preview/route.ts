import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { parseCsvText, parseXlsxBuffer, previewImportRows } from '@/lib/finance/exportImport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface ColumnMapping {
  date: number;
  type: number;
  description: number;
  amount: number;
  wallet: number;
  category: number;
  notes: number;
}

function findHeaderIndex(headers: string[], candidates: string[]): number {
  const normalized = headers.map((h) => h.trim().toLowerCase());
  for (const candidate of candidates) {
    const exact = normalized.indexOf(candidate);
    if (exact !== -1) return exact;
  }
  for (const candidate of candidates) {
    const partial = normalized.findIndex((h) => h.includes(candidate));
    if (partial !== -1) return partial;
  }
  return -1;
}

function detectMapping(headers: string[]): ColumnMapping {
  return {
    date: findHeaderIndex(headers, ['tanggal', 'date', 'tx date', 'transaction date']),
    type: findHeaderIndex(headers, ['jenis', 'type', 'transaction type', 'kind']),
    description: findHeaderIndex(headers, ['nama transaksi', 'description', 'desc', 'name', 'title', 'merchant']),
    amount: findHeaderIndex(headers, ['jumlah', 'amount', 'nominal', 'value', 'total']),
    wallet: findHeaderIndex(headers, ['rekening', 'wallet', 'account']),
    category: findHeaderIndex(headers, ['kategori transaksi', 'kategori', 'category']),
    notes: findHeaderIndex(headers, ['keterangan', 'notes', 'note', 'memo']),
  };
}

function mapRawRow(row: string[], mapping: ColumnMapping) {
  return {
    date: mapping.date >= 0 ? row[mapping.date] ?? '' : '',
    type: mapping.type >= 0 ? row[mapping.type] ?? 'expense' : 'expense',
    description: mapping.description >= 0 ? row[mapping.description] ?? '' : '',
    amount: mapping.amount >= 0 ? row[mapping.amount] ?? '' : '',
    wallet: mapping.wallet >= 0 ? row[mapping.wallet] ?? '' : '',
    category: mapping.category >= 0 ? row[mapping.category] ?? '' : '',
    notes: mapping.notes >= 0 ? row[mapping.notes] ?? '' : '',
  };
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const db = getDb();
  const contentType = req.headers.get('content-type') ?? '';

  let sourceFilename = 'manual-import.csv';
  let defaultWalletId = 0;
  let headers: string[] = [];
  let rawRows: string[][] = [];
  let structuredRows: Array<{
    date: string;
    type: string;
    description: string;
    amount: string;
    wallet?: string;
    category?: string;
    notes?: string;
  }> | null = null;
  let customMapping: Partial<ColumnMapping> | null = null;

  if (contentType.includes('multipart/form-data')) {
    const form = await req.formData().catch(() => null);
    if (!form) return fail('Invalid multipart form data', 400);

    const file = form.get('file');
    if (!(file instanceof File)) {
      return fail('CSV or XLSX file is required', 400);
    }
    sourceFilename = file.name || 'upload.csv';
    defaultWalletId = Number(form.get('defaultWalletId') ?? 0);

    const mappingRaw = form.get('mapping');
    if (typeof mappingRaw === 'string' && mappingRaw.trim()) {
      try {
        customMapping = JSON.parse(mappingRaw) as Partial<ColumnMapping>;
      } catch {
        return fail('Invalid mapping JSON', 400);
      }
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const lowerName = sourceFilename.toLowerCase();
    try {
      if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xlsm')) {
        const parsed = await parseXlsxBuffer(bytes);
        headers = parsed.headers;
        rawRows = parsed.rows;
      } else if (lowerName.endsWith('.csv') || file.type.includes('csv') || file.type.includes('text')) {
        const parsed = parseCsvText(bytes.toString('utf8'));
        headers = parsed.headers;
        rawRows = parsed.rows;
      } else {
        return fail('Unsupported file type (upload .csv or .xlsx)', 400);
      }
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Failed to parse uploaded file', 400);
    }
  } else {
    const body = (await req.json().catch(() => null)) as
      | {
          sourceFilename?: string;
          defaultWalletId?: number;
          headers?: string[];
          rawRows?: string[][];
          mapping?: Partial<ColumnMapping>;
          rows?: Array<{
            date?: string;
            type?: string;
            description?: string;
            amount?: string | number;
            wallet?: string;
            category?: string;
            notes?: string;
          }>;
        }
      | null;
    if (!body) return fail('Invalid JSON body', 400);

    sourceFilename = (body.sourceFilename ?? 'json-import.csv').trim();
    defaultWalletId = Number(body.defaultWalletId ?? 0);
    customMapping = body.mapping ?? null;

    if (Array.isArray(body.rawRows)) {
      headers = Array.isArray(body.headers) ? body.headers : [];
      rawRows = body.rawRows;
    } else if (Array.isArray(body.rows)) {
      headers = ['date', 'type', 'description', 'amount', 'wallet', 'category', 'notes'];
      structuredRows = body.rows.map((r) => ({
        date: String(r.date ?? ''),
        type: String(r.type ?? 'expense'),
        description: String(r.description ?? ''),
        amount: String(r.amount ?? ''),
        wallet: r.wallet ? String(r.wallet) : '',
        category: r.category ? String(r.category) : '',
        notes: r.notes ? String(r.notes) : '',
      }));
      rawRows = structuredRows.map((r) => [r.date, r.type, r.description, r.amount, r.wallet ?? '', r.category ?? '', r.notes ?? '']);
    } else {
      return fail('Provide either a file upload or rows array', 400);
    }
  }

  // Fallback to first active wallet in workspace if defaultWalletId omitted.
  if (!Number.isInteger(defaultWalletId) || defaultWalletId <= 0) {
    const first = db
      .prepare('SELECT id FROM wallets WHERE workspace_id = ? AND is_active = 1 ORDER BY id ASC LIMIT 1')
      .get(auth.workspaceId) as { id: number } | undefined;
    if (!first) return fail('No active wallet found in workspace', 400);
    defaultWalletId = Number(first.id);
  } else {
    const exists = db
      .prepare('SELECT id FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1')
      .get(defaultWalletId, auth.workspaceId);
    if (!exists) return fail('Selected default wallet not found in workspace', 404);
  }

  const detected = detectMapping(headers);
  const mapping: ColumnMapping = {
    date: customMapping?.date ?? detected.date,
    type: customMapping?.type ?? detected.type,
    description: customMapping?.description ?? detected.description,
    amount: customMapping?.amount ?? detected.amount,
    wallet: customMapping?.wallet ?? detected.wallet,
    category: customMapping?.category ?? detected.category,
    notes: customMapping?.notes ?? detected.notes,
  };

  const rowsForPreview = structuredRows ?? rawRows.map((row) => mapRawRow(row, mapping));
  const preview = previewImportRows(auth.workspaceId, rowsForPreview, defaultWalletId, db);

  const summary = {
    total: preview.length,
    valid: preview.filter((r) => r.status === 'valid').length,
    duplicate: preview.filter((r) => r.status === 'duplicate').length,
    error: preview.filter((r) => r.status === 'error').length,
  };

  return ok({
    sourceFilename,
    defaultWalletId,
    headers,
    sampleRows: rawRows.slice(0, 5),
    mapping,
    preview,
    summary,
  });
}
