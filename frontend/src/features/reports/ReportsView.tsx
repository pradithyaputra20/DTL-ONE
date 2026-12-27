'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAppContext } from '@/components/layout/AppContext';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { formatMoney, formatShortDate } from '@/lib/formatters/client';
import type { BudgetRecord, PeriodGranularity } from '@/types/finance';

interface ReportPayload {
  range: { startDate: string; endDate: string; label: string };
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
  forecastBillsMinor: number;
  healthScore: number;
  emergencyMonths: number;
  categories: Array<{
    categoryId: number;
    categoryName: string;
    categoryIcon: string;
    kind: string;
    amountMinor: number;
    txCount: number;
    sharePercent: number;
  }>;
  needVsWant: {
    needMinor: number;
    wantMinor: number;
    needPercent: number;
    wantPercent: number;
  };
  dailySeries: Array<{
    day: string;
    expenseMinor: number;
    incomeMinor: number;
    cumulativeExpenseMinor: number;
    cumulativeIncomeMinor: number;
  }>;
  monthlyComparison: Array<{
    month: string;
    incomeMinor: number;
    expenseMinor: number;
  }>;
  upcomingBills: Array<{
    id: number;
    title: string;
    amountMinor: number;
    dueDate: string;
    walletName: string;
  }>;
  insights: Array<{
    title: string;
    detail: string;
    tone: 'neutral' | 'warning' | 'income';
  }>;
  walletBreakdown: Array<{
    id: number;
    name: string;
    walletType: string;
    currencyCode: string;
    balanceMinor: number;
    convertedIdrMinor: number;
    includeInTotal: boolean;
  }>;
  evaluationNote: {
    periodKey: string;
    content: string;
    updatedAt: string;
  };
}

function CumulativeChartSvg({
  series,
  budgetLimitMinor,
  hideBalance,
}: {
  series: ReportPayload['dailySeries'];
  budgetLimitMinor: number;
  hideBalance: boolean;
}) {
  const width = 640;
  const height = 220;
  const padL = 56;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const chartW = width - padL - padR;
  const chartH = height - padT - padB;

  if (series.length === 0) {
    return (
      <div className="h-[220px] rounded-[12px] bg-dtl-navy-dark border border-dtl-navy-hover flex items-center justify-center text-[13px] text-dtl-muted-nav">
        No daily spending records in this period yet.
      </div>
    );
  }

  const maxSeries = Math.max(...series.map((d) => d.cumulativeExpenseMinor), 0);
  const maxY = Math.max(maxSeries, budgetLimitMinor, 100_000) * 1.1;

  const toX = (i: number) =>
    series.length === 1 ? padL + chartW / 2 : padL + (i / (series.length - 1)) * chartW;
  const toY = (val: number) => padT + chartH - (val / maxY) * chartH;

  const linePoints = series.map((d, i) => `${toX(i).toFixed(1)},${toY(d.cumulativeExpenseMinor).toFixed(1)}`).join(' ');
  const areaPath = [
    `M${toX(0).toFixed(1)},${(padT + chartH).toFixed(1)}`,
    ...series.map((d, i) => `L${toX(i).toFixed(1)},${toY(d.cumulativeExpenseMinor).toFixed(1)}`),
    `L${toX(series.length - 1).toFixed(1)},${(padT + chartH).toFixed(1)}`,
    'Z',
  ].join(' ');

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];
  const last = series[series.length - 1];
  const budgetY = budgetLimitMinor > 0 ? toY(budgetLimitMinor) : null;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto max-h-[240px]"
      role="img"
      aria-label="Cumulative spending chart"
    >
      {gridTicks.map((t) => {
        const y = padT + chartH - t * chartH;
        const val = Math.round(maxY * t);
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#1F221B" strokeWidth="1" />
            <text x={padL - 8} y={y + 4} textAnchor="end" fill="#B0B0A9" fontSize="10" fontFamily="Spline Sans Mono, monospace">
              {hideBalance ? '---' : formatMoney(val, 'IDR', { compact: true }).replace('IDR ', '')}
            </text>
          </g>
        );
      })}

      {budgetY !== null ? (
        <line
          x1={padL}
          y1={budgetY}
          x2={width - padR}
          y2={budgetY}
          stroke="#F3B6B6"
          strokeWidth="1.5"
          strokeDasharray="6 4"
        />
      ) : null}

      <path d={areaPath} fill="rgba(215, 255, 69, 0.14)" />
      <polyline points={linePoints} fill="none" stroke="#D7FF45" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={toX(series.length - 1)} cy={toY(last.cumulativeExpenseMinor)} r="4.5" fill="#D7FF45" />

      <text x={padL} y={height - 8} fill="#B0B0A9" fontSize="10" fontFamily="Spline Sans Mono, monospace">
        {series[0].day.slice(5)}
      </text>
      <text x={width - padR} y={height - 8} textAnchor="end" fill="#B0B0A9" fontSize="10" fontFamily="Spline Sans Mono, monospace">
        {last.day.slice(5)}
      </text>
    </svg>
  );
}

function MonthlyBarsSvg({
  months,
  hideBalance,
}: {
  months: ReportPayload['monthlyComparison'];
  hideBalance: boolean;
}) {
  if (months.length === 0) {
    return (
      <div className="h-[220px] rounded-[12px] bg-surface-container border border-outline flex items-center justify-center text-[13px] text-on-surface-variant">
        Not enough monthly data yet.
      </div>
    );
  }

  const width = 620;
  const height = 220;
  const padL = 52;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const chartW = width - padL - padR;
  const chartH = height - padT - padB;
  const maxVal = Math.max(...months.flatMap((m) => [m.incomeMinor, m.expenseMinor]), 100_000) * 1.1;
  const slotW = chartW / months.length;
  const barW = Math.min(26, slotW * 0.34);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto max-h-[240px]" role="img" aria-label="Monthly income and expense comparison">
      {[0, 0.5, 1].map((t) => {
        const y = padT + chartH - t * chartH;
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="var(--dtl-outline)" strokeWidth="1" />
            <text x={padL - 8} y={y + 4} textAnchor="end" fill="var(--dtl-on-surface-variant)" fontSize="10" fontFamily="Spline Sans Mono, monospace">
              {hideBalance ? '---' : formatMoney(Math.round(maxVal * t), 'IDR', { compact: true }).replace('IDR ', '')}
            </text>
          </g>
        );
      })}
      {months.map((m, idx) => {
        const cx = padL + idx * slotW + slotW / 2;
        const incH = (m.incomeMinor / maxVal) * chartH;
        const expH = (m.expenseMinor / maxVal) * chartH;
        return (
          <g key={m.month}>
            <rect x={cx - barW - 2} y={padT + chartH - incH} width={barW} height={Math.max(2, incH)} rx="4" fill="#246A37" />
            <rect x={cx + 2} y={padT + chartH - expH} width={barW} height={Math.max(2, expH)} rx="4" fill="#B93232" />
            <text x={cx} y={height - 10} textAnchor="middle" fill="var(--dtl-on-surface-variant)" fontSize="10" fontFamily="Spline Sans Mono, monospace">
              {m.month.slice(2)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function ReportsView() {
  const { activeWorkspaceId, periodMonth, hideBalance, dataVersion, notify } = useAppContext();

  const [subTab, setSubTab] = useState<'summary' | 'analysis' | 'budget'>('summary');
  const [granularity, setGranularity] = useState<PeriodGranularity>('month');
  const [customStart, setCustomStart] = useState<string>(`${periodMonth}-01`);
  const [customEnd, setCustomEnd] = useState<string>(`${periodMonth}-28`);
  const [treemapMode, setTreemapMode] = useState<'category' | 'need_want'>('category');

  const [report, setReport] = useState<ReportPayload | null>(null);
  const [budgets, setBudgets] = useState<BudgetRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [noteText, setNoteText] = useState<string>('');
  const [savingNote, setSavingNote] = useState<boolean>(false);
  const [exportingReport, setExportingReport] = useState<boolean>(false);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ granularity, month: periodMonth });
    if (granularity === 'custom') {
      params.set('start', customStart);
      params.set('end', customEnd);
    }

    const [repRes, budRes] = await Promise.all([
      apiFetch<ReportPayload>(`/api/v1/reports?${params.toString()}`),
      apiFetch<BudgetRecord[]>('/api/v1/budgets'),
    ]);

    if (!repRes.success || !repRes.data) {
      setError(repRes.message || 'Unable to load financial report.');
      setLoading(false);
      return;
    }

    setReport(repRes.data);
    setNoteText(repRes.data.evaluationNote?.content ?? '');
    if (budRes.success && Array.isArray(budRes.data)) {
      setBudgets(budRes.data);
    }
    setLoading(false);
  }, [granularity, periodMonth, customStart, customEnd]);

  useEffect(() => {
    void loadReport();
  }, [loadReport, activeWorkspaceId, dataVersion]);

  const handleSaveNote = async () => {
    if (!report) return;
    setSavingNote(true);
    const res = await apiFetch('/api/v1/reports/notes', {
      method: 'PUT',
      body: JSON.stringify({
        periodKey: report.evaluationNote.periodKey,
        content: noteText,
      }),
    });
    setSavingNote(false);
    if (!res.success) {
      notify(res.message || 'Could not save evaluation note', 'error');
      return;
    }
    notify('Evaluation note saved', 'success');
  };

  const handleExportReport = async () => {
    if (!report) return;
    setExportingReport(true);
    const res = await apiFetch<{ downloadUrl: string; filename: string }>('/api/v1/exports', {
      method: 'POST',
      body: JSON.stringify({
        format: 'xlsx',
        periodType: granularity === 'year' ? 'yearly' : granularity === 'month' ? 'monthly' : 'custom',
        month: periodMonth,
        year: periodMonth.slice(0, 4),
        startDate: report.range.startDate,
        endDate: report.range.endDate,
      }),
    });
    setExportingReport(false);
    if (!res.success || !res.data?.downloadUrl) {
      notify(res.message || 'Could not export report', 'error');
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = res.data.downloadUrl;
    anchor.download = res.data.filename || 'dtl-one-report.xlsx';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    notify(`Report ready: ${res.data.filename}`, 'success');
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-5">
        <LoadingSkeleton rows={1} height="h-14" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 flex flex-col gap-4">
            <LoadingSkeleton rows={1} height="h-72" />
            <LoadingSkeleton rows={1} height="h-48" />
          </div>
          <div className="lg:col-span-4 flex flex-col gap-4">
            <LoadingSkeleton rows={3} height="h-32" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !report) {
    return <ErrorState title="Could not load reports" message={error || 'No report returned.'} onRetry={() => void loadReport()} />;
  }

  const healthTone =
    report.healthScore >= 75 ? 'income' : report.healthScore >= 50 ? 'warning' : 'expense';
  const healthLabel =
    report.healthScore >= 75 ? 'Strong' : report.healthScore >= 50 ? 'Fair' : 'Needs Focus';

  const treemapColors = ['#11130F', '#1B1E17', '#2E3427', '#4A5140', '#69705E', '#8E8E88'];

  return (
    <div className="flex flex-col gap-5">
      {/* Toolbar */}
      <section className="rounded-[16px] bg-surface border border-outline p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex p-1 rounded-full bg-surface-container border border-outline gap-0.5">
            {([
              { id: 'summary', label: 'Summary' },
              { id: 'analysis', label: 'Analysis' },
              { id: 'budget', label: 'Budget' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${
                  subTab === tab.id ? 'bg-secondary text-on-secondary' : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportingReport}
              onClick={() => void handleExportReport()}
              className="h-9 px-3.5 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[13px] font-semibold hover:bg-surface-container transition-colors inline-flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                download
              </span>
              <span>{exportingReport ? 'Exporting...' : 'Export Report'}</span>
            </button>
            <Link
              href="/ai-assistant"
              className="h-9 px-3.5 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95 transition-all inline-flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                forum
              </span>
              <span>Ask AI Assistant</span>
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-outline">
          <div className="inline-flex p-1 rounded-full bg-surface-container border border-outline gap-0.5">
            {(['week', 'month', 'year', 'custom'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={`px-3 py-1 rounded-full text-[12px] font-semibold capitalize transition-colors ${
                  granularity === g ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {g}
              </button>
            ))}
          </div>

          {granularity === 'custom' ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                aria-label="Custom report start date"
                className="h-8 px-2.5 rounded-[8px] border border-outline-strong bg-surface text-[12px] text-on-surface tabular-nums"
              />
              <span className="text-[12px] text-on-surface-variant">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                aria-label="Custom report end date"
                className="h-8 px-2.5 rounded-[8px] border border-outline-strong bg-surface text-[12px] text-on-surface tabular-nums"
              />
            </div>
          ) : (
            <span className="text-[12px] font-medium text-on-surface-variant tabular-nums">
              {report.range.label} ({report.range.startDate} to {report.range.endDate})
            </span>
          )}
        </div>
      </section>

      {/* Main 8 / 4 Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 flex flex-col gap-5">
          {subTab === 'summary' ? (
            <>
              {/* Dark Charcoal Cumulative Chart Card */}
              <div className="rounded-[16px] bg-dtl-deep-navy text-on-sidebar border border-dtl-navy-hover p-5 flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-dtl-muted-nav">
                      Cumulative Spending | {report.range.label}
                    </p>
                    <p className="font-display text-[28px] font-bold tracking-tight text-on-sidebar tabular-nums mt-0.5">
                      {formatMoney(report.expenseMinor, 'IDR', { hidden: hideBalance })}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] text-dtl-muted-nav">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-0.5 bg-primary inline-block" aria-hidden="true" />
                      Actual
                    </span>
                    {report.budgetLimitMinor > 0 ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-0.5 bg-dtl-soft-red inline-block" aria-hidden="true" />
                        Budget ({formatMoney(report.budgetLimitMinor, 'IDR', { hidden: hideBalance, compact: true })})
                      </span>
                    ) : null}
                  </div>
                </div>

                <CumulativeChartSvg
                  series={report.dailySeries}
                  budgetLimitMinor={report.budgetLimitMinor}
                  hideBalance={hideBalance}
                />

                <div className="rounded-[10px] bg-secondary border border-dtl-navy-hover px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span className="text-dtl-muted-nav">
                    Forecast including scheduled bills ({formatMoney(report.forecastBillsMinor, 'IDR', { hidden: hideBalance })})
                  </span>
                  <strong className="text-primary tabular-nums">
                    {formatMoney(report.projectedTotalMinor, 'IDR', { hidden: hideBalance })}
                  </strong>
                </div>
              </div>

              {/* By Category Proportional Treemap */}
              <div className="rounded-[16px] bg-surface border border-outline p-5 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-[17px] font-bold text-on-surface">Spending by Category</h2>
                    <p className="text-[12px] text-on-surface-variant">Click a tile to inspect its transactions.</p>
                  </div>
                  <div className="inline-flex p-1 rounded-full bg-surface-container border border-outline">
                    <button
                      type="button"
                      onClick={() => setTreemapMode('category')}
                      className={`px-3 py-1 rounded-full text-[12px] font-semibold ${
                        treemapMode === 'category' ? 'bg-secondary text-on-secondary' : 'text-on-surface-variant'
                      }`}
                    >
                      Category
                    </button>
                    <button
                      type="button"
                      onClick={() => setTreemapMode('need_want')}
                      className={`px-3 py-1 rounded-full text-[12px] font-semibold ${
                        treemapMode === 'need_want' ? 'bg-secondary text-on-secondary' : 'text-on-surface-variant'
                      }`}
                    >
                      Need vs Want
                    </button>
                  </div>
                </div>

                {report.categories.length === 0 ? (
                  <EmptyState
                    icon="donut_large"
                    title="No expenses in this period"
                    description="Record expenses or select a wider period to see category distribution."
                  />
                ) : treemapMode === 'need_want' ? (
                  <div className="flex flex-col gap-3">
                    <div className="flex h-20 rounded-[12px] overflow-hidden border border-outline">
                      <div
                        className="bg-secondary text-on-secondary p-3 flex flex-col justify-between min-w-[80px]"
                        style={{ width: `${Math.max(15, report.needVsWant.needPercent)}%` }}
                      >
                        <span className="text-[11px] font-semibold uppercase">Needs</span>
                        <span className="font-display text-[16px] font-bold tabular-nums">
                          {report.needVsWant.needPercent.toFixed(1)}%
                        </span>
                      </div>
                      <div
                        className="bg-primary text-on-primary p-3 flex flex-col justify-between min-w-[80px]"
                        style={{ width: `${Math.max(15, report.needVsWant.wantPercent)}%` }}
                      >
                        <span className="text-[11px] font-semibold uppercase">Wants</span>
                        <span className="font-display text-[16px] font-bold tabular-nums">
                          {report.needVsWant.wantPercent.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-[13px] tabular-nums">
                      <div className="rounded-[10px] bg-surface-container p-3 border border-outline">
                        <span className="text-on-surface-variant">Needs total</span>
                        <p className="font-bold text-on-surface mt-0.5">
                          {formatMoney(report.needVsWant.needMinor, 'IDR', { hidden: hideBalance })}
                        </p>
                      </div>
                      <div className="rounded-[10px] bg-surface-container p-3 border border-outline">
                        <span className="text-on-surface-variant">Wants total</span>
                        <p className="font-bold text-on-surface mt-0.5">
                          {formatMoney(report.needVsWant.wantMinor, 'IDR', { hidden: hideBalance })}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {report.categories.map((cat, idx) => {
                      const basisPct = Math.max(22, Math.min(100, cat.sharePercent));
                      const bg = idx === 0 ? '#D7FF45' : treemapColors[(idx - 1) % treemapColors.length];
                      const textClass = idx === 0 ? 'text-on-primary' : 'text-on-sidebar';
                      return (
                        <Link
                          key={cat.categoryId}
                          href={`/transactions?categoryId=${cat.categoryId > 0 ? cat.categoryId : 'uncategorized'}`}
                          style={{ backgroundColor: bg, flexGrow: Math.max(1, Math.round(cat.sharePercent)), flexBasis: `${basisPct}%` }}
                          className={`min-w-[140px] min-h-[86px] rounded-[12px] p-3.5 flex flex-col justify-between hover:opacity-90 transition-opacity ${textClass}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] font-semibold truncate">{cat.categoryName}</span>
                            <CategoryIcon icon={cat.categoryIcon} sizeClass="text-[16px]" className="shrink-0" />
                          </div>
                          <div>
                            <p className="font-display text-[16px] font-bold tabular-nums">
                              {formatMoney(cat.amountMinor, 'IDR', { hidden: hideBalance, compact: true })}
                            </p>
                            <p className="text-[11px] opacity-80 tabular-nums">
                              {cat.sharePercent.toFixed(1)}% | {cat.txCount} tx
                            </p>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : subTab === 'analysis' ? (
            <>
              <div className="rounded-[16px] bg-surface border border-outline p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-[17px] font-bold text-on-surface">Monthly Comparison</h2>
                    <p className="text-[12px] text-on-surface-variant">Income vs expense across recorded months.</p>
                  </div>
                  <div className="flex items-center gap-3 text-[12px]">
                    <span className="inline-flex items-center gap-1.5 text-income font-medium">
                      <span className="w-2.5 h-2.5 rounded-sm bg-income inline-block" aria-hidden="true" />
                      Income
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-expense font-medium">
                      <span className="w-2.5 h-2.5 rounded-sm bg-expense inline-block" aria-hidden="true" />
                      Expense
                    </span>
                  </div>
                </div>
                <MonthlyBarsSvg months={report.monthlyComparison} hideBalance={hideBalance} />
              </div>

              <div className="rounded-[16px] bg-surface border border-outline overflow-hidden">
                <div className="px-5 py-4 border-b border-outline">
                  <h2 className="font-display text-[17px] font-bold text-on-surface">Wallet Breakdown</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-outline bg-surface-container-high/50 text-[11px] uppercase tracking-wider text-on-surface-variant">
                        <th className="py-2.5 px-5">Wallet</th>
                        <th className="py-2.5 px-3">Type</th>
                        <th className="py-2.5 px-3 text-right">Native Balance</th>
                        <th className="py-2.5 px-5 text-right">IDR Equivalent</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline">
                      {report.walletBreakdown.map((w) => (
                        <tr key={w.id}>
                          <td className="py-3 px-5 font-semibold text-on-surface">{w.name}</td>
                          <td className="py-3 px-3 text-on-surface-variant capitalize">{w.walletType.replaceAll('_', ' ')}</td>
                          <td className="py-3 px-3 text-right tabular-nums text-on-surface">
                            {formatMoney(w.balanceMinor, w.currencyCode, { hidden: hideBalance })}
                          </td>
                          <td className="py-3 px-5 text-right tabular-nums font-semibold text-on-surface">
                            {formatMoney(w.convertedIdrMinor, 'IDR', { hidden: hideBalance })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="rounded-[16px] bg-surface border border-outline p-5 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-[17px] font-bold text-on-surface">Budget Performance</h2>
                  <p className="text-[12px] text-on-surface-variant">Active workspace budgets and category utilization.</p>
                </div>
                <Link href="/budget" className="text-[13px] font-semibold text-on-surface underline underline-offset-2">
                  Manage budgets
                </Link>
              </div>
              {budgets.length === 0 ? (
                <EmptyState
                  icon="pie_chart"
                  title="No budgets configured"
                  description="Create a monthly or payday budget on the Budget & Categories page."
                />
              ) : (
                <div className="flex flex-col gap-4">
                  {budgets.map((b) => (
                    <div key={b.id} className="rounded-[12px] border border-outline p-4 flex flex-col gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[15px] font-bold text-on-surface">{b.name}</p>
                          <p className="text-[12px] text-on-surface-variant tabular-nums">
                            {b.startDate} to {b.endDate}
                          </p>
                        </div>
                        <StatusBadge
                          tone={b.status === 'over_budget' ? 'expense' : b.status === 'needs_attention' ? 'warning' : 'income'}
                        >
                          {b.percentage.toFixed(1)}% used
                        </StatusBadge>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-surface-container-high overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            b.status === 'over_budget' ? 'bg-expense' : b.status === 'needs_attention' ? 'bg-warning' : 'bg-income'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, b.percentage))}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[12px] text-on-surface-variant tabular-nums">
                        <span>Spent: {formatMoney(b.spentMinor, 'IDR', { hidden: hideBalance })}</span>
                        <span>Limit: {formatMoney(b.totalLimitMinor, 'IDR', { hidden: hideBalance })}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Insights Rail */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          {/* Financial Health Score */}
          <div className="rounded-[16px] bg-surface border border-outline p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-on-surface">Financial Health</h2>
              <StatusBadge tone={healthTone}>{healthLabel}</StatusBadge>
            </div>
            <div className="flex items-baseline gap-1.5">
              <p className="font-display text-[36px] font-bold tracking-tight text-on-surface tabular-nums">
                {report.healthScore}
              </p>
              <span className="text-[14px] text-on-surface-variant tabular-nums">/ 100</span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-surface-container-high overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  report.healthScore >= 75 ? 'bg-income' : report.healthScore >= 50 ? 'bg-warning' : 'bg-expense'
                }`}
                style={{ width: `${report.healthScore}%` }}
              />
            </div>
            <p className="text-[12px] text-on-surface-variant tabular-nums">
              Savings rate: {report.savingsRate.toFixed(1)}% | Emergency fund: {report.emergencyMonths.toFixed(1)} mo
            </p>
          </div>

          {/* In the Forecast */}
          <div className="rounded-[16px] bg-surface border border-outline p-5 flex flex-col gap-3">
            <h2 className="text-[15px] font-bold text-on-surface">In the Forecast</h2>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-[10px] bg-surface-container border border-outline p-3">
                <span className="text-[11px] text-on-surface-variant">Upcoming bills</span>
                <p className="text-[15px] font-bold text-on-surface tabular-nums mt-0.5">
                  {formatMoney(report.forecastBillsMinor, 'IDR', { hidden: hideBalance, compact: true })}
                </p>
              </div>
              <div className="rounded-[10px] bg-surface-container border border-outline p-3">
                <span className="text-[11px] text-on-surface-variant">Projected total</span>
                <p className="text-[15px] font-bold text-on-surface tabular-nums mt-0.5">
                  {formatMoney(report.projectedTotalMinor, 'IDR', { hidden: hideBalance, compact: true })}
                </p>
              </div>
            </div>
            {report.upcomingBills.slice(0, 3).map((bill) => (
              <div key={bill.id} className="flex items-center justify-between gap-2 text-[12px]">
                <span className="text-on-surface truncate">{bill.title}</span>
                <span className="text-on-surface-variant tabular-nums shrink-0">{formatShortDate(bill.dueDate)}</span>
              </div>
            ))}
          </div>

          {/* Insights This Period */}
          <div className="rounded-[16px] bg-surface border border-outline p-5 flex flex-col gap-3">
            <h2 className="text-[15px] font-bold text-on-surface">Insights This Period</h2>
            {report.insights.length === 0 ? (
              <p className="text-[12px] text-on-surface-variant">
                Add more transactions or budgets to generate period insights.
              </p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {report.insights.map((ins, i) => (
                  <div
                    key={i}
                    className={`rounded-[10px] border p-3 ${
                      ins.tone === 'warning'
                        ? 'bg-warning-bg border-warning/30'
                        : ins.tone === 'income'
                          ? 'bg-income-bg border-income/30'
                          : 'bg-surface-container border-outline'
                    }`}
                  >
                    <p className="text-[12px] font-bold text-on-surface">{ins.title}</p>
                    <p className="text-[12px] text-on-surface-variant mt-0.5">{ins.detail}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Evaluation Notes */}
          <div className="rounded-[16px] bg-surface border border-outline p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="eval-notes" className="text-[15px] font-bold text-on-surface">
                Evaluation Notes
              </label>
              <span className="font-mono text-[11px] text-on-surface-variant">
                {report.evaluationNote.periodKey}
              </span>
            </div>
            <textarea
              id="eval-notes"
              rows={4}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Write reflections on spending, wins, or next month adjustments..."
              className="w-full px-3 py-2.5 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface resize-y"
            />
            <button
              type="button"
              disabled={savingNote}
              onClick={() => void handleSaveNote()}
              className="h-9 px-4 rounded-[10px] bg-secondary text-on-secondary text-[13px] font-semibold hover:opacity-90 transition-opacity self-end"
            >
              {savingNote ? 'Saving...' : 'Save Note'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
