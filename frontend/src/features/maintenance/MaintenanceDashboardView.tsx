'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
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
import type { MaintenanceDashboardData, StockStatus } from '@/types/maintenance';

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

export function MaintenanceDashboardView() {
  const { activeWorkspaceId, dataVersion } = useAppContext();
  const [data, setData] = useState<MaintenanceDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [txModalMode, setTxModalMode] = useState<'stock_in' | 'stock_out' | null>(null);
  const [selectedPart, setSelectedPart] = useState<{
    id: number;
    name: string;
    currentStock: number;
    minStock: number;
    unit: string;
    status: StockStatus;
    categoryName: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await apiFetch<MaintenanceDashboardData>('/api/v1/maintenance/dashboard');
    if (!res.success || !res.data) {
      setError(res.message || 'Could not load Maintenance Center dashboard.');
      setLoading(false);
      return;
    }
    setData(res.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, activeWorkspaceId, dataVersion]);

  if (loading) return <LoadingSkeleton rows={6} height="h-20" />;
  if (error || !data) {
    return <ErrorState message={error || 'Unable to load dashboard'} onRetry={loadData} />;
  }

  const s = data.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-[22px] font-bold tracking-tight text-on-surface">
            Maintenance Center Overview
          </h2>
          <p className="text-[13px] text-on-surface-variant">
            Sparepart inventory quantities, stock movements, and fleet administration status.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTxModalMode('stock_in')}
            className="h-10 px-4 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold inline-flex items-center gap-1.5 hover:brightness-95"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              add_box
            </span>
            Stock In
          </button>
          <button
            type="button"
            onClick={() => setTxModalMode('stock_out')}
            className="h-10 px-4 rounded-[10px] bg-secondary text-on-secondary text-[13px] font-semibold inline-flex items-center gap-1.5 hover:opacity-90"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              outbox
            </span>
            Stock Out
          </button>
        </div>
      </div>

      {/* Summary KPI Cards (quantity-only, zero monetary fields) */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
        <div className="dtl-card-hover bg-sidebar text-on-sidebar border border-dtl-navy-hover rounded-2xl p-4 col-span-2 md:col-span-2 xl:col-span-1">
          <p className="text-[11px] uppercase tracking-wider text-dtl-muted-nav">Total Stock Qty</p>
          <p className="mt-1.5 font-display text-[22px] font-bold tabular-nums">
            {formatQuantityDisplay(s.totalStockQuantity)}
          </p>
          <p className="text-[11px] text-dtl-muted-nav mt-0.5">All units combined</p>
        </div>
        <div className="dtl-card-hover bg-surface border border-outline rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-on-surface-variant">Sparepart Types</p>
          <p className="mt-1.5 font-display text-[22px] font-bold text-on-surface tabular-nums">
            {formatQuantityDisplay(s.totalSparepartTypes)}
          </p>
        </div>
        <div className="dtl-card-hover bg-surface border border-outline rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-on-surface-variant">Categories</p>
          <p className="mt-1.5 font-display text-[22px] font-bold text-on-surface tabular-nums">
            {formatQuantityDisplay(s.totalCategories)}
          </p>
        </div>
        <div className="dtl-card-hover bg-surface border border-outline rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-on-surface-variant">Vehicles</p>
          <p className="mt-1.5 font-display text-[22px] font-bold text-on-surface tabular-nums">
            {formatQuantityDisplay(s.totalVehicles)}
          </p>
        </div>
        <div className="dtl-card-hover bg-surface border border-outline rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-on-surface-variant">Low / Out</p>
          <p className="mt-1.5 font-display text-[22px] font-bold text-expense tabular-nums">
            {formatQuantityDisplay(s.lowStockCount + s.outOfStockCount)}
          </p>
          <p className="text-[11px] text-on-surface-variant mt-0.5">
            {s.outOfStockCount} out, {s.lowStockCount} low
          </p>
        </div>
        <div className="dtl-card-hover bg-surface border border-outline rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-on-surface-variant">Stock In Tx</p>
          <p className="mt-1.5 font-display text-[22px] font-bold text-income tabular-nums">
            {formatQuantityDisplay(s.totalStockInTx)}
          </p>
        </div>
        <div className="dtl-card-hover bg-surface border border-outline rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-on-surface-variant">Stock Out Tx</p>
          <p className="mt-1.5 font-display text-[22px] font-bold text-on-surface tabular-nums">
            {formatQuantityDisplay(s.totalStockOutTx)}
          </p>
        </div>
      </div>

      {/* Stock Overview by Category */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[16px] font-semibold text-on-surface">Stock Overview by Category</h3>
          <Link
            href="/maintenance/stock"
            className="text-[13px] font-semibold text-on-surface-variant hover:text-on-surface underline underline-offset-2"
          >
            View all stock
          </Link>
        </div>

        {data.categoriesOverview.length === 0 ? (
          <EmptyState
            icon="inventory_2"
            title="No sparepart categories yet"
            description="Create categories and spareparts inside Stock & Categories to begin tracking."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {data.categoriesOverview.map((cat) => (
              <div
                key={cat.id}
                className="dtl-card-hover bg-surface border border-outline rounded-2xl p-4 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-outline">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-[8px] bg-surface-container border border-outline flex items-center justify-center shrink-0">
                      <CategoryIcon icon={cat.icon} sizeClass="text-[17px]" />
                    </span>
                    <h4 className="text-[14px] font-semibold text-on-surface truncate">{cat.name}</h4>
                  </div>
                  <span className="text-[11px] text-on-surface-variant tabular-nums shrink-0">
                    {cat.items.length} item
                  </span>
                </div>
                {cat.items.length === 0 ? (
                  <p className="text-[12px] text-on-surface-variant py-2">No spareparts assigned.</p>
                ) : (
                  <ul className="space-y-2">
                    {cat.items.slice(0, 4).map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPart({ ...item, categoryName: cat.name })
                          }
                          className="w-full text-left flex items-center justify-between gap-2 px-2 py-1.5 rounded-[8px] hover:bg-surface-container transition-colors"
                        >
                          <span className="text-[13px] font-medium text-on-surface truncate">
                            {item.name}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[12px] font-semibold text-on-surface tabular-nums">
                              {formatQuantityDisplay(item.currentStock)} {item.unit}
                            </span>
                            <StatusBadge tone={stockTone(item.status)}>
                              {item.status === 'normal'
                                ? 'OK'
                                : item.status === 'low_stock'
                                  ? 'Low'
                                  : 'Out'}
                            </StatusBadge>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 bg-surface border border-outline rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-outline flex items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold text-on-surface">Recent Stock Activity</h3>
            <Link
              href="/maintenance/history"
              className="text-[12px] font-semibold text-on-surface-variant hover:text-on-surface underline underline-offset-2"
            >
              Open History
            </Link>
          </div>
          {data.recentTransactions.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon="history"
                title="No transactions recorded"
                description="Use Stock In or Stock Out above to log sparepart movement."
                actionLabel="Record Stock In"
                onAction={() => setTxModalMode('stock_in')}
              />
            </div>
          ) : (
            <ul className="divide-y divide-outline">
              {data.recentTransactions.map((tx) => (
                <li
                  key={tx.id}
                  className="dtl-row-hover px-5 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <StatusBadge tone={tx.type === 'stock_in' ? 'income' : 'warning'}>
                        {tx.type === 'stock_in' ? 'Stock In' : 'Stock Out'}
                      </StatusBadge>
                      <span className="font-mono text-[12px] font-semibold text-on-surface">
                        {tx.transactionCode}
                      </span>
                      {tx.plateNumber ? (
                        <span className="text-[11px] px-2 py-0.5 rounded bg-surface-container border border-outline text-on-surface">
                          {tx.plateNumber}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[12px] text-on-surface-variant mt-1 truncate">
                      {tx.items
                        .map((i) => `${i.sparepartName} (${formatQuantityDisplay(i.quantity)} ${i.unit})`)
                        .join(', ')}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[12px] font-medium text-on-surface tabular-nums">
                      {formatShortDate(tx.transactionDate)}
                    </p>
                    <p className="text-[11px] text-on-surface-variant tabular-nums">
                      {tx.transactionTime}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="xl:col-span-5 bg-surface border border-outline rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-outline flex items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold text-on-surface">Upcoming KIR & STNK</h3>
            <Link
              href="/maintenance/vehicles"
              className="text-[12px] font-semibold text-on-surface-variant hover:text-on-surface underline underline-offset-2"
            >
              All Vehicles
            </Link>
          </div>
          {data.upcomingDeadlines.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon="event_available"
                title="No urgent deadlines"
                description="All registered vehicle documents are clear for the next 60 days."
              />
            </div>
          ) : (
            <ul className="divide-y divide-outline">
              {data.upcomingDeadlines.slice(0, 6).map((ev) => (
                <li key={ev.id}>
                  <Link
                    href={`/maintenance/vehicles/${ev.vehicleId}`}
                    className="dtl-row-hover px-5 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-on-surface truncate">
                        {ev.label}
                      </p>
                      <p className="text-[11px] text-on-surface-variant">
                        {ev.vehicleName} | {ev.driver}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <StatusBadge
                        tone={
                          ev.status === 'expired'
                            ? 'expense'
                            : ev.status === 'approaching'
                              ? 'warning'
                              : 'income'
                        }
                      >
                        {formatShortDate(ev.dueDate)}
                      </StatusBadge>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <StockTransactionModal
        open={Boolean(txModalMode)}
        mode={txModalMode ?? 'stock_in'}
        onClose={() => setTxModalMode(null)}
        onSuccess={() => void loadData()}
      />

      <Modal
        open={Boolean(selectedPart)}
        title={selectedPart?.name ?? 'Sparepart Detail'}
        onClose={() => setSelectedPart(null)}
        maxWidth="max-w-md"
      >
        {selectedPart ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl bg-surface-container border border-outline">
                <p className="text-[11px] text-on-surface-variant">Category</p>
                <p className="text-[14px] font-semibold text-on-surface mt-0.5">
                  {selectedPart.categoryName}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-surface-container border border-outline">
                <p className="text-[11px] text-on-surface-variant">Status</p>
                <div className="mt-1">
                  <StatusBadge tone={stockTone(selectedPart.status)}>
                    {stockLabel(selectedPart.status)}
                  </StatusBadge>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-surface-container border border-outline">
                <p className="text-[11px] text-on-surface-variant">Current Stock</p>
                <p className="text-[16px] font-bold text-on-surface tabular-nums mt-0.5">
                  {formatQuantityDisplay(selectedPart.currentStock)} {selectedPart.unit}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-surface-container border border-outline">
                <p className="text-[11px] text-on-surface-variant">Minimum Stock</p>
                <p className="text-[16px] font-bold text-on-surface tabular-nums mt-0.5">
                  {formatQuantityDisplay(selectedPart.minStock)} {selectedPart.unit}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedPart(null);
                  setTxModalMode('stock_in');
                }}
                className="h-9 px-4 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
              >
                Record Stock In
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
