'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAppContext } from '@/components/layout/AppContext';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { formatMoney, formatMonthLabel, formatShortDate } from '@/lib/formatters/client';
import type { TransactionRecord, WalletRecord } from '@/types/finance';

interface DashboardPayload {
  month: string;
  report: {
    incomeMinor: number;
    expenseMinor: number;
    prevExpenseMinor: number;
    netFlowMinor: number;
    savingsRate: number;
    transactionCount: number;
    budgetLimitMinor: number;
    budgetUsedPercent: number;
    budgetRemainingMinor: number;
    projectedTotalMinor: number;
    upcomingBills: Array<{
      id: number;
      title: string;
      amountMinor: number;
      dueDate: string;
      walletName: string;
    }>;
  };
  wallets: WalletRecord[];
  recentTransactions: TransactionRecord[];
  netWorth: {
    totalAssetsMinor: number;
    totalLiabilitiesMinor: number;
    netWorthMinor: number;
  };
  sidebarBalanceMinor: number;
  annualSummary: {
    year: number;
    incomeMinor: number;
    expenseMinor: number;
    netFlowMinor: number;
    savingsRate: number;
    transactionCount: number;
  };
}

type TxFilter = 'all' | 'out' | 'in' | 'transfer';

function getTxAmountInfo(tx: TransactionRecord): { signedMinor: number; colorClass: string; iconBg: string; icon: string } {
  if (tx.transactionType === 'transfer') {
    return {
      signedMinor: tx.transferDirection === 'in' ? tx.amountMinor : -tx.amountMinor,
      colorClass: 'text-on-surface',
      iconBg: 'bg-surface-container-high text-on-surface-variant',
      icon: 'swap_horiz',
    };
  }
  if (tx.transactionType === 'balance_adjustment') {
    const inc = tx.adjustmentDirection === 'increase';
    return {
      signedMinor: inc ? tx.amountMinor : -tx.amountMinor,
      colorClass: 'text-warning',
      iconBg: 'bg-warning-bg text-warning',
      icon: 'tune',
    };
  }
  if (['income', 'debt_receipt', 'investment_sale', 'asset_sale'].includes(tx.transactionType)) {
    return {
      signedMinor: tx.amountMinor,
      colorClass: 'text-income',
      iconBg: 'bg-income-bg text-income',
      icon: tx.categoryIcon || 'arrow_downward',
    };
  }
  return {
    signedMinor: -tx.amountMinor,
    colorClass: 'text-expense',
    iconBg: 'bg-expense-bg text-expense',
    icon: tx.categoryIcon || 'arrow_upward',
  };
}

export function DashboardView() {
  const router = useRouter();
  const {
    activeWorkspaceId,
    periodMonth,
    hideBalance,
    dataVersion,
    openTransactionDrawer,
  } = useAppContext();

  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [txFilter, setTxFilter] = useState<TxFilter>('all');

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await apiFetch<DashboardPayload>(
      `/api/v1/dashboard?month=${encodeURIComponent(periodMonth)}`
    );
    if (!res.success || !res.data) {
      setError(res.message || 'Unable to load dashboard summary.');
      setLoading(false);
      return;
    }
    setData(res.data);
    setLoading(false);
  }, [periodMonth]);

  useEffect(() => {
    void fetchDashboard();
  }, [fetchDashboard, activeWorkspaceId, dataVersion]);

  const filteredTx = useMemo(() => {
    const list = data?.recentTransactions ?? [];
    if (txFilter === 'all') return list;
    if (txFilter === 'in') {
      return list.filter((tx) => ['income', 'debt_receipt', 'investment_sale', 'asset_sale'].includes(tx.transactionType));
    }
    if (txFilter === 'out') {
      return list.filter((tx) => ['expense', 'debt_payment', 'investment_purchase', 'asset_purchase'].includes(tx.transactionType));
    }
    return list.filter((tx) => tx.transactionType === 'transfer');
  }, [data, txFilter]);

  if (loading) {
    return (
      <div className="flex flex-col gap-5">
        <LoadingSkeleton rows={1} height="h-14" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <LoadingSkeleton rows={1} height="h-36" />
          <LoadingSkeleton rows={1} height="h-36" />
          <LoadingSkeleton rows={1} height="h-36" />
          <LoadingSkeleton rows={1} height="h-36" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8">
            <LoadingSkeleton rows={5} height="h-14" />
          </div>
          <div className="lg:col-span-4">
            <LoadingSkeleton rows={3} height="h-20" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <ErrorState
        title="Dashboard unavailable"
        message={error || 'No dashboard data returned.'}
        onRetry={() => void fetchDashboard()}
      />
    );
  }

  const { report, wallets, netWorth, annualSummary } = data;
  const budgetPctClamped = Math.max(0, Math.min(100, report.budgetUsedPercent));
  const overBudget = report.budgetLimitMinor > 0 && report.expenseMinor > report.budgetLimitMinor;
  const primaryWallet = wallets.find((w) => w.includeInTotal) ?? wallets[0] ?? null;
  const secondaryWallets = wallets.filter((w) => w.id !== primaryWallet?.id).slice(0, 4);

  return (
    <div className="flex flex-col gap-5">
      {/* Annual Recap Banner */}
      <section className="rounded-[16px] bg-surface border border-outline px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-[12px] bg-dtl-light-blue text-on-surface flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              insights
            </span>
          </div>
          <div className="min-w-0">
            <p className="text-[12px] font-semibold uppercase tracking-wider text-on-surface-variant">
              {annualSummary.year} Annual Recap
            </p>
            <p className="text-[14px] text-on-surface mt-0.5 tabular-nums">
              Average savings rate{' '}
              <strong className={annualSummary.savingsRate >= 0 ? 'text-income' : 'text-expense'}>
                {annualSummary.savingsRate.toFixed(1)}%
              </strong>{' '}
              | <strong className="text-on-surface">{annualSummary.transactionCount}</strong> recorded income & expense entries
            </p>
          </div>
        </div>
        <Link
          href="/reports"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[10px] bg-secondary text-on-secondary text-[13px] font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
        >
          <span>View Summary</span>
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            arrow_forward
          </span>
        </Link>
      </section>

      {/* 4 Asymmetric KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Dark Charcoal Spending Hero Card */}
        <article className="rounded-[16px] bg-dtl-deep-navy text-on-sidebar border border-dtl-navy-hover p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-dtl-muted-nav">
              Spending | {formatMonthLabel(data.month)}
            </span>
            <span className="w-8 h-8 rounded-[10px] bg-secondary border border-dtl-navy-hover text-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                payments
              </span>
            </span>
          </div>
          <div>
            <p className="font-display text-[26px] font-bold tracking-tight text-on-sidebar tabular-nums">
              {formatMoney(report.expenseMinor, 'IDR', { hidden: hideBalance })}
            </p>
            <p className="text-[12px] text-dtl-muted-nav mt-1 tabular-nums">
              {report.budgetLimitMinor > 0
                ? `${report.budgetUsedPercent.toFixed(1)}% of ${formatMoney(report.budgetLimitMinor, 'IDR', { hidden: hideBalance, compact: true })} budget`
                : 'No active monthly budget set'}
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="h-2 w-full rounded-full bg-dtl-navy-hover overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${overBudget ? 'bg-dtl-soft-red' : 'bg-primary'}`}
                style={{ width: `${report.budgetLimitMinor > 0 ? budgetPctClamped : 0}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-dtl-muted-nav tabular-nums">
              <span>{overBudget ? 'Over limit' : 'Remaining'}</span>
              <span>
                {report.budgetLimitMinor > 0
                  ? formatMoney(Math.abs(report.budgetLimitMinor - report.expenseMinor), 'IDR', { hidden: hideBalance })
                  : 'Set in Budget'}
              </span>
            </div>
          </div>
        </article>

        {/* Income KPI */}
        <article className="rounded-[16px] bg-surface border border-outline p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-on-surface-variant">Monthly Income</span>
            <span className="w-8 h-8 rounded-[10px] bg-income-bg text-income flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                trending_up
              </span>
            </span>
          </div>
          <div>
            <p className="font-display text-[24px] font-bold tracking-tight text-income tabular-nums">
              {formatMoney(report.incomeMinor, 'IDR', { hidden: hideBalance, signed: true })}
            </p>
            <p className="text-[12px] text-on-surface-variant mt-1 tabular-nums">
              {report.transactionCount} entries this month
            </p>
          </div>
          <div className="pt-2 border-t border-outline flex items-center justify-between text-[12px]">
            <span className="text-on-surface-variant">Excludes transfers</span>
            <StatusBadge tone="income">Inflow</StatusBadge>
          </div>
        </article>

        {/* Net Flow KPI */}
        <article className="rounded-[16px] bg-surface border border-outline p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-on-surface-variant">Net Cash Flow</span>
            <span className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${
              report.netFlowMinor >= 0 ? 'bg-income-bg text-income' : 'bg-expense-bg text-expense'
            }`}>
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                balance
              </span>
            </span>
          </div>
          <div>
            <p className={`font-display text-[24px] font-bold tracking-tight tabular-nums ${
              report.netFlowMinor >= 0 ? 'text-on-surface' : 'text-expense'
            }`}>
              {formatMoney(report.netFlowMinor, 'IDR', { hidden: hideBalance, signed: true })}
            </p>
            <p className="text-[12px] text-on-surface-variant mt-1 tabular-nums">
              Savings rate {report.savingsRate.toFixed(1)}%
            </p>
          </div>
          <div className="pt-2 border-t border-outline flex items-center justify-between text-[12px]">
            <span className="text-on-surface-variant">Income minus spending</span>
            <StatusBadge tone={report.netFlowMinor >= 0 ? 'income' : 'expense'}>
              {report.netFlowMinor >= 0 ? 'Surplus' : 'Deficit'}
            </StatusBadge>
          </div>
        </article>

        {/* Net Worth KPI */}
        <article className="rounded-[16px] bg-surface border border-outline p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-on-surface-variant">Net Worth</span>
            <span className="w-8 h-8 rounded-[10px] bg-surface-container-high text-on-surface flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                account_balance
              </span>
            </span>
          </div>
          <div>
            <p className="font-display text-[24px] font-bold tracking-tight text-on-surface tabular-nums">
              {formatMoney(netWorth.netWorthMinor, 'IDR', { hidden: hideBalance })}
            </p>
            <p className="text-[12px] text-on-surface-variant mt-1 tabular-nums">
              Assets {formatMoney(netWorth.totalAssetsMinor, 'IDR', { hidden: hideBalance, compact: true })} | Debt {formatMoney(netWorth.totalLiabilitiesMinor, 'IDR', { hidden: hideBalance, compact: true })}
            </p>
          </div>
          <div className="pt-2 border-t border-outline flex items-center justify-between text-[12px]">
            <span className="text-on-surface-variant">All holdings</span>
            <Link href="/assets" className="font-semibold text-on-surface hover:underline">
              Details
            </Link>
          </div>
        </article>
      </section>

      {/* 8 / 4 Split Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Recent Transactions */}
        <div className="lg:col-span-8 rounded-[16px] bg-surface border border-outline overflow-hidden">
          <div className="px-5 py-4 border-b border-outline flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-[17px] font-bold text-on-surface">Recent Transactions</h2>
              <p className="text-[12px] text-on-surface-variant">Click any row to edit details in the slide-over drawer.</p>
            </div>
            <div className="inline-flex items-center p-1 rounded-full bg-surface-container border border-outline gap-0.5">
              {([
                { id: 'all', label: 'All' },
                { id: 'out', label: 'Out' },
                { id: 'in', label: 'In' },
                { id: 'transfer', label: 'Transfer' },
              ] as const).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setTxFilter(pill.id)}
                  className={`px-3 py-1 rounded-full text-[12px] font-semibold transition-colors ${
                    txFilter === pill.id
                      ? 'bg-secondary text-on-secondary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {filteredTx.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon="receipt_long"
                title="No matching transactions"
                description={
                  txFilter === 'all'
                    ? 'No entries have been recorded in this workspace yet.'
                    : `No ${txFilter} transactions appear in the latest records.`
                }
                actionLabel="Record Transaction"
                onAction={() => openTransactionDrawer({ mode: txFilter === 'in' ? 'in' : txFilter === 'transfer' ? 'transfer' : 'out' })}
              />
            </div>
          ) : (
            <div className="divide-y divide-outline">
              {filteredTx.map((tx) => {
                const info = getTxAmountInfo(tx);
                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => openTransactionDrawer({ transactionId: tx.id })}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-surface-container/60 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-[10px] flex items-center justify-center shrink-0 ${info.iconBg}`}>
                        <CategoryIcon icon={info.icon} sizeClass="text-[18px]" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-on-surface truncate">{tx.description}</p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-on-surface-variant">
                          <span>{tx.categoryName ?? (tx.transactionType === 'transfer' ? 'Internal Transfer' : 'Adjustment')}</span>
                          <span>|</span>
                          <span>{tx.walletName}</span>
                          <span>|</span>
                          <span className="tabular-nums">{formatShortDate(tx.transactionDate)}</span>
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`text-[14px] font-bold tabular-nums ${info.colorClass}`}>
                        {formatMoney(info.signedMinor, tx.currencyCode, { hidden: hideBalance, signed: true })}
                      </p>
                      <p className="font-mono text-[11px] text-on-surface-variant">{tx.transactionNumber}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <div className="px-5 py-3 border-t border-outline bg-surface-container/40 flex items-center justify-between">
            <span className="text-[12px] text-on-surface-variant tabular-nums">
              Showing {filteredTx.length} of {data.recentTransactions.length} recent entries
            </span>
            <Link
              href="/transactions"
              className="text-[13px] font-semibold text-on-surface inline-flex items-center gap-1 hover:underline"
            >
              <span>View all transactions</span>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                chevron_right
              </span>
            </Link>
          </div>
        </div>

        {/* Right Column: Wallets Overview + Due Soon */}
        <div className="lg:col-span-4 flex flex-col gap-5">
          {/* Wallets Card */}
          <div className="rounded-[16px] bg-surface border border-outline p-5 flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[17px] font-bold text-on-surface">Wallets</h2>
              <Link href="/wallets" className="text-[13px] font-semibold text-on-surface hover:underline">
                Manage
              </Link>
            </div>

            {wallets.length === 0 ? (
              <EmptyState
                icon="account_balance_wallet"
                title="No wallets yet"
                description="Create a bank, cash, or e-wallet account to start tracking balances."
                actionLabel="Open Wallets"
                onAction={() => router.push('/wallets')}
              />
            ) : (
              <>
                {primaryWallet ? (
                  <Link
                    href="/wallets"
                    className="rounded-[12px] bg-secondary text-on-sidebar border border-dtl-navy-hover p-4 flex flex-col gap-3 hover:opacity-95 transition-opacity"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[12px] text-dtl-muted-nav truncate">
                          {primaryWallet.institutionName || primaryWallet.folderName || 'Primary Wallet'}
                        </p>
                        <p className="text-[15px] font-semibold text-on-sidebar truncate">{primaryWallet.name}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-dtl-navy-hover text-primary text-[11px] font-semibold">
                        {primaryWallet.currencyCode}
                      </span>
                    </div>
                    <div className="flex items-end justify-between gap-2">
                      <p className="font-display text-[22px] font-bold text-on-sidebar tabular-nums">
                        {formatMoney(primaryWallet.currentBalanceMinor, primaryWallet.currencyCode, { hidden: hideBalance })}
                      </p>
                      <span className={`text-[12px] font-semibold tabular-nums ${
                        primaryWallet.delta30dMinor >= 0 ? 'text-primary' : 'text-dtl-soft-red'
                      }`}>
                        {formatMoney(primaryWallet.delta30dMinor, primaryWallet.currencyCode, { hidden: hideBalance, signed: true, compact: true })} 30d
                      </span>
                    </div>
                  </Link>
                ) : null}

                <div className="flex flex-col divide-y divide-outline">
                  {secondaryWallets.map((w) => (
                    <Link
                      key={w.id}
                      href="/wallets"
                      className="py-2.5 flex items-center justify-between gap-3 hover:opacity-80 transition-opacity"
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-on-surface truncate">{w.name}</p>
                        <p className="text-[11px] text-on-surface-variant truncate">
                          {w.folderName || w.walletType.replaceAll('_', ' ')}
                        </p>
                      </div>
                      <p className="text-[13px] font-bold text-on-surface tabular-nums shrink-0">
                        {formatMoney(w.currentBalanceMinor, w.currencyCode, { hidden: hideBalance })}
                      </p>
                    </Link>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Due Soon Card */}
          <div className="rounded-[16px] bg-surface border border-outline p-5 flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[17px] font-bold text-on-surface">Due Soon</h2>
              <Link href="/recurring" className="text-[13px] font-semibold text-on-surface hover:underline">
                Schedule
              </Link>
            </div>

            {report.upcomingBills.length === 0 ? (
              <div className="rounded-[12px] bg-surface-container border border-outline px-4 py-6 text-center">
                <p className="text-[13px] font-medium text-on-surface">No upcoming recurring bills</p>
                <p className="text-[12px] text-on-surface-variant mt-1">
                  Add bills on the Recurring page to forecast monthly outflows.
                </p>
              </div>
            ) : (
              <div className="flex flex-col divide-y divide-outline">
                {report.upcomingBills.map((bill) => (
                  <div key={bill.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-[8px] bg-warning-bg text-warning flex items-center justify-center shrink-0">
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          event_repeat
                        </span>
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-on-surface truncate">{bill.title}</p>
                        <p className="text-[11px] text-on-surface-variant tabular-nums">
                          {formatShortDate(bill.dueDate)} | {bill.walletName}
                        </p>
                      </div>
                    </div>
                    <p className="text-[13px] font-bold text-on-surface tabular-nums shrink-0">
                      {formatMoney(bill.amountMinor, 'IDR', { hidden: hideBalance })}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
