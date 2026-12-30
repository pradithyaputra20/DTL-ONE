import type { DatabaseSync } from 'node:sqlite';
import { getDb } from '@/lib/db/client';
import { formatMoney, todayJakartaISO } from '@/lib/finance/money';
import type { ExchangeRateRecord, PeriodGranularity, WalletRecord } from '@/types/finance';

export function getExchangeRates(db: DatabaseSync = getDb()): ExchangeRateRecord[] {
  const rows = db
    .prepare('SELECT pair, base_currency, quote_currency, rate_micros, change_percent, updated_at FROM exchange_rates ORDER BY id ASC')
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    pair: String(r.pair),
    baseCurrency: String(r.base_currency),
    quoteCurrency: String(r.quote_currency),
    rateMicros: Number(r.rate_micros),
    rateDisplay: Number(r.rate_micros) / 1_000_000,
    changePercent: Number(r.change_percent),
    updatedAt: String(r.updated_at),
  }));
}

export function getRateToIdr(currency: string, db: DatabaseSync = getDb()): number {
  const code = currency.toUpperCase();
  if (code === 'IDR') return 1;
  const row = db
    .prepare('SELECT rate_micros FROM exchange_rates WHERE base_currency = ? AND quote_currency = ?')
    .get(code, 'IDR') as { rate_micros: number } | undefined;
  return row ? Number(row.rate_micros) / 1_000_000 : 1;
}

export function getPeriodRange(
  granularity: PeriodGranularity,
  monthKey?: string,
  customStart?: string,
  customEnd?: string
): { startDate: string; endDate: string; label: string; prevStart: string; prevEnd: string } {
  const baseMonth = monthKey && /^\d{4}-\d{2}$/.test(monthKey) ? monthKey : todayJakartaISO().slice(0, 7);
  const [y, m] = baseMonth.split('-').map(Number);

  if (granularity === 'custom' && customStart && customEnd) {
    return {
      startDate: customStart,
      endDate: customEnd,
      label: `${customStart} to ${customEnd}`,
      prevStart: customStart,
      prevEnd: customEnd,
    };
  }

  if (granularity === 'year') {
    return {
      startDate: `${y}-01-01`,
      endDate: `${y}-12-31`,
      label: `Year ${y}`,
      prevStart: `${y - 1}-01-01`,
      prevEnd: `${y - 1}-12-31`,
    };
  }

  if (granularity === 'week') {
    const today = todayJakartaISO();
    const end = new Date(`${today}T00:00:00Z`);
    const start = new Date(end.getTime() - 6 * 86400_000);
    const prevEnd = new Date(start.getTime() - 86400_000);
    const prevStart = new Date(prevEnd.getTime() - 6 * 86400_000);
    return {
      startDate: start.toISOString().slice(0, 10),
      endDate: end.toISOString().slice(0, 10),
      label: 'Last 7 days',
      prevStart: prevStart.toISOString().slice(0, 10),
      prevEnd: prevEnd.toISOString().slice(0, 10),
    };
  }

  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const prevMonthDate = new Date(Date.UTC(y, m - 2, 1));
  const py = prevMonthDate.getUTCFullYear();
  const pm = prevMonthDate.getUTCMonth() + 1;
  const prevLastDay = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, 15))
  );

  return {
    startDate: `${y}-${String(m).padStart(2, '0')}-01`,
    endDate: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    label: monthLabel,
    prevStart: `${py}-${String(pm).padStart(2, '0')}-01`,
    prevEnd: `${py}-${String(pm).padStart(2, '0')}-${String(prevLastDay).padStart(2, '0')}`,
  };
}

export function listWallets(workspaceId: number, db: DatabaseSync = getDb()): WalletRecord[] {
  const rows = db
    .prepare(`
      SELECT w.*, f.name AS folder_name,
             cc.id AS cc_id, cc.credit_limit_minor, cc.billing_day, cc.due_day, cc.minimum_payment_minor
      FROM wallets w
      LEFT JOIN wallet_folders f ON f.id = w.folder_id
      LEFT JOIN credit_cards cc ON cc.wallet_id = w.id
      WHERE w.workspace_id = ? AND w.is_active = 1
      ORDER BY w.include_in_total DESC, COALESCE(f.sort_order, 999) ASC, w.id ASC
    `)
    .all(workspaceId) as Array<Record<string, unknown>>;

  const cutoff30 = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);

  return rows.map((w) => {
    const id = Number(w.id);
    const currency = String(w.currency_code);
    const currentMinor = Number(w.current_balance_minor);
    const rateToIdr = getRateToIdr(currency, db);
    const convertedIdrMinor = Math.round(currentMinor * rateToIdr);

    const deltaRow = db
      .prepare(`
        SELECT transaction_type, transfer_direction, adjustment_direction, amount_minor
        FROM transactions
        WHERE wallet_id = ? AND deleted_at IS NULL AND substr(transaction_date, 1, 10) >= ?
      `)
      .all(id, cutoff30) as Array<{
      transaction_type: string;
      transfer_direction: string | null;
      adjustment_direction: string | null;
      amount_minor: number;
    }>;

    let delta30dMinor = 0;
    for (const d of deltaRow) {
      if (['income', 'debt_receipt', 'investment_sale', 'asset_sale'].includes(d.transaction_type)) {
        delta30dMinor += Number(d.amount_minor);
      } else if (['expense', 'debt_payment', 'investment_purchase', 'asset_purchase'].includes(d.transaction_type)) {
        delta30dMinor -= Number(d.amount_minor);
      } else if (d.transaction_type === 'transfer') {
        delta30dMinor += d.transfer_direction === 'in' ? Number(d.amount_minor) : -Number(d.amount_minor);
      } else if (d.transaction_type === 'balance_adjustment') {
        delta30dMinor += d.adjustment_direction === 'increase' ? Number(d.amount_minor) : -Number(d.amount_minor);
      }
    }

    const histRows = db
      .prepare(`
        SELECT substr(recorded_at, 1, 10) AS d, balance_minor
        FROM wallet_balance_history
        WHERE wallet_id = ?
        ORDER BY recorded_at ASC
        LIMIT 14
      `)
      .all(id) as Array<{ d: string; balance_minor: number }>;

    const sparkline =
      histRows.length >= 2
        ? histRows.map((h) => ({ date: h.d, balanceMinor: Number(h.balance_minor) }))
        : [
            { date: cutoff30, balanceMinor: Number(w.opening_balance_minor) },
            { date: todayJakartaISO(), balanceMinor: currentMinor },
          ];

    return {
      id,
      workspaceId: Number(w.workspace_id),
      folderId: w.folder_id ? Number(w.folder_id) : null,
      folderName: w.folder_name ? String(w.folder_name) : null,
      name: String(w.name),
      icon: w.icon ? String(w.icon) : null,
      walletType: String(w.wallet_type) as WalletRecord['walletType'],
      currencyCode: currency,
      openingBalanceMinor: Number(w.opening_balance_minor),
      currentBalanceMinor: currentMinor,
      delta30dMinor,
      includeInTotal: Boolean(w.include_in_total),
      institutionName: w.institution_name ? String(w.institution_name) : null,
      isActive: Boolean(w.is_active),
      creditCard: w.cc_id
        ? {
            id: Number(w.cc_id),
            walletId: id,
            creditLimitMinor: Number(w.credit_limit_minor),
            billingDay: Number(w.billing_day),
            dueDay: Number(w.due_day),
            minimumPaymentMinor: Number(w.minimum_payment_minor),
          }
        : null,
      sparkline,
      convertedIdrMinor,
      rateToIdr,
    };
  });
}

export function computeNetWorth(workspaceId: number, db: DatabaseSync = getDb()): {
  liquidAssetsMinor: number;
  investmentMinor: number;
  fixedAssetsMinor: number;
  totalAssetsMinor: number;
  creditCardLiabilityMinor: number;
  debtLiabilityMinor: number;
  installmentLiabilityMinor: number;
  totalLiabilitiesMinor: number;
  netWorthMinor: number;
} {
  const wallets = listWallets(workspaceId, db);
  let liquidAssetsMinor = 0;
  let creditCardLiabilityMinor = 0;

  for (const w of wallets) {
    if (w.walletType === 'credit_card' || w.walletType === 'paylater') {
      creditCardLiabilityMinor += Math.max(0, -w.convertedIdrMinor);
    } else if (w.convertedIdrMinor >= 0) {
      liquidAssetsMinor += w.convertedIdrMinor;
    } else {
      creditCardLiabilityMinor += Math.abs(w.convertedIdrMinor);
    }
  }

  // Non-wallet fixed assets only to prevent double-counting wallet balances.
  const fixedRow = db
    .prepare('SELECT COALESCE(SUM(current_value_minor), 0) AS total FROM assets WHERE workspace_id = ? AND wallet_id IS NULL')
    .get(workspaceId) as { total: number };
  const fixedAssetsMinor = Number(fixedRow.total);

  const invRows = db
    .prepare('SELECT quantity, current_price_minor FROM investment_holdings WHERE workspace_id = ?')
    .all(workspaceId) as Array<{ quantity: number; current_price_minor: number }>;
  const investmentMinor = invRows.reduce((acc, r) => acc + Math.round(Number(r.quantity) * Number(r.current_price_minor)), 0);

  const debtRow = db
    .prepare("SELECT COALESCE(SUM(outstanding_amount_minor), 0) AS total FROM debts WHERE workspace_id = ? AND record_kind = 'debt' AND status != 'settled'")
    .get(workspaceId) as { total: number };
  const debtLiabilityMinor = Number(debtRow.total);

  const instRow = db
    .prepare("SELECT COALESCE(SUM(installment_amount_minor * remaining_installments), 0) AS total FROM installments WHERE workspace_id = ? AND status = 'active'")
    .get(workspaceId) as { total: number };
  const installmentLiabilityMinor = Number(instRow.total);

  const totalAssetsMinor = liquidAssetsMinor + investmentMinor + fixedAssetsMinor;
  const totalLiabilitiesMinor = creditCardLiabilityMinor + debtLiabilityMinor + installmentLiabilityMinor;

  return {
    liquidAssetsMinor,
    investmentMinor,
    fixedAssetsMinor,
    totalAssetsMinor,
    creditCardLiabilityMinor,
    debtLiabilityMinor,
    installmentLiabilityMinor,
    totalLiabilitiesMinor,
    netWorthMinor: totalAssetsMinor - totalLiabilitiesMinor,
  };
}

export function getActivityStreakDays(workspaceId: number, db: DatabaseSync = getDb()): number {
  const rows = db
    .prepare(`
      SELECT DISTINCT substr(transaction_date, 1, 10) AS d
      FROM transactions
      WHERE workspace_id = ? AND deleted_at IS NULL
      ORDER BY d DESC
      LIMIT 60
    `)
    .all(workspaceId) as Array<{ d: string }>;
  return rows.length;
}

export function getFinancialReport(
  workspaceId: number,
  granularity: PeriodGranularity,
  monthKey?: string,
  customStart?: string,
  customEnd?: string,
  db: DatabaseSync = getDb()
) {
  const range = getPeriodRange(granularity, monthKey, customStart, customEnd);

  // Strictly exclude transfer & balance_adjustment from consolidated income/expense.
  const sumRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN transaction_type = 'income' THEN amount_minor ELSE 0 END), 0) AS income_minor,
        COALESCE(SUM(CASE WHEN transaction_type = 'expense' THEN amount_minor ELSE 0 END), 0) AS expense_minor,
        COUNT(CASE WHEN transaction_type IN ('income', 'expense') THEN 1 END) AS tx_count
      FROM transactions
      WHERE workspace_id = ? AND deleted_at IS NULL
        AND substr(transaction_date, 1, 10) BETWEEN ? AND ?
    `)
    .get(workspaceId, range.startDate, range.endDate) as { income_minor: number; expense_minor: number; tx_count: number };

  const prevRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN transaction_type = 'expense' THEN amount_minor ELSE 0 END), 0) AS expense_minor
      FROM transactions
      WHERE workspace_id = ? AND deleted_at IS NULL
        AND substr(transaction_date, 1, 10) BETWEEN ? AND ?
    `)
    .get(workspaceId, range.prevStart, range.prevEnd) as { expense_minor: number };

  const incomeMinor = Number(sumRow.income_minor);
  const expenseMinor = Number(sumRow.expense_minor);
  const prevExpenseMinor = Number(prevRow.expense_minor);
  const netFlowMinor = incomeMinor - expenseMinor;
  const savingsRate = incomeMinor > 0 ? Math.round((netFlowMinor / incomeMinor) * 1000) / 10 : 0;

  const budgetRow = db
    .prepare(`
      SELECT total_limit_minor FROM budgets
      WHERE workspace_id = ? AND status = 'active'
      ORDER BY start_date DESC LIMIT 1
    `)
    .get(workspaceId) as { total_limit_minor: number } | undefined;
  const budgetLimitMinor = budgetRow ? Number(budgetRow.total_limit_minor) : 0;
  const budgetUsedPercent = budgetLimitMinor > 0 ? Math.round((expenseMinor / budgetLimitMinor) * 1000) / 10 : 0;

  // Category breakdown (expenses)
  const catRows = db
    .prepare(`
      SELECT
        COALESCE(c.id, 0) AS category_id,
        COALESCE(c.name, 'Uncategorized') AS category_name,
        COALESCE(c.icon, 'category') AS category_icon,
        COALESCE(c.kind, 'need') AS category_kind,
        SUM(t.amount_minor) AS total_minor,
        COUNT(*) AS tx_count
      FROM transactions t
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      WHERE t.workspace_id = ? AND t.deleted_at IS NULL AND t.transaction_type = 'expense'
        AND substr(t.transaction_date, 1, 10) BETWEEN ? AND ?
      GROUP BY COALESCE(c.id, 0), COALESCE(c.name, 'Uncategorized'), COALESCE(c.icon, 'category'), COALESCE(c.kind, 'need')
      ORDER BY total_minor DESC
    `)
    .all(workspaceId, range.startDate, range.endDate) as Array<Record<string, unknown>>;

  const categories = catRows.map((c) => {
    const amountMinor = Number(c.total_minor);
    return {
      categoryId: Number(c.category_id),
      categoryName: String(c.category_name),
      categoryIcon: String(c.category_icon),
      kind: String(c.category_kind),
      amountMinor,
      txCount: Number(c.tx_count),
      sharePercent: expenseMinor > 0 ? Math.round((amountMinor / expenseMinor) * 1000) / 10 : 0,
    };
  });

  // Need vs Want breakdown
  const needTotal = categories.filter((c) => c.kind === 'need').reduce((a, b) => a + b.amountMinor, 0);
  const wantTotal = categories.filter((c) => c.kind !== 'need').reduce((a, b) => a + b.amountMinor, 0);

  // Daily cumulative series
  const dailyRows = db
    .prepare(`
      SELECT
        substr(transaction_date, 1, 10) AS day,
        SUM(CASE WHEN transaction_type = 'expense' THEN amount_minor ELSE 0 END) AS expense_minor,
        SUM(CASE WHEN transaction_type = 'income' THEN amount_minor ELSE 0 END) AS income_minor
      FROM transactions
      WHERE workspace_id = ? AND deleted_at IS NULL
        AND substr(transaction_date, 1, 10) BETWEEN ? AND ?
      GROUP BY substr(transaction_date, 1, 10)
      ORDER BY day ASC
    `)
    .all(workspaceId, range.startDate, range.endDate) as Array<{ day: string; expense_minor: number; income_minor: number }>;

  let cumExpense = 0;
  let cumIncome = 0;
  const dailySeries = dailyRows.map((d) => {
    cumExpense += Number(d.expense_minor);
    cumIncome += Number(d.income_minor);
    return {
      day: d.day,
      expenseMinor: Number(d.expense_minor),
      incomeMinor: Number(d.income_minor),
      cumulativeExpenseMinor: cumExpense,
      cumulativeIncomeMinor: cumIncome,
    };
  });

  // Monthly comparison (all recorded months in workspace)
  const monthlyRows = db
    .prepare(`
      SELECT
        substr(transaction_date, 1, 7) AS month,
        SUM(CASE WHEN transaction_type = 'income' THEN amount_minor ELSE 0 END) AS income_minor,
        SUM(CASE WHEN transaction_type = 'expense' THEN amount_minor ELSE 0 END) AS expense_minor
      FROM transactions
      WHERE workspace_id = ? AND deleted_at IS NULL
      GROUP BY substr(transaction_date, 1, 7)
      ORDER BY month ASC
      LIMIT 12
    `)
    .all(workspaceId) as Array<{ month: string; income_minor: number; expense_minor: number }>;

  // Upcoming scheduled bills (next 14 days from today or end of month)
  const upcomingRows = db
    .prepare(`
      SELECT r.id, r.title, r.amount_minor, r.next_execution_date, w.name AS wallet_name
      FROM recurring_transactions r
      JOIN wallets w ON w.id = r.wallet_id
      WHERE r.workspace_id = ? AND r.status = 'active'
      ORDER BY r.next_execution_date ASC
      LIMIT 5
    `)
    .all(workspaceId) as Array<{ id: number; title: string; amount_minor: number; next_execution_date: string; wallet_name: string }>;

  const forecastBillsMinor = upcomingRows.reduce((acc, r) => acc + Number(r.amount_minor), 0);
  const projectedTotalMinor = expenseMinor + forecastBillsMinor;

  // Emergency fund coverage from actual goals & monthly expense
  const efRow = db
    .prepare("SELECT COALESCE(SUM(current_amount_minor), 0) AS saved FROM savings_goals WHERE workspace_id = ? AND goal_type = 'emergency_fund' AND status = 'active'")
    .get(workspaceId) as { saved: number };
  const efSavedMinor = Number(efRow.saved);
  const monthlyBase = expenseMinor > 0 ? expenseMinor : prevExpenseMinor > 0 ? prevExpenseMinor : 5_000_000_00;
  const emergencyMonths = Math.round((efSavedMinor / monthlyBase) * 10) / 10;

  // Real data-driven Financial Health Score (0-100)
  let healthScore = 50;
  if (savingsRate >= 20) healthScore += 20;
  else if (savingsRate >= 10) healthScore += 12;
  else if (savingsRate > 0) healthScore += 5;
  else if (incomeMinor > 0) healthScore -= 15;

  if (budgetLimitMinor > 0 && expenseMinor <= budgetLimitMinor) healthScore += 15;
  else if (budgetLimitMinor > 0 && expenseMinor > budgetLimitMinor) healthScore -= 15;

  if (emergencyMonths >= 6) healthScore += 15;
  else if (emergencyMonths >= 3) healthScore += 10;
  healthScore = Math.max(0, Math.min(100, healthScore));

  // Real data-driven insights
  const insights: Array<{ title: string; detail: string; tone: 'neutral' | 'warning' | 'income' }> = [];
  if (categories.length > 0) {
    const top = categories[0];
    insights.push({
      title: 'Top spending category',
      detail: `${top.categoryName} accounts for ${top.sharePercent}% (${formatMoney(top.amountMinor, 'IDR')}) across ${top.txCount} transaction${top.txCount === 1 ? '' : 's'}.`,
      tone: top.sharePercent > 50 ? 'warning' : 'neutral',
    });
  }
  if (efSavedMinor > 0) {
    insights.push({
      title: 'Emergency fund coverage',
      detail: `Saved reserve covers roughly ${emergencyMonths} months at this period's spending pace (target: 6 months).`,
      tone: emergencyMonths >= 6 ? 'income' : 'warning',
    });
  }
  if (budgetLimitMinor > 0) {
    const diff = budgetLimitMinor - projectedTotalMinor;
    insights.push({
      title: 'Projected cycle position',
      detail:
        diff >= 0
          ? `With scheduled bills included (${formatMoney(forecastBillsMinor, 'IDR')}), you stay ${formatMoney(diff, 'IDR')} below your budget.`
          : `With scheduled bills included, projected spending exceeds your budget by ${formatMoney(Math.abs(diff), 'IDR')}.`,
      tone: diff >= 0 ? 'income' : 'warning',
    });
  }

  // Wallet breakdown
  const walletBreakdown = listWallets(workspaceId, db).map((w) => ({
    id: w.id,
    name: w.name,
    walletType: w.walletType,
    currencyCode: w.currencyCode,
    balanceMinor: w.currentBalanceMinor,
    convertedIdrMinor: w.convertedIdrMinor,
    includeInTotal: w.includeInTotal,
  }));

  const periodKey = granularity === 'month' && monthKey ? monthKey : range.startDate.slice(0, 7);
  const noteRow = db
    .prepare('SELECT content, updated_at FROM evaluation_notes WHERE workspace_id = ? AND period_key = ?')
    .get(workspaceId, periodKey) as { content: string; updated_at: string } | undefined;

  return {
    range,
    incomeMinor,
    expenseMinor,
    prevExpenseMinor,
    netFlowMinor,
    savingsRate,
    transactionCount: Number(sumRow.tx_count),
    budgetLimitMinor,
    budgetUsedPercent,
    budgetRemainingMinor: Math.max(0, budgetLimitMinor - expenseMinor),
    projectedTotalMinor,
    forecastBillsMinor,
    healthScore,
    emergencyMonths,
    categories,
    needVsWant: {
      needMinor: needTotal,
      wantMinor: wantTotal,
      needPercent: expenseMinor > 0 ? Math.round((needTotal / expenseMinor) * 1000) / 10 : 0,
      wantPercent: expenseMinor > 0 ? Math.round((wantTotal / expenseMinor) * 1000) / 10 : 0,
    },
    dailySeries,
    monthlyComparison: monthlyRows.map((m) => ({
      month: m.month,
      incomeMinor: Number(m.income_minor),
      expenseMinor: Number(m.expense_minor),
    })),
    upcomingBills: upcomingRows.map((u) => ({
      id: Number(u.id),
      title: u.title,
      amountMinor: Number(u.amount_minor),
      dueDate: u.next_execution_date,
      walletName: u.wallet_name,
    })),
    insights,
    walletBreakdown,
    netWorth: computeNetWorth(workspaceId, db),
    evaluationNote: noteRow ? { periodKey, content: noteRow.content, updatedAt: noteRow.updated_at } : { periodKey, content: '', updatedAt: '' },
  };
}
