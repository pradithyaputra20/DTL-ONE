'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAppContext } from '@/components/layout/AppContext';
import { IconPicker } from '@/components/categories/IconPicker';
import { isEmojiIcon } from '@/components/ui/CategoryIcon';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  Modal,
  StatusBadge,
} from '@/components/ui/StateViews';
import { VehicleIconBadge } from '@/features/maintenance/MaintenanceVehiclesView';
import { StockTransactionModal } from '@/features/maintenance/StockTransactionModal';
import { apiFetch } from '@/lib/api/client';
import { formatShortDate } from '@/lib/formatters/client';
import { formatQuantityDisplay } from '@/lib/formatters/indonesianNumber';
import type {
  DeadlineStatus,
  MaintenanceTransactionRecord,
  VehicleRecord,
} from '@/types/maintenance';

interface VehicleDetailPayload {
  vehicle: VehicleRecord;
  summary: {
    totalMaintenanceTx: number;
    uniqueSparepartTypes: number;
    totalQuantityUsed: number;
    mostUsedSparepart: { name: string; total: number; unit: string; count: number } | null;
    lastMaintenanceDate: string | null;
    kirStatus: DeadlineStatus;
    stnkStatus: DeadlineStatus;
  };
  history: MaintenanceTransactionRecord[];
}

function toneFor(status: DeadlineStatus): 'expense' | 'warning' | 'income' {
  if (status === 'expired') return 'expense';
  if (status === 'approaching') return 'warning';
  return 'income';
}

function barColor(status: DeadlineStatus): string {
  if (status === 'expired') return 'bg-expense';
  if (status === 'approaching') return 'bg-warning';
  return 'bg-income';
}

export function VehicleDetailView({ vehicleId }: { vehicleId: number }) {
  const router = useRouter();
  const { dataVersion, bumpDataVersion, notify } = useAppContext();
  const [data, setData] = useState<VehicleDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [stockOutOpen, setStockOutOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Edit form fields
  const [driver, setDriver] = useState('');
  const [name, setName] = useState('');
  const [kirDueDate, setKirDueDate] = useState('');
  const [stnkDueDate, setStnkDueDate] = useState('');
  const [specification, setSpecification] = useState('');
  const [iconValue, setIconValue] = useState('truck');
  const [iconFile, setIconFile] = useState<File | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const p = new URLSearchParams();
    if (search.trim()) p.set('search', search.trim());
    if (startDate) p.set('startDate', startDate);
    if (endDate) p.set('endDate', endDate);
    const res = await apiFetch<VehicleDetailPayload>(
      `/api/v1/maintenance/vehicles/${vehicleId}${p.toString() ? `?${p.toString()}` : ''}`
    );
    if (!res.success || !res.data) {
      setError(res.message || 'Vehicle not found.');
      setLoading(false);
      return;
    }
    setData(res.data);
    setLoading(false);
  }, [vehicleId, search, startDate, endDate]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const openEdit = () => {
    if (!data) return;
    setName(data.vehicle.name);
    setDriver(data.vehicle.driver);
    setSpecification(data.vehicle.specification ?? '');
    setKirDueDate(data.vehicle.kirDueDate);
    setStnkDueDate(data.vehicle.stnkDueDate);
    setIconValue(data.vehicle.iconValue || 'truck');
    setIconFile(null);
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await apiFetch(`/api/v1/maintenance/vehicles/${vehicleId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: name.trim(),
        driver: driver.trim(),
        specification: specification.trim() || null,
        kirDueDate,
        stnkDueDate,
        ...(!iconFile ? { iconType: isEmojiIcon(iconValue) ? 'emoji' : 'preset', iconValue } : {}),
      }),
    });
    if (res.success && iconFile) {
      const form = new FormData();
      form.append('icon', iconFile);
      await apiFetch(`/api/v1/maintenance/vehicles/${vehicleId}/icon`, {
        method: 'POST',
        body: form,
      });
    }
    setBusy(false);
    if (!res.success) {
      notify(res.message || 'Failed to update vehicle.', 'error');
      return;
    }
    notify('Vehicle updated.', 'success');
    setEditOpen(false);
    bumpDataVersion();
    void loadData();
  };

  const handleDelete = async () => {
    setBusy(true);
    const res = await apiFetch(`/api/v1/maintenance/vehicles/${vehicleId}`, {
      method: 'DELETE',
    });
    setBusy(false);
    if (!res.success) {
      notify(res.message || 'Failed to delete vehicle.', 'error');
      return;
    }
    notify('Vehicle removed.', 'success');
    bumpDataVersion();
    router.push('/maintenance/vehicles');
  };

  const handleExport = () => {
    const p = new URLSearchParams({ scope: 'vehicle', vehicleId: String(vehicleId) });
    if (search.trim()) p.set('search', search.trim());
    if (startDate) p.set('startDate', startDate);
    if (endDate) p.set('endDate', endDate);
    window.location.assign(`/api/v1/maintenance/exports?${p.toString()}`);
    notify('Vehicle history Excel export started.', 'success');
  };

  if (loading) return <LoadingSkeleton rows={6} height="h-20" />;
  if (error || !data) {
    return (
      <div className="space-y-4">
        <Link href="/maintenance/vehicles" className="text-[13px] font-semibold underline">
          &larr; Back to Vehicles
        </Link>
        <ErrorState message={error || 'Unable to load vehicle'} onRetry={loadData} />
      </div>
    );
  }

  const { vehicle, summary, history } = data;
  const flatRows = history.flatMap((tx) => tx.items.map((item) => ({ tx, item })));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <VehicleIconBadge vehicle={vehicle} size="lg" />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Link
                href="/maintenance/vehicles"
                className="text-[12px] text-on-surface-variant hover:text-on-surface underline underline-offset-2"
              >
                Vehicles
              </Link>
              <span className="text-[12px] text-on-surface-variant">/</span>
              <span className="text-[12px] font-medium text-on-surface">{vehicle.plateNumber}</span>
            </div>
            <h2 className="font-display text-[24px] font-bold text-on-surface truncate">
              {vehicle.plateNumber} - {vehicle.name}
            </h2>
            <p className="text-[13px] text-on-surface-variant">
              {vehicle.vehicleType} | Driver: {vehicle.driver}
              {vehicle.specification ? ` | ${vehicle.specification}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={openEdit}
            className="h-9 px-3.5 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[12px] font-semibold hover:bg-surface-container-high"
          >
            Edit Vehicle
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="h-9 px-3.5 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[12px] font-semibold hover:bg-surface-container-high"
          >
            Export Excel
          </button>
          <button
            type="button"
            onClick={() => setStockOutOpen(true)}
            className="h-9 px-4 rounded-[10px] bg-primary text-on-primary text-[12px] font-semibold hover:brightness-95"
          >
            + Record Stock Out
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        <div className="bg-surface border border-outline rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-on-surface-variant">Maintenance Tx</p>
          <p className="mt-1 font-display text-[22px] font-bold text-on-surface tabular-nums">
            {formatQuantityDisplay(summary.totalMaintenanceTx)}
          </p>
        </div>
        <div className="bg-surface border border-outline rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-on-surface-variant">Sparepart Types</p>
          <p className="mt-1 font-display text-[22px] font-bold text-on-surface tabular-nums">
            {formatQuantityDisplay(summary.uniqueSparepartTypes)}
          </p>
        </div>
        <div className="bg-surface border border-outline rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-on-surface-variant">Total Qty Used</p>
          <p className="mt-1 font-display text-[22px] font-bold text-on-surface tabular-nums">
            {formatQuantityDisplay(summary.totalQuantityUsed)}
          </p>
        </div>
        <div className="bg-surface border border-outline rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-on-surface-variant">Most Used Part</p>
          <p className="mt-1 text-[14px] font-bold text-on-surface truncate">
            {summary.mostUsedSparepart ? summary.mostUsedSparepart.name : '-'}
          </p>
          {summary.mostUsedSparepart ? (
            <p className="text-[11px] text-on-surface-variant tabular-nums">
              {formatQuantityDisplay(summary.mostUsedSparepart.total)} {summary.mostUsedSparepart.unit}
            </p>
          ) : null}
        </div>
        <div className="bg-surface border border-outline rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-on-surface-variant">Last Maintenance</p>
          <p className="mt-1 text-[13px] font-bold text-on-surface tabular-nums">
            {summary.lastMaintenanceDate ? formatShortDate(summary.lastMaintenanceDate.slice(0, 10)) : 'None'}
          </p>
        </div>
      </div>

      {/* KIR & STNK Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[
          { label: 'KIR Document Status', info: vehicle.kir },
          { label: 'STNK Document Status', info: vehicle.stnk },
        ].map((doc) => (
          <div key={doc.label} className="bg-surface border border-outline rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-on-surface">{doc.label}</h3>
              <StatusBadge tone={toneFor(doc.info.status)}>
                {doc.info.status === 'expired'
                  ? `Expired (${Math.abs(doc.info.daysRemaining)}d ago)`
                  : doc.info.status === 'approaching'
                    ? `Approaching (${doc.info.daysRemaining}d)`
                    : `Safe (${doc.info.daysRemaining}d)`}
              </StatusBadge>
            </div>
            <div className="w-full h-2.5 rounded-full bg-surface-container-high overflow-hidden">
              <div
                className={`h-full rounded-full ${barColor(doc.info.status)}`}
                style={{ width: `${doc.info.progressPercent}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-on-surface-variant">
              <span>Expiry: <strong className="text-on-surface">{formatShortDate(doc.info.dueDate)}</strong></span>
              <span>
                Next Reminder:{' '}
                <strong className="text-on-surface">
                  {doc.info.nextReminderDate ? formatShortDate(doc.info.nextReminderDate) : 'Immediate'}
                </strong>
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Maintenance History Table */}
      <section className="bg-surface border border-outline rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-outline flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-[16px] font-semibold text-on-surface">Maintenance History</h3>
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search sparepart / notes..."
              className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-[12px] text-on-surface"
            />
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              aria-label="History start date"
              className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-[12px] text-on-surface"
            />
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-label="History end date"
              className="h-9 px-3 rounded-[10px] border border-outline-strong bg-surface text-[12px] text-on-surface"
            />
          </div>
        </div>

        {flatRows.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon="history"
              title="No maintenance history yet"
              description="Stock Out transactions linked to this vehicle will appear here."
              actionLabel="Record Stock Out"
              onAction={() => setStockOutOpen(true)}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead>
                <tr className="bg-surface-container-high border-b border-outline text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <th className="py-3 px-3">No</th>
                  <th className="py-3 px-3">Plat Nomor</th>
                  <th className="py-3 px-3">Sopir</th>
                  <th className="py-3 px-3">Tanggal & Jam</th>
                  <th className="py-3 px-3">Kebutuhan</th>
                  <th className="py-3 px-3 text-right">Jumlah</th>
                  <th className="py-3 px-3">Keterangan</th>
                  <th className="py-3 px-3">Bukti</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline text-[13px]">
                {flatRows.map(({ tx, item }, idx) => (
                  <tr key={`${tx.id}-${item.id}`} className="dtl-row-hover">
                    <td className="py-2.5 px-3 text-on-surface-variant tabular-nums">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-semibold text-on-surface whitespace-nowrap">
                      {vehicle.plateNumber}
                    </td>
                    <td className="py-2.5 px-3 text-on-surface">{tx.driverName || vehicle.driver}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-on-surface tabular-nums">
                      {formatShortDate(tx.transactionDate)} {tx.transactionTime}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-on-surface">
                      {item.sparepartName}{' '}
                      <span className="text-[11px] text-on-surface-variant">({item.categoryName})</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-on-surface tabular-nums whitespace-nowrap">
                      {formatQuantityDisplay(item.quantity)} {item.unit}
                    </td>
                    <td className="py-2.5 px-3 text-on-surface-variant max-w-[220px] truncate">
                      {tx.description || '-'}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {tx.attachments.length > 0 ? (
                        <a
                          href={tx.attachments[0].url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-on-surface font-semibold underline underline-offset-2 text-[12px]"
                        >
                          View
                        </a>
                      ) : (
                        <span className="text-on-surface-variant">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setDeleteOpen(true)}
          className="h-9 px-4 rounded-[10px] bg-expense-bg text-expense text-[12px] font-semibold hover:opacity-90"
        >
          Delete Vehicle
        </button>
      </div>

      <StockTransactionModal
        open={stockOutOpen}
        mode="stock_out"
        defaultVehicleId={vehicle.id}
        onClose={() => setStockOutOpen(false)}
        onSuccess={() => void loadData()}
      />

      <Modal open={editOpen} title="Edit Vehicle" onClose={() => setEditOpen(false)} maxWidth="max-w-md">
        <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ev-name" className="text-[12px] font-semibold text-on-surface">Vehicle Name</label>
            <input
              id="ev-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ev-driver" className="text-[12px] font-semibold text-on-surface">Driver</label>
            <input
              id="ev-driver"
              type="text"
              required
              value={driver}
              onChange={(e) => setDriver(e.target.value)}
              className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ev-spec" className="text-[12px] font-semibold text-on-surface">Specification</label>
            <input
              id="ev-spec"
              type="text"
              value={specification}
              onChange={(e) => setSpecification(e.target.value)}
              className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="ev-kir" className="text-[12px] font-semibold text-on-surface">KIR Due Date</label>
              <input
                id="ev-kir"
                type="date"
                required
                value={kirDueDate}
                onChange={(e) => setKirDueDate(e.target.value)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="ev-stnk" className="text-[12px] font-semibold text-on-surface">STNK Due Date</label>
              <input
                id="ev-stnk"
                type="date"
                required
                value={stnkDueDate}
                onChange={(e) => setStnkDueDate(e.target.value)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              />
            </div>
          </div>
          <IconPicker
            label="Vehicle Emoji / Icon"
            modalTitle="Choose vehicle emoji or icon"
            value={iconValue}
            onChange={(next) => {
              setIconValue(next);
              setIconFile(null);
            }}
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ev-icon" className="text-[12px] font-semibold text-on-surface">Or Upload New Vehicle Image (optional)</label>
            <input
              id="ev-icon"
              type="file"
              accept=".png,.jpg,.jpeg,.webp"
              onChange={(e) => setIconFile(e.target.files?.[0] ?? null)}
              className="text-[12px] text-on-surface-variant"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditOpen(false)} className="h-9 px-4 rounded-[10px] border border-outline-strong text-[13px] font-semibold">Cancel</button>
            <button type="submit" disabled={busy} className="h-9 px-4 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold">{busy ? 'Saving...' : 'Save Changes'}</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteOpen}
        title="Delete Vehicle"
        message={`Permanently delete ${vehicle.plateNumber} (${vehicle.name})?`}
        loading={busy}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  );
}
