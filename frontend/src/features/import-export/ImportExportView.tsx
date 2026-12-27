'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAppContext } from '@/components/layout/AppContext';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  StatusBadge,
} from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { formatMoney, formatShortDate } from '@/lib/formatters/client';
import type { CategoryRecord, WalletRecord } from '@/types/finance';

const PRD_COLUMNS = [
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
];

interface ExportJobRecord {
  id: number;
  format: 'csv' | 'xlsx';
  periodType: 'monthly' | 'yearly' | 'custom';
  startDate: string;
  endDate: string;
  filename: string;
  rowCount: number;
  status: string;
  downloadCount: number;
  createdAt: string;
}

interface ImportJobRecord {
  id: number;
  sourceFilename: string;
  status: string;
  totalRows: number;
  successfulRows: number;
  duplicateRows: number;
  failedRows: number;
  createdAt: string;
}

interface ImportPreviewRow {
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

function extractList<T>(data: unknown, key: string): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object' && key in data) {
    const val = (data as Record<string, unknown>)[key];
    if (Array.isArray(val)) return val as T[];
  }
  return [];
}

function monthRange(monthKey: string): { start: string; end: string } {
  const [y, m] = monthKey.split('-').map(Number);
  const sy = y || 2026;
  const sm = m || 12;
  const lastDay = new Date(Date.UTC(sy, sm, 0)).getUTCDate();
  return {
    start: `${sy}-${String(sm).padStart(2, '0')}-01`,
    end: `${sy}-${String(sm).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function ImportExportView() {
  const { periodMonth, user, bumpDataVersion, refreshShell, notify } = useAppContext();
  const currency = user.defaultCurrency || 'IDR';

  const [tab, setTab] = useState<'export' | 'import'>('export');
  const [wallets, setWallets] = useState<WalletRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [exportsHistory, setExportsHistory] = useState<ExportJobRecord[]>([]);
  const [importsHistory, setImportsHistory] = useState<ImportJobRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const initialBounds = monthRange(periodMonth);
  const [format, setFormat] = useState<'csv' | 'xlsx'>('xlsx');
  const [periodType, setPeriodType] = useState<'monthly' | 'yearly' | 'custom'>('monthly');
  const [startDate, setStartDate] = useState(initialBounds.start);
  const [endDate, setEndDate] = useState(initialBounds.end);
  const [walletFilter, setWalletFilter] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [exporting, setExporting] = useState(false);

  const [file, setFile] = useState<File | null>(null);
  const [defaultWalletId, setDefaultWalletId] = useState('');
  const [previewRows, setPreviewRows] = useState<ImportPreviewRow[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<{
    successful: number;
    duplicates: number;
    failed: number;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [wRes, cRes, eRes, iRes] = await Promise.all([
      apiFetch<WalletRecord[] | { wallets: WalletRecord[] }>('/api/v1/wallets'),
      apiFetch<CategoryRecord[] | { categories: CategoryRecord[] }>('/api/v1/categories'),
      apiFetch<ExportJobRecord[] | { exports: ExportJobRecord[] }>('/api/v1/exports'),
      apiFetch<ImportJobRecord[] | { imports: ImportJobRecord[] }>('/api/v1/imports'),
    ]);
    if (!eRes.success && !iRes.success) {
      setError(eRes.message || 'Failed to load import/export history');
      setLoading(false);
      return;
    }
    const wList = wRes.success ? extractList<WalletRecord>(wRes.data, 'wallets') : [];
    setWallets(wList);
    setCategories(cRes.success ? extractList<CategoryRecord>(cRes.data, 'categories') : []);
    setExportsHistory(eRes.success ? extractList<ExportJobRecord>(eRes.data, 'exports') : []);
    setImportsHistory(iRes.success ? extractList<ImportJobRecord>(iRes.data, 'imports') : []);
    if (wList.length > 0) {
      setDefaultWalletId((prev) => prev || String(wList[0].id));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (periodType === 'monthly') {
      const b = monthRange(periodMonth);
      setStartDate(b.start);
      setEndDate(b.end);
    } else if (periodType === 'yearly') {
      const year = periodMonth.slice(0, 4) || '2026';
      setStartDate(`${year}-01-01`);
      setEndDate(`${year}-12-31`);
    }
  }, [periodType, periodMonth]);

  const handleGenerateExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!startDate || !endDate || endDate < startDate) {
      notify('Select a valid date range.', 'error');
      return;
    }
    setExporting(true);
    const res = await apiFetch<ExportJobRecord>('/api/v1/exports', {
      method: 'POST',
      body: JSON.stringify({
        format,
        periodType,
        startDate,
        endDate,
        walletId: walletFilter ? Number(walletFilter) : null,
        categoryId: catFilter ? Number(catFilter) : null,
        transactionType: typeFilter === 'all' ? null : typeFilter,
      }),
    });
    setExporting(false);
    if (!res.success || !res.data) {
      notify(res.message || 'Could not generate export.', 'error');
      return;
    }
    const downloadUrl = `/api/v1/exports/${res.data.id}/download`;
    const anchor = document.createElement('a');
    anchor.href = downloadUrl;
    anchor.download = res.data.filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    notify(`Export ready: ${res.data.filename}`, 'success');
    void loadData();
  };

  const handlePreviewFile = async () => {
    if (!file) {
      notify('Select a CSV or XLSX file first.', 'error');
      return;
    }
    if (!defaultWalletId) {
      notify('Select a default wallet for unmatched rows.', 'error');
      return;
    }
    setPreviewing(true);
    setImportSummary(null);
    const fd = new FormData();
    fd.append('file', file);
    fd.append('action', 'preview');
    fd.append('defaultWalletId', defaultWalletId);
    const res = await apiFetch<{ rows: ImportPreviewRow[] } | ImportPreviewRow[]>(
      '/api/v1/imports',
      { method: 'POST', body: fd }
    );
    setPreviewing(false);
    if (!res.success) {
      notify(res.message || 'Failed to preview import file.', 'error');
      return;
    }
    const rows = Array.isArray(res.data)
      ? res.data
      : res.data && 'rows' in res.data
        ? res.data.rows
        : [];
    setPreviewRows(rows);
    notify(`Previewed ${rows.length} rows.`, 'info');
  };

  const handleConfirmImport = async () => {
    if (!file || previewRows.length === 0) return;
    setImporting(true);
    const res = await apiFetch<{
      successful: number;
      duplicates: number;
      failed: number;
    }>('/api/v1/imports', {
      method: 'POST',
      body: JSON.stringify({
        action: 'commit',
        sourceFilename: file.name,
        defaultWalletId: Number(defaultWalletId),
        rows: previewRows,
      }),
    });
    setImporting(false);
    if (!res.success || !res.data) {
      notify(res.message || 'Failed to commit import.', 'error');
      return;
    }
    setImportSummary(res.data);
    setPreviewRows([]);
    setFile(null);
    notify(
      `Imported ${res.data.successful} rows (${res.data.duplicates} duplicates, ${res.data.failed} errors).`,
      'success'
    );
    bumpDataVersion();
    void refreshShell();
    void loadData();
  };

  const validCount = previewRows.filter((r) => r.status === 'valid').length;
  const dupCount = previewRows.filter((r) => r.status === 'duplicate').length;
  const errCount = previewRows.filter((r) => r.status === 'error').length;

  return (
    <div className="space-y-6">
      <div
        className="inline-flex p-1 rounded-full bg-surface-container-high border border-outline w-fit"
        role="tablist"
        aria-label="Import and Export tabs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'export'}
          onClick={() => setTab('export')}
          className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${
            tab === 'export'
              ? 'bg-secondary text-on-secondary'
              : 'text-on-surface-variant hover:text-on-surface'
          }`}
        >
          Export Center
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'import'}
          onClick={() => setTab('import')}
          className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${
            tab === 'import'
              ? 'bg-secondary text-on-secondary'
              : 'text-on-surface-variant hover:text-on-surface'
          }`}
        >
          Import Wizard
        </button>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} height="h-20" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : tab === 'export' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleGenerateExport}
              className="lg:col-span-7 bg-surface border border-outline rounded-2xl p-5 space-y-4"
            >
              <h2 className="text-[16px] font-semibold text-on-surface">
                Generate Report Export
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="exp-format" className="block text-[12px] font-semibold text-on-surface mb-1">
                    Format
                  </label>
                  <select
                    id="exp-format"
                    value={format}
                    onChange={(e) => setFormat(e.target.value as 'csv' | 'xlsx')}
                    className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                  >
                    <option value="xlsx">Excel Workbook (XLSX, 5 sheets)</option>
                    <option value="csv">CSV (UTF-8 BOM)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="exp-period" className="block text-[12px] font-semibold text-on-surface mb-1">
                    Period
                  </label>
                  <select
                    id="exp-period"
                    value={periodType}
                    onChange={(e) =>
                      setPeriodType(e.target.value as 'monthly' | 'yearly' | 'custom')
                    }
                    className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                    <option value="custom">Custom Date Range</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="exp-start" className="block text-[12px] font-semibold text-on-surface mb-1">
                    Start Date
                  </label>
                  <input
                    id="exp-start"
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setPeriodType('custom');
                      setStartDate(e.target.value);
                    }}
                    className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="exp-end" className="block text-[12px] font-semibold text-on-surface mb-1">
                    End Date
                  </label>
                  <input
                    id="exp-end"
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setPeriodType('custom');
                      setEndDate(e.target.value);
                    }}
                    className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="exp-wallet" className="block text-[12px] font-semibold text-on-surface mb-1">
                    Wallet Filter
                  </label>
                  <select
                    id="exp-wallet"
                    value={walletFilter}
                    onChange={(e) => setWalletFilter(e.target.value)}
                    className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                  >
                    <option value="">All wallets</option>
                    {wallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="exp-cat" className="block text-[12px] font-semibold text-on-surface mb-1">
                    Category Filter
                  </label>
                  <select
                    id="exp-cat"
                    value={catFilter}
                    onChange={(e) => setCatFilter(e.target.value)}
                    className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                  >
                    <option value="">All categories</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="exp-type" className="block text-[12px] font-semibold text-on-surface mb-1">
                    Type Filter
                  </label>
                  <select
                    id="exp-type"
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value)}
                    className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                  >
                    <option value="all">All types</option>
                    <option value="income">Income (Pemasukan)</option>
                    <option value="expense">Expense (Pengeluaran)</option>
                    <option value="transfer">Transfer</option>
                    <option value="balance_adjustment">Adjustment (Balancing)</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={exporting}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  download
                </span>
                {exporting ? 'Generating...' : 'Generate & Download'}
              </button>
            </form>

            <aside className="lg:col-span-5 bg-sidebar text-on-sidebar border border-dtl-navy-hover rounded-2xl p-5 space-y-4">
              <h3 className="text-[15px] font-semibold">PRD Export Specification</h3>
              <p className="text-[12px] text-dtl-muted-nav">
                Every CSV and XLSX Transactions sheet enforces these exact 10 column headers in order:
              </p>
              <ol className="grid grid-cols-1 gap-1.5 text-[12px]">
                {PRD_COLUMNS.map((col, idx) => (
                  <li key={col} className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded bg-dtl-navy-hover text-primary text-[11px] font-semibold flex items-center justify-center tabular-nums">
                      {idx + 1}
                    </span>
                    <span className="font-mono text-[11px]">{col}</span>
                  </li>
                ))}
              </ol>
              <div className="pt-3 border-t border-dtl-navy-hover space-y-1.5 text-[12px]">
                <p className="font-semibold text-primary">Type Mapping Rule</p>
                <p className="text-dtl-muted-nav">
                  Internal <code className="text-on-sidebar">transfer</code> exports as{' '}
                  <strong className="text-on-sidebar">Transfer</strong> (excluded from Income/Expense totals, single-leg volume summary).
                </p>
                <p className="text-dtl-muted-nav">
                  Internal <code className="text-on-sidebar">balance_adjustment</code> exports as{' '}
                  <strong className="text-on-sidebar">Balancing</strong> (audited reconciliation variance, separate from Transfer).
                </p>
              </div>
            </aside>
          </div>

          <section className="space-y-3">
            <h2 className="text-[16px] font-semibold text-on-surface">
              Export History ({exportsHistory.length})
            </h2>
            {exportsHistory.length === 0 ? (
              <EmptyState
                icon="download"
                title="No exports generated yet"
                description="Generate a CSV or XLSX report above to download and archive it here."
              />
            ) : (
              <div className="bg-surface border border-outline rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[640px]">
                    <thead>
                      <tr className="bg-surface-container-high border-b border-outline text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
                        <th className="py-3 px-4">Filename</th>
                        <th className="py-3 px-4">Format</th>
                        <th className="py-3 px-4">Range</th>
                        <th className="py-3 px-4 text-right">Rows</th>
                        <th className="py-3 px-4">Created</th>
                        <th className="py-3 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline">
                      {exportsHistory.map((job) => (
                        <tr key={job.id} className="hover:bg-surface-container/60">
                          <td className="py-3 px-4 text-[13px] font-medium text-on-surface font-mono">
                            {job.filename}
                          </td>
                          <td className="py-3 px-4">
                            <StatusBadge tone="neutral">{job.format.toUpperCase()}</StatusBadge>
                          </td>
                          <td className="py-3 px-4 text-[12px] text-on-surface-variant tabular-nums">
                            {job.startDate} to {job.endDate}
                          </td>
                          <td className="py-3 px-4 text-right text-[13px] text-on-surface tabular-nums">
                            {job.rowCount}
                          </td>
                          <td className="py-3 px-4 text-[12px] text-on-surface-variant">
                            {formatShortDate(job.createdAt)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <a
                              href={`/api/v1/exports/${job.id}/download`}
                              download={job.filename}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[8px] border border-outline-strong bg-surface text-[12px] font-semibold text-on-surface hover:bg-surface-container-high"
                            >
                              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                                download
                              </span>
                              Download
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="bg-surface border border-outline rounded-2xl p-5 space-y-4">
            <h2 className="text-[16px] font-semibold text-on-surface">
              Import CSV or XLSX Statements
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div>
                <label htmlFor="imp-file" className="block text-[12px] font-semibold text-on-surface mb-1">
                  File (CSV / XLSX)
                </label>
                <input
                  id="imp-file"
                  type="file"
                  accept=".csv,.xlsx"
                  onChange={(e) => {
                    setFile(e.target.files?.[0] ?? null);
                    setPreviewRows([]);
                    setImportSummary(null);
                  }}
                  className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                />
              </div>
              <div>
                <label htmlFor="imp-wallet" className="block text-[12px] font-semibold text-on-surface mb-1">
                  Default Wallet
                </label>
                <select
                  id="imp-wallet"
                  value={defaultWalletId}
                  onChange={(e) => setDefaultWalletId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                >
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                disabled={!file || previewing}
                onClick={() => void handlePreviewFile()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-[10px] bg-secondary text-on-secondary text-[13px] font-semibold hover:opacity-90"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  preview
                </span>
                {previewing ? 'Parsing...' : 'Preview File'}
              </button>
            </div>

            {importSummary ? (
              <div className="rounded-xl bg-income-bg border border-income/30 p-4 flex flex-wrap items-center gap-4 text-[13px]">
                <span className="font-semibold text-income">Import completed:</span>
                <span className="tabular-nums text-on-surface">
                  <strong>{importSummary.successful}</strong> added
                </span>
                <span className="tabular-nums text-on-surface-variant">
                  <strong>{importSummary.duplicates}</strong> duplicates skipped
                </span>
                <span className="tabular-nums text-expense">
                  <strong>{importSummary.failed}</strong> failed
                </span>
              </div>
            ) : null}

            {previewRows.length > 0 ? (
              <div className="space-y-3 pt-2 border-t border-outline">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-2 text-[12px]">
                    <StatusBadge tone="income">{validCount} Valid</StatusBadge>
                    <StatusBadge tone="warning">{dupCount} Duplicate</StatusBadge>
                    <StatusBadge tone="expense">{errCount} Error</StatusBadge>
                  </div>
                  <button
                    type="button"
                    disabled={validCount === 0 || importing}
                    onClick={() => void handleConfirmImport()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      upload
                    </span>
                    {importing ? 'Importing...' : `Confirm Import (${validCount} valid)`}
                  </button>
                </div>

                <div className="border border-outline rounded-xl overflow-hidden">
                  <div className="overflow-x-auto max-h-96">
                    <table className="w-full text-left border-collapse min-w-[680px]">
                      <thead>
                        <tr className="bg-surface-container-high border-b border-outline text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
                          <th className="py-2.5 px-3">#</th>
                          <th className="py-2.5 px-3">Date</th>
                          <th className="py-2.5 px-3">Description</th>
                          <th className="py-2.5 px-3">Wallet</th>
                          <th className="py-2.5 px-3 text-right">Amount</th>
                          <th className="py-2.5 px-3">Validation</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline">
                        {previewRows.map((row) => (
                          <tr key={row.rowIndex}>
                            <td className="py-2 px-3 text-[12px] text-on-surface-variant tabular-nums">
                              {row.rowIndex}
                            </td>
                            <td className="py-2 px-3 text-[12px] text-on-surface tabular-nums">
                              {row.date}
                            </td>
                            <td className="py-2 px-3 text-[12px] text-on-surface">
                              {row.description || '(empty)'}
                            </td>
                            <td className="py-2 px-3 text-[12px] text-on-surface-variant">
                              {row.walletName}
                            </td>
                            <td
                              className={`py-2 px-3 text-[12px] font-semibold text-right tabular-nums ${
                                row.type === 'income' ? 'text-income' : 'text-expense'
                              }`}
                            >
                              {formatMoney(Math.round(row.amount * 100), currency)}
                            </td>
                            <td className="py-2 px-3 text-[12px]">
                              <div className="flex flex-col gap-0.5">
                                <StatusBadge
                                  tone={
                                    row.status === 'valid'
                                      ? 'income'
                                      : row.status === 'duplicate'
                                        ? 'warning'
                                        : 'expense'
                                  }
                                >
                                  {row.status}
                                </StatusBadge>
                                {row.reason ? (
                                  <span className="text-[11px] text-on-surface-variant">
                                    {row.reason}
                                  </span>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          <section className="space-y-3">
            <h2 className="text-[16px] font-semibold text-on-surface">
              Import History ({importsHistory.length})
            </h2>
            {importsHistory.length === 0 ? (
              <EmptyState
                icon="history"
                title="No import jobs yet"
                description="Upload a CSV or XLSX file above to preview and import transactions with duplicate detection."
              />
            ) : (
              <div className="bg-surface border border-outline rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[600px]">
                    <thead>
                      <tr className="bg-surface-container-high border-b border-outline text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
                        <th className="py-3 px-4">Filename</th>
                        <th className="py-3 px-4 text-right">Total</th>
                        <th className="py-3 px-4 text-right">Added</th>
                        <th className="py-3 px-4 text-right">Duplicates</th>
                        <th className="py-3 px-4 text-right">Failed</th>
                        <th className="py-3 px-4">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline">
                      {importsHistory.map((job) => (
                        <tr key={job.id}>
                          <td className="py-3 px-4 text-[13px] font-medium text-on-surface font-mono">
                            {job.sourceFilename}
                          </td>
                          <td className="py-3 px-4 text-right text-[13px] tabular-nums">
                            {job.totalRows}
                          </td>
                          <td className="py-3 px-4 text-right text-[13px] text-income font-semibold tabular-nums">
                            {job.successfulRows}
                          </td>
                          <td className="py-3 px-4 text-right text-[13px] text-warning tabular-nums">
                            {job.duplicateRows}
                          </td>
                          <td className="py-3 px-4 text-right text-[13px] text-expense tabular-nums">
                            {job.failedRows}
                          </td>
                          <td className="py-3 px-4 text-[12px] text-on-surface-variant">
                            {formatShortDate(job.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
