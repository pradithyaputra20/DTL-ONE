import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { getVehicleCalendarEvents } from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ date: string }> }) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const { date: rawDate } = await context.params;
  const date = rawDate.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return fail('Invalid date format (expected YYYY-MM-DD)', 400);
  }

  const db = getDb();

  const txRows = db
    .prepare(`
      SELECT t.id, t.public_id, t.transaction_number, t.transaction_type,
             t.transfer_direction, t.adjustment_direction, t.description,
             t.amount_minor, t.currency_code, t.transaction_date, t.notes, t.status,
             t.wallet_id, w.name AS wallet_name,
             t.category_id, c.name AS category_name, c.icon AS category_icon
      FROM transactions t
      JOIN wallets w ON w.id = t.wallet_id
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      WHERE t.workspace_id = ? AND t.deleted_at IS NULL
        AND substr(t.transaction_date, 1, 10) = ?
      ORDER BY t.transaction_date DESC, t.id DESC
    `)
    .all(auth.workspaceId, date) as Array<Record<string, unknown>>;

  const transactions = txRows.map((t) => ({
    id: Number(t.id),
    publicId: String(t.public_id),
    transactionNumber: String(t.transaction_number),
    transactionType: String(t.transaction_type),
    transferDirection: t.transfer_direction ? String(t.transfer_direction) : null,
    adjustmentDirection: t.adjustment_direction ? String(t.adjustment_direction) : null,
    description: String(t.description),
    amountMinor: Number(t.amount_minor),
    currencyCode: String(t.currency_code),
    transactionDate: String(t.transaction_date),
    notes: t.notes ? String(t.notes) : null,
    status: String(t.status),
    walletId: Number(t.wallet_id),
    walletName: String(t.wallet_name),
    categoryId: t.category_id ? Number(t.category_id) : null,
    categoryName: t.category_name ? String(t.category_name) : null,
    categoryIcon: t.category_icon ? String(t.category_icon) : null,
  }));

  const recurringRows = db
    .prepare(`
      SELECT r.id, r.title, r.transaction_type, r.amount_minor, r.currency_code,
             r.frequency, r.next_execution_date, w.name AS wallet_name
      FROM recurring_transactions r
      JOIN wallets w ON w.id = r.wallet_id
      WHERE r.workspace_id = ? AND r.status = 'active'
        AND substr(r.next_execution_date, 1, 10) = ?
      ORDER BY r.id ASC
    `)
    .all(auth.workspaceId, date) as Array<Record<string, unknown>>;

  const debtRows = db
    .prepare(`
      SELECT id, record_kind, counterparty_name, outstanding_amount_minor, due_date, status
      FROM debts
      WHERE workspace_id = ? AND status != 'settled' AND due_date IS NOT NULL
        AND substr(due_date, 1, 10) = ?
      ORDER BY id ASC
    `)
    .all(auth.workspaceId, date) as Array<Record<string, unknown>>;

  const dayNum = Number(date.slice(8, 10));
  const installmentRows = db
    .prepare(`
      SELECT i.id, i.name, i.installment_amount_minor, i.remaining_installments, i.due_day, w.name AS wallet_name
      FROM installments i
      JOIN wallets w ON w.id = i.wallet_id
      WHERE i.workspace_id = ? AND i.status = 'active' AND i.due_day = ?
    `)
    .all(auth.workspaceId, dayNum) as Array<Record<string, unknown>>;

  const bills = [
    ...recurringRows.map((r) => ({
      kind: 'recurring' as const,
      id: Number(r.id),
      title: String(r.title),
      transactionType: String(r.transaction_type),
      amountMinor: Number(r.amount_minor),
      currencyCode: String(r.currency_code),
      walletName: String(r.wallet_name),
      dueDate: String(r.next_execution_date).slice(0, 10),
    })),
    ...debtRows.map((d) => ({
      kind: 'debt' as const,
      id: Number(d.id),
      title: String(d.counterparty_name),
      transactionType: d.record_kind === 'receivable' ? 'debt_receipt' : 'debt_payment',
      amountMinor: Number(d.outstanding_amount_minor),
      currencyCode: auth.user.defaultCurrency,
      walletName: null,
      dueDate: String(d.due_date).slice(0, 10),
    })),
    ...installmentRows.map((i) => ({
      kind: 'installment' as const,
      id: Number(i.id),
      title: String(i.name),
      transactionType: 'expense',
      amountMinor: Number(i.installment_amount_minor),
      currencyCode: auth.user.defaultCurrency,
      walletName: String(i.wallet_name),
      dueDate: date,
      remainingInstallments: Number(i.remaining_installments),
    })),
  ];

  const incomeMinor = transactions
    .filter((t) => t.transactionType === 'income')
    .reduce((acc, t) => acc + t.amountMinor, 0);
  const expenseMinor = transactions
    .filter((t) => t.transactionType === 'expense')
    .reduce((acc, t) => acc + t.amountMinor, 0);
  const vehicleEvents = getVehicleCalendarEvents(db, auth.workspaceId, date, date);

  return ok({
    date,
    incomeMinor,
    expenseMinor,
    transactions,
    bills,
    vehicleEvents,
  });
}
