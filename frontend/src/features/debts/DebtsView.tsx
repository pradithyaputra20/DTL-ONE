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
import type { DebtRecord, WalletRecord } from '@/types/finance';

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

export function DebtsView() {
  const {
    hideBalance,
    user,
    dataVersion,
    bumpDataVersion,
    refreshShell,
    notify,
  } = useAppContext();
  const currency = user.defaultCurrency || 'IDR';
  const todayIso = useMemo(() => getTodayIso(), []);

  const [tab, setTab] = useState<'debt' | 'receivable'>('debt');
  const [debts, setDebts] = useState<DebtRecord[]>([]);
  const [wallets, setWallets] = useState<WalletRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DebtRecord | null>(null);
  const [dKind, setDKind] = useState<'debt' | 'receivable'>('debt');
  const [dName, setDName] = useState('');
  const [dPrincipal, setDPrincipal] = useState('');
  const [dInterest, setDInterest] = useState('0');
  const [dStart, setDStart] = useState(todayIso);
  const [dDue, setDDue] = useState('');
  const [dNotes, setDNotes] = useState('');
  const [dSaving, setDSaving] = useState(false);
  const [dError, setDError] = useState<string | null>(null);

  const [payDebt, setPayDebt] = useState<DebtRecord | null>(null);
  const [pAmount, setPAmount] = useState('');
  const [pWalletId, setPWalletId] = useState('');
  const [pDate, setPDate] = useState(todayIso);
  const [pNotes, setPNotes] = useState('');
  const [pSaving, setPSaving] = useState(false);
  const [pError, setPError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [dRes, wRes] = await Promise.all([
      apiFetch<DebtRecord[] | { debts: DebtRecord[] }>('/api/v1/debts'),
      apiFetch<WalletRecord[] | { wallets: WalletRecord[] }>('/api/v1/wallets'),
    ]);
    if (!dRes.success) {
      setError(dRes.message || 'Failed to load debts and receivables');
      setLoading(false);
      return;
    }
    setDebts(extractList<DebtRecord>(dRes.data, 'debts'));
    const wList = wRes.success ? extractList<WalletRecord>(wRes.data, 'wallets') : [];
    setWallets(wList);
    if (wList.length > 0 && !pWalletId) {
      setPWalletId(String(wList[0].id));
    }
    setLoading(false);
  }, [pWalletId]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const filtered = useMemo(
    () => debts.filter((d) => d.recordKind === tab),
    [debts, tab]
  );

  const summary = useMemo(() => {
    const outstanding = filtered.reduce((sum, d) => sum + d.outstandingAmountMinor, 0);
    const principal = filtered.reduce((sum, d) => sum + d.principalAmountMinor, 0);
    const active = filtered.filter((d) => d.status !== 'settled').length;
    const overdue = filtered.filter(
      (d) =>
        d.status === 'overdue' ||
        (d.status !== 'settled' && d.dueDate !== null && d.dueDate.slice(0, 10) < todayIso)
    ).length;
    return { outstanding, principal, active, overdue };
  }, [filtered, todayIso]);

  const openCreate = () => {
    setEditing(null);
    setDKind(tab);
    setDName('');
    setDPrincipal('');
    setDInterest('0');
    setDStart(todayIso);
    setDDue('');
    setDNotes('');
    setDError(null);
    setModalOpen(true);
  };

  const openEdit = (item: DebtRecord) => {
    setEditing(item);
    setDKind(item.recordKind);
    setDName(item.counterpartyName);
    setDPrincipal(String(item.principalAmountMinor / 100));
    setDInterest(String(item.interestRate));
    setDStart(item.startDate.slice(0, 10));
    setDDue(item.dueDate ? item.dueDate.slice(0, 10) : '');
    setDNotes(item.notes ?? '');
    setDError(null);
    setModalOpen(true);
  };

  const saveDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    const principalNum = Number(dPrincipal.replaceAll(',', '').trim());
    if (!dName.trim()) {
      setDError('Counterparty name is required.');
      return;
    }
    if (!Number.isFinite(principalNum) || principalNum <= 0) {
      setDError('Principal amount must be positive.');
      return;
    }
    setDSaving(true);
    setDError(null);
    const payload = {
      recordKind: dKind,
      counterpartyName: dName.trim(),
      principalAmountMinor: Math.round(principalNum * 100),
      interestRate: Number(dInterest) || 0,
      startDate: dStart,
      dueDate: dDue || null,
      notes: dNotes.trim() || null,
    };
    const res = editing
      ? await apiFetch<DebtRecord>(`/api/v1/debts/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
      : await apiFetch<DebtRecord>('/api/v1/debts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
    setDSaving(false);
    if (!res.success) {
      setDError(res.message || 'Could not save record.');
      return;
    }
    setModalOpen(false);
    notify(editing ? 'Record updated.' : 'Record added.', 'success');
    bumpDataVersion();
  };

  const deleteDebt = async (item: DebtRecord) => {
    const res = await apiFetch<null>(`/api/v1/debts/${item.id}`, { method: 'DELETE' });
    if (!res.success) {
      notify(res.message || 'Failed to delete record.', 'error');
      return;
    }
    notify('Record deleted.', 'success');
    bumpDataVersion();
  };

  const openPayment = (item: DebtRecord) => {
    setPayDebt(item);
    setPAmount(String(item.outstandingAmountMinor / 100));
    setPWalletId(wallets[0] ? String(wallets[0].id) : '');
    setPDate(todayIso);
    setPNotes('');
    setPError(null);
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payDebt) return;
    const amtNum = Number(pAmount.replaceAll(',', '').trim());
    if (!pWalletId) {
      setPError('Select a linked wallet.');
      return;
    }
    if (!Number.isFinite(amtNum) || amtNum <= 0) {
      setPError('Enter a valid positive amount.');
      return;
    }
    if (Math.round(amtNum * 100) > payDebt.outstandingAmountMinor) {
      setPError('Amount exceeds remaining outstanding balance.');
      return;
    }
    setPSaving(true);
    setPError(null);
    const res = await apiFetch<DebtRecord>(`/api/v1/debts/${payDebt.id}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        walletId: Number(pWalletId),
        amountMinor: Math.round(amtNum * 100),
        paymentDate: pDate,
        notes: pNotes.trim() || null,
      }),
    });
    setPSaving(false);
    if (!res.success) {
      setPError(res.message || 'Failed to record payment.');
      return;
    }
    setPayDebt(null);
    notify(
      payDebt.recordKind === 'debt' ? 'Debt payment recorded.' : 'Receipt recorded.',
      'success'
    );
    bumpDataVersion();
    void refreshShell();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div
          className="inline-flex p-1 rounded-full bg-surface-container-high border border-outline w-fit"
          role="tablist"
          aria-label="Debt and Receivable tabs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'debt'}
            onClick={() => setTab('debt')}
            className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${
              tab === 'debt'
                ? 'bg-secondary text-on-secondary'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Debts
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'receivable'}
            onClick={() => setTab('receivable')}
            className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${
              tab === 'receivable'
                ? 'bg-secondary text-on-secondary'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Receivables
          </button>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            add
          </span>
          {tab === 'debt' ? 'Add Debt' : 'Add Receivable'}
        </button>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} height="h-24" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-sidebar text-on-sidebar border border-dtl-navy-hover rounded-2xl p-5">
              <p className="text-[12px] text-dtl-muted-nav">Outstanding</p>
              <p className="mt-2 text-[22px] font-bold tabular-nums">
                {formatMoney(summary.outstanding, currency, { hidden: hideBalance })}
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] text-on-surface-variant">Total Principal</p>
              <p className="mt-2 text-[22px] font-bold text-on-surface tabular-nums">
                {formatMoney(summary.principal, currency, { hidden: hideBalance })}
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] text-on-surface-variant">Active Records</p>
              <p className="mt-2 text-[22px] font-bold text-on-surface tabular-nums">
                {summary.active}
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] text-on-surface-variant">Overdue</p>
              <p
                className={`mt-2 text-[22px] font-bold tabular-nums ${
                  summary.overdue > 0 ? 'text-expense' : 'text-income'
                }`}
              >
                {summary.overdue}
              </p>
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon="receipt_long"
              title={`No ${tab === 'debt' ? 'debts' : 'receivables'} recorded`}
              description={
                tab === 'debt'
                  ? 'Track money you owe and link repayments directly to your wallets.'
                  : 'Track money owed to you and log incoming receipts cleanly.'
              }
              actionLabel={tab === 'debt' ? 'Add Debt' : 'Add Receivable'}
              onAction={openCreate}
            />
          ) : (
            <div className="space-y-4">
              {filtered.map((item) => {
                const isOverdue =
                  item.status === 'overdue' ||
                  (item.status !== 'settled' &&
                    item.dueDate !== null &&
                    item.dueDate.slice(0, 10) < todayIso);
                const paidMinor = Math.max(0, item.principalAmountMinor - item.outstandingAmountMinor);
                const pct =
                  item.principalAmountMinor > 0
                    ? Math.min(100, Math.round((paidMinor / item.principalAmountMinor) * 100))
                    : 0;
                const expanded = Boolean(expandedIds[item.id]);

                return (
                  <article
                    key={item.id}
                    className={`bg-surface border rounded-2xl p-5 space-y-4 ${
                      isOverdue ? 'border-expense/50' : 'border-outline'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[16px] font-semibold text-on-surface">
                            {item.counterpartyName}
                          </h3>
                          {item.status === 'settled' ? (
                            <StatusBadge tone="income">Settled</StatusBadge>
                          ) : isOverdue ? (
                            <StatusBadge tone="expense">Overdue</StatusBadge>
                          ) : (
                            <StatusBadge tone="warning">Active</StatusBadge>
                          )}
                        </div>
                        <p className="text-[12px] text-on-surface-variant mt-1">
                          Started {formatShortDate(item.startDate)}
                          {item.dueDate ? ` | Due ${formatShortDate(item.dueDate)}` : ''}
                          {item.interestRate > 0 ? ` | ${item.interestRate}% APR` : ''}
                        </p>
                        {item.notes ? (
                          <p className="text-[12px] text-on-surface-variant mt-1">{item.notes}</p>
                        ) : null}
                      </div>
                      <div className="text-left sm:text-right shrink-0">
                        <p className="text-[11px] text-on-surface-variant">Outstanding</p>
                        <p
                          className={`text-[20px] font-bold tabular-nums ${
                            item.status === 'settled'
                              ? 'text-income'
                              : item.recordKind === 'debt'
                                ? 'text-expense'
                                : 'text-income'
                          }`}
                        >
                          {formatMoney(item.outstandingAmountMinor, currency, { hidden: hideBalance })}
                        </p>
                        <p className="text-[11px] text-on-surface-variant tabular-nums">
                          of {formatMoney(item.principalAmountMinor, currency, { hidden: hideBalance })}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="h-2 w-full rounded-full bg-surface-container-high overflow-hidden">
                        <div
                          className="h-full rounded-full bg-income transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <p className="text-[12px] text-on-surface-variant tabular-nums">
                        {pct}% repaid ({formatMoney(paidMinor, currency, { hidden: hideBalance })})
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-outline">
                      <div className="flex flex-wrap items-center gap-2">
                        {item.status !== 'settled' ? (
                          <button
                            type="button"
                            onClick={() => openPayment(item)}
                            className="px-3.5 py-1.5 rounded-[10px] bg-primary text-on-primary text-[12px] font-semibold hover:brightness-95"
                          >
                            {item.recordKind === 'debt' ? 'Record Payment' : 'Record Receipt'}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[10px] border border-outline bg-surface-container text-[12px] font-medium text-on-surface hover:bg-surface-container-high"
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            {expanded ? 'expand_less' : 'expand_more'}
                          </span>
                          History ({item.payments.length})
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          aria-label={`Edit ${item.counterpartyName}`}
                          className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-surface-container-high flex items-center justify-center text-on-surface"
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            edit
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteDebt(item)}
                          aria-label={`Delete ${item.counterpartyName}`}
                          className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-expense-bg hover:text-expense flex items-center justify-center text-on-surface-variant"
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            delete
                          </span>
                        </button>
                      </div>
                    </div>

                    {expanded ? (
                      <div className="rounded-xl bg-surface-container border border-outline p-3">
                        {item.payments.length === 0 ? (
                          <p className="text-[12px] text-on-surface-variant">
                            No payments recorded yet.
                          </p>
                        ) : (
                          <ul className="divide-y divide-outline">
                            {item.payments.map((p) => (
                              <li
                                key={p.id}
                                className="py-2 flex items-center justify-between gap-2 text-[12px]"
                              >
                                <div>
                                  <p className="font-medium text-on-surface">
                                    {formatShortDate(p.paymentDate)} | {p.walletName}
                                  </p>
                                  {p.notes ? (
                                    <p className="text-on-surface-variant">{p.notes}</p>
                                  ) : null}
                                </div>
                                <span className="font-semibold text-income tabular-nums">
                                  {formatMoney(p.amountMinor, currency, { hidden: hideBalance })}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      <Modal
        open={modalOpen}
        title={
          editing
            ? `Edit ${dKind === 'debt' ? 'Debt' : 'Receivable'}`
            : `Add ${dKind === 'debt' ? 'Debt' : 'Receivable'}`
        }
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={saveDebt} className="space-y-4">
          {dError ? (
            <p className="text-[13px] text-expense bg-expense-bg border border-expense/30 rounded-lg px-3 py-2">
              {dError}
            </p>
          ) : null}
          <div>
            <label htmlFor="debt-kind" className="block text-[12px] font-semibold text-on-surface mb-1">
              Record Kind
            </label>
            <select
              id="debt-kind"
              value={dKind}
              onChange={(e) => setDKind(e.target.value as 'debt' | 'receivable')}
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
            >
              <option value="debt">Debt (I owe)</option>
              <option value="receivable">Receivable (Owed to me)</option>
            </select>
          </div>
          <div>
            <label htmlFor="debt-name" className="block text-[12px] font-semibold text-on-surface mb-1">
              Counterparty Name
            </label>
            <input
              id="debt-name"
              type="text"
              value={dName}
              onChange={(e) => setDName(e.target.value)}
              placeholder="Name or institution"
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="debt-principal" className="block text-[12px] font-semibold text-on-surface mb-1">
                Principal ({currency})
              </label>
              <FormattedNumberInput
                id="debt-principal"
                padDecimals={2}
                maxDecimals={2}
                value={dPrincipal}
                onValueChange={(canonical) => setDPrincipal(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                required
              />
            </div>
            <div>
              <label htmlFor="debt-interest" className="block text-[12px] font-semibold text-on-surface mb-1">
                Interest Rate (% APR)
              </label>
              <FormattedNumberInput
                id="debt-interest"
                value={dInterest}
                onValueChange={(canonical) => setDInterest(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="debt-start" className="block text-[12px] font-semibold text-on-surface mb-1">
                Start Date
              </label>
              <input
                id="debt-start"
                type="date"
                value={dStart}
                onChange={(e) => setDStart(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                required
              />
            </div>
            <div>
              <label htmlFor="debt-due" className="block text-[12px] font-semibold text-on-surface mb-1">
                Due Date (optional)
              </label>
              <input
                id="debt-due"
                type="date"
                value={dDue}
                onChange={(e) => setDDue(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              />
            </div>
          </div>
          <div>
            <label htmlFor="debt-notes" className="block text-[12px] font-semibold text-on-surface mb-1">
              Notes (optional)
            </label>
            <input
              id="debt-notes"
              type="text"
              value={dNotes}
              onChange={(e) => setDNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
            />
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
              disabled={dSaving}
              className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
            >
              {dSaving ? 'Saving...' : editing ? 'Save Changes' : 'Create Record'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(payDebt)}
        title={
          payDebt
            ? payDebt.recordKind === 'debt'
              ? `Record Payment: ${payDebt.counterpartyName}`
              : `Record Receipt: ${payDebt.counterpartyName}`
            : 'Record Payment'
        }
        onClose={() => setPayDebt(null)}
      >
        <form onSubmit={submitPayment} className="space-y-4">
          {pError ? (
            <p className="text-[13px] text-expense bg-expense-bg border border-expense/30 rounded-lg px-3 py-2">
              {pError}
            </p>
          ) : null}
          <div>
            <label htmlFor="pay-wallet" className="block text-[12px] font-semibold text-on-surface mb-1">
              Linked Wallet
            </label>
            <select
              id="pay-wallet"
              value={pWalletId}
              onChange={(e) => setPWalletId(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              required
            >
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({formatMoney(w.currentBalanceMinor, w.currencyCode)})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="pay-amount" className="block text-[12px] font-semibold text-on-surface mb-1">
                Amount ({currency})
              </label>
              <FormattedNumberInput
                id="pay-amount"
                padDecimals={2}
                maxDecimals={2}
                value={pAmount}
                onValueChange={(canonical) => setPAmount(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                required
              />
            </div>
            <div>
              <label htmlFor="pay-date" className="block text-[12px] font-semibold text-on-surface mb-1">
                Date
              </label>
              <input
                id="pay-date"
                type="date"
                value={pDate}
                onChange={(e) => setPDate(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                required
              />
            </div>
          </div>
          <div>
            <label htmlFor="pay-notes" className="block text-[12px] font-semibold text-on-surface mb-1">
              Notes (optional)
            </label>
            <input
              id="pay-notes"
              type="text"
              value={pNotes}
              onChange={(e) => setPNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPayDebt(null)}
              className="px-4 py-2 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={pSaving}
              className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
            >
              {pSaving ? 'Saving...' : 'Confirm'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
