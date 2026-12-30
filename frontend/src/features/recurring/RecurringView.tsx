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
import type {
  CategoryRecord,
  InstallmentRecord,
  RecurringRecord,
  WalletRecord,
} from '@/types/finance';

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

export function RecurringView() {
  const {
    hideBalance,
    user,
    dataVersion,
    bumpDataVersion,
    refreshShell,
    notify,
  } = useAppContext();
  const currency = user.defaultCurrency || 'IDR';

  const [tab, setTab] = useState<'recurring' | 'installments'>('recurring');
  const [recurring, setRecurring] = useState<RecurringRecord[]>([]);
  const [installments, setInstallments] = useState<InstallmentRecord[]>([]);
  const [wallets, setWallets] = useState<WalletRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [recModalOpen, setRecModalOpen] = useState(false);
  const [rTitle, setRTitle] = useState('');
  const [rType, setRType] = useState<'income' | 'expense'>('expense');
  const [rWalletId, setRWalletId] = useState('');
  const [rCategoryId, setRCategoryId] = useState('');
  const [rAmount, setRAmount] = useState('');
  const [rFreq, setRFreq] = useState<RecurringRecord['frequency']>('monthly');
  const [rInterval, setRInterval] = useState('1');
  const [rStart, setRStart] = useState(getTodayIso());
  const [rConfirm, setRConfirm] = useState(true);
  const [rSaving, setRSaving] = useState(false);
  const [rError, setRError] = useState<string | null>(null);

  const [instModalOpen, setInstModalOpen] = useState(false);
  const [iName, setIName] = useState('');
  const [iWalletId, setIWalletId] = useState('');
  const [iPrincipal, setIPrincipal] = useState('');
  const [iInterest, setIInterest] = useState('0');
  const [iTotalCount, setITotalCount] = useState('12');
  const [iMonthly, setIMonthly] = useState('');
  const [iStart, setIStart] = useState(getTodayIso());
  const [iDueDay, setIDueDay] = useState('5');
  const [iSaving, setISaving] = useState(false);
  const [iError, setIError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [rRes, iRes, wRes, cRes] = await Promise.all([
      apiFetch<RecurringRecord[] | { recurring: RecurringRecord[] }>('/api/v1/recurring'),
      apiFetch<InstallmentRecord[] | { installments: InstallmentRecord[] }>('/api/v1/installments'),
      apiFetch<WalletRecord[] | { wallets: WalletRecord[] }>('/api/v1/wallets'),
      apiFetch<CategoryRecord[] | { categories: CategoryRecord[] }>('/api/v1/categories'),
    ]);
    if (!rRes.success) {
      setError(rRes.message || 'Failed to load recurring transactions');
      setLoading(false);
      return;
    }
    setRecurring(extractList<RecurringRecord>(rRes.data, 'recurring'));
    setInstallments(
      iRes.success ? extractList<InstallmentRecord>(iRes.data, 'installments') : []
    );
    const wList = wRes.success ? extractList<WalletRecord>(wRes.data, 'wallets') : [];
    setWallets(wList);
    setCategories(cRes.success ? extractList<CategoryRecord>(cRes.data, 'categories') : []);
    if (wList.length > 0) {
      setRWalletId((prev) => prev || String(wList[0].id));
      setIWalletId((prev) => prev || String(wList[0].id));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const summary = useMemo(() => {
    const activeBills = recurring.filter((r) => r.status === 'active');
    const monthlyCommitment = activeBills
      .filter((r) => r.transactionType === 'expense')
      .reduce((sum, r) => sum + r.amountMinor, 0);
    const remainingInstallmentMinor = installments
      .filter((i) => i.status === 'active')
      .reduce((sum, i) => sum + i.installmentAmountMinor * i.remainingInstallments, 0);
    return {
      activeCount: activeBills.length,
      pausedCount: recurring.length - activeBills.length,
      monthlyCommitment,
      remainingInstallmentMinor,
    };
  }, [recurring, installments]);

  const filteredCategories = useMemo(
    () => categories.filter((c) => c.type === rType),
    [categories, rType]
  );

  const openCreateRecurring = () => {
    setRTitle('');
    setRType('expense');
    setRWalletId(wallets[0] ? String(wallets[0].id) : '');
    setRCategoryId('');
    setRAmount('');
    setRFreq('monthly');
    setRInterval('1');
    setRStart(getTodayIso());
    setRConfirm(true);
    setRError(null);
    setRecModalOpen(true);
  };

  const saveRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    const amtNum = Number(rAmount.replaceAll(',', '').trim());
    if (!rTitle.trim() || !rWalletId || !Number.isFinite(amtNum) || amtNum <= 0) {
      setRError('Fill in title, wallet, and a positive amount.');
      return;
    }
    setRSaving(true);
    setRError(null);
    const res = await apiFetch<RecurringRecord>('/api/v1/recurring', {
      method: 'POST',
      body: JSON.stringify({
        title: rTitle.trim(),
        transactionType: rType,
        walletId: Number(rWalletId),
        categoryId: rCategoryId ? Number(rCategoryId) : null,
        amountMinor: Math.round(amtNum * 100),
        currencyCode: currency,
        frequency: rFreq,
        intervalValue: Math.max(1, Number(rInterval) || 1),
        startDate: rStart,
        nextExecutionDate: rStart,
        confirmationRequired: rConfirm,
      }),
    });
    setRSaving(false);
    if (!res.success) {
      setRError(res.message || 'Could not create recurring schedule.');
      return;
    }
    setRecModalOpen(false);
    notify('Recurring bill created.', 'success');
    bumpDataVersion();
  };

  const executeRecurring = async (rec: RecurringRecord) => {
    setBusyId(`rec-exec-${rec.id}`);
    const res = await apiFetch<RecurringRecord>(`/api/v1/recurring/${rec.id}`, {
      method: 'POST',
      body: JSON.stringify({ action: 'execute' }),
    });
    setBusyId(null);
    if (!res.success) {
      notify(res.message || 'Could not post recurring transaction.', 'error');
      return;
    }
    notify(`Posted "${rec.title}" and updated wallet balance.`, 'success');
    bumpDataVersion();
    void refreshShell();
  };

  const toggleRecurringStatus = async (rec: RecurringRecord) => {
    const nextStatus = rec.status === 'active' ? 'paused' : 'active';
    const res = await apiFetch<RecurringRecord>(`/api/v1/recurring/${rec.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    if (!res.success) {
      notify(res.message || 'Could not update recurring status.', 'error');
      return;
    }
    notify(nextStatus === 'paused' ? 'Recurring bill paused.' : 'Recurring bill resumed.', 'success');
    bumpDataVersion();
  };

  const deleteRecurring = async (rec: RecurringRecord) => {
    const res = await apiFetch<null>(`/api/v1/recurring/${rec.id}`, { method: 'DELETE' });
    if (!res.success) {
      notify(res.message || 'Could not delete recurring bill.', 'error');
      return;
    }
    notify('Recurring bill deleted.', 'success');
    bumpDataVersion();
  };

  const openCreateInstallment = () => {
    setIName('');
    setIWalletId(wallets[0] ? String(wallets[0].id) : '');
    setIPrincipal('');
    setIInterest('0');
    setITotalCount('12');
    setIMonthly('');
    setIStart(getTodayIso());
    setIDueDay('5');
    setIError(null);
    setInstModalOpen(true);
  };

  const saveInstallment = async (e: React.FormEvent) => {
    e.preventDefault();
    const principalNum = Number(iPrincipal.replaceAll(',', '').trim());
    const countNum = Math.max(1, Math.floor(Number(iTotalCount) || 1));
    const monthlyNum =
      Number(iMonthly.replaceAll(',', '').trim()) || principalNum / countNum;

    if (!iName.trim() || !iWalletId || !Number.isFinite(principalNum) || principalNum <= 0) {
      setIError('Fill in name, wallet, and positive principal amount.');
      return;
    }
    setISaving(true);
    setIError(null);
    const res = await apiFetch<InstallmentRecord>('/api/v1/installments', {
      method: 'POST',
      body: JSON.stringify({
        name: iName.trim(),
        walletId: Number(iWalletId),
        principalAmountMinor: Math.round(principalNum * 100),
        interestRate: Number(iInterest) || 0,
        totalInstallments: countNum,
        installmentAmountMinor: Math.round(monthlyNum * 100),
        remainingInstallments: countNum,
        startDate: iStart,
        dueDay: Math.min(28, Math.max(1, Number(iDueDay) || 5)),
      }),
    });
    setISaving(false);
    if (!res.success) {
      setIError(res.message || 'Could not create installment plan.');
      return;
    }
    setInstModalOpen(false);
    notify('Installment plan created.', 'success');
    bumpDataVersion();
  };

  const payInstallment = async (inst: InstallmentRecord) => {
    setBusyId(`inst-pay-${inst.id}`);
    const res = await apiFetch<InstallmentRecord>(`/api/v1/installments/${inst.id}`, {
      method: 'POST',
      body: JSON.stringify({ action: 'pay' }),
    });
    setBusyId(null);
    if (!res.success) {
      notify(res.message || 'Could not pay installment.', 'error');
      return;
    }
    notify(`Installment paid for "${inst.name}".`, 'success');
    bumpDataVersion();
    void refreshShell();
  };

  const deleteInstallment = async (inst: InstallmentRecord) => {
    const res = await apiFetch<null>(`/api/v1/installments/${inst.id}`, { method: 'DELETE' });
    if (!res.success) {
      notify(res.message || 'Could not delete installment.', 'error');
      return;
    }
    notify('Installment deleted.', 'success');
    bumpDataVersion();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div
          className="inline-flex p-1 rounded-full bg-surface-container-high border border-outline w-fit"
          role="tablist"
          aria-label="Recurring and Installments tabs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'recurring'}
            onClick={() => setTab('recurring')}
            className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${
              tab === 'recurring'
                ? 'bg-secondary text-on-secondary'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Recurring Bills ({recurring.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'installments'}
            onClick={() => setTab('installments')}
            className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${
              tab === 'installments'
                ? 'bg-secondary text-on-secondary'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Installments ({installments.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() =>
            tab === 'recurring' ? openCreateRecurring() : openCreateInstallment()
          }
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            add
          </span>
          {tab === 'recurring' ? 'New Recurring Bill' : 'New Installment'}
        </button>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} height="h-20" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-sidebar text-on-sidebar border border-dtl-navy-hover rounded-2xl p-5">
              <p className="text-[12px] text-dtl-muted-nav">Active Recurring Outflow</p>
              <p className="mt-2 text-[22px] font-bold tabular-nums">
                {formatMoney(summary.monthlyCommitment, currency, { hidden: hideBalance })}
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] text-on-surface-variant">Active Bills</p>
              <p className="mt-2 text-[22px] font-bold text-on-surface tabular-nums">
                {summary.activeCount}
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] text-on-surface-variant">Paused Bills</p>
              <p className="mt-2 text-[22px] font-bold text-on-surface-variant tabular-nums">
                {summary.pausedCount}
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-5">
              <p className="text-[12px] text-on-surface-variant">Remaining Installments</p>
              <p className="mt-2 text-[22px] font-bold text-warning tabular-nums">
                {formatMoney(summary.remainingInstallmentMinor, currency, { hidden: hideBalance })}
              </p>
            </div>
          </div>

          {tab === 'recurring' ? (
            recurring.length === 0 ? (
              <EmptyState
                icon="event_repeat"
                title="No recurring bills scheduled"
                description="Add rent, subscriptions, internet bills, or recurring income so you can confirm and post them with one click."
                actionLabel="New Recurring Bill"
                onAction={openCreateRecurring}
              />
            ) : (
              <div className="bg-surface border border-outline rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[680px]">
                    <thead>
                      <tr className="bg-surface-container-high border-b border-outline text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant">
                        <th className="py-3 px-4">Title</th>
                        <th className="py-3 px-4">Wallet / Category</th>
                        <th className="py-3 px-4">Cadence</th>
                        <th className="py-3 px-4">Next Due</th>
                        <th className="py-3 px-4 text-right">Amount</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline">
                      {recurring.map((rec) => (
                        <tr key={rec.id} className="hover:bg-surface-container/60">
                          <td className="py-3 px-4 text-[14px] font-medium text-on-surface">
                            {rec.title}
                          </td>
                          <td className="py-3 px-4 text-[12px] text-on-surface-variant">
                            {rec.walletName} | {rec.categoryName || rec.transactionType}
                          </td>
                          <td className="py-3 px-4 text-[12px] text-on-surface capitalize">
                            Every {rec.intervalValue > 1 ? `${rec.intervalValue} ` : ''}
                            {rec.frequency}
                          </td>
                          <td className="py-3 px-4 text-[12px] text-on-surface tabular-nums">
                            {formatShortDate(rec.nextExecutionDate)}
                          </td>
                          <td
                            className={`py-3 px-4 text-[13px] font-semibold text-right tabular-nums ${
                              rec.transactionType === 'income' ? 'text-income' : 'text-expense'
                            }`}
                          >
                            {rec.transactionType === 'income' ? '+' : '-'}
                            {formatMoney(rec.amountMinor, rec.currencyCode, { hidden: hideBalance })}
                          </td>
                          <td className="py-3 px-4">
                            <StatusBadge tone={rec.status === 'active' ? 'income' : 'neutral'}>
                              {rec.status === 'active' ? 'Active' : 'Paused'}
                            </StatusBadge>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-end gap-1.5">
                              {rec.status === 'active' ? (
                                <button
                                  type="button"
                                  disabled={busyId === `rec-exec-${rec.id}`}
                                  onClick={() => void executeRecurring(rec)}
                                  className="px-3 py-1.5 rounded-[8px] bg-primary text-on-primary text-[12px] font-semibold hover:brightness-95 whitespace-nowrap"
                                >
                                  {busyId === `rec-exec-${rec.id}` ? 'Posting...' : 'Confirm & Post'}
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => void toggleRecurringStatus(rec)}
                                aria-label={rec.status === 'active' ? `Pause ${rec.title}` : `Resume ${rec.title}`}
                                className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-surface-container-high flex items-center justify-center text-on-surface"
                              >
                                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                                  {rec.status === 'active' ? 'pause' : 'play_arrow'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void deleteRecurring(rec)}
                                aria-label={`Delete ${rec.title}`}
                                className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-expense-bg hover:text-expense flex items-center justify-center text-on-surface-variant"
                              >
                                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                                  delete
                                </span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          ) : installments.length === 0 ? (
            <EmptyState
              icon="credit_card"
              title="No installment plans"
              description="Track multi-month purchases or loans and pay off the next installment directly from a linked wallet."
              actionLabel="New Installment"
              onAction={openCreateInstallment}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {installments.map((inst) => {
                const paidCount = Math.max(0, inst.totalInstallments - inst.remainingInstallments);
                const pct =
                  inst.totalInstallments > 0
                    ? Math.round((paidCount / inst.totalInstallments) * 100)
                    : 0;
                return (
                  <article
                    key={inst.id}
                    className="bg-surface border border-outline rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[16px] font-semibold text-on-surface truncate">
                            {inst.name}
                          </h3>
                          <StatusBadge tone={inst.status === 'completed' ? 'income' : 'warning'}>
                            {inst.status === 'completed' ? 'Completed' : 'Active'}
                          </StatusBadge>
                        </div>
                        <p className="text-[12px] text-on-surface-variant mt-1">
                          {inst.walletName} | Due day {inst.dueDay}
                          {inst.interestRate > 0 ? ` | ${inst.interestRate}% APR` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void deleteInstallment(inst)}
                        aria-label={`Delete ${inst.name}`}
                        className="w-8 h-8 rounded-full border border-outline bg-surface-container hover:bg-expense-bg hover:text-expense flex items-center justify-center text-on-surface-variant shrink-0"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          delete
                        </span>
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-[12px]">
                      <div className="p-2.5 rounded-xl bg-surface-container border border-outline">
                        <p className="text-on-surface-variant">Principal</p>
                        <p className="font-semibold text-on-surface tabular-nums mt-0.5">
                          {formatMoney(inst.principalAmountMinor, currency, { hidden: hideBalance, compact: true })}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xl bg-surface-container border border-outline">
                        <p className="text-on-surface-variant">Monthly</p>
                        <p className="font-semibold text-on-surface tabular-nums mt-0.5">
                          {formatMoney(inst.installmentAmountMinor, currency, { hidden: hideBalance, compact: true })}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-xl bg-surface-container border border-outline">
                        <p className="text-on-surface-variant">Remaining</p>
                        <p className="font-semibold text-warning tabular-nums mt-0.5">
                          {inst.remainingInstallments} / {inst.totalInstallments}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="h-2 w-full rounded-full bg-surface-container-high overflow-hidden">
                        <div className="h-full rounded-full bg-income transition-all" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="text-[11px] text-on-surface-variant tabular-nums">
                        {paidCount} paid ({pct}%)
                      </p>
                    </div>

                    {inst.status === 'active' && inst.remainingInstallments > 0 ? (
                      <button
                        type="button"
                        disabled={busyId === `inst-pay-${inst.id}`}
                        onClick={() => void payInstallment(inst)}
                        className="w-full py-2.5 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
                      >
                        {busyId === `inst-pay-${inst.id}`
                          ? 'Processing...'
                          : `Pay Next Installment (${formatMoney(inst.installmentAmountMinor, currency)})`}
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      <Modal
        open={recModalOpen}
        title="New Recurring Bill"
        onClose={() => setRecModalOpen(false)}
      >
        <form onSubmit={saveRecurring} className="space-y-4">
          {rError ? (
            <p className="text-[13px] text-expense bg-expense-bg border border-expense/30 rounded-lg px-3 py-2">
              {rError}
            </p>
          ) : null}
          <div>
            <label htmlFor="rec-title" className="block text-[12px] font-semibold text-on-surface mb-1">
              Title
            </label>
            <input
              id="rec-title"
              type="text"
              value={rTitle}
              onChange={(e) => setRTitle(e.target.value)}
              placeholder="Fiber Internet"
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="rec-type" className="block text-[12px] font-semibold text-on-surface mb-1">
                Type
              </label>
              <select
                id="rec-type"
                value={rType}
                onChange={(e) => setRType(e.target.value as 'income' | 'expense')}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
            </div>
            <div>
              <label htmlFor="rec-amount" className="block text-[12px] font-semibold text-on-surface mb-1">
                Amount ({currency})
              </label>
              <FormattedNumberInput
                id="rec-amount"
                padDecimals={2}
                maxDecimals={2}
                value={rAmount}
                onValueChange={(canonical) => setRAmount(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="rec-wallet" className="block text-[12px] font-semibold text-on-surface mb-1">
                Wallet
              </label>
              <select
                id="rec-wallet"
                value={rWalletId}
                onChange={(e) => setRWalletId(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                required
              >
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rec-cat" className="block text-[12px] font-semibold text-on-surface mb-1">
                Category
              </label>
              <select
                id="rec-cat"
                value={rCategoryId}
                onChange={(e) => setRCategoryId(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              >
                <option value="">Uncategorized</option>
                {filteredCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="rec-freq" className="block text-[12px] font-semibold text-on-surface mb-1">
                Frequency
              </label>
              <select
                id="rec-freq"
                value={rFreq}
                onChange={(e) => setRFreq(e.target.value as RecurringRecord['frequency'])}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
            <div>
              <label htmlFor="rec-interval" className="block text-[12px] font-semibold text-on-surface mb-1">
                Interval
              </label>
              <FormattedNumberInput
                id="rec-interval"
                allowDecimal={false}
                value={rInterval}
                onValueChange={(canonical) => setRInterval(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="rec-start" className="block text-[12px] font-semibold text-on-surface mb-1">
                Next Date
              </label>
              <input
                id="rec-start"
                type="date"
                value={rStart}
                onChange={(e) => setRStart(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                required
              />
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-[13px] text-on-surface">
            <input
              type="checkbox"
              checked={rConfirm}
              onChange={(e) => setRConfirm(e.target.checked)}
              className="rounded border-outline-strong"
            />
            Require manual confirmation before posting
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRecModalOpen(false)}
              className="px-4 py-2 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={rSaving}
              className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
            >
              {rSaving ? 'Saving...' : 'Create Recurring'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={instModalOpen}
        title="New Installment Plan"
        onClose={() => setInstModalOpen(false)}
      >
        <form onSubmit={saveInstallment} className="space-y-4">
          {iError ? (
            <p className="text-[13px] text-expense bg-expense-bg border border-expense/30 rounded-lg px-3 py-2">
              {iError}
            </p>
          ) : null}
          <div>
            <label htmlFor="inst-name" className="block text-[12px] font-semibold text-on-surface mb-1">
              Plan Name
            </label>
            <input
              id="inst-name"
              type="text"
              value={iName}
              onChange={(e) => setIName(e.target.value)}
              placeholder="Laptop 0% Installment"
              className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="inst-wallet" className="block text-[12px] font-semibold text-on-surface mb-1">
                Linked Wallet
              </label>
              <select
                id="inst-wallet"
                value={iWalletId}
                onChange={(e) => setIWalletId(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                required
              >
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="inst-principal" className="block text-[12px] font-semibold text-on-surface mb-1">
                Principal ({currency})
              </label>
              <FormattedNumberInput
                id="inst-principal"
                padDecimals={2}
                maxDecimals={2}
                value={iPrincipal}
                onValueChange={(canonical) => setIPrincipal(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                required
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="inst-count" className="block text-[12px] font-semibold text-on-surface mb-1">
                Months
              </label>
              <FormattedNumberInput
                id="inst-count"
                allowDecimal={false}
                value={iTotalCount}
                onValueChange={(canonical) => setITotalCount(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                required
              />
            </div>
            <div>
              <label htmlFor="inst-monthly" className="block text-[12px] font-semibold text-on-surface mb-1">
                Monthly ({currency})
              </label>
              <FormattedNumberInput
                id="inst-monthly"
                padDecimals={2}
                maxDecimals={2}
                value={iMonthly}
                onValueChange={(canonical) => setIMonthly(canonical)}
                placeholder="Auto"
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="inst-interest" className="block text-[12px] font-semibold text-on-surface mb-1">
                APR (%)
              </label>
              <FormattedNumberInput
                id="inst-interest"
                value={iInterest}
                onValueChange={(canonical) => setIInterest(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="inst-start" className="block text-[12px] font-semibold text-on-surface mb-1">
                Start Date
              </label>
              <input
                id="inst-start"
                type="date"
                value={iStart}
                onChange={(e) => setIStart(e.target.value)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface"
                required
              />
            </div>
            <div>
              <label htmlFor="inst-due" className="block text-[12px] font-semibold text-on-surface mb-1">
                Due Day (1 to 28)
              </label>
              <FormattedNumberInput
                id="inst-due"
                allowDecimal={false}
                value={iDueDay}
                onValueChange={(canonical) => setIDueDay(canonical)}
                className="w-full px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[14px] text-on-surface tabular-nums"
                required
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setInstModalOpen(false)}
              className="px-4 py-2 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={iSaving}
              className="px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
            >
              {iSaving ? 'Saving...' : 'Create Installment'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
