'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAppContext } from '@/components/layout/AppContext';
import { IconPicker } from '@/components/categories/IconPicker';
import { CategoryIcon, isEmojiIcon } from '@/components/ui/CategoryIcon';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  Modal,
  StatusBadge,
} from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { formatShortDate } from '@/lib/formatters/client';
import type { DeadlineStatus, VehicleCalendarEvent, VehicleRecord } from '@/types/maintenance';

const PRESET_VEHICLE_ICONS = [
  { id: 'truck', label: 'Truck', material: 'local_shipping' },
  { id: 'van', label: 'Van', material: 'airport_shuttle' },
  { id: 'car', label: 'Car', material: 'directions_car' },
  { id: 'bus', label: 'Bus', material: 'directions_bus' },
  { id: 'forklift', label: 'Heavy', material: 'precision_manufacturing' },
];

const REMINDER_OPTIONS = [30, 14, 7, 1];

export function VehicleIconBadge({
  vehicle,
  size = 'md',
}: {
  vehicle: Pick<VehicleRecord, 'id' | 'iconType' | 'iconValue' | 'plateNumber'>;
  size?: 'md' | 'lg';
}) {
  const dim = size === 'lg' ? 'w-14 h-14' : 'w-12 h-12';
  if (vehicle.iconType === 'upload') {
    return (
      <img
        src={`/api/v1/maintenance/vehicles/${vehicle.id}/icon`}
        alt={vehicle.plateNumber}
        className={`${dim} rounded-[12px] object-cover border border-outline bg-surface-container shrink-0`}
      />
    );
  }
  const preset = PRESET_VEHICLE_ICONS.find((p) => p.id === vehicle.iconValue);
  if (vehicle.iconType === 'emoji' || isEmojiIcon(vehicle.iconValue) || !preset) {
    return (
      <span
        className={`${dim} rounded-[12px] bg-surface-container border border-outline text-on-surface flex items-center justify-center shrink-0`}
      >
        <CategoryIcon
          icon={vehicle.iconValue || 'truck'}
          sizeClass={size === 'lg' ? 'text-[30px]' : 'text-[24px]'}
        />
      </span>
    );
  }
  return (
    <span
      className={`${dim} rounded-[12px] bg-surface-container border border-outline text-on-surface flex items-center justify-center shrink-0`}
    >
      <span className={`material-symbols-outlined ${size === 'lg' ? 'text-[30px]' : 'text-[24px]'}`} aria-hidden="true">
        {preset.material}
      </span>
    </span>
  );
}

function deadlineColor(status: DeadlineStatus): string {
  if (status === 'expired') return 'bg-expense';
  if (status === 'approaching') return 'bg-warning';
  return 'bg-income';
}

function deadlineTone(status: DeadlineStatus): 'expense' | 'warning' | 'income' {
  if (status === 'expired') return 'expense';
  if (status === 'approaching') return 'warning';
  return 'income';
}

function deadlineLabel(status: DeadlineStatus, days: number): string {
  if (status === 'expired') return `Expired (${Math.abs(days)}d ago)`;
  if (status === 'approaching') return `${days}d left`;
  return `Active (${days}d)`;
}

export function MaintenanceVehiclesView() {
  const { activeWorkspaceId, periodMonth, dataVersion, bumpDataVersion, notify } = useAppContext();
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<VehicleCalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [plateNumber, setPlateNumber] = useState('');
  const [name, setName] = useState('');
  const [vehicleType, setVehicleType] = useState('Box Truck');
  const [specification, setSpecification] = useState('');
  const [driver, setDriver] = useState('');
  const [iconValue, setIconValue] = useState('truck');
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [kirDueDate, setKirDueDate] = useState('');
  const [stnkDueDate, setStnkDueDate] = useState('');
  const [reminderDays, setReminderDays] = useState<number[]>([30, 14, 7, 1]);
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
    const [vRes, cRes] = await Promise.all([
      apiFetch<VehicleRecord[]>(`/api/v1/maintenance/vehicles${qs}`),
      apiFetch<{ vehicleEvents?: VehicleCalendarEvent[] }>(
        `/api/v1/calendar?month=${encodeURIComponent(periodMonth)}`
      ),
    ]);
    if (!vRes.success || !Array.isArray(vRes.data)) {
      setError(vRes.message || 'Could not load vehicles.');
      setLoading(false);
      return;
    }
    setVehicles(vRes.data);
    setCalendarEvents(
      cRes.success && Array.isArray(cRes.data?.vehicleEvents) ? cRes.data.vehicleEvents : []
    );
    setLoading(false);
  }, [search, periodMonth]);

  useEffect(() => {
    void loadData();
  }, [loadData, activeWorkspaceId, dataVersion]);

  const openAddModal = () => {
    setPlateNumber('');
    setName('');
    setVehicleType('Box Truck');
    setSpecification('');
    setDriver('');
    setIconValue('truck');
    setIconFile(null);
    setKirDueDate('');
    setStnkDueDate('');
    setReminderDays([30, 14, 7, 1]);
    setDescription('');
    setModalOpen(true);
  };

  const toggleReminderDay = (day: number) => {
    setReminderDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => b - a)
    );
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await apiFetch<VehicleRecord>('/api/v1/maintenance/vehicles', {
      method: 'POST',
      body: JSON.stringify({
        plateNumber: plateNumber.trim().toUpperCase(),
        name: name.trim(),
        vehicleType: vehicleType.trim(),
        specification: specification.trim() || null,
        driver: driver.trim(),
        iconType: isEmojiIcon(iconValue) ? 'emoji' : 'preset',
        iconValue,
        kirDueDate,
        stnkDueDate,
        reminderDays,
        description: description.trim() || null,
      }),
    });

    if (!res.success || !res.data) {
      setSaving(false);
      notify(res.message || 'Failed to register vehicle.', 'error');
      return;
    }

    if (iconFile) {
      const form = new FormData();
      form.append('icon', iconFile);
      await apiFetch(`/api/v1/maintenance/vehicles/${res.data.id}/icon`, {
        method: 'POST',
        body: form,
      });
    }

    setSaving(false);
    notify('Vehicle registered successfully.', 'success');
    setModalOpen(false);
    bumpDataVersion();
    void loadData();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-[22px] font-bold tracking-tight text-on-surface">
            Vehicle Status & Calendar
          </h2>
          <p className="text-[13px] text-on-surface-variant">
            Monitor fleet KIR & STNK deadlines, synchronized directly with the main DTL ONE Calendar.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/calendar"
            className="h-10 px-4 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[13px] font-semibold inline-flex items-center gap-1.5 hover:bg-surface-container-high"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">calendar_month</span>
            Open Main Calendar
          </Link>
          <button
            type="button"
            onClick={openAddModal}
            className="h-10 px-4 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
          >
            + Add Vehicle
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search plate number, vehicle name, or driver..."
          aria-label="Search vehicles"
          className="h-10 w-full sm:max-w-sm px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
        />
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} height="h-32" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : vehicles.length === 0 ? (
        <EmptyState
          icon="local_shipping"
          title="No vehicles registered"
          description="Register your fleet vehicles to track KIR, STNK, and maintenance history."
          actionLabel="Add Vehicle"
          onAction={openAddModal}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {vehicles.map((v) => (
            <Link
              key={v.id}
              href={`/maintenance/vehicles/${v.id}`}
              className="dtl-card-hover bg-surface border border-outline rounded-2xl p-5 flex flex-col gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <VehicleIconBadge vehicle={v} />
                  <div className="min-w-0">
                    <h3 className="font-display text-[17px] font-bold text-on-surface truncate">
                      {v.plateNumber}
                    </h3>
                    <p className="text-[12px] text-on-surface-variant truncate">{v.name}</p>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                {/* KIR status bar */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-semibold text-on-surface">KIR</span>
                    <StatusBadge tone={deadlineTone(v.kir.status)}>
                      {deadlineLabel(v.kir.status, v.kir.daysRemaining)}
                    </StatusBadge>
                  </div>
                  <div className="w-full h-2 rounded-full bg-surface-container-high overflow-hidden">
                    <div
                      className={`h-full rounded-full ${deadlineColor(v.kir.status)}`}
                      style={{ width: `${v.kir.progressPercent}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-on-surface-variant tabular-nums">
                    Due: {formatShortDate(v.kirDueDate)}
                  </p>
                </div>

                {/* STNK status bar */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-semibold text-on-surface">STNK</span>
                    <StatusBadge tone={deadlineTone(v.stnk.status)}>
                      {deadlineLabel(v.stnk.status, v.stnk.daysRemaining)}
                    </StatusBadge>
                  </div>
                  <div className="w-full h-2 rounded-full bg-surface-container-high overflow-hidden">
                    <div
                      className={`h-full rounded-full ${deadlineColor(v.stnk.status)}`}
                      style={{ width: `${v.stnk.progressPercent}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-on-surface-variant tabular-nums">
                    Due: {formatShortDate(v.stnkDueDate)}
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-outline flex items-center justify-between text-[12px] text-on-surface-variant">
                <span className="truncate">{v.driver}</span>
                <span className="font-semibold text-on-surface shrink-0">View Detail &rarr;</span>
              </div>
            </Link>
          ))}
        </div>
      )}

      {/* Synchronized Schedule Panel */}
      <section className="bg-surface border border-outline rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-outline flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-semibold text-on-surface">
              KIR & STNK Schedule ({periodMonth})
            </h3>
            <p className="text-[12px] text-on-surface-variant">
              Synced automatically with the main DTL ONE Calendar.
            </p>
          </div>
          <Link
            href="/calendar"
            className="text-[12px] font-semibold text-on-surface underline underline-offset-2"
          >
            View on full calendar
          </Link>
        </div>

        {calendarEvents.length === 0 ? (
          <p className="p-5 text-[13px] text-on-surface-variant">
            No KIR/STNK due dates or reminders fall in {periodMonth}. Switch months from the top bar or open the main calendar.
          </p>
        ) : (
          <ul className="divide-y divide-outline">
            {calendarEvents.map((ev) => (
              <li key={ev.id}>
                <Link
                  href={`/maintenance/vehicles/${ev.vehicleId}`}
                  className="dtl-row-hover px-5 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-on-surface truncate">{ev.label}</p>
                    <p className="text-[11px] text-on-surface-variant">
                      {ev.vehicleName} | Driver: {ev.driver} | Due: {formatShortDate(ev.dueDate)}
                    </p>
                  </div>
                  <StatusBadge
                    tone={
                      ev.status === 'expired'
                        ? 'expense'
                        : ev.eventType.endsWith('_due')
                          ? 'lime'
                          : 'warning'
                    }
                  >
                    {formatShortDate(ev.date)}
                  </StatusBadge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Register Vehicle Modal */}
      <Modal open={modalOpen} title="Register Vehicle" onClose={() => setModalOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={(e) => void handleRegister(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="v-plate" className="text-[12px] font-semibold text-on-surface">Plate Number</label>
              <input
                id="v-plate"
                type="text"
                required
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value)}
                placeholder="B 9241 DTL"
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface uppercase"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="v-name" className="text-[12px] font-semibold text-on-surface">Vehicle Name</label>
              <input
                id="v-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Hino Ranger Cargo"
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="v-type" className="text-[12px] font-semibold text-on-surface">Vehicle Type</label>
              <input
                id="v-type"
                type="text"
                required
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="v-driver" className="text-[12px] font-semibold text-on-surface">Driver</label>
              <input
                id="v-driver"
                type="text"
                required
                value={driver}
                onChange={(e) => setDriver(e.target.value)}
                placeholder="Driver name"
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="v-spec" className="text-[12px] font-semibold text-on-surface">Specification</label>
            <input
              id="v-spec"
              type="text"
              value={specification}
              onChange={(e) => setSpecification(e.target.value)}
              placeholder="e.g. 6-Cylinder Diesel 7.6L | 15 Ton"
              className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>

          <div className="space-y-2.5">
            <IconPicker
              label="Vehicle Emoji / Icon"
              modalTitle="Choose vehicle emoji or icon"
              value={iconValue}
              onChange={(next) => {
                setIconValue(next);
                setIconFile(null);
              }}
            />
            <div className="flex flex-wrap gap-1.5">
              {PRESET_VEHICLE_ICONS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setIconValue(p.id);
                    setIconFile(null);
                  }}
                  className={`px-2.5 py-1.5 rounded-[8px] border inline-flex items-center gap-1 text-[11px] font-medium ${
                    iconValue === p.id && !iconFile
                      ? 'border-primary bg-dtl-light-blue/50 text-on-surface font-semibold'
                      : 'border-outline bg-surface text-on-surface-variant'
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">{p.material}</span>
                  {p.label}
                </button>
              ))}
            </div>
            <label className="block text-[11px] text-on-surface-variant pt-0.5">
              Or upload custom vehicle image (optional)
            </label>
            <input
              type="file"
              accept=".png,.jpg,.jpeg,.webp"
              onChange={(e) => setIconFile(e.target.files?.[0] ?? null)}
              aria-label="Upload custom vehicle icon"
              className="text-[12px] text-on-surface-variant file:mr-3 file:py-1 file:px-3 file:rounded-[8px] file:border file:border-outline-strong file:bg-surface-container file:text-[12px] file:font-semibold file:text-on-surface"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="v-kir" className="text-[12px] font-semibold text-on-surface">KIR Due Date</label>
              <input
                id="v-kir"
                type="date"
                required
                value={kirDueDate}
                onChange={(e) => setKirDueDate(e.target.value)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="v-stnk" className="text-[12px] font-semibold text-on-surface">STNK Due Date</label>
              <input
                id="v-stnk"
                type="date"
                required
                value={stnkDueDate}
                onChange={(e) => setStnkDueDate(e.target.value)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-[12px] font-semibold text-on-surface">Reminder Schedule (Days Before Due)</span>
            <div className="flex flex-wrap gap-2">
              {REMINDER_OPTIONS.map((d) => (
                <label
                  key={d}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-outline bg-surface-container text-[12px] text-on-surface"
                >
                  <input
                    type="checkbox"
                    checked={reminderDays.includes(d)}
                    onChange={() => toggleReminderDay(d)}
                    className="accent-[var(--dtl-secondary)]"
                  />
                  {d} days
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="v-desc" className="text-[12px] font-semibold text-on-surface">Description</label>
            <textarea
              id="v-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="h-9 px-4 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold"
            >
              {saving ? 'Saving...' : 'Save Vehicle'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
