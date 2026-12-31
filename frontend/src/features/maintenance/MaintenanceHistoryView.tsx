'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAppContext } from '@/components/layout/AppContext';
import {
  ConfirmDialog,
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
  VehicleRecord,
} from '@/types/maintenance';

export function MaintenanceHistoryView() {
  const { activeWorkspaceId, dataVersion, bumpDataVersion, notify } = useAppContext();
  const [transactions, setTransactions] = useState<MaintenanceTransactionRecord[]>([]);
  const [categories, setCategories] = useState<MaintenanceCategoryRecord[]>([]);
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [vehicleFilter, setVehicleFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [txModalMode, setTxModalMode] = useState<'stock_in' | 'stock_out' | null>(null);
  const [selectedTx, setSelectedTx] = useState<MaintenanceTransactionRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MaintenanceTransactionRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const buildQueryString = useCallback(() => {
    const p = new URLSearchParams();
    if (search.trim()) p.set('search', search.trim());
    if (typeFilter) p.set('type', typeFilter);
    if (categoryFilter) p.set('categoryId', categoryFilter);
    if (vehicleFilter) p.set('vehicleId', vehicleFilter);
    if (startDate) p.set('startDate', startDate);
    if (endDate) p.set('endDate', endDate);
    return p.toString();
  }, [search, typeFilter, categoryFilter, vehicleFilter, startDate, endDate]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = buildQueryString();
    const [txRes, catRes, vRes] = await Promise.all([
      apiFetch<{ transactions: MaintenanceTransactionRecord[] }>(
        `/api/v1/maintenance/history${qs ? `?${qs}` : ''}`
      ),
      apiFetch<MaintenanceCategoryRecord[]>('/api/v1/maintenance/categories'),
      apiFetch<VehicleRecord[]>('/api/v1/maintenance/vehicles'),
    ]);
    if (!txRes.success || !txRes.data) {
      setError(txRes.message || 'Could not load maintenance history.');
      setLoading(false);
      return;
    }
    setTransactions(txRes.data.transactions);
    if (catRes.success && Array.isArray(catRes.data)) setCategories(catRes.data);
    if (vRes.success && Array.isArray(vRes.data)) setVehicles(vRes.data);
    setLoading(false);
  }, [buildQueryString]);

  useEffect(() => {
    void loadData();
  }, [loadData, activeWorkspaceId, dataVersion]);

  const handleExport = () => {
    const qs = buildQueryString();
    window.location.assign(`/api/v1/maintenance/exports?scope=history${qs ? `&${qs}` : ''}`);
    notify('Excel export download started.', 'success');
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const res = await apiFetch(`/api/v1/maintenance/history/${deleteTarget.id}`, {
      method: 'DELETE',
    });
    setDeleting(false);
    if (!res.success) {
      notify(res.message || 'Failed to delete transaction.', 'error');
      return;
    }
    notify('Transaction deleted and stock reversed.', 'success');
    setDeleteTarget(null);
    setSelectedTx(null);
    bumpDataVersion();
    void loadData();
  };

  // Flatten items for table display while preserving transaction grouping on click.
  const flatRows = transactions.flatMap((tx) =>
    tx.items.map((item) => ({ tx, item }))
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-[22px] font-bold tracking-tight text-on-surface">
            Maintenance History
          </h2>
          <p className="text-[13px] text-on-surface-variant">
            Complete log of Stock In and Stock Out movements across spareparts and vehicles.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="h-10 px-4 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[13px] font-semibold inline-flex items-center gap-1.5 hover:bg-surface-container-high"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">download</span>
            Export Excel
          </button>
          <button
            type="button"
            onClick={() => setTxModalMode('stock_in')}
            className="h-10 px-4 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
          >
            Stock In
          </button>
          <button
            type="button"
            onClick={() => setTxModalMode('stock_out')}
            className="h-10 px-4 rounded-[10px] bg-secondary text-on-secondary text-[13px] font-semibold hover:opacity-90"
          >
            Stock Out
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-surface border border-outline rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search sparepart, plate..."
          aria-label="Search history"
          className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
        />
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter by transaction type"
          className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
        >
          <option value="">All Types</option>
          <option value="stock_in">Stock In</option>
          <option value="stock_out">Stock Out</option>
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter by category"
          className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={vehicleFilter}
          onChange={(e) => setVehicleFilter(e.target.value)}
          aria-label="Filter by vehicle"
          className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
        >
          <option value="">All Vehicles</option>
          {vehicles.map((v) => (
            <option key={v.id} value={v.id}>{v.plateNumber}</option>
          ))}
        </select>
        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          aria-label="Start date"
          className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
        />
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          aria-label="End date"
          className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
        />
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} height="h-14" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : flatRows.length === 0 ? (
        <EmptyState
          icon="history"
          title="No history records found"
          description="Record a Stock In or Stock Out transaction to build your maintenance log."
          actionLabel="Record Stock In"
          onAction={() => setTxModalMode('stock_in')}
        />
      ) : (
        <div className="bg-surface border border-outline rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[1140px]">
              <thead>
                <tr className="bg-surface-container-high border-b border-outline text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <th className="py-3 px-3">No</th>
                  <th className="py-3 px-3">Tanggal</th>
                  <th className="py-3 px-3">Jam</th>
                  <th className="py-3 px-3">Jenis (In/Out)</th>
                  <th className="py-3 px-3">No. Invoice</th>
                  <th className="py-3 px-3">Plat Nomor</th>
                  <th className="py-3 px-3">Driver / Supplier</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">Nama Sparepart</th>
                  <th className="py-3 px-3 text-right">Jumlah</th>
                  <th className="py-3 px-3">Keterangan</th>
                  <th className="py-3 px-3">Bukti</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline text-[13px]">
                {flatRows.map(({ tx, item }, idx) => {
                  const isIn = tx.type === 'stock_in';
                  const supplierLabel =
                    tx.supplierName && tx.supplierOrigin
                      ? `${tx.supplierName} (${tx.supplierOrigin})`
                      : tx.supplierName || tx.supplierOrigin || '-';
                  return (
                    <tr
                      key={`${tx.id}-${item.id}`}
                      onClick={() => setSelectedTx(tx)}
                      className="dtl-row-hover cursor-pointer"
                    >
                      <td className="py-2.5 px-3 text-on-surface-variant tabular-nums">{idx + 1}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-on-surface tabular-nums">
                        {formatShortDate(tx.transactionDate)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-on-surface-variant tabular-nums">
                        {tx.transactionTime}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusBadge tone={isIn ? 'income' : 'warning'}>
                          {isIn ? 'In' : 'Out'}
                        </StatusBadge>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[12px] text-on-surface whitespace-nowrap">
                        {tx.invoiceNumber || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-on-surface whitespace-nowrap">
                        {isIn ? '' : tx.plateNumber || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-on-surface max-w-[210px] truncate">
                        {isIn ? supplierLabel : tx.driverName || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-on-surface-variant">{item.categoryName}</td>
                      <td className="py-2.5 px-3 font-medium text-on-surface">{item.sparepartName}</td>
                      <td className="py-2.5 px-3 text-right font-semibold text-on-surface tabular-nums whitespace-nowrap">
                        {formatQuantityDisplay(item.quantity)} {item.unit}
                      </td>
                      <td className="py-2.5 px-3 text-on-surface-variant max-w-[200px] truncate">
                        {tx.description || '-'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {tx.attachments.length > 0 ? (
                          <a
                            href={tx.attachments[0].url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="text-on-surface font-semibold underline underline-offset-2 text-[12px]"
                          >
                            View ({tx.attachments.length})
                          </a>
                        ) : (
                          <span className="text-on-surface-variant">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(selectedTx)}
        title={selectedTx ? `Transaction Detail: ${selectedTx.transactionCode}` : 'Detail'}
        onClose={() => setSelectedTx(null)}
        maxWidth="max-w-lg"
      >
        {selectedTx ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <StatusBadge tone={selectedTx.type === 'stock_in' ? 'income' : 'warning'}>
                {selectedTx.type === 'stock_in' ? 'Stock In' : 'Stock Out'}
              </StatusBadge>
              <span className="text-[12px] text-on-surface-variant tabular-nums">
                {formatShortDate(selectedTx.transactionDate)} {selectedTx.transactionTime}
              </span>
            </div>
            {selectedTx.plateNumber ? (
              <div className="p-3 rounded-xl bg-surface-container border border-outline text-[13px]">
                <p className="font-semibold text-on-surface">
                  {selectedTx.plateNumber} ({selectedTx.vehicleName})
                </p>
                <p className="text-on-surface-variant text-[12px]">
                  Driver: {selectedTx.driverName || '-'}
                </p>
              </div>
            ) : selectedTx.type === 'stock_in' &&
              (selectedTx.supplierName || selectedTx.supplierOrigin || selectedTx.invoiceNumber) ? (
              <div className="p-3 rounded-xl bg-surface-container border border-outline text-[13px] space-y-0.5">
                <p className="font-semibold text-on-surface">
                  Supplier: {selectedTx.supplierName || '-'}
                </p>
                <p className="text-on-surface-variant text-[12px]">
                  Asal: {selectedTx.supplierOrigin || '-'}
                </p>
                <p className="text-on-surface-variant text-[12px] font-mono">
                  No. Invoice: {selectedTx.invoiceNumber || '-'}
                </p>
              </div>
            ) : null}
            <div className="border border-outline rounded-xl divide-y divide-outline">
              {selectedTx.items.map((it) => (
                <div key={it.id} className="px-3.5 py-2.5 flex items-center justify-between text-[13px]">
                  <div>
                    <p className="font-semibold text-on-surface">{it.sparepartName}</p>
                    <p className="text-[11px] text-on-surface-variant">{it.categoryName}</p>
                  </div>
                  <span className="font-bold text-on-surface tabular-nums">
                    {formatQuantityDisplay(it.quantity)} {it.unit}
                  </span>
                </div>
              ))}
            </div>
            {selectedTx.description ? (
              <p className="text-[13px] text-on-surface-variant">{selectedTx.description}</p>
            ) : null}
            {selectedTx.attachments.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-[12px] font-semibold text-on-surface">Evidence Attachments</p>
                {selectedTx.attachments.map((att) => (
                  <a
                    key={att.id}
                    href={att.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block px-3 py-2 rounded-[10px] border border-outline bg-surface-container text-[13px] font-medium text-on-surface hover:bg-surface-container-high"
                  >
                    {att.fileName}
                  </a>
                ))}
              </div>
            ) : null}
            <div className="flex justify-between pt-2 border-t border-outline">
              <button
                type="button"
                onClick={() => setDeleteTarget(selectedTx)}
                className="h-9 px-3.5 rounded-[10px] bg-expense-bg text-expense text-[12px] font-semibold hover:opacity-90"
              >
                Delete & Reverse Stock
              </button>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="h-9 px-4 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface"
              >
                Close
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Maintenance Transaction"
        message={`Delete ${deleteTarget?.transactionCode ?? 'this transaction'} and automatically reverse its stock quantity changes?`}
        confirmLabel="Delete & Reverse"
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      <StockTransactionModal
        open={Boolean(txModalMode)}
        mode={txModalMode ?? 'stock_in'}
        onClose={() => setTxModalMode(null)}
        onSuccess={() => void loadData()}
      />
    </div>
  );
}
