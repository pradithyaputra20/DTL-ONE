'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppContext } from '@/components/layout/AppContext';
import { FormattedNumberInput } from '@/components/ui/FormattedNumberInput';
import { Modal } from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { formatQuantityDisplay, parseIndonesianNumber } from '@/lib/formatters/indonesianNumber';
import type {
  MaintenanceCategoryRecord,
  SparepartRecord,
  VehicleRecord,
} from '@/types/maintenance';

interface StockOutRow {
  key: string;
  categoryId: string;
  sparepartId: string;
  quantity: string;
}

function nowJakartaParts(): { date: string; time: string } {
  try {
    const dFmt = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Asia/Jakarta',
    });
    const tFmt = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta',
    });
    return { date: dFmt.format(new Date()), time: tFmt.format(new Date()) };
  } catch {
    const iso = new Date().toISOString();
    return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
  }
}

let rowSeq = 1;
function newRow(categoryId = '', sparepartId = ''): StockOutRow {
  return { key: `row-${rowSeq++}`, categoryId, sparepartId, quantity: '' };
}

export function StockTransactionModal({
  open,
  mode,
  onClose,
  onSuccess,
  defaultVehicleId,
  defaultSparepartId,
}: {
  open: boolean;
  mode: 'stock_in' | 'stock_out';
  onClose: () => void;
  onSuccess: () => void;
  defaultVehicleId?: number;
  defaultSparepartId?: number;
}) {
  const { notify, bumpDataVersion } = useAppContext();
  const [categories, setCategories] = useState<MaintenanceCategoryRecord[]>([]);
  const [spareparts, setSpareparts] = useState<SparepartRecord[]>([]);
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(false);

  // Shared fields
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [description, setDescription] = useState('');
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Stock In fields
  const [inCategoryId, setInCategoryId] = useState('');
  const [inSparepartId, setInSparepartId] = useState('');
  const [inQuantity, setInQuantity] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [supplierOrigin, setSupplierOrigin] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');

  // Stock Out fields
  const [vehicleId, setVehicleId] = useState('');
  const [driver, setDriver] = useState('');
  const [rows, setRows] = useState<StockOutRow[]>([newRow()]);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const now = nowJakartaParts();
    setDate(now.date);
    setTime(now.time);
    setDescription('');
    setEvidenceFile(null);
    if (fileRef.current) fileRef.current.value = '';
    setError(null);
    setInQuantity('');
    setSupplierName('');
    setSupplierOrigin('');
    setInvoiceNumber('');

    let active = true;
    setLoadingRefs(true);
    void (async () => {
      const [catRes, spRes, vRes] = await Promise.all([
        apiFetch<MaintenanceCategoryRecord[]>('/api/v1/maintenance/categories'),
        apiFetch<{ items: SparepartRecord[] }>('/api/v1/maintenance/spareparts?limit=200'),
        apiFetch<VehicleRecord[]>('/api/v1/maintenance/vehicles'),
      ]);
      if (!active) return;
      const cats = catRes.success && Array.isArray(catRes.data) ? catRes.data : [];
      const sps = spRes.success && Array.isArray(spRes.data?.items) ? spRes.data.items : [];
      const vs = vRes.success && Array.isArray(vRes.data) ? vRes.data : [];
      setCategories(cats);
      setSpareparts(sps);
      setVehicles(vs);

      if (defaultSparepartId) {
        const sp = sps.find((s) => s.id === defaultSparepartId);
        if (sp) {
          setInCategoryId(String(sp.categoryId));
          setInSparepartId(String(sp.id));
          setRows([newRow(String(sp.categoryId), String(sp.id))]);
        } else {
          setInCategoryId('');
          setInSparepartId('');
          setRows([newRow()]);
        }
      } else {
        setInCategoryId('');
        setInSparepartId('');
        setRows([newRow()]);
      }

      if (defaultVehicleId) {
        const v = vs.find((x) => x.id === defaultVehicleId);
        setVehicleId(v ? String(v.id) : '');
        setDriver(v ? v.driver : '');
      } else {
        setVehicleId('');
        setDriver('');
      }
      setLoadingRefs(false);
    })();
    return () => {
      active = false;
    };
  }, [open, defaultVehicleId, defaultSparepartId]);

  const inFilteredParts = useMemo(() => {
    if (!inCategoryId) return spareparts;
    return spareparts.filter((s) => String(s.categoryId) === inCategoryId);
  }, [spareparts, inCategoryId]);

  const selectedInPart = spareparts.find((s) => String(s.id) === inSparepartId);

  const handleVehicleChange = (nextId: string) => {
    setVehicleId(nextId);
    const v = vehicles.find((x) => String(x.id) === nextId);
    if (v) setDriver(v.driver);
  };

  const getRowRequestedTotal = (sparepartId: string): number => {
    if (!sparepartId) return 0;
    return rows.reduce((sum, r) => {
      if (r.sparepartId !== sparepartId) return sum;
      return sum + (parseIndonesianNumber(r.quantity) ?? 0);
    }, 0);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'stock_in') {
      const spId = Number(inSparepartId);
      const qty = parseIndonesianNumber(inQuantity) ?? 0;
      if (!spId) {
        setError('Please select a sparepart.');
        return;
      }
      if (qty <= 0) {
        setError('Quantity must be greater than zero.');
        return;
      }

      setSaving(true);
      let res;
      if (evidenceFile) {
        const form = new FormData();
        if (inCategoryId) form.append('categoryId', inCategoryId);
        form.append('sparepartId', String(spId));
        form.append('quantity', String(qty));
        form.append('date', date);
        form.append('time', time);
        if (supplierName.trim()) form.append('supplierName', supplierName.trim());
        if (supplierOrigin.trim()) form.append('supplierOrigin', supplierOrigin.trim());
        if (invoiceNumber.trim()) form.append('invoiceNumber', invoiceNumber.trim());
        if (description.trim()) form.append('description', description.trim());
        form.append('evidence', evidenceFile);
        res = await apiFetch('/api/v1/maintenance/stock-in', { method: 'POST', body: form });
      } else {
        res = await apiFetch('/api/v1/maintenance/stock-in', {
          method: 'POST',
          body: JSON.stringify({
            categoryId: inCategoryId ? Number(inCategoryId) : null,
            sparepartId: spId,
            quantity: qty,
            date,
            time,
            supplierName: supplierName.trim() || null,
            supplierOrigin: supplierOrigin.trim() || null,
            invoiceNumber: invoiceNumber.trim() || null,
            description: description.trim() || null,
          }),
        });
      }
      setSaving(false);

      if (!res.success) {
        setError(res.message || 'Failed to record Stock In.');
        return;
      }
      notify('Stock In recorded successfully.', 'success');
      bumpDataVersion();
      onSuccess();
      onClose();
      return;
    }

    // Stock Out validation
    const vId = Number(vehicleId);
    if (!vId) {
      setError('Please select a vehicle.');
      return;
    }
    if (!driver.trim()) {
      setError('Driver name is required.');
      return;
    }

    const parsedItems: Array<{ categoryId: number | null; sparepartId: number; quantity: number }> = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const spId = Number(r.sparepartId);
      const qty = parseIndonesianNumber(r.quantity) ?? 0;
      if (!spId) {
        setError(`Row ${i + 1}: select a sparepart.`);
        return;
      }
      if (qty <= 0) {
        setError(`Row ${i + 1}: quantity must be greater than zero.`);
        return;
      }
      const sp = spareparts.find((s) => s.id === spId);
      if (sp) {
        const combined = getRowRequestedTotal(r.sparepartId);
        if (combined > sp.currentStock) {
          setError(
            `Insufficient stock for ${sp.name}: requested ${formatQuantityDisplay(combined)} ${sp.unit}, available ${formatQuantityDisplay(sp.currentStock)} ${sp.unit}.`
          );
          return;
        }
      }
      parsedItems.push({
        categoryId: r.categoryId ? Number(r.categoryId) : null,
        sparepartId: spId,
        quantity: qty,
      });
    }

    setSaving(true);
    let res;
    if (evidenceFile) {
      const form = new FormData();
      form.append('vehicleId', String(vId));
      form.append('driver', driver.trim());
      form.append('date', date);
      form.append('time', time);
      if (description.trim()) form.append('description', description.trim());
      form.append('items', JSON.stringify(parsedItems));
      form.append('evidence', evidenceFile);
      res = await apiFetch('/api/v1/maintenance/stock-out', { method: 'POST', body: form });
    } else {
      res = await apiFetch('/api/v1/maintenance/stock-out', {
        method: 'POST',
        body: JSON.stringify({
          vehicleId: vId,
          driver: driver.trim(),
          date,
          time,
          description: description.trim() || null,
          items: parsedItems,
        }),
      });
    }
    setSaving(false);

    if (!res.success) {
      setError(res.message || 'Failed to record Stock Out.');
      return;
    }
    notify('Stock Out recorded successfully.', 'success');
    bumpDataVersion();
    onSuccess();
    onClose();
  };

  return (
    <Modal
      open={open}
      title={mode === 'stock_in' ? 'Record Stock In' : 'Record Stock Out'}
      onClose={onClose}
      maxWidth={mode === 'stock_out' ? 'max-w-2xl' : 'max-w-lg'}
    >
      {loadingRefs ? (
        <div className="space-y-3 py-4">
          <div className="dtl-skeleton h-10 rounded-[10px]" />
          <div className="dtl-skeleton h-10 rounded-[10px]" />
          <div className="dtl-skeleton h-10 rounded-[10px]" />
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
          {error ? (
            <div
              role="alert"
              className="rounded-[10px] bg-expense-bg border border-expense/30 px-3.5 py-2.5 text-[13px] text-on-surface"
            >
              {error}
            </div>
          ) : null}

          {mode === 'stock_in' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="si-cat" className="text-[12px] font-semibold text-on-surface">
                    1. Category
                  </label>
                  <select
                    id="si-cat"
                    value={inCategoryId}
                    onChange={(e) => {
                      setInCategoryId(e.target.value);
                      setInSparepartId('');
                    }}
                    className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                  >
                    <option value="">All categories</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="si-sp" className="text-[12px] font-semibold text-on-surface">
                    2. Sparepart
                  </label>
                  <select
                    id="si-sp"
                    value={inSparepartId}
                    onChange={(e) => setInSparepartId(e.target.value)}
                    required
                    className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                  >
                    <option value="">Select sparepart...</option>
                    {inFilteredParts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({formatQuantityDisplay(s.currentStock)} {s.unit})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="si-qty" className="text-[12px] font-semibold text-on-surface">
                  3. Quantity {selectedInPart ? `(${selectedInPart.unit})` : ''}
                </label>
                <div className="flex gap-2">
                  <FormattedNumberInput
                    id="si-qty"
                    value={inQuantity}
                    onValueChange={(canonical) => setInQuantity(canonical)}
                    placeholder="0"
                    required
                    className="flex-1 h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                  />
                  <span className="h-10 px-3.5 rounded-[10px] bg-surface-container border border-outline text-[13px] font-semibold text-on-surface-variant flex items-center shrink-0">
                    {selectedInPart?.unit || 'Unit'}
                  </span>
                </div>
                {selectedInPart ? (
                  <p className="text-[11px] text-on-surface-variant tabular-nums">
                    Current stock: {formatQuantityDisplay(selectedInPart.currentStock)} {selectedInPart.unit}
                  </p>
                ) : null}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="si-supplier" className="text-[12px] font-semibold text-on-surface">
                    4. Nama Supplier
                  </label>
                  <input
                    id="si-supplier"
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="e.g. PT Sumber Oli Jaya"
                    className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="si-origin" className="text-[12px] font-semibold text-on-surface">
                    5. Asal Supplier
                  </label>
                  <input
                    id="si-origin"
                    type="text"
                    value={supplierOrigin}
                    onChange={(e) => setSupplierOrigin(e.target.value)}
                    placeholder="e.g. Surabaya / Jakarta"
                    className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="si-invoice" className="text-[12px] font-semibold text-on-surface">
                  6. Nomor Invoice
                </label>
                <input
                  id="si-invoice"
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="e.g. INV/2026/12/001"
                  className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] font-mono text-on-surface"
                />
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="so-vehicle" className="text-[12px] font-semibold text-on-surface">
                    1. Vehicle
                  </label>
                  <select
                    id="so-vehicle"
                    value={vehicleId}
                    onChange={(e) => handleVehicleChange(e.target.value)}
                    required
                    className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                  >
                    <option value="">Select vehicle...</option>
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plateNumber} | {v.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="so-driver" className="text-[12px] font-semibold text-on-surface">
                    2. Driver
                  </label>
                  <input
                    id="so-driver"
                    type="text"
                    value={driver}
                    onChange={(e) => setDriver(e.target.value)}
                    required
                    placeholder="Driver name"
                    className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                  />
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-on-surface">
                    Spareparts ({rows.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setRows((prev) => [...prev, newRow()])}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[8px] bg-surface-container border border-outline-strong text-[12px] font-semibold text-on-surface hover:bg-surface-container-high"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      add
                    </span>
                    Add Another
                  </button>
                </div>

                <div className="space-y-2.5">
                  {rows.map((row, idx) => {
                    const filteredParts = row.categoryId
                      ? spareparts.filter((s) => String(s.categoryId) === row.categoryId)
                      : spareparts;
                    const chosenPart = spareparts.find((s) => String(s.id) === row.sparepartId);
                    const totalRequested = getRowRequestedTotal(row.sparepartId);
                    const overStock = Boolean(chosenPart && totalRequested > chosenPart.currentStock);

                    return (
                      <div
                        key={row.key}
                        className={`p-3 rounded-[12px] border space-y-2 ${
                          overStock ? 'border-expense bg-expense-bg/40' : 'border-outline bg-surface-container/60'
                        }`}
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                          <div className="sm:col-span-4 flex flex-col gap-1">
                            <label className="text-[11px] font-medium text-on-surface-variant">
                              Category
                            </label>
                            <select
                              value={row.categoryId}
                              onChange={(e) => {
                                const val = e.target.value;
                                setRows((prev) =>
                                  prev.map((r) =>
                                    r.key === row.key ? { ...r, categoryId: val, sparepartId: '' } : r
                                  )
                                );
                              }}
                              aria-label={`Row ${idx + 1} category`}
                              className="h-9 px-2.5 rounded-[8px] border border-outline-strong bg-surface text-[12px] text-on-surface"
                            >
                              <option value="">All</option>
                              {categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="sm:col-span-4 flex flex-col gap-1">
                            <label className="text-[11px] font-medium text-on-surface-variant">
                              Sparepart
                            </label>
                            <select
                              value={row.sparepartId}
                              onChange={(e) => {
                                const val = e.target.value;
                                setRows((prev) =>
                                  prev.map((r) => (r.key === row.key ? { ...r, sparepartId: val } : r))
                                );
                              }}
                              aria-label={`Row ${idx + 1} sparepart`}
                              required
                              className="h-9 px-2.5 rounded-[8px] border border-outline-strong bg-surface text-[12px] text-on-surface"
                            >
                              <option value="">Select...</option>
                              {filteredParts.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} ({formatQuantityDisplay(s.currentStock)} {s.unit})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="sm:col-span-3 flex flex-col gap-1">
                            <label className="text-[11px] font-medium text-on-surface-variant">
                              Qty {chosenPart ? `(${chosenPart.unit})` : ''}
                            </label>
                            <FormattedNumberInput
                              value={row.quantity}
                              onValueChange={(canonical) =>
                                setRows((prev) =>
                                  prev.map((r) => (r.key === row.key ? { ...r, quantity: canonical } : r))
                                )
                              }
                              ariaLabel={`Row ${idx + 1} quantity`}
                              placeholder="0"
                              required
                              className="h-9 px-2.5 rounded-[8px] border border-outline-strong bg-surface text-[12px] text-on-surface tabular-nums"
                            />
                          </div>

                          <div className="sm:col-span-1 flex justify-end">
                            <button
                              type="button"
                              disabled={rows.length <= 1}
                              onClick={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
                              aria-label={`Remove row ${idx + 1}`}
                              className="w-9 h-9 rounded-[8px] border border-outline bg-surface text-on-surface-variant hover:text-expense hover:bg-expense-bg flex items-center justify-center disabled:opacity-40"
                            >
                              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                                delete
                              </span>
                            </button>
                          </div>
                        </div>

                        {chosenPart ? (
                          <p
                            className={`text-[11px] tabular-nums ${
                              overStock ? 'text-expense font-semibold' : 'text-on-surface-variant'
                            }`}
                          >
                            Available: {formatQuantityDisplay(chosenPart.currentStock)} {chosenPart.unit}
                            {overStock ? ' (exceeds available stock)' : ''}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="mtx-date" className="text-[12px] font-semibold text-on-surface">
                Date
              </label>
              <input
                id="mtx-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="mtx-time" className="text-[12px] font-semibold text-on-surface">
                Time
              </label>
              <input
                id="mtx-time"
                type="time"
                required
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="mtx-desc" className="text-[12px] font-semibold text-on-surface">
              Description
            </label>
            <textarea
              id="mtx-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                mode === 'stock_in'
                  ? 'Supplier batch / replenishment note'
                  : 'Maintenance purpose or service notes'
              }
              className="px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="mtx-file" className="text-[12px] font-semibold text-on-surface">
              Evidence / Attachment (optional)
            </label>
            <input
              ref={fileRef}
              id="mtx-file"
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.pdf"
              onChange={(e) => setEvidenceFile(e.target.files?.[0] ?? null)}
              className="text-[12px] text-on-surface-variant file:mr-3 file:py-1.5 file:px-3 file:rounded-[8px] file:border file:border-outline-strong file:bg-surface-container file:text-[12px] file:font-semibold file:text-on-surface"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-outline">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[13px] font-semibold hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
            >
              {saving
                ? 'Saving...'
                : mode === 'stock_in'
                  ? 'Save Stock In'
                  : 'Save Stock Out'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
