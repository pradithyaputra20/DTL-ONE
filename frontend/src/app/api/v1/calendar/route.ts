import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { todayJakartaISO } from '@/lib/finance/money';
import { getVehicleCalendarEvents } from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const rawMonth = req.nextUrl.searchParams.get('month') ?? todayJakartaISO().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(rawMonth)) {
    return fail('Invalid month format (expected YYYY-MM)', 400);
  }

  const [year, monthNum] = rawMonth.split('-').map(Number);
  if (monthNum < 1 || monthNum > 12) return fail('Invalid month number', 400);

  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const monthStart = `${rawMonth}-01`;
  const monthEnd = `${rawMonth}-${String(daysInMonth).padStart(2, '0')}`;

  const db = await getDb();
  const vehicleEvents = await getVehicleCalendarEvents(db, auth.workspaceId, monthStart, monthEnd);

  // Admin accounts have Maintenance Center access only — return ZERO financial data.
  if (auth.user.role === 'admin') {
    return ok({
      month: rawMonth,
      daysInMonth,
      monthIncomeMinor: 0,
      monthExpenseMinor: 0,
      noSpendDays: 0,
      daily: [],
      recurringBills: [],
      debtDueDates: [],
      vehicleEvents,
    });
  }

  const dailyRows = await db.all(`
      SELECT
        substr(transaction_date, 1, 10) AS day,
        COALESCE(SUM(CASE WHEN transaction_type = 'income' THEN amount_minor ELSE 0 END), 0) AS income_minor,
        COALESCE(SUM(CASE WHEN transaction_type = 'expense' THEN amount_minor ELSE 0 END), 0) AS expense_minor,
        COUNT(*) AS count
      FROM transactions
      WHERE workspace_id = ? AND deleted_at IS NULL
        AND substr(transaction_date, 1, 10) BETWEEN ? AND ?
      GROUP BY substr(transaction_date, 1, 10)
      ORDER BY day ASC
    `, auth.workspaceId, monthStart, monthEnd) as Array<{
    day: string;
    income_minor: number;
    expense_minor: number;
    count: number;
  }>;

  const daily = dailyRows.map((d) => ({
    day: d.day,
    incomeMinor: Number(d.income_minor),
    expenseMinor: Number(d.expense_minor),
    count: Number(d.count),
  }));

  const recurringRows = await db.all(`
      SELECT r.id, r.title, r.transaction_type, r.amount_minor, r.currency_code,
             r.frequency, r.next_execution_date, r.status, w.name AS wallet_name
      FROM recurring_transactions r
      JOIN wallets w ON w.id = r.wallet_id
      WHERE r.workspace_id = ? AND r.status = 'active'
        AND substr(r.next_execution_date, 1, 10) BETWEEN ? AND ?
      ORDER BY r.next_execution_date ASC
    `, auth.workspaceId, monthStart, monthEnd) as Array<Record<string, unknown>>;

  const recurringBills = recurringRows.map((r) => ({
    id: Number(r.id),
    title: String(r.title),
    transactionType: String(r.transaction_type),
    amountMinor: Number(r.amount_minor),
    currencyCode: String(r.currency_code),
    frequency: String(r.frequency),
    dueDate: String(r.next_execution_date).slice(0, 10),
    walletName: String(r.wallet_name),
  }));

  const debtRows = await db.all(`
      SELECT id, record_kind, counterparty_name, outstanding_amount_minor, due_date, status
      FROM debts
      WHERE workspace_id = ? AND status != 'settled' AND due_date IS NOT NULL
        AND substr(due_date, 1, 10) BETWEEN ? AND ?
      ORDER BY due_date ASC
    `, auth.workspaceId, monthStart, monthEnd) as Array<Record<string, unknown>>;

  const debtDueDates = debtRows.map((d) => ({
    id: Number(d.id),
    recordKind: String(d.record_kind),
    counterpartyName: String(d.counterparty_name),
    outstandingAmountMinor: Number(d.outstanding_amount_minor),
    dueDate: String(d.due_date).slice(0, 10),
    status: String(d.status),
  }));

  const today = todayJakartaISO();
  const currentMonth = today.slice(0, 7);
  let elapsedDays = 0;
  if (rawMonth < currentMonth) {
    elapsedDays = daysInMonth;
  } else if (rawMonth === currentMonth) {
    elapsedDays = Number(today.slice(8, 10));
  }

  const spendDaySet = new Set(
    daily.filter((d) => d.expenseMinor > 0 && d.day <= (rawMonth === currentMonth ? today : monthEnd)).map((d) => d.day)
  );
  const noSpendDays = Math.max(0, elapsedDays - spendDaySet.size);

  const monthIncomeMinor = daily.reduce((acc, d) => acc + d.incomeMinor, 0);
  const monthExpenseMinor = daily.reduce((acc, d) => acc + d.expenseMinor, 0);

  return ok({
    month: rawMonth,
    daysInMonth,
    monthIncomeMinor,
    monthExpenseMinor,
    noSpendDays,
    daily,
    recurringBills,
    debtDueDates,
    vehicleEvents,
  });
}
