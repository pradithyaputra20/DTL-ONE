import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin, resolveMinorAmount } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { todayJakartaISO } from '@/lib/finance/money';
import type { InstallmentRecord, RecurringRecord } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const db = await getDb();

  const recRows = await db.all<Record<string, unknown>>(
    `
      SELECT r.id, r.workspace_id, r.title, r.transaction_type, r.wallet_id, w.name AS wallet_name,
             r.category_id, c.name AS category_name, r.amount_minor, r.currency_code,
             r.frequency, r.interval_value, r.start_date, r.next_execution_date,
             r.confirmation_required, r.status
      FROM recurring_transactions r
      JOIN wallets w ON w.id = r.wallet_id
      LEFT JOIN transaction_categories c ON c.id = r.category_id
      WHERE r.workspace_id = ?
      ORDER BY CASE WHEN r.status = 'active' THEN 0 ELSE 1 END, r.next_execution_date ASC, r.id DESC
    `,
    auth.workspaceId
  );

  const recurring: RecurringRecord[] = recRows.map((r) => ({
    id: Number(r.id),
    workspaceId: Number(r.workspace_id),
    title: String(r.title),
    transactionType: r.transaction_type === 'income' ? 'income' : 'expense',
    walletId: Number(r.wallet_id),
    walletName: String(r.wallet_name),
    categoryId: r.category_id ? Number(r.category_id) : null,
    categoryName: r.category_name ? String(r.category_name) : null,
    amountMinor: Number(r.amount_minor),
    currencyCode: String(r.currency_code),
    frequency: String(r.frequency) as RecurringRecord['frequency'],
    intervalValue: Number(r.interval_value),
    startDate: String(r.start_date).slice(0, 10),
    nextExecutionDate: String(r.next_execution_date).slice(0, 10),
    confirmationRequired: Boolean(r.confirmation_required),
    status: r.status === 'paused' ? 'paused' : 'active',
  }));

  const instRows = await db.all<Record<string, unknown>>(
    `
      SELECT i.id, i.workspace_id, i.name, i.wallet_id, w.name AS wallet_name,
             i.principal_amount_minor, i.interest_rate, i.total_installments,
             i.installment_amount_minor, i.remaining_installments, i.start_date,
             i.due_day, i.status
      FROM installments i
      JOIN wallets w ON w.id = i.wallet_id
      WHERE i.workspace_id = ?
      ORDER BY CASE WHEN i.status = 'active' THEN 0 ELSE 1 END, i.due_day ASC, i.id DESC
    `,
    auth.workspaceId
  );

  const installments: InstallmentRecord[] = instRows.map((i) => ({
    id: Number(i.id),
    workspaceId: Number(i.workspace_id),
    name: String(i.name),
    walletId: Number(i.wallet_id),
    walletName: String(i.wallet_name),
    principalAmountMinor: Number(i.principal_amount_minor),
    interestRate: Number(i.interest_rate),
    totalInstallments: Number(i.total_installments),
    installmentAmountMinor: Number(i.installment_amount_minor),
    remainingInstallments: Number(i.remaining_installments),
    startDate: String(i.start_date).slice(0, 10),
    dueDay: Number(i.due_day),
    status: i.status === 'completed' ? 'completed' : 'active',
  }));

  return ok({ recurring, installments });
}

interface CreateRecurringBody {
  kind?: 'recurring' | 'installment';
  title?: string;
  transactionType?: 'income' | 'expense';
  walletId?: number;
  categoryId?: number | null;
  amount?: number;
  amountMinor?: number;
  currencyCode?: string;
  frequency?: 'daily' | 'weekly' | 'monthly' | 'yearly';
  intervalValue?: number;
  startDate?: string;
  nextExecutionDate?: string;
  confirmationRequired?: boolean;
  name?: string;
  principalAmount?: number;
  principalAmountMinor?: number;
  interestRate?: number;
  totalInstallments?: number;
  installmentAmount?: number;
  installmentAmountMinor?: number;
  remainingInstallments?: number;
  dueDay?: number;
}

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as CreateRecurringBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const kind = body.kind === 'installment' ? 'installment' : 'recurring';
  const walletId = Number(body.walletId ?? 0);
  if (!Number.isInteger(walletId) || walletId <= 0) {
    return fail('Valid walletId is required', 400);
  }

  const db = await getDb();
  const wallet = await db.get<{ id: number; currency_code: string }>(
    'SELECT id, currency_code FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1',
    walletId,
    auth.workspaceId
  );
  if (!wallet) return fail('Wallet not found in active workspace', 404);

  const now = new Date().toISOString();

  if (kind === 'installment') {
    const name = (body.name ?? body.title ?? '').trim();
    const principalMinor = resolveMinorAmount(body.principalAmountMinor, body.principalAmount) ?? 0;
    const interestRate = Number(body.interestRate ?? 0);
    const totalInstallments = Math.floor(Number(body.totalInstallments ?? 0));
    const resolvedInst = resolveMinorAmount(body.installmentAmountMinor, body.installmentAmount);
    const installmentMinor =
      resolvedInst !== undefined && resolvedInst > 0
        ? resolvedInst
        : totalInstallments > 0
          ? Math.round(principalMinor / totalInstallments)
          : 0;
    const remainingInstallments =
      body.remainingInstallments !== undefined
        ? Math.max(0, Math.min(totalInstallments, Math.floor(Number(body.remainingInstallments))))
        : totalInstallments;
    const startDate = (body.startDate ?? todayJakartaISO()).slice(0, 10);
    const dueDay = Math.max(1, Math.min(31, Math.floor(Number(body.dueDay ?? 5))));

    if (!name) return fail('Installment name is required', 400);
    if (!Number.isFinite(principalMinor) || principalMinor <= 0) {
      return fail('principalAmount must be greater than zero', 400);
    }
    if (!Number.isInteger(totalInstallments) || totalInstallments <= 0) {
      return fail('totalInstallments must be at least 1', 400);
    }
    if (!Number.isFinite(installmentMinor) || installmentMinor <= 0) {
      return fail('installmentAmount must be greater than zero', 400);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      return fail('Invalid startDate format (expected YYYY-MM-DD)', 400);
    }

    const status = remainingInstallments === 0 ? 'completed' : 'active';
    const res = await db.run(
      `
        INSERT INTO installments (
          workspace_id, name, wallet_id, principal_amount_minor, interest_rate,
          total_installments, installment_amount_minor, remaining_installments,
          start_date, due_day, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      auth.workspaceId,
      name,
      walletId,
      principalMinor,
      interestRate,
      totalInstallments,
      installmentMinor,
      remainingInstallments,
      startDate,
      dueDay,
      status,
      now
    );

    return ok({ id: Number(res.lastInsertRowid), kind: 'installment' }, 'Installment created', 201);
  }

  const title = (body.title ?? body.name ?? '').trim();
  const transactionType = body.transactionType === 'income' ? 'income' : 'expense';
  const amountMinor = resolveMinorAmount(body.amountMinor, body.amount) ?? 0;
  const allowedFreq = new Set(['daily', 'weekly', 'monthly', 'yearly']);
  const frequency = allowedFreq.has(body.frequency ?? '') ? body.frequency! : 'monthly';
  const intervalValue = Math.max(1, Math.floor(Number(body.intervalValue ?? 1)));
  const startDate = (body.startDate ?? todayJakartaISO()).slice(0, 10);
  const nextExecutionDate = (body.nextExecutionDate ?? startDate).slice(0, 10);
  const confirmationRequired = body.confirmationRequired === false ? 0 : 1;
  const categoryId = body.categoryId ? Number(body.categoryId) : null;
  const currencyCode = (body.currencyCode ?? wallet.currency_code ?? 'IDR').toUpperCase();

  if (!title) return fail('Recurring title is required', 400);
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
    return fail('amount must be greater than zero', 400);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(nextExecutionDate)) {
    return fail('Invalid date format (expected YYYY-MM-DD)', 400);
  }

  if (categoryId) {
    const cat = await db.get(
      'SELECT id FROM transaction_categories WHERE id = ? AND workspace_id = ?',
      categoryId,
      auth.workspaceId
    );
    if (!cat) return fail('Category not found in active workspace', 404);
  }

  const res = await db.run(
    `
      INSERT INTO recurring_transactions (
        workspace_id, title, transaction_type, wallet_id, category_id, amount_minor,
        currency_code, frequency, interval_value, start_date, next_execution_date,
        confirmation_required, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
    `,
    auth.workspaceId,
    title,
    transactionType,
    walletId,
    categoryId,
    amountMinor,
    currencyCode,
    frequency,
    intervalValue,
    startDate,
    nextExecutionDate,
    confirmationRequired,
    now
  );

  return ok({ id: Number(res.lastInsertRowid), kind: 'recurring' }, 'Recurring bill created', 201);
}
