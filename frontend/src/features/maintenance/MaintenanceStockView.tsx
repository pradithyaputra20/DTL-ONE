'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAppContext } from '@/components/layout/AppContext';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  Modal,
  StatusBadge,
} from '@/components/ui/StateViews';
import { StockTransactionModal } from '@/features/maintenance/StockTransactionModal';
import { apiFetch } from '@/lib/api/client';
import { formatShortDate } from '@/lib/formatters/client';
import { formatQuantityDisplay } from '@/lib/formatters/indonesianNumber';
import type {
  MaintenanceCategoryRecord,
  MaintenanceTransactionRecord,
  SparepartRecord,
  StockStatus,
} from '@/types/maintenance';

function stockTone(status: StockStatus): 'income' | 'warning' | 'expense' {
  if (status === 'out_of_stock') return 'expense';
  if (status === 'low_stock') return 'warning';
  return 'income';
}

function stockLabel(status: StockStatus): string {
  if (status === 'out_of_stock') return 'Out of Stock';
  if (status === 'low_stock') return 'Low Stock';
  return 'Normal';
}

export function MaintenanceStockView() {
  const { activeWorkspaceId, dataVersion } = useAppContext();
  const [items, setItems] = useState<SparepartRecord[]>([]);
  const [categories, setCategories] = useState<MaintenanceCategoryRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortBy, setSortBy] = useState('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const limit = 20;

  const [txModalMode, setTxModalMode] = useState<'stock_in' | 'stock_out' | null>(null);
  const [txDefaultPartId, setTxDefaultPartId] = useState<number | undefined>(undefined);

  const [detailPart, setDetailPart] = useState<SparepartRecord | null>(null);
  const [detailHistory, setDetailHistory] = useState<MaintenanceTransactionRecord[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
      sortBy,
      sortDir,
    });
    if (search.trim()) params.set('search', search.trim());
    if (categoryFilter) params.set('categoryId', categoryFilter);
    if (statusFilter) params.set('status', statusFilter);

    const [spRes, catRes] = await Promise.all([
      apiFetch<{ items: SparepartRecord[]; total: number }>(`/api/v1/maintenance/spareparts?${params.toString()}`),
      apiFetch<MaintenanceCategoryRecord[]>('/api/v1/maintenance/categories'),
    ]);
    if (!spRes.success || !spRes.data) {
      setError(spRes.message || 'Could not load sparepart stock.');
      setLoading(false);
      return;
    }
    setItems(spRes.data.items);
    setTotal(spRes.data.total);
    if (catRes.success && Array.isArray(catRes.data)) setCategories(catRes.data);
    setLoading(false);
  }, [page, search, categoryFilter, statusFilter, sortBy, sortDir]);

  useEffect(() => {
    void loadData();
  }, [loadData, activeWorkspaceId, dataVersion]);

  const openDetail = async (part: SparepartRecord) => {
    setDetailPart(part);
    setLoadingDetail(true);
    const res = await apiFetch<{ sparepart: SparepartRecord; recentHistory: MaintenanceTransactionRecord[] }>(
      `/api/v1/maintenance/spareparts/${part.id}`
    );
    setDetailHistory(res.success && res.data ? res.data.recentHistory : []);
    setLoadingDetail(false);
  };

  const toggleSort = (col: string) => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-[22px] font-bold tracking-tight text-on-surface">
            Sparepart Stock
          </h2>
          <p className="text-[13px] text-on-surface-variant">
            Monitor available quantities, units, minimum stock thresholds, and alerts.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setTxDefaultPartId(undefined);
              setTxModalMode('stock_in');
            }}
            className="h-10 px-4 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold inline-flex items-center gap-1.5 hover:brightness-95"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">add_box</span>
            Stock In
          </button>
          <button
            type="button"
            onClick={() => {
              setTxDefaultPartId(undefined);
              setTxModalMode('stock_out');
            }}
            className="h-10 px-4 rounded-[10px] bg-secondary text-on-secondary text-[13px] font-semibold inline-flex items-center gap-1.5 hover:opacity-90"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">outbox</span>
            Stock Out
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-surface border border-outline rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search sparepart name..."
          aria-label="Search spareparts"
          className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
        />
        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by category"
          className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by stock status"
          className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
        >
          <option value="">All Statuses</option>
          <option value="normal">Normal</option>
          <option value="low_stock">Low Stock</option>
          <option value="out_of_stock">Out of Stock</option>
        </select>
        <select
          value={`${sortBy}:${sortDir}`}
          onChange={(e) => {
            const [b, d] = e.target.value.split(':');
            setSortBy(b);
            setSortDir(d === 'desc' ? 'desc' : 'asc');
          }}
          aria-label="Sort spareparts"
          className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
        >
          <option value="name:asc">Sort: Name (A-Z)</option>
          <option value="name:desc">Sort: Name (Z-A)</option>
          <option value="stock:asc">Sort: Lowest Stock</option>
          <option value="stock:desc">Sort: Highest Stock</option>
          <option value="category:asc">Sort: Category</option>
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} height="h-14" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : items.length === 0 ? (
        <EmptyState
          icon="inventory_2"
          title="No spareparts match your filter"
          description="Try clearing filters or add a new sparepart inside Stock & Categories."
        />
      ) : (
        <div className="bg-surface border border-outline rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[720px]">
              <thead>
                <tr className="bg-surface-container-high border-b border-outline text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <th className="py-3 px-4">
                    <button type="button" onClick={() => toggleSort('name')} className="hover:text-on-surface">
                      Sparepart Name
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button type="button" onClick={() => toggleSort('category')} className="hover:text-on-surface">
                      Category
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">
                    <button type="button" onClick={() => toggleSort('stock')} className="hover:text-on-surface">
                      Current Stock
                    </button>
                  </th>
                  <th className="py-3 px-4">Unit</th>
                  <th className="py-3 px-4 text-right">Minimum Stock</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {items.map((item) => (
                  <tr key={item.id} className="dtl-row-hover">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => void openDetail(item)}
                        className="inline-flex items-center gap-2 text-[13px] font-semibold text-on-surface hover:underline text-left"
                      >
                        <CategoryIcon icon={item.icon || item.categoryIcon} sizeClass="text-[17px]" />
                        <span>{item.name}</span>
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center gap-1.5 text-[13px] text-on-surface-variant">
                        <CategoryIcon icon={item.categoryIcon} sizeClass="text-[15px]" />
                        {item.categoryName}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-[13px] text-on-surface tabular-nums">
                      {formatQuantityDisplay(item.currentStock)}
                    </td>
                    <td className="py-3 px-4 text-[13px] text-on-surface-variant">{item.unit}</td>
                    <td className="py-3 px-4 text-right text-[13px] text-on-surface-variant tabular-nums">
                      {formatQuantityDisplay(item.minStock)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge tone={stockTone(item.status)}>
                        {stockLabel(item.status)}
                      </StatusBadge>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setTxDefaultPartId(item.id);
                            setTxModalMode('stock_in');
                          }}
                          className="px-2.5 py-1 rounded-[8px] border border-outline bg-surface-container text-[12px] font-semibold text-on-surface hover:bg-surface-container-high"
                        >
                          + In
                        </button>
                        <button
                          type="button"
                          onClick={() => void openDetail(item)}
                          className="px-2.5 py-1 rounded-[8px] border border-outline text-[12px] font-medium text-on-surface-variant hover:text-on-surface"
                        >
                          Detail
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-outline flex items-center justify-between text-[12px] text-on-surface-variant">
            <span>
              Showing {items.length} of {total} spareparts
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1 rounded-[8px] border border-outline bg-surface text-on-surface disabled:opacity-40"
              >
                Prev
              </button>
              <span className="tabular-nums">
                Page {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded-[8px] border border-outline bg-surface text-on-surface disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      <StockTransactionModal
        open={Boolean(txModalMode)}
        mode={txModalMode ?? 'stock_in'}
        defaultSparepartId={txDefaultPartId}
        onClose={() => setTxModalMode(null)}
        onSuccess={() => void loadData()}
      />

      <Modal
        open={Boolean(detailPart)}
        title={detailPart ? `Sparepart Detail: ${detailPart.name}` : 'Detail'}
        onClose={() => setDetailPart(null)}
        maxWidth="max-w-xl"
      >
        {detailPart ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-surface-container border border-outline">
                <p className="text-[11px] text-on-surface-variant">Current Stock</p>
                <p className="text-[16px] font-bold text-on-surface tabular-nums">
                  {formatQuantityDisplay(detailPart.currentStock)} {detailPart.unit}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-surface-container border border-outline">
                <p className="text-[11px] text-on-surface-variant">Min Stock</p>
                <p className="text-[16px] font-bold text-on-surface tabular-nums">
                  {formatQuantityDisplay(detailPart.minStock)} {detailPart.unit}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-surface-container border border-outline">
                <p className="text-[11px] text-on-surface-variant">Type</p>
                <p className="text-[14px] font-semibold text-on-surface capitalize mt-0.5">
                  {detailPart.itemType}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-surface-container border border-outline">
                <p className="text-[11px] text-on-surface-variant">Status</p>
                <div className="mt-1">
                  <StatusBadge tone={stockTone(detailPart.status)}>
                    {stockLabel(detailPart.status)}
                  </StatusBadge>
                </div>
              </div>
            </div>
            {detailPart.description ? (
              <p className="text-[13px] text-on-surface-variant">{detailPart.description}</p>
            ) : null}

            <div className="space-y-2 pt-2 border-t border-outline">
              <h4 className="text-[13px] font-semibold text-on-surface">Recent Movement</h4>
              {loadingDetail ? (
                <LoadingSkeleton rows={2} height="h-10" />
              ) : detailHistory.length === 0 ? (
                <p className="text-[12px] text-on-surface-variant">No recorded movement yet.</p>
              ) : (
                <ul className="divide-y divide-outline border border-outline rounded-xl">
                  {detailHistory.map((tx) => {
                    const matched = tx.items.filter((i) => i.sparepartId === detailPart.id);
                    const totalQty = matched.reduce((a, b) => a + b.quantity, 0);
                    return (
                      <li key={tx.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px]">
                        <div>
                          <span className="font-mono font-semibold text-on-surface">{tx.transactionCode}</span>
                          <span className="ml-2 text-on-surface-variant">
                            {tx.plateNumber || 'Warehouse'} | {formatShortDate(tx.transactionDate)}
                          </span>
                        </div>
                        <span className={`font-bold tabular-nums ${tx.type === 'stock_in' ? 'text-income' : 'text-warning'}`}>
                          {tx.type === 'stock_in' ? '+' : '-'}{formatQuantityDisplay(totalQty)} {detailPart.unit}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
