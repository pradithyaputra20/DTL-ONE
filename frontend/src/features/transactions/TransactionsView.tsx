'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAppContext } from '@/components/layout/AppContext';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { EmptyState, ErrorState, LoadingSkeleton, Modal, StatusBadge } from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { formatMoney, formatShortDate } from '@/lib/formatters/client';
import type { CategoryRecord, TransactionRecord, WalletRecord } from '@/types/finance';

function getSignedInfo(tx: TransactionRecord): { signedMinor: number; toneClass: string; badgeTone: 'income' | 'expense' | 'neutral' | 'warning'; label: string } {
  if (tx.transactionType === 'transfer') {
    return {
      signedMinor: tx.transferDirection === 'in' ? tx.amountMinor : -tx.amountMinor,
      toneClass: 'text-on-surface',
      badgeTone: 'neutral',
      label: tx.transferDirection === 'in' ? 'Transfer In' : 'Transfer Out',
    };
  }
  if (tx.transactionType === 'balance_adjustment') {
    return {
      signedMinor: tx.adjustmentDirection === 'increase' ? tx.amountMinor : -tx.amountMinor,
      toneClass: 'text-warning',
      badgeTone: 'warning',
      label: 'Adjustment',
    };
  }
  if (['income', 'debt_receipt', 'investment_sale', 'asset_sale'].includes(tx.transactionType)) {
    return {
      signedMinor: tx.amountMinor,
      toneClass: 'text-income',
      badgeTone: 'income',
      label: 'Inflow',
    };
  }
  return {
    signedMinor: -tx.amountMinor,
    toneClass: 'text-expense',
    badgeTone: 'expense',
    label: 'Outflow',
  };
}

export function TransactionsView() {
  const searchParams = useSearchParams();
  const {
    activeWorkspaceId,
    periodMonth,
    hideBalance,
    dataVersion,
    bumpDataVersion,
    openTransactionDrawer,
    searchQuery,
    setSearchQuery,
    notify,
  } = useAppContext();

  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [wallets, setWallets] = useState<WalletRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>(() => searchParams.get('categoryId') ?? '');
  const [walletFilter, setWalletFilter] = useState<string>(() => searchParams.get('walletId') ?? '');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [sort, setSort] = useState<string>('date_desc');
  const [localSearch, setLocalSearch] = useState<string>(() => searchParams.get('q') ?? searchQuery);

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkCategoryId, setBulkCategoryId] = useState<string>('');
  const [deleteTarget, setDeleteTarget] = useState<TransactionRecord | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  useEffect(() => {
    const qParam = searchParams.get('q');
    const cParam = searchParams.get('categoryId');
    const wParam = searchParams.get('walletId');
    if (qParam !== null) {
      setLocalSearch(qParam);
      setSearchQuery(qParam);
    }
    if (cParam !== null) setCategoryFilter(cParam);
    if (wParam !== null) setWalletFilter(wParam);
  }, [searchParams, setSearchQuery]);

  const loadRefs = useCallback(async () => {
    const [wRes, cRes] = await Promise.all([
      apiFetch<{ wallets: WalletRecord[] }>('/api/v1/wallets'),
      apiFetch<{ categories: CategoryRecord[] }>('/api/v1/categories'),
    ]);
    if (wRes.success && wRes.data) setWallets(wRes.data.wallets ?? []);
    if (cRes.success && cRes.data) setCategories(cRes.data.categories ?? []);
  }, []);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (localSearch.trim()) params.set('search', localSearch.trim());
    if (typeFilter && typeFilter !== 'all') params.set('type', typeFilter);
    if (categoryFilter) params.set('categoryId', categoryFilter);
    if (walletFilter) params.set('walletId', walletFilter);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    params.set('sort', sort);
    params.set('limit', '200');

    const res = await apiFetch<{ transactions: TransactionRecord[]; total: number }>(
      `/api/v1/transactions?${params.toString()}`
    );
    if (!res.success || !res.data) {
      setError(res.message || 'Unable to load transactions.');
      setLoading(false);
      return;
    }
    setTransactions(res.data.transactions ?? []);
    setTotal(res.data.total ?? 0);
    setSelectedIds([]);
    setLoading(false);
  }, [localSearch, typeFilter, categoryFilter, walletFilter, startDate, endDate, sort]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs, activeWorkspaceId]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions, activeWorkspaceId, dataVersion]);

  const clearFilters = () => {
    setLocalSearch('');
    setSearchQuery('');
    setTypeFilter('all');
    setCategoryFilter('');
    setWalletFilter('');
    setStartDate('');
    setEndDate('');
    setSort('date_desc');
  };

  const hasFilters = Boolean(
    localSearch.trim() || typeFilter !== 'all' || categoryFilter || walletFilter || startDate || endDate
  );

  const allSelected = transactions.length > 0 && selectedIds.length === transactions.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(transactions.map((t) => t.id));
    }
  };

  const toggleRow = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const handleBulkCategorize = async () => {
    if (selectedIds.length === 0) return;
    setBusy(true);
    const res = await apiFetch<{ updatedCount: number }>('/api/v1/transactions/bulk-categorize', {
      method: 'POST',
      body: JSON.stringify({
        ids: selectedIds,
        categoryId: bulkCategoryId ? Number(bulkCategoryId) : null,
      }),
    });
    setBusy(false);
    if (!res.success) {
      notify(res.message || 'Bulk categorize failed', 'error');
      return;
    }
    notify(`Categorized ${res.data?.updatedCount ?? selectedIds.length} transactions`, 'success');
    setBulkCategoryId('');
    bumpDataVersion();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    const res = await apiFetch(`/api/v1/transactions/${deleteTarget.id}`, { method: 'DELETE' });
    setBusy(false);
    if (!res.success) {
      notify(res.message || 'Failed to delete transaction', 'error');
      return;
    }
    notify('Transaction deleted', 'success');
    setDeleteTarget(null);
    bumpDataVersion();
  };

  const handleDuplicate = (tx: TransactionRecord) => {
    openTransactionDrawer({
      mode:
        tx.transactionType === 'income'
          ? 'in'
          : tx.transactionType === 'transfer'
            ? 'transfer'
            : tx.transactionType === 'balance_adjustment'
              ? 'adjustment'
              : 'out',
      walletId: tx.walletId,
      destinationWalletId: tx.destinationWalletId ?? undefined,
      description: tx.description,
      amount: String(tx.amountMinor / 100),
      categoryId: tx.categoryId ?? undefined,
      notes: tx.notes ?? undefined,
    });
  };

  const [exporting, setExporting] = useState<'csv' | 'xlsx' | null>(null);

  const handleExport = async (format: 'csv' | 'xlsx') => {
    setExporting(format);
    const hasCustomRange = Boolean(startDate && endDate);
    const res = await apiFetch<{ downloadUrl: string; filename: string }>('/api/v1/exports', {
      method: 'POST',
      body: JSON.stringify({
        format,
        periodType: hasCustomRange ? 'custom' : 'monthly',
        month: periodMonth,
        startDate: hasCustomRange ? startDate : undefined,
        endDate: hasCustomRange ? endDate : undefined,
        walletId: walletFilter ? Number(walletFilter) : null,
        categoryId: categoryFilter && categoryFilter !== 'uncategorized' ? Number(categoryFilter) : null,
        transactionType: typeFilter !== 'all' ? typeFilter : null,
      }),
    });
    setExporting(null);
    if (!res.success || !res.data?.downloadUrl) {
      notify(res.message || 'Could not prepare export', 'error');
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = res.data.downloadUrl;
    anchor.download = res.data.filename || `dtl-one-export.${format}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    notify(`Export ready: ${res.data.filename}`, 'success');
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header Toolbar */}
      <section className="rounded-[16px] bg-surface border border-outline p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[12px] font-medium uppercase tracking-wider text-on-surface-variant">Ledger</p>
            <p className="text-[14px] text-on-surface tabular-nums">
              <strong className="font-bold">{total}</strong> matching transaction{total === 1 ? '' : 's'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() => void handleExport('csv')}
              className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[12px] font-semibold hover:bg-surface-container transition-colors inline-flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                download
              </span>
              <span>{exporting === 'csv' ? 'Preparing...' : 'Export CSV'}</span>
            </button>
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() => void handleExport('xlsx')}
              className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[12px] font-semibold hover:bg-surface-container transition-colors inline-flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                table_view
              </span>
              <span>{exporting === 'xlsx' ? 'Preparing...' : 'Export XLSX'}</span>
            </button>
            <button
              type="button"
              onClick={() => openTransactionDrawer({ mode: 'out' })}
              className="h-9 px-3.5 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95 transition-all inline-flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                add
              </span>
              <span>Record</span>
            </button>
          </div>
        </div>

        {/* Filters Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="lg:col-span-2 relative flex items-center">
            <span className="material-symbols-outlined text-[17px] text-on-surface-variant absolute left-3 pointer-events-none" aria-hidden="true">
              search
            </span>
            <input
              type="search"
              value={localSearch}
              onChange={(e) => {
                setLocalSearch(e.target.value);
                setSearchQuery(e.target.value);
              }}
              placeholder="Search description, reference, wallet..."
              aria-label="Filter transactions by keyword"
              className="w-full h-9 pl-9 pr-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter by transaction type"
            className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
          >
            <option value="all">All types</option>
            <option value="expense">Expense</option>
            <option value="income">Income</option>
            <option value="transfer">Transfer</option>
            <option value="balance_adjustment">Adjustment</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
          >
            <option value="">All categories</option>
            <option value="uncategorized">Uncategorized</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={walletFilter}
            onChange={(e) => setWalletFilter(e.target.value)}
            aria-label="Filter by wallet"
            className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
          >
            <option value="">All wallets</option>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>

          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            aria-label="Sort transactions"
            className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
          >
            <option value="date_desc">Newest first</option>
            <option value="date_asc">Oldest first</option>
            <option value="amount_desc">Highest amount</option>
            <option value="amount_asc">Lowest amount</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="tx-start" className="text-[12px] text-on-surface-variant">From</label>
            <input
              id="tx-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-8 px-2.5 rounded-[8px] border border-outline-strong bg-surface text-[12px] text-on-surface tabular-nums"
            />
            <label htmlFor="tx-end" className="text-[12px] text-on-surface-variant">To</label>
            <input
              id="tx-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-8 px-2.5 rounded-[8px] border border-outline-strong bg-surface text-[12px] text-on-surface tabular-nums"
            />
          </div>
          {hasFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              className="text-[12px] font-semibold text-on-surface underline underline-offset-2 hover:opacity-80"
            >
              Clear filters
            </button>
          ) : null}
        </div>
      </section>

      {/* Bulk Categorize Bar */}
      {selectedIds.length > 0 ? (
        <div className="rounded-[12px] bg-sidebar text-on-sidebar border border-dtl-navy-hover px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[13px] font-semibold tabular-nums">
            {selectedIds.length} transaction{selectedIds.length === 1 ? '' : 's'} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkCategoryId}
              onChange={(e) => setBulkCategoryId(e.target.value)}
              aria-label="Select category for bulk update"
              className="h-8 px-2.5 rounded-[8px] bg-secondary border border-dtl-navy-hover text-[12px] text-on-sidebar"
            >
              <option value="">Uncategorized</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id} className="bg-sidebar text-on-sidebar">
                  {c.name} ({c.type})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleBulkCategorize()}
              className="h-8 px-3 rounded-[8px] bg-primary text-on-primary text-[12px] font-semibold"
            >
              Apply Category
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="h-8 px-2.5 rounded-[8px] text-[12px] text-dtl-muted-nav hover:text-on-sidebar"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {/* Data View */}
      {loading ? (
        <LoadingSkeleton rows={6} height="h-14" />
      ) : error ? (
        <ErrorState title="Could not load transactions" message={error} onRetry={() => void loadTransactions()} />
      ) : transactions.length === 0 ? (
        <EmptyState
          icon="receipt_long"
          title="No transactions match this filter"
          description={
            hasFilters
              ? 'Try clearing your search or date range filters to see more entries.'
              : 'Record your first income, expense, or transfer to populate this ledger.'
          }
          actionLabel={hasFilters ? 'Clear Filters' : 'Record Transaction'}
          onAction={hasFilters ? clearFilters : () => openTransactionDrawer({ mode: 'out' })}
        />
      ) : (
        <section className="rounded-[16px] bg-surface border border-outline overflow-hidden">
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-outline bg-surface-container-high/60 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <th className="py-3 pl-4 pr-2 w-10">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all transactions"
                      className="w-4 h-4 accent-secondary"
                    />
                  </th>
                  <th className="py-3 px-3">Date & Ref</th>
                  <th className="py-3 px-3">Description</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">Wallet</th>
                  <th className="py-3 px-3 text-right">Amount</th>
                  <th className="py-3 pl-3 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline text-[13px]">
                {transactions.map((tx) => {
                  const info = getSignedInfo(tx);
                  const checked = selectedIds.includes(tx.id);
                  return (
                    <tr key={tx.id} className={checked ? 'bg-dtl-light-blue/50' : 'hover:bg-surface-container/50 transition-colors'}>
                      <td className="py-3 pl-4 pr-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRow(tx.id)}
                          aria-label={`Select ${tx.description}`}
                          className="w-4 h-4 accent-secondary"
                        />
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <p className="font-medium text-on-surface tabular-nums">{formatShortDate(tx.transactionDate)}</p>
                        <p className="font-mono text-[11px] text-on-surface-variant">{tx.transactionNumber}</p>
                      </td>
                      <td className="py-3 px-3 max-w-[260px]">
                        <p className="font-semibold text-on-surface truncate">{tx.description}</p>
                        {tx.notes ? (
                          <p className="text-[11px] text-on-surface-variant truncate">{tx.notes}</p>
                        ) : null}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StatusBadge tone={info.badgeTone}>
                          <span className="inline-flex items-center gap-1.5">
                            {tx.categoryIcon ? (
                              <CategoryIcon icon={tx.categoryIcon} sizeClass="text-[13px]" />
                            ) : null}
                            <span>{tx.categoryName ?? info.label}</span>
                          </span>
                        </StatusBadge>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-on-surface-variant">
                        {tx.walletName}
                      </td>
                      <td className={`py-3 px-3 text-right whitespace-nowrap font-bold tabular-nums ${info.toneClass}`}>
                        {formatMoney(info.signedMinor, tx.currencyCode, { hidden: hideBalance, signed: true })}
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openTransactionDrawer({ transactionId: tx.id })}
                            aria-label={`Edit ${tx.description}`}
                            title="Edit"
                            className="w-8 h-8 rounded-[8px] text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high inline-flex items-center justify-center"
                          >
                            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                              edit
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicate(tx)}
                            aria-label={`Duplicate ${tx.description}`}
                            title="Duplicate"
                            className="w-8 h-8 rounded-[8px] text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high inline-flex items-center justify-center"
                          >
                            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                              content_copy
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(tx)}
                            aria-label={`Delete ${tx.description}`}
                            title="Delete"
                            className="w-8 h-8 rounded-[8px] text-expense hover:bg-expense-bg inline-flex items-center justify-center"
                          >
                            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                              delete
                            </span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Compact Cards */}
          <div className="md:hidden divide-y divide-outline">
            {transactions.map((tx) => {
              const info = getSignedInfo(tx);
              const checked = selectedIds.includes(tx.id);
              return (
                <div key={tx.id} className={`p-4 flex flex-col gap-2.5 ${checked ? 'bg-dtl-light-blue/40' : ''}`}>
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRow(tx.id)}
                        aria-label={`Select ${tx.description}`}
                        className="mt-1 w-4 h-4 accent-secondary shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-on-surface truncate">{tx.description}</p>
                        <p className="text-[12px] text-on-surface-variant tabular-nums">
                          {tx.walletName} | {formatShortDate(tx.transactionDate)}
                        </p>
                      </div>
                    </div>
                    <p className={`text-[14px] font-bold tabular-nums shrink-0 ${info.toneClass}`}>
                      {formatMoney(info.signedMinor, tx.currencyCode, { hidden: hideBalance, signed: true })}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 pl-6">
                    <StatusBadge tone={info.badgeTone}>
                      <span className="inline-flex items-center gap-1.5">
                        {tx.categoryIcon ? (
                          <CategoryIcon icon={tx.categoryIcon} sizeClass="text-[13px]" />
                        ) : null}
                        <span>{tx.categoryName ?? info.label}</span>
                      </span>
                    </StatusBadge>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openTransactionDrawer({ transactionId: tx.id })}
                        aria-label={`Edit ${tx.description}`}
                        className="w-8 h-8 rounded-[8px] border border-outline text-on-surface flex items-center justify-center"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDuplicate(tx)}
                        aria-label={`Duplicate ${tx.description}`}
                        className="w-8 h-8 rounded-[8px] border border-outline text-on-surface flex items-center justify-center"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">content_copy</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(tx)}
                        aria-label={`Delete ${tx.description}`}
                        className="w-8 h-8 rounded-[8px] border border-expense/30 text-expense flex items-center justify-center"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">delete</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title="Delete Transaction"
        onClose={() => setDeleteTarget(null)}
        maxWidth="max-w-sm"
      >
        <p className="text-[13px] text-on-surface-variant">
          Delete <strong className="text-on-surface">{deleteTarget?.description}</strong>? Wallet balances will be recalculated automatically.
        </p>
        <div className="flex justify-end gap-2 mt-5">
          <button
            type="button"
            onClick={() => setDeleteTarget(null)}
            className="h-9 px-4 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDelete()}
            className="h-9 px-4 rounded-[10px] bg-expense text-white text-[13px] font-semibold"
          >
            {busy ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
