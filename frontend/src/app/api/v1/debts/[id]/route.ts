import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireSuperAdmin, resolveMinorAmount } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface UpdateDebtBody {
  counterpartyName?: string;
  principalAmount?: number;
  principalAmountMinor?: number;
  outstandingAmount?: number;
  outstandingAmountMinor?: number;
  interestRate?: number;
  startDate?: string;
  dueDate?: string | null;
  status?: 'active' | 'settled' | 'overdue';
  notes?: string | null;
}

export async function PUT(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const debtId = parseIntId(rawId);
  if (!debtId) return fail('Invalid debt ID', 400);

  const body = (await req.json().catch(() => null)) as UpdateDebtBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const db = await getDb();
  const existing = await db.get<Record<string, unknown>>(
    `
      SELECT id, counterparty_name, principal_amount_minor, outstanding_amount_minor,
             interest_rate, start_date, due_date, status, notes
      FROM debts
      WHERE id = ? AND workspace_id = ?
    `,
    debtId,
    auth.workspaceId
  );

  if (!existing) return fail('Debt record not found', 404);

  const counterpartyName =
    body.counterpartyName !== undefined ? body.counterpartyName.trim() : String(existing.counterparty_name);
  const resolvedPrincipal = resolveMinorAmount(body.principalAmountMinor, body.principalAmount);
  const principalMinor = resolvedPrincipal !== undefined ? resolvedPrincipal : Number(existing.principal_amount_minor);
  const resolvedOutstanding = resolveMinorAmount(body.outstandingAmountMinor, body.outstandingAmount);
  const outstandingMinor = resolvedOutstanding !== undefined ? resolvedOutstanding : Number(existing.outstanding_amount_minor);
  const interestRate = body.interestRate !== undefined ? Number(body.interestRate) : Number(existing.interest_rate);
  const startDate = body.startDate ? String(body.startDate).slice(0, 10) : String(existing.start_date).slice(0, 10);
  const dueDate =
    body.dueDate !== undefined
      ? body.dueDate
        ? String(body.dueDate).slice(0, 10)
        : null
      : existing.due_date
        ? String(existing.due_date).slice(0, 10)
        : null;
  const notes =
    body.notes !== undefined
      ? body.notes
        ? String(body.notes).trim().slice(0, 500)
        : null
      : existing.notes
        ? String(existing.notes)
        : null;

  if (!counterpartyName) return fail('Counterparty name cannot be empty', 400);
  if (!Number.isFinite(principalMinor) || principalMinor <= 0) {
    return fail('Principal amount must be greater than zero', 400);
  }
  if (!Number.isFinite(outstandingMinor) || outstandingMinor < 0) {
    return fail('Outstanding amount cannot be negative', 400);
  }

  let status = String(existing.status);
  if (body.status === 'active' || body.status === 'settled' || body.status === 'overdue') {
    status = body.status;
  } else if (outstandingMinor === 0) {
    status = 'settled';
  }

  await db.run(
    `
      UPDATE debts
      SET counterparty_name = ?, principal_amount_minor = ?, outstanding_amount_minor = ?,
          interest_rate = ?, start_date = ?, due_date = ?, status = ?, notes = ?
      WHERE id = ? AND workspace_id = ?
    `,
    counterpartyName,
    principalMinor,
    outstandingMinor,
    interestRate,
    startDate,
    dueDate,
    status,
    notes,
    debtId,
    auth.workspaceId
  );

  return ok({ id: debtId, status }, 'Debt record updated');
}

export const PATCH = PUT;

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const debtId = parseIntId(rawId);
  if (!debtId) return fail('Invalid debt ID', 400);

  const db = await getDb();
  const res = await db.run('DELETE FROM debts WHERE id = ? AND workspace_id = ?', debtId, auth.workspaceId);

  if (Number(res.changes) === 0) return fail('Debt record not found', 404);
  return ok({ id: debtId }, 'Debt record deleted');
}
