import ExcelJS from 'exceljs';
import { getDb, type DbClient } from '@/lib/db/client';
import { createTransaction } from '@/lib/finance/ledger';
import { formatDateDDMMYYYY, fromMinor, sanitizeCsvCell, toMinor } from '@/lib/finance/money';
import type { TransactionType } from '@/types/finance';

// PRD 1.19 & 5.7: Exact required export column order.
export const REQUIRED_EXPORT_HEADERS = [
  'Nomor',
  'Tanggal',
  'Jenis',
  'Kategori Transaksi',
  'Nama Transaksi',
  'Bukti Transaksi atau Nomor Transaksi',
  'Rekening',
  'Jumlah',
  'Mata Uang',
  'Keterangan',
] as const;

export function mapTransactionTypeToExportLabel(type: TransactionType): string {
  switch (type) {
    case 'income':
      return 'Pemasukan';
    case 'expense':
      return 'Pengeluaran';
    case 'transfer':
      return 'Transfer';
    case 'balance_adjustment':
      return 'Balancing';
    case 'debt_payment':
      return 'Pembayaran Utang';
    case 'debt_receipt':
      return 'Penerimaan Piutang';
    case 'investment_purchase':
      return 'Pembelian Investasi';
    case 'investment_sale':
      return 'Penjualan Investasi';
    case 'asset_purchase':
      return 'Pembelian Aset';
    case 'asset_sale':
      return 'Penjualan Aset';
  }
}

export interface ExportFilter {
  workspaceId: number;
  format: 'csv' | 'xlsx';
  periodType: 'monthly' | 'yearly' | 'custom';
  startDate: string;
  endDate: string;
  walletId?: number | null;
  categoryId?: number | null;
  transactionType?: string | null;
}

export interface ExportRowData {
  nomor: number;
  isoDate: string;
  tanggalText: string;
  jenis: string;
  internalType: TransactionType;
  transferDirection: string | null;
  kategori: string;
  nama: string;
  buktiNomor: string;
  rekening: string;
  jumlah: number;
  currency: string;
  keterangan: string;
}

export function buildExportFilename(filter: ExportFilter): string {
  const ext = filter.format;
  if (filter.periodType === 'monthly') {
    return `DTL_ONE_Transactions_${filter.startDate.slice(0, 7)}.${ext}`;
  }
  if (filter.periodType === 'yearly') {
    return `DTL_ONE_Transactions_${filter.startDate.slice(0, 4)}.${ext}`;
  }
  return `DTL_ONE_Transactions_${filter.startDate}_to_${filter.endDate}.${ext}`;
}

export async function queryExportRows(filter: ExportFilter, db?: DbClient): Promise<ExportRowData[]> {
  const database = db ?? (await getDb());
  const clauses = [
    't.workspace_id = ?',
    't.deleted_at IS NULL',
    'substr(t.transaction_date, 1, 10) BETWEEN ? AND ?',
  ];
  const params: Array<string | number | null> = [filter.workspaceId, filter.startDate, filter.endDate];

  if (filter.walletId) {
    clauses.push('t.wallet_id = ?');
    params.push(filter.walletId);
  }
  if (filter.categoryId) {
    clauses.push('t.category_id = ?');
    params.push(filter.categoryId);
  }
  if (filter.transactionType && filter.transactionType !== 'all') {
    clauses.push('t.transaction_type = ?');
    params.push(filter.transactionType);
  }

  const rows = await database.all<Record<string, unknown>>(
    `
      SELECT
        t.transaction_number,
        t.transaction_type,
        t.transfer_direction,
        t.adjustment_direction,
        t.description,
        t.amount_minor,
        t.currency_code,
        t.transaction_date,
        t.notes,
        w.name AS wallet_name,
        dw.name AS destination_wallet_name,
        c.name AS category_name,
        a.original_filename AS attachment_name
      FROM transactions t
      JOIN wallets w ON w.id = t.wallet_id
      LEFT JOIN wallets dw ON dw.id = t.destination_wallet_id
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      LEFT JOIN transaction_attachments a ON a.transaction_id = t.id
      WHERE ${clauses.join(' AND ')}
      ORDER BY t.transaction_date ASC, t.id ASC
    `,
    ...params
  );

  return rows.map((r, idx) => {
    const internalType = String(r.transaction_type) as TransactionType;
    const txNum = String(r.transaction_number);
    const attachment = r.attachment_name ? ` (${String(r.attachment_name)})` : '';
    const isoDate = String(r.transaction_date).slice(0, 10);
    const noteParts: string[] = [];
    if (internalType === 'transfer' && r.destination_wallet_name) {
      const dir = r.transfer_direction === 'in'
        ? `Transfer in from ${String(r.destination_wallet_name)}`
        : `Transfer out to ${String(r.destination_wallet_name)}`;
      noteParts.push(dir);
    }
    if (internalType === 'balance_adjustment' && r.adjustment_direction) {
      noteParts.push(`Direction: ${String(r.adjustment_direction)}`);
    }
    if (r.notes) noteParts.push(String(r.notes));

    return {
      nomor: idx + 1,
      isoDate,
      tanggalText: formatDateDDMMYYYY(isoDate),
      jenis: mapTransactionTypeToExportLabel(internalType),
      internalType,
      transferDirection: r.transfer_direction ? String(r.transfer_direction) : null,
      kategori: r.category_name
        ? String(r.category_name)
        : internalType === 'transfer'
          ? 'Transfer'
          : internalType === 'balance_adjustment'
            ? 'Balance Adjustment'
            : 'Uncategorized',
      nama: String(r.description),
      buktiNomor: `${txNum}${attachment}`,
      rekening: String(r.wallet_name),
      jumlah: fromMinor(Number(r.amount_minor)),
      currency: String(r.currency_code),
      keterangan: noteParts.join(' | '),
    };
  });
}

export function generateCsvContent(rows: ExportRowData[]): string {
  const headerLine = REQUIRED_EXPORT_HEADERS.map((h) => sanitizeCsvCell(h)).join(',');
  const bodyLines = rows.map((r) =>
    [
      r.nomor,
      r.tanggalText,
      r.jenis,
      r.kategori,
      r.nama,
      r.buktiNomor,
      r.rekening,
      r.jumlah,
      r.currency,
      r.keterangan,
    ]
      .map((cell) => sanitizeCsvCell(cell))
      .join(',')
  );
  // UTF-8 BOM for Microsoft Excel compatibility.
  return `\uFEFF${[headerLine, ...bodyLines].join('\r\n')}`;
}

export async function generateXlsxBuffer(rows: ExportRowData[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DTL ONE';
  wb.created = new Date();

  const headerStyle = (row: ExcelJS.Row) => {
    row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF11130F' } };
    row.alignment = { vertical: 'middle' };
    row.height = 24;
  };

  // Sheet 1: Transactions
  const txSheet = wb.addWorksheet('Transactions', { views: [{ state: 'frozen', ySplit: 1 }] });
  txSheet.columns = REQUIRED_EXPORT_HEADERS.map((header, idx) => ({
    header,
    key: `c${idx}`,
    width: idx === 0 ? 8 : idx === 4 ? 28 : idx === 5 ? 24 : idx === 9 ? 34 : 18,
  }));
  headerStyle(txSheet.getRow(1));

  for (const r of rows) {
    const [y, m, d] = r.isoDate.split('-').map(Number);
    const added = txSheet.addRow({
      c0: r.nomor,
      c1: new Date(Date.UTC(y, m - 1, d)),
      c2: r.jenis,
      c3: r.kategori,
      c4: r.nama,
      c5: r.buktiNomor,
      c6: r.rekening,
      c7: r.jumlah,
      c8: r.currency,
      c9: r.keterangan,
    });
    added.getCell(2).numFmt = 'dd/mm/yyyy';
    added.getCell(8).numFmt = '#,##0.00';
  }
  txSheet.autoFilter = { from: 'A1', to: `J${Math.max(1, rows.length + 1)}` };

  // Compute consolidated summaries strictly excluding transfers & balance adjustments from Income/Expense.
  const totalIncome = rows.filter((r) => r.internalType === 'income').reduce((a, b) => a + b.jumlah, 0);
  const totalExpense = rows.filter((r) => r.internalType === 'expense').reduce((a, b) => a + b.jumlah, 0);
  // Count only outgoing leg so transfer volume is never double-counted.
  const totalTransfer = rows
    .filter((r) => r.internalType === 'transfer' && r.transferDirection !== 'in')
    .reduce((a, b) => a + b.jumlah, 0);

  // Sheet 2: Summary
  const sumSheet = wb.addWorksheet('Summary', { views: [{ state: 'frozen', ySplit: 1 }] });
  sumSheet.columns = [
    { header: 'Metric', key: 'metric', width: 28 },
    { header: 'Amount', key: 'amount', width: 22 },
  ];
  headerStyle(sumSheet.getRow(1));
  const summaryMetrics: Array<[string, number]> = [
    ['Total Income', totalIncome],
    ['Total Expense', totalExpense],
    ['Net Flow (Income - Expense)', totalIncome - totalExpense],
    ['Total Transfer Volume (single-leg)', totalTransfer],
    ['Transaction Rows Exported', rows.length],
  ];
  for (const [m, v] of summaryMetrics) {
    const row = sumSheet.addRow({ metric: m, amount: v });
    if (m !== 'Transaction Rows Exported') row.getCell(2).numFmt = '#,##0.00';
  }

  // Sheet 3: Daily Summary
  const dailyMap = new Map<string, { income: number; expense: number }>();
  for (const r of rows) {
    if (r.internalType !== 'income' && r.internalType !== 'expense') continue;
    const prev = dailyMap.get(r.tanggalText) ?? { income: 0, expense: 0 };
    if (r.internalType === 'income') prev.income += r.jumlah;
    else prev.expense += r.jumlah;
    dailyMap.set(r.tanggalText, prev);
  }
  const daySheet = wb.addWorksheet('Daily Summary', { views: [{ state: 'frozen', ySplit: 1 }] });
  daySheet.columns = [
    { header: 'Tanggal', key: 'date', width: 16 },
    { header: 'Income', key: 'inc', width: 18 },
    { header: 'Expense', key: 'exp', width: 18 },
    { header: 'Net Flow', key: 'net', width: 18 },
  ];
  headerStyle(daySheet.getRow(1));
  for (const [date, v] of dailyMap.entries()) {
    const row = daySheet.addRow({ date, inc: v.income, exp: v.expense, net: v.income - v.expense });
    row.getCell(2).numFmt = '#,##0.00';
    row.getCell(3).numFmt = '#,##0.00';
    row.getCell(4).numFmt = '#,##0.00';
  }

  // Sheet 4: Category Summary
  const catMap = new Map<string, { type: string; total: number; count: number }>();
  for (const r of rows) {
    if (r.internalType !== 'income' && r.internalType !== 'expense') continue;
    const key = `${r.jenis}|${r.kategori}`;
    const prev = catMap.get(key) ?? { type: r.jenis, total: 0, count: 0 };
    prev.total += r.jumlah;
    prev.count += 1;
    catMap.set(key, prev);
  }
  const catSheet = wb.addWorksheet('Category Summary', { views: [{ state: 'frozen', ySplit: 1 }] });
  catSheet.columns = [
    { header: 'Jenis', key: 'type', width: 16 },
    { header: 'Kategori Transaksi', key: 'cat', width: 28 },
    { header: 'Transactions', key: 'cnt', width: 14 },
    { header: 'Total', key: 'tot', width: 20 },
  ];
  headerStyle(catSheet.getRow(1));
  for (const [key, v] of catMap.entries()) {
    const cat = key.split('|')[1];
    const row = catSheet.addRow({ type: v.type, cat, cnt: v.count, tot: v.total });
    row.getCell(4).numFmt = '#,##0.00';
  }

  // Sheet 5: Wallet Summary
  const walMap = new Map<string, { income: number; expense: number; transfer: number }>();
  for (const r of rows) {
    const prev = walMap.get(r.rekening) ?? { income: 0, expense: 0, transfer: 0 };
    if (r.internalType === 'income') prev.income += r.jumlah;
    else if (r.internalType === 'expense') prev.expense += r.jumlah;
    else if (r.internalType === 'transfer' && r.transferDirection !== 'in') prev.transfer += r.jumlah;
    walMap.set(r.rekening, prev);
  }
  const walSheet = wb.addWorksheet('Wallet Summary', { views: [{ state: 'frozen', ySplit: 1 }] });
  walSheet.columns = [
    { header: 'Rekening', key: 'w', width: 24 },
    { header: 'Income', key: 'inc', width: 18 },
    { header: 'Expense', key: 'exp', width: 18 },
    { header: 'Transfer Out', key: 'tr', width: 18 },
  ];
  headerStyle(walSheet.getRow(1));
  for (const [w, v] of walMap.entries()) {
    const row = walSheet.addRow({ w, inc: v.income, exp: v.expense, tr: v.transfer });
    row.getCell(2).numFmt = '#,##0.00';
    row.getCell(3).numFmt = '#,##0.00';
    row.getCell(4).numFmt = '#,##0.00';
  }

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export function parseCsvText(text: string): { headers: string[]; rows: string[][] } {
  const clean = text.replace(/^\uFEFF/, '');
  const lines: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField);
      lines.push(currentRow);
      currentRow = [];
      currentField = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      lines.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    lines.push(currentRow);
  }
  const nonEmpty = lines.filter((r) => r.some((cell) => cell.trim() !== ''));
  return {
    headers: nonEmpty[0]?.map((h) => h.trim()) ?? [],
    rows: nonEmpty.slice(1),
  };
}

export async function parseXlsxBuffer(buffer: Buffer): Promise<{ headers: string[]; rows: string[][] }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = wb.getWorksheet('Transactions') ?? wb.worksheets[0];
  if (!sheet) return { headers: [], rows: [] };

  const headers: string[] = [];
  const rows: string[][] = [];
  sheet.eachRow((row, rowNumber) => {
    const vals = (row.values as unknown[]).slice(1).map((v) => {
      if (v instanceof Date) {
        return formatDateDDMMYYYY(v.toISOString());
      }
      if (v === null || v === undefined) return '';
      if (typeof v === 'object' && 'text' in v) return String((v as { text: unknown }).text);
      return String(v);
    });
    if (rowNumber === 1) headers.push(...vals.map((h) => h.trim()));
    else if (vals.some((c) => c.trim() !== '')) rows.push(vals);
  });
  return { headers, rows };
}

function normalizeDateToIso(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const ddmmyyyy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddmmyyyy) {
    return `${ddmmyyyy[3]}-${ddmmyyyy[2].padStart(2, '0')}-${ddmmyyyy[1].padStart(2, '0')}`;
  }
  return null;
}

export interface ImportRowPreview {
  rowIndex: number;
  date: string;
  type: 'income' | 'expense';
  description: string;
  amount: number;
  walletName: string;
  categoryName: string;
  notes: string;
  status: 'valid' | 'duplicate' | 'error';
  reason?: string;
}

export async function previewImportRows(
  workspaceId: number,
  rows: Array<{ date: string; type: string; description: string; amount: string; wallet?: string; category?: string; notes?: string }>,
  defaultWalletId: number,
  db?: DbClient
): Promise<ImportRowPreview[]> {
  const database = db ?? (await getDb());
  const wallets = await database.all<{ id: number; name: string }>(
    'SELECT id, name FROM wallets WHERE workspace_id = ? AND is_active = 1',
    workspaceId
  );
  const defaultWalletName = wallets.find((w) => Number(w.id) === defaultWalletId)?.name ?? '';

  const results: ImportRowPreview[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const iso = normalizeDateToIso(r.date ?? '');
    const amt = Number(String(r.amount ?? '').replaceAll(',', '').trim());
    const desc = (r.description ?? '').trim();
    const rawType = (r.type ?? '').trim().toLowerCase();
    const type: 'income' | 'expense' =
      rawType.includes('pemasukan') || rawType === 'income' || rawType === 'in' ? 'income' : 'expense';
    const walletName = (r.wallet ?? '').trim() || defaultWalletName;

    if (!iso) {
      results.push({ rowIndex: i + 1, date: r.date, type, description: desc, amount: amt || 0, walletName, categoryName: r.category ?? '', notes: r.notes ?? '', status: 'error', reason: 'Invalid date (use DD/MM/YYYY or YYYY-MM-DD)' });
      continue;
    }
    if (!desc) {
      results.push({ rowIndex: i + 1, date: iso, type, description: '', amount: amt || 0, walletName, categoryName: r.category ?? '', notes: r.notes ?? '', status: 'error', reason: 'Missing transaction description' });
      continue;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      results.push({ rowIndex: i + 1, date: iso, type, description: desc, amount: 0, walletName, categoryName: r.category ?? '', notes: r.notes ?? '', status: 'error', reason: 'Amount must be a positive number' });
      continue;
    }

    const matchedWallet = wallets.find((w) => w.name.toLowerCase() === walletName.toLowerCase());
    const targetWalletId = matchedWallet ? Number(matchedWallet.id) : defaultWalletId;
    const dup = await database.get(
      `
        SELECT 1 FROM transactions
        WHERE workspace_id = ? AND wallet_id = ? AND substr(transaction_date, 1, 10) = ?
          AND amount_minor = ? AND lower(description) = lower(?) AND deleted_at IS NULL
        LIMIT 1
      `,
      workspaceId,
      targetWalletId,
      iso,
      toMinor(amt),
      desc
    );

    if (dup) {
      results.push({ rowIndex: i + 1, date: iso, type, description: desc, amount: amt, walletName: matchedWallet?.name ?? defaultWalletName, categoryName: r.category ?? '', notes: r.notes ?? '', status: 'duplicate', reason: 'Duplicate transaction already exists' });
      continue;
    }

    results.push({ rowIndex: i + 1, date: iso, type, description: desc, amount: amt, walletName: matchedWallet?.name ?? defaultWalletName, categoryName: r.category ?? '', notes: r.notes ?? '', status: 'valid' });
  }
  return results;
}

export async function commitImportRows(
  workspaceId: number,
  userId: number,
  sourceFilename: string,
  previews: ImportRowPreview[],
  defaultWalletId: number,
  db?: DbClient
): Promise<{ jobId: number; successful: number; duplicates: number; failed: number }> {
  const database = db ?? (await getDb());
  const wallets = await database.all<{ id: number; name: string }>(
    'SELECT id, name FROM wallets WHERE workspace_id = ? AND is_active = 1',
    workspaceId
  );
  const categories = await database.all<{ id: number; name: string }>(
    'SELECT id, name FROM transaction_categories WHERE workspace_id = ?',
    workspaceId
  );

  let successful = 0;
  let duplicates = 0;
  let failed = 0;
  const errors: Array<{ row: number; reason: string }> = [];

  for (const row of previews) {
    if (row.status === 'duplicate') {
      duplicates++;
      continue;
    }
    if (row.status === 'error') {
      failed++;
      errors.push({ row: row.rowIndex, reason: row.reason ?? 'Invalid row' });
      continue;
    }
    const w = wallets.find((x) => x.name.toLowerCase() === row.walletName.toLowerCase());
    const c = categories.find((x) => x.name.toLowerCase() === row.categoryName.toLowerCase());
    try {
      await createTransaction(
        {
          workspaceId,
          userId,
          walletId: w ? Number(w.id) : defaultWalletId,
          transactionType: row.type,
          categoryId: c ? Number(c.id) : null,
          description: row.description,
          amountMinor: toMinor(row.amount),
          transactionDate: `${row.date}T12:00:00+07:00`,
          notes: row.notes || `Imported from ${sourceFilename}`,
          idempotencyKey: `imp:${workspaceId}:${row.date}:${row.amount}:${row.description.toLowerCase()}`,
        },
        database
      );
      successful++;
    } catch (e) {
      failed++;
      errors.push({ row: row.rowIndex, reason: e instanceof Error ? e.message : 'Insert failed' });
    }
  }

  const res = await database.run(
    `
      INSERT INTO import_jobs (user_id, workspace_id, source_filename, status, total_rows, successful_rows, duplicate_rows, failed_rows, errors_json, created_at)
      VALUES (?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?)
    `,
    userId,
    workspaceId,
    sourceFilename,
    previews.length,
    successful,
    duplicates,
    failed,
    JSON.stringify(errors),
    new Date().toISOString()
  );

  return { jobId: Number(res.lastInsertRowid), successful, duplicates, failed };
}
