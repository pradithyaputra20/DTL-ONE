'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppContext } from '@/components/layout/AppContext';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  Modal,
  StatusBadge,
} from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { FormattedNumberInput } from '@/components/ui/FormattedNumberInput';
import { formatMoney, formatShortDate } from '@/lib/formatters/client';
import type { SplitBillRecord } from '@/types/finance';

function extractList<T>(data: unknown, key: string): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object' && key in data) {
    const val = (data as Record<string, unknown>)[key];
    if (Array.isArray(val)) return val as T[];
  }
  return [];
}

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

interface DraftParticipant {
  key: string;
  name: string;
  value: string;
}

export function SplitBillsView() {
  const { hideBalance, user, dataVersion, bumpDataVersion, notify } = useAppContext();
  const currency = user.defaultCurrency || 'IDR';

  const [bills, setBills] = useState<SplitBillRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [paidBy, setPaidBy] = useState(user.name || '');
  const [billDate, setBillDate] = useState(getTodayIso());
  const [method, setMethod] = useState<'equal' | 'custom' | 'percentage'>('equal');
  const [rows, setRows] = useState<DraftParticipant[]>([
    { key: 'p1', name: user.name || 'Me', value: '' },
    { key: 'p2', name: '', value: '' },
  ]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadBills = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await apiFetch<SplitBillRecord[] | { splitBills: SplitBillRecord[] }>(
      '/api/v1/split-bills'
    );
    if (!res.success) {
      setError(res.message || 'Failed to load split bills');
      setLoading(false);
      return;
    }
    setBills(extractList<SplitBillRecord>(res.data, 'splitBills'));
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadBills();
  }, [loadBills, dataVersion]);

  const summary = useMemo(() => {
    const openBills = bills.filter((b) => b.status === 'open').length;
    const settledBills = bills.filter((b) => b.status === 'settled').length;
    const unpaidMinor = bills.reduce(
      (sum, b) =>
        sum +
        b.participants.reduce(
          (pSum, p) =>
            p.settlementStatus === 'settled'
              ? pSum
              : pSum + Math.max(0, p.shareAmountMinor - p.paidAmountMinor),
          0
        ),
      0
    );
    return { total: bills.length, openBills, settledBills, unpaidMinor };
  }, [bills]);

  const previewShares = useMemo(() => {
    const totalMinor = Math.max(0, Math.round((Number(totalAmount.replaceAll(',', '')) || 0) * 100));
    if (rows.length === 0) return [];
    if (method === 'equal') {
      const base = Math.floor(totalMinor / rows.length);
      const rem = totalMinor - base * rows.length;
      return rows.map((r, i) => ({
        name: r.name.trim() || `Person ${i + 1}`,
        shareMinor: base + (i === 0 ? rem : 0),
      }));
    }
    if (method === 'percentage') {
      return rows.map((r, i) => {
        const pct = Number(r.value) || 0;
        return {
          name: r.name.trim() || `Person ${i + 1}`,
          shareMinor: Math.round((totalMinor * pct) / 100),
        };
      });
    }
    return rows.map((r, i) => ({
      name: r.name.trim() || `Person ${i + 1}`,
      shareMinor: Math.round((Number(r.value.replaceAll(',', '')) || 0) * 100),
    }));
  }, [method, rows, totalAmount]);

  const openCreate = () => {
    setTitle('');
    setTotalAmount('');
    setPaidBy(user.name || '');
    setBillDate(getTodayIso());
    setMethod('equal');
    setRows([
      { key: `p-${Date.now()}-1`, name: user.name || 'Me', value: method === 'percentage' ? '50' : '' },
      { key: `p-${Date.now()}-2`, name: '', value: method === 'percentage' ? '50' : '' },
    ]);
    setFormError(null);
    setModalOpen(true);
  };

  const addParticipant = () => {
    setRows((prev) => [
      ...prev,
      { key: `p-${Date.now()}-${prev.length + 1}`, name: '', value: '' },
    ]);
  };

  const removeParticipant = (key: string) => {
    if (rows.length <= 2) return;
    setRows((prev) => prev.filter((r) => r.key !== key));
  };

  const saveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    const totalNum = Number(totalAmount.replaceAll(',', '').trim());
    if (!title.trim()) {
      setFormError('Bill title is required.');
      return;
    }
    if (!Number.isFinite(totalNum) || totalNum <= 0) {
      setFormError('Enter a valid positive total amount.');
      return;
    }
    if (!paidBy.trim()) {
      setFormError('Specify who paid the bill.');
      return;
    }
    const cleanNames = rows.map((r) => r.name.trim());
    if (cleanNames.some((n) => !n)) {
      setFormError('Every participant must have a name.');
      return;
    }
    const totalMinor = Math.round(totalNum * 100);
    if (method === 'percentage') {
      const pctSum = rows.reduce((s, r) => s + (Number(r.value) || 0), 0);
      if (Math.abs(pctSum - 100) > 0.1) {
        setFormError(`Percentages must sum to 100% (currently ${pctSum.toFixed(1)}%).`);
        return;
      }
    }
    if (method === 'custom') {
      const customSum = previewShares.reduce((s, p) => s + p.shareMinor, 0);
      if (Math.abs(customSum - totalMinor) > 100) {
        setFormError('Custom participant amounts must match the total bill amount.');
        return;
      }
    }

    setSaving(true);
    setFormError(null);
    const res = await apiFetch<SplitBillRecord>('/api/v1/split-bills', {
      method: 'POST',
      body: JSON.stringify({
        title: title.trim(),
        splitMethod: method,
        totalAmountMinor: totalMinor,
        currencyCode: currency,
        paidBy: paidBy.trim(),
        billDate,
        participants: previewShares.map((p) => ({
          participantName: p.name,
          shareAmountMinor: p.shareMinor,
        })),
      }),
    });
    setSaving(false);
    if (!res.success) {
      setFormError(res.message || 'Could not create split bill.');
      return;
    }
    setModalOpen(false);
    notify('Split bill created.', 'success');
    bumpDataVersion();
  };

  const toggleParticipantSettlement = async (
    bill: SplitBillRecord,
    participantId: number,
    currentlySettled: boolean
  ) => {
    const res = await apiFetch<SplitBillRecord>(`/api/v1/split-bills/${bill.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        participantId,
        settlementStatus: currentlySettled ? 'unpaid' : 'settled',
      }),
    });
    if (!res.success) {
      notify(res.message || 'Could not update settlement status.', 'error');
      return;
    }
    notify(currentlySettled ? 'Marked as unpaid.' : 'Marked as settled.', 'success');
    bumpDataVersion();
  };

  const deleteBill = async (bill: SplitBillRecord) => {
    const res = await apiFetch<null>(`/api/v1/split-bills/${bill.id}`, { method: 'DELETE' });
    if (!res.success) {
      notify(res.message || 'Could not delete split bill.', 'error');
      return;
    }
    notify('Split bill deleted.', 'success');
    bumpDataVersion();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <p className="text-[13px] text-on-surface-variant">
          Split shared expenses equally, by custom amounts, or by percentages.
        </p>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            add
          </span>
          Create Split Bill
        </button>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} height="h-24" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadBills} />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-sidebar text-on-sidebar border border-dtl-navy-hover rounded-2xl p-5">
              <p className="text-[12px] text-dtl-muted-nav">Total Unpaid Share</p>
              <p className="mt-2 text-[22px] font-bold tabular-nums">
                {formatMoney(summary.unpaidMinor, currency, { hidden: hideBalance })}
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] text-on-surface-variant">Total Bills</p>
              <p className="mt-2 text-[22px] font-bold text-on-surface tabular-nums">
                {summary.total}
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] text-on-surface-variant">Open</p>
              <p className="mt-2 text-[22px] font-bold text-warning tabular-nums">
                {summary.openBills}
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] text-on-surface-variant">Settled</p>
              <p className="mt-2 text-[22px] font-bold text-income tabular-nums">
                {summary.settledBills}
              </p>
            </div>
          </div>

          {bills.length === 0 ? (
            <EmptyState
              icon="group"
              title="No split bills yet"
              description="Split dinner, travel, or shared utility bills and mark each participant settled as they pay."
              actionLabel="Create Split Bill"
              onAction={openCreate}
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {bills.map((bill) => (
                <article
                  key={bill.id}
                  className="bg-surface border border-outline rounded-2xl p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[16px] font-semibold text-on-surface truncate">
                          {bill.title}
                        </h3>
                        <StatusBadge tone={bill.status === 'settled' ? 'income' : 'warning'}>
                          {bill.status === 'settled' ? 'Settled' : 'Open'}
                        </StatusBadge>
                      </div>
                      <p className="text-[12px] text-on-surface-variant mt-1">
                        {formatShortDate(bill.billDate)} | Paid by {bill.paidBy} |{' '}
                        {bill.splitMethod.replaceAll('_', ' ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[15px] font-bold text-on-surface tabular-nums">
                        {formatMoney(bill.totalAmountMinor, bill.currencyCode, { hidden: hideBalance })}
                      </span>
                      <button
                        type="button"
                        onClick={() => void deleteBill(bill)}
                        aria-label={`Delete ${bill.title}`}
                        className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-expense-bg hover:text-expense flex items-center justify-center text-on-surface-variant"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          delete
                        </span>
                      </button>
                    </div>
                  </div>

                  <ul className="divide-y divide-outline border-t border-outline">
                    {bill.participants.map((p) => {
                      const settled = p.settlementStatus === 'settled';
                      return (
                        <li
                          key={p.id}
                          className="py-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-[14px] font-medium text-on-surface truncate">
                              {p.participantName}
                            </p>
                            <p className="text-[12px] text-on-surface-variant tabular-nums">
                              Share:{' '}
                              {formatMoney(p.shareAmountMinor, bill.currencyCode, {
                                hidden: hideBalance,
                              })}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void toggleParticipantSettlement(bill, p.id, settled)}
                            className={`px-3 py-1.5 rounded-full text-[12px] font-semibold transition-colors ${
                              settled
                                ? 'bg-income-bg text-income hover:opacity-80'
                                : 'bg-surface-container-high text-on-surface hover:bg-primary hover:text-on-primary'
                            }`}
                          >
                            {settled ? 'Settled' : 'Unpaid'}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      <Modal
        open={modalOpen}
        title="Create Split Bill"
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-xl"
      >
        <form onSubmit={saveBill} className="space-y-4">
          {formError ? (
            <p className="text-[13px] text-expense bg-expense-bg border border-expense/30 rounded-lg px-3 py-2">
              {formError}
            </p>
          ) : null}
          <div>
            <label htmlFor="sb-title" className="block text-[12px] font-semibold text-on-surface mb-1">
              Bill Title
            </label>
            <input
              id="sb-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Dinner with team"
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="sb-total" className="block text-[12px] font-semibold text-on-surface mb-1">
                Total ({currency})
              </label>
              <FormattedNumberInput
                id="sb-total"
                padDecimals={2}
                maxDecimals={2}
                value={totalAmount}
                onValueChange={(canonical) => setTotalAmount(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                required
              />
            </div>
            <div>
              <label htmlFor="sb-paidby" className="block text-[12px] font-semibold text-on-surface mb-1">
                Paid By
              </label>
              <input
                id="sb-paidby"
                type="text"
                value={paidBy}
                onChange={(e) => setPaidBy(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                required
              />
            </div>
            <div>
              <label htmlFor="sb-date" className="block text-[12px] font-semibold text-on-surface mb-1">
                Bill Date
              </label>
              <input
                id="sb-date"
                type="date"
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                required
              />
            </div>
          </div>

          <div>
            <p className="text-[12px] font-semibold text-on-surface mb-2">Split Method</p>
            <div className="inline-flex p-1 rounded-full bg-surface-container-high border border-outline">
              {(['equal', 'custom', 'percentage'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethod(m)}
                  className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold capitalize transition-colors ${
                    method === m
                      ? 'bg-secondary text-on-secondary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[12px] font-semibold text-on-surface">
                Participants ({rows.length})
              </p>
              <button
                type="button"
                onClick={addParticipant}
                className="text-[12px] font-semibold text-on-surface-variant hover:text-on-surface inline-flex items-center gap-1"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  person_add
                </span>
                Add Person
              </button>
            </div>
            {rows.map((row, idx) => (
              <div key={row.key} className="flex items-center gap-2">
                <input
                  type="text"
                  value={row.name}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((r) => (r.key === row.key ? { ...r, name: e.target.value } : r))
                    )
                  }
                  placeholder={`Participant ${idx + 1}`}
                  aria-label={`Participant ${idx + 1} name`}
                  className="flex-1 px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
                  required
                />
                {method !== 'equal' ? (
                  <FormattedNumberInput
                    padDecimals={method === 'percentage' ? 0 : 2}
                    maxDecimals={2}
                    value={row.value}
                    onValueChange={(canonical) =>
                      setRows((prev) =>
                        prev.map((r) => (r.key === row.key ? { ...r, value: canonical } : r))
                      )
                    }
                    placeholder={method === 'percentage' ? '%' : currency}
                    ariaLabel={`Participant ${idx + 1} share`}
                    className="w-28 px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface text-right tabular-nums"
                    required
                  />
                ) : (
                  <span className="w-28 text-right text-[12px] font-semibold text-on-surface-variant tabular-nums">
                    {formatMoney(previewShares[idx]?.shareMinor ?? 0, currency)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => removeParticipant(row.key)}
                  disabled={rows.length <= 2}
                  aria-label={`Remove participant ${idx + 1}`}
                  className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-expense-bg hover:text-expense flex items-center justify-center text-on-surface-variant disabled:opacity-40"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    remove
                  </span>
                </button>
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-surface-container border border-outline p-3 space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
              Calculated Split Preview
            </p>
            <div className="flex flex-wrap gap-3">
              {previewShares.map((s, idx) => (
                <span key={idx} className="text-[12px] text-on-surface tabular-nums">
                  <strong>{s.name}:</strong> {formatMoney(s.shareMinor, currency)}
                </span>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
            >
              {saving ? 'Saving...' : 'Create Split Bill'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
