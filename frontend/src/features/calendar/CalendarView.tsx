'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppContext } from '@/components/layout/AppContext';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  StatusBadge,
} from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { formatMoney, formatMonthLabel, formatShortDate } from '@/lib/formatters/client';
import type { DebtRecord, RecurringRecord, TransactionRecord } from '@/types/finance';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function extractList<T>(data: unknown, key: string): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object' && key in data) {
    const val = (data as Record<string, unknown>)[key];
    if (Array.isArray(val)) return val as T[];
  }
  return [];
}

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

interface DayBucket {
  iso: string;
  dayNum: number;
  incomeMinor: number;
  expenseMinor: number;
  transactions: TransactionRecord[];
  bills: RecurringRecord[];
  debts: DebtRecord[];
  isNoSpend: boolean;
}

export function CalendarView() {
  const {
    periodMonth,
    setPeriodMonth,
    hideBalance,
    user,
    dataVersion,
    openTransactionDrawer,
  } = useAppContext();
  const currency = user.defaultCurrency || 'IDR';
  const todayIso = useMemo(() => getTodayIso(), []);

  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [recurring, setRecurring] = useState<RecurringRecord[]>([]);
  const [debts, setDebts] = useState<DebtRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<string>('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [txRes, recRes, debtRes] = await Promise.all([
      apiFetch<TransactionRecord[] | { transactions: TransactionRecord[]; items?: TransactionRecord[] }>(
        `/api/v1/transactions?month=${encodeURIComponent(periodMonth)}&limit=500`
      ),
      apiFetch<RecurringRecord[] | { recurring: RecurringRecord[] }>('/api/v1/recurring'),
      apiFetch<DebtRecord[] | { debts: DebtRecord[] }>('/api/v1/debts'),
    ]);
    if (!txRes.success) {
      setError(txRes.message || 'Failed to load calendar transactions');
      setLoading(false);
      return;
    }
    const txRaw = txRes.data;
    const txItems = Array.isArray(txRaw)
      ? txRaw
      : txRaw && typeof txRaw === 'object'
        ? extractList<TransactionRecord>(txRaw, 'transactions').length > 0
          ? extractList<TransactionRecord>(txRaw, 'transactions')
          : extractList<TransactionRecord>(txRaw, 'items')
        : [];

    setTransactions(txItems);
    setRecurring(recRes.success ? extractList<RecurringRecord>(recRes.data, 'recurring') : []);
    setDebts(debtRes.success ? extractList<DebtRecord>(debtRes.data, 'debts') : []);
    setLoading(false);
  }, [periodMonth]);

  useEffect(() => {
    void loadData();
  }, [loadData, dataVersion]);

  const calendarData = useMemo(() => {
    const [year, month] = periodMonth.split('-').map(Number);
    const safeYear = year || 2026;
    const safeMonth = month || 12;
    const firstDayWeekday = new Date(Date.UTC(safeYear, safeMonth - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(safeYear, safeMonth, 0)).getUTCDate();

    const buckets = new Map<string, DayBucket>();
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${safeYear}-${String(safeMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      buckets.set(iso, {
        iso,
        dayNum: d,
        incomeMinor: 0,
        expenseMinor: 0,
        transactions: [],
        bills: [],
        debts: [],
        isNoSpend: false,
      });
    }

    for (const tx of transactions) {
      const iso = tx.transactionDate.slice(0, 10);
      const bucket = buckets.get(iso);
      if (!bucket) continue;
      bucket.transactions.push(tx);
      if (tx.transactionType === 'income') bucket.incomeMinor += tx.amountMinor;
      if (tx.transactionType === 'expense') bucket.expenseMinor += tx.amountMinor;
    }

    for (const rec of recurring) {
      if (rec.status !== 'active') continue;
      const iso = rec.nextExecutionDate.slice(0, 10);
      const bucket = buckets.get(iso);
      if (bucket) bucket.bills.push(rec);
    }

    for (const debt of debts) {
      if (debt.status === 'settled' || !debt.dueDate) continue;
      const iso = debt.dueDate.slice(0, 10);
      const bucket = buckets.get(iso);
      if (bucket) bucket.debts.push(debt);
    }

    let monthIncome = 0;
    let monthExpense = 0;
    let noSpendCount = 0;
    const ordered: DayBucket[] = [];
    for (const b of buckets.values()) {
      monthIncome += b.incomeMinor;
      monthExpense += b.expenseMinor;
      if (b.expenseMinor === 0 && b.iso <= todayIso) {
        b.isNoSpend = true;
        noSpendCount++;
      }
      ordered.push(b);
    }

    return {
      leadingBlanks: firstDayWeekday,
      days: ordered,
      monthIncome,
      monthExpense,
      netFlow: monthIncome - monthExpense,
      noSpendCount,
      buckets,
    };
  }, [periodMonth, transactions, recurring, debts, todayIso]);

  useEffect(() => {
    if (selectedDay && calendarData.buckets.has(selectedDay)) return;
    if (calendarData.buckets.has(todayIso)) {
      setSelectedDay(todayIso);
    } else if (calendarData.days.length > 0) {
      setSelectedDay(calendarData.days[0].iso);
    }
  }, [calendarData, selectedDay, todayIso]);

  const activeDay = calendarData.buckets.get(selectedDay) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPeriodMonth(shiftMonth(periodMonth, -1))}
            aria-label="Previous month"
            className="w-9 h-9 rounded-full border border-outline bg-surface hover:bg-surface-container-high flex items-center justify-center text-on-surface"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              chevron_left
            </span>
          </button>
          <h2 className="text-[18px] font-bold text-on-surface min-w-[160px] text-center">
            {formatMonthLabel(periodMonth)}
          </h2>
          <button
            type="button"
            onClick={() => setPeriodMonth(shiftMonth(periodMonth, 1))}
            aria-label="Next month"
            className="w-9 h-9 rounded-full border border-outline bg-surface hover:bg-surface-container-high flex items-center justify-center text-on-surface"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              chevron_right
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => openTransactionDrawer({ date: selectedDay || todayIso })}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            add
          </span>
          Record on {selectedDay ? formatShortDate(selectedDay) : 'Day'}
        </button>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} height="h-20" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-surface border border-outline rounded-2xl p-4">
              <p className="text-[12px] text-on-surface-variant">Month Income</p>
              <p className="mt-1 text-[20px] font-bold text-income tabular-nums">
                {formatMoney(calendarData.monthIncome, currency, { hidden: hideBalance })}
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-4">
              <p className="text-[12px] text-on-surface-variant">Month Expense</p>
              <p className="mt-1 text-[20px] font-bold text-expense tabular-nums">
                {formatMoney(calendarData.monthExpense, currency, { hidden: hideBalance })}
              </p>
            </div>
            <div className="bg-sidebar text-on-sidebar border border-dtl-navy-hover rounded-2xl p-4">
              <p className="text-[12px] text-dtl-muted-nav">Net Flow</p>
              <p className="mt-1 text-[20px] font-bold tabular-nums">
                {formatMoney(calendarData.netFlow, currency, { hidden: hideBalance, signed: true })}
              </p>
            </div>
            <div className="bg-surface border border-outline rounded-2xl p-4">
              <p className="text-[12px] text-on-surface-variant">No-Spend Days</p>
              <p className="mt-1 text-[20px] font-bold text-on-surface tabular-nums">
                {calendarData.noSpendCount}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <div className="xl:col-span-8 bg-surface border border-outline rounded-2xl overflow-hidden">
              <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-outline text-[12px] text-on-surface-variant">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-income" /> Income
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-expense" /> Expense
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-warning" /> Due bill/debt
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-income-bg border border-income/30" /> No-spend day
                </span>
              </div>

              <div className="overflow-x-auto">
                <div className="min-w-[540px]">
                  <div className="grid grid-cols-7 border-b border-outline bg-surface-container-high">
                    {WEEKDAYS.map((wd) => (
                      <div
                        key={wd}
                        className="py-2 text-center text-[11px] font-semibold uppercase tracking-wide text-on-surface-variant"
                      >
                        {wd}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7">
                    {Array.from({ length: calendarData.leadingBlanks }).map((_, i) => (
                      <div
                        key={`blank-${i}`}
                        className="min-h-[88px] border-b border-r border-outline bg-surface-container/40"
                      />
                    ))}
                    {calendarData.days.map((day) => {
                      const isSelected = day.iso === selectedDay;
                      const isToday = day.iso === todayIso;
                      const hasMarker = day.bills.length > 0 || day.debts.length > 0;
                      return (
                        <button
                          key={day.iso}
                          type="button"
                          onClick={() => setSelectedDay(day.iso)}
                          aria-label={`View ${formatShortDate(day.iso)}`}
                          className={`min-h-[88px] p-2 border-b border-r border-outline text-left flex flex-col justify-between transition-colors ${
                            isSelected
                              ? 'bg-primary/20 ring-2 ring-inset ring-secondary'
                              : day.isNoSpend
                                ? 'bg-income-bg/40 hover:bg-income-bg/70'
                                : 'bg-surface hover:bg-surface-container'
                          }`}
                        >
                          <div className="flex items-center justify-between w-full gap-1">
                            <span
                              className={`text-[12px] font-semibold tabular-nums inline-flex items-center justify-center ${
                                isToday
                                  ? 'w-6 h-6 rounded-full bg-secondary text-on-secondary'
                                  : 'text-on-surface'
                              }`}
                            >
                              {day.dayNum}
                            </span>
                            {hasMarker ? (
                              <span
                                className="w-2 h-2 rounded-full bg-warning shrink-0"
                                title="Upcoming bill or debt due"
                              />
                            ) : null}
                          </div>

                          <div className="space-y-0.5 w-full mt-1">
                            {day.incomeMinor > 0 ? (
                              <p className="text-[10px] font-semibold text-income tabular-nums truncate">
                                +{formatMoney(day.incomeMinor, currency, { hidden: hideBalance, compact: true })}
                              </p>
                            ) : null}
                            {day.expenseMinor > 0 ? (
                              <p className="text-[10px] font-semibold text-expense tabular-nums truncate">
                                -{formatMoney(day.expenseMinor, currency, { hidden: hideBalance, compact: true })}
                              </p>
                            ) : null}
                            {day.expenseMinor === 0 && day.incomeMinor === 0 && day.isNoSpend ? (
                              <p className="text-[10px] font-medium text-income">No spend</p>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <aside className="xl:col-span-4 bg-surface border border-outline rounded-2xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-outline">
                <div>
                  <p className="text-[12px] text-on-surface-variant">Selected Date</p>
                  <h3 className="text-[16px] font-bold text-on-surface">
                    {activeDay ? formatShortDate(activeDay.iso) : 'Select a day'}
                  </h3>
                </div>
                {activeDay?.isNoSpend ? <StatusBadge tone="income">No-Spend</StatusBadge> : null}
              </div>

              {activeDay ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl bg-surface-container border border-outline">
                      <p className="text-[11px] text-on-surface-variant">Inflow</p>
                      <p className="text-[14px] font-bold text-income tabular-nums mt-0.5">
                        {formatMoney(activeDay.incomeMinor, currency, { hidden: hideBalance })}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-surface-container border border-outline">
                      <p className="text-[11px] text-on-surface-variant">Outflow</p>
                      <p className="text-[14px] font-bold text-expense tabular-nums mt-0.5">
                        {formatMoney(activeDay.expenseMinor, currency, { hidden: hideBalance })}
                      </p>
                    </div>
                  </div>

                  {activeDay.bills.length > 0 || activeDay.debts.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-[12px] font-semibold text-warning flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          event_upcoming
                        </span>
                        Scheduled Due Items
                      </p>
                      {activeDay.bills.map((bill) => (
                        <div
                          key={`bill-${bill.id}`}
                          className="p-3 rounded-xl bg-warning-bg border border-warning/20 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-on-surface truncate">
                              {bill.title}
                            </p>
                            <p className="text-[11px] text-on-surface-variant">
                              Recurring bill | {bill.walletName}
                            </p>
                          </div>
                          <span className="text-[12px] font-bold text-on-surface tabular-nums shrink-0">
                            {formatMoney(bill.amountMinor, bill.currencyCode, { hidden: hideBalance })}
                          </span>
                        </div>
                      ))}
                      {activeDay.debts.map((debt) => (
                        <div
                          key={`debt-${debt.id}`}
                          className="p-3 rounded-xl bg-warning-bg border border-warning/20 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-on-surface truncate">
                              {debt.counterpartyName}
                            </p>
                            <p className="text-[11px] text-on-surface-variant capitalize">
                              {debt.recordKind} due
                            </p>
                          </div>
                          <span className="text-[12px] font-bold text-on-surface tabular-nums shrink-0">
                            {formatMoney(debt.outstandingAmountMinor, currency, { hidden: hideBalance })}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div className="space-y-2">
                    <p className="text-[12px] font-semibold text-on-surface-variant">
                      Transactions ({activeDay.transactions.length})
                    </p>
                    {activeDay.transactions.length === 0 ? (
                      <EmptyState
                        icon="calendar_today"
                        title="No transactions on this date"
                        description="Nothing was recorded on this day. Add a transaction if needed."
                        actionLabel="Record Transaction"
                        onAction={() => openTransactionDrawer({ date: activeDay.iso })}
                      />
                    ) : (
                      <ul className="divide-y divide-outline">
                        {activeDay.transactions.map((tx) => {
                          const isIncome = tx.transactionType === 'income' || tx.transactionType === 'debt_receipt';
                          const isExpense = tx.transactionType === 'expense' || tx.transactionType === 'debt_payment';
                          return (
                            <li key={tx.id} className="py-2.5 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="w-8 h-8 rounded-[8px] bg-surface-container border border-outline flex items-center justify-center text-on-surface-variant shrink-0">
                                  <CategoryIcon
                                    icon={tx.categoryIcon ?? (isIncome ? 'arrow_downward' : isExpense ? 'arrow_upward' : 'swap_horiz')}
                                    sizeClass="text-[15px]"
                                  />
                                </span>
                                <div className="min-w-0">
                                  <p className="text-[13px] font-medium text-on-surface truncate">
                                    {tx.description}
                                  </p>
                                  <p className="text-[11px] text-on-surface-variant truncate">
                                    {tx.walletName} | {tx.categoryName || tx.transactionType.replaceAll('_', ' ')}
                                  </p>
                                </div>
                              </div>
                              <span
                                className={`text-[13px] font-semibold tabular-nums shrink-0 ${
                                  isIncome
                                    ? 'text-income'
                                    : isExpense
                                      ? 'text-expense'
                                      : 'text-on-surface-variant'
                                }`}
                              >
                                {isIncome ? '+' : isExpense ? '-' : ''}
                                {formatMoney(tx.amountMinor, tx.currencyCode, { hidden: hideBalance })}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => openTransactionDrawer({ date: activeDay.iso })}
                    className="w-full py-2.5 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95 transition-all"
                  >
                    Record Transaction on {formatShortDate(activeDay.iso)}
                  </button>
                </>
              ) : null}
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
