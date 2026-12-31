'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAppContext } from '@/components/layout/AppContext';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  StatusBadge,
} from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { formatShortDate } from '@/lib/formatters/client';
import { formatQuantityDisplay } from '@/lib/formatters/indonesianNumber';
import type { MaintenanceReportData, VehicleRecord } from '@/types/maintenance';

type Granularity = 'daily' | 'weekly' | 'monthly' | 'custom';

export function MaintenanceReportsView() {
  const { activeWorkspaceId, dataVersion, notify } = useAppContext();
  const [granularity, setGranularity] = useState<Granularity>('monthly');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [vehicleId, setVehicleId] = useState('');

  const [report, setReport] = useState<MaintenanceReportData | null>(null);
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const buildParams = useCallback(() => {
    const p = new URLSearchParams({ granularity });
    if (granularity === 'custom' && startDate) p.set('startDate', startDate);
    if (granularity === 'custom' && endDate) p.set('endDate', endDate);
    if (typeFilter) p.set('type', typeFilter);
    if (vehicleId) p.set('vehicleId', vehicleId);
    return p.toString();
  }, [granularity, startDate, endDate, typeFilter, vehicleId]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = buildParams();
    const [rRes, vRes] = await Promise.all([
      apiFetch<MaintenanceReportData>(`/api/v1/maintenance/reports?${qs}`),
      apiFetch<VehicleRecord[]>('/api/v1/maintenance/vehicles'),
    ]);
    if (!rRes.success || !rRes.data) {
      setError(rRes.message || 'Could not load maintenance report.');
      setLoading(false);
      return;
    }
    setReport(rRes.data);
    if (vRes.success && Array.isArray(vRes.data)) setVehicles(vRes.data);
    setLoading(false);
  }, [buildParams]);

  useEffect(() => {
    void loadData();
  }, [loadData, activeWorkspaceId, dataVersion]);

  const handleExportReport = (overrideType?: string) => {
    const p = new URLSearchParams({ scope: 'report', granularity });
    if (granularity === 'custom' && startDate) p.set('startDate', startDate);
    if (granularity === 'custom' && endDate) p.set('endDate', endDate);
    if (overrideType ?? typeFilter) p.set('type', overrideType ?? typeFilter);
    if (vehicleId) p.set('vehicleId', vehicleId);
    window.location.assign(`/api/v1/maintenance/exports?${p.toString()}`);
    notify('Maintenance report export started.', 'success');
  };

  const maxTopQty = report?.topUsedSpareparts.reduce((m, x) => Math.max(m, x.totalOutQty), 0) || 1;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-[22px] font-bold tracking-tight text-on-surface">
            Maintenance Report
          </h2>
          <p className="text-[13px] text-on-surface-variant">
            Quantity-based sparepart movement, top consumption, low stock alerts, and vehicle usage.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleExportReport('stock_in')}
            className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[12px] font-semibold hover:bg-surface-container-high"
          >
            Export Stock In
          </button>
          <button
            type="button"
            onClick={() => handleExportReport('stock_out')}
            className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[12px] font-semibold hover:bg-surface-container-high"
          >
            Export Stock Out
          </button>
          <button
            type="button"
            onClick={() => handleExportReport()}
            className="h-9 px-4 rounded-[10px] bg-primary text-on-primary text-[12px] font-semibold inline-flex items-center gap-1.5 hover:brightness-95"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">download</span>
            Export Excel Report
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-surface border border-outline rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <div className="inline-flex p-1 rounded-full bg-surface-container-high border border-outline">
          {(['daily', 'weekly', 'monthly', 'custom'] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGranularity(g)}
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold capitalize transition-colors ${
                granularity === g
                  ? 'bg-secondary text-on-secondary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {g}
            </button>
          ))}
        </div>

        {granularity === 'custom' ? (
          <>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              aria-label="Report start date"
              className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-[12px] text-on-surface"
            />
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-label="Report end date"
              className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-[12px] text-on-surface"
            />
          </>
        ) : null}

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter movement type"
          className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-[12px] text-on-surface"
        >
          <option value="">All Movements</option>
          <option value="stock_in">Stock In Only</option>
          <option value="stock_out">Stock Out Only</option>
        </select>

        <select
          value={vehicleId}
          onChange={(e) => setVehicleId(e.target.value)}
          aria-label="Filter by vehicle"
          className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-[12px] text-on-surface"
        >
          <option value="">All Vehicles</option>
          {vehicles.map((v) => (
            <option key={v.id} value={v.id}>{v.plateNumber}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} height="h-20" />
      ) : error || !report ? (
        <ErrorState message={error || 'Unable to load report'} onRetry={loadData} />
      ) : (
        <>
          <p className="text-[12px] text-on-surface-variant">
            Period: <strong className="text-on-surface">{formatShortDate(report.startDate)}</strong> to{' '}
            <strong className="text-on-surface">{formatShortDate(report.endDate)}</strong>
          </p>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="dtl-card-hover bg-surface border border-outline rounded-2xl p-4">
              <p className="text-[11px] uppercase tracking-wider text-on-surface-variant">Total Stock In</p>
              <p className="mt-1 font-display text-[24px] font-bold text-income tabular-nums">
                {formatQuantityDisplay(report.summary.totalStockInQty)}
              </p>
              <p className="text-[11px] text-on-surface-variant mt-0.5">
                {report.summary.totalStockInTx} transaction(s)
              </p>
            </div>
            <div className="dtl-card-hover bg-surface border border-outline rounded-2xl p-4">
              <p className="text-[11px] uppercase tracking-wider text-on-surface-variant">Total Stock Out</p>
              <p className="mt-1 font-display text-[24px] font-bold text-warning tabular-nums">
                {formatQuantityDisplay(report.summary.totalStockOutQty)}
              </p>
              <p className="text-[11px] text-on-surface-variant mt-0.5">
                {report.summary.totalStockOutTx} transaction(s)
              </p>
            </div>
            <div className="dtl-card-hover bg-sidebar text-on-sidebar border border-dtl-navy-hover rounded-2xl p-4">
              <p className="text-[11px] uppercase tracking-wider text-dtl-muted-nav">Current Stock Qty</p>
              <p className="mt-1 font-display text-[24px] font-bold tabular-nums">
                {formatQuantityDisplay(report.summary.currentStockQty)}
              </p>
              <p className="text-[11px] text-dtl-muted-nav mt-0.5">Warehouse snapshot</p>
            </div>
            <div className="dtl-card-hover bg-surface border border-outline rounded-2xl p-4">
              <p className="text-[11px] uppercase tracking-wider text-on-surface-variant">Low / Out Stock</p>
              <p className="mt-1 font-display text-[24px] font-bold text-expense tabular-nums">
                {formatQuantityDisplay(report.summary.lowStockCount)}
              </p>
              <p className="text-[11px] text-on-surface-variant mt-0.5">Needs attention</p>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <section className="xl:col-span-7 bg-surface border border-outline rounded-2xl p-5 space-y-4">
              <h3 className="text-[15px] font-semibold text-on-surface">Most Used Spareparts</h3>
              {report.topUsedSpareparts.length === 0 ? (
                <EmptyState
                  icon="bar_chart"
                  title="No usage in this period"
                  description="Stock Out transactions during this period will appear here."
                />
              ) : (
                <div className="space-y-3">
                  {report.topUsedSpareparts.map((it, idx) => {
                    const pct = Math.max(4, Math.round((it.totalOutQty / maxTopQty) * 100));
                    return (
                      <div key={`${it.sparepartName}-${idx}`} className="space-y-1">
                        <div className="flex items-center justify-between text-[13px] gap-2">
                          <span className="font-medium text-on-surface truncate">
                            {it.sparepartName}{' '}
                            <span className="text-[11px] text-on-surface-variant">({it.categoryName})</span>
                          </span>
                          <span className="font-bold text-on-surface tabular-nums shrink-0">
                            {formatQuantityDisplay(it.totalOutQty)} {it.unit}
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-surface-container-high overflow-hidden">
                          <div
                            className="h-full rounded-full bg-primary transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="xl:col-span-5 bg-surface border border-outline rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-outline">
                <h3 className="text-[15px] font-semibold text-on-surface">Usage by Vehicle</h3>
              </div>
              {report.vehicleUsage.length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    icon="local_shipping"
                    title="No vehicle usage recorded"
                    description="Vehicle sparepart usage in this period will appear here."
                  />
                </div>
              ) : (
                <ul className="divide-y divide-outline">
                  {report.vehicleUsage.map((v) => (
                    <li key={v.vehicleId}>
                      <Link
                        href={`/maintenance/vehicles/${v.vehicleId}`}
                        className="dtl-row-hover px-5 py-3 flex items-center justify-between gap-2"
                      >
                        <div>
                          <p className="text-[13px] font-semibold text-on-surface">{v.plateNumber}</p>
                          <p className="text-[11px] text-on-surface-variant">
                            {v.vehicleName} | {v.driver}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[13px] font-bold text-on-surface tabular-nums">
                            {formatQuantityDisplay(v.totalOutQty)} units
                          </p>
                          <p className="text-[11px] text-on-surface-variant">{v.txCount} tx</p>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="bg-surface border border-outline rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-outline">
              <h3 className="text-[15px] font-semibold text-on-surface">Low & Out of Stock Spareparts</h3>
            </div>
            {report.lowStockSpareparts.length === 0 ? (
              <p className="p-5 text-[13px] text-income font-medium">
                All spareparts are above their configured minimum stock level.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[600px]">
                  <thead>
                    <tr className="bg-surface-container-high border-b border-outline text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                      <th className="py-2.5 px-4">Sparepart</th>
                      <th className="py-2.5 px-4">Category</th>
                      <th className="py-2.5 px-4 text-right">Current</th>
                      <th className="py-2.5 px-4 text-right">Minimum</th>
                      <th className="py-2.5 px-4">Unit</th>
                      <th className="py-2.5 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline text-[13px]">
                    {report.lowStockSpareparts.map((s) => (
                      <tr key={s.id} className="dtl-row-hover">
                        <td className="py-2.5 px-4 font-semibold text-on-surface">{s.name}</td>
                        <td className="py-2.5 px-4 text-on-surface-variant">{s.categoryName}</td>
                        <td className="py-2.5 px-4 text-right font-semibold text-on-surface tabular-nums">
                          {formatQuantityDisplay(s.currentStock)}
                        </td>
                        <td className="py-2.5 px-4 text-right text-on-surface-variant tabular-nums">
                          {formatQuantityDisplay(s.minStock)}
                        </td>
                        <td className="py-2.5 px-4 text-on-surface-variant">{s.unit}</td>
                        <td className="py-2.5 px-4">
                          <StatusBadge tone={s.status === 'out_of_stock' ? 'expense' : 'warning'}>
                            {s.status === 'out_of_stock' ? 'Out of Stock' : 'Low Stock'}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
