import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin, resolveMinorAmount } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { todayJakartaISO } from '@/lib/finance/money';
import type { DebtRecord } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const kind = req.nextUrl.searchParams.get('kind');
  const clauses = ['workspace_id = ?'];
  const params: Array<string | number> = [auth.workspaceId];
  if (kind === 'debt' || kind === 'receivable') {
    clauses.push('record_kind = ?');
    params.push(kind);
  }

  const db = await getDb();
  const rows = await db.all<Record<string, unknown>>(
    `
      SELECT id, workspace_id, record_kind, counterparty_name, principal_amount_minor,
             outstanding_amount_minor, interest_rate, start_date, due_date, status, notes, created_at
      FROM debts
      WHERE ${clauses.join(' AND ')}
      ORDER BY CASE WHEN status = 'overdue' THEN 0 WHEN status = 'active' THEN 1 ELSE 2 END,
               due_date IS NULL ASC, due_date ASC, id DESC
    `,
    ...params
  );

  const today = todayJakartaISO();
  const records: DebtRecord[] = [];
  for (const r of rows) {
    const id = Number(r.id);
    const dueDate = r.due_date ? String(r.due_date).slice(0, 10) : null;
    const rawStatus = String(r.status);
    const status: DebtRecord['status'] =
      rawStatus === 'settled'
        ? 'settled'
        : dueDate && dueDate < today
          ? 'overdue'
          : 'active';

    const payRows = await db.all<Record<string, unknown>>(
      `
        SELECT p.id, p.amount_minor, p.payment_date, p.wallet_id, w.name AS wallet_name, p.notes
        FROM debt_payments p
        LEFT JOIN wallets w ON w.id = p.wallet_id
        WHERE p.debt_id = ?
        ORDER BY p.payment_date DESC, p.id DESC
      `,
      id
    );

    const payments = payRows.map((p) => ({
      id: Number(p.id),
      amountMinor: Number(p.amount_minor),
      paymentDate: String(p.payment_date).slice(0, 10),
      walletId: Number(p.wallet_id),
      walletName: p.wallet_name ? String(p.wallet_name) : 'Wallet',
      notes: p.notes ? String(p.notes) : null,
    }));

    records.push({
      id,
      workspaceId: Number(r.workspace_id),
      recordKind: r.record_kind === 'receivable' ? 'receivable' : 'debt',
      counterpartyName: String(r.counterparty_name),
      principalAmountMinor: Number(r.principal_amount_minor),
      outstandingAmountMinor: Number(r.outstanding_amount_minor),
      interestRate: Number(r.interest_rate),
      startDate: String(r.start_date).slice(0, 10),
      dueDate,
      status,
      notes: r.notes ? String(r.notes) : null,
      payments,
    });
  }

  return ok(records);
}

interface CreateDebtBody {
  recordKind?: 'debt' | 'receivable';
  counterpartyName?: string;
  principalAmount?: number;
  principalAmountMinor?: number;
  outstandingAmount?: number;
  outstandingAmountMinor?: number;
  interestRate?: number;
  startDate?: string;
  dueDate?: string | null;
  notes?: string | null;
}

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as CreateDebtBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const recordKind: 'debt' | 'receivable' = body.recordKind === 'receivable' ? 'receivable' : 'debt';
  const counterpartyName = (body.counterpartyName ?? '').trim();
  const principalMinor = resolveMinorAmount(body.principalAmountMinor, body.principalAmount) ?? 0;
  const resolvedOutstanding = resolveMinorAmount(body.outstandingAmountMinor, body.outstandingAmount);
  const outstandingMinor = resolvedOutstanding !== undefined ? resolvedOutstanding : principalMinor;
  const interestRate = Number(body.interestRate ?? 0);
  const startDate = (body.startDate ?? todayJakartaISO()).slice(0, 10);
  const dueDate = body.dueDate ? String(body.dueDate).slice(0, 10) : null;
  const notes = body.notes ? String(body.notes).trim().slice(0, 500) : null;

  if (!counterpartyName) return fail('Counterparty name is required', 400);
  if (!Number.isFinite(principalMinor) || principalMinor <= 0) {
    return fail('principalAmount must be greater than zero', 400);
  }
  if (!Number.isFinite(outstandingMinor) || outstandingMinor < 0) {
    return fail('outstandingAmount cannot be negative', 400);
  }
  if (!Number.isFinite(interestRate) || interestRate < 0) {
    return fail('interestRate cannot be negative', 400);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    return fail('Invalid startDate format (expected YYYY-MM-DD)', 400);
  }
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    return fail('Invalid dueDate format (expected YYYY-MM-DD)', 400);
  }

  const status = outstandingMinor === 0 ? 'settled' : 'active';
  const now = new Date().toISOString();

  const db = await getDb();
  const res = await db.run(
    `
      INSERT INTO debts (
        workspace_id, record_kind, counterparty_name, principal_amount_minor,
        outstanding_amount_minor, interest_rate, start_date, due_date, status, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    auth.workspaceId,
    recordKind,
    counterpartyName,
    principalMinor,
    outstandingMinor,
    interestRate,
    startDate,
    dueDate,
    status,
    notes,
    now
  );

  return ok({ id: Number(res.lastInsertRowid) }, recordKind === 'debt' ? 'Debt created' : 'Receivable created', 201);
}
