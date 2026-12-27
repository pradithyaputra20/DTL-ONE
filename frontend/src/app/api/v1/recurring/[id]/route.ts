import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { createTransaction } from '@/lib/finance/ledger';
import { todayJakartaISO } from '@/lib/finance/money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function advanceDate(isoDate: string, frequency: string, intervalValue: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const step = Math.max(1, intervalValue);
  if (frequency === 'daily') {
    const dt = new Date(Date.UTC(y, m - 1, d + step));
    return dt.toISOString().slice(0, 10);
  }
  if (frequency === 'weekly') {
    const dt = new Date(Date.UTC(y, m - 1, d + 7 * step));
    return dt.toISOString().slice(0, 10);
  }
  if (frequency === 'yearly') {
    const ny = y + step;
    const maxDay = new Date(Date.UTC(ny, m, 0)).getUTCDate();
    return `${ny}-${String(m).padStart(2, '0')}-${String(Math.min(d, maxDay)).padStart(2, '0')}`;
  }
  // Monthly (default): clamp day to target month length.
  const target = new Date(Date.UTC(y, m - 1 + step, 1));
  const ny = target.getUTCFullYear();
  const nm = target.getUTCMonth() + 1;
  const maxDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, maxDay)).padStart(2, '0')}`;
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const itemId = parseIntId(rawId);
  if (!itemId) return fail('Invalid ID', 400);

  const body = (await req.json().catch(() => null)) as { action?: string; date?: string } | null;
  if (!body) return fail('Invalid JSON body', 400);

  const action = body.action;
  const execDate = (body.date ?? todayJakartaISO()).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(execDate)) {
    return fail('Invalid date format (expected YYYY-MM-DD)', 400);
  }

  const db = getDb();

  if (action === 'execute') {
    const rec = db
      .prepare(`
        SELECT id, title, transaction_type, wallet_id, category_id, amount_minor,
               frequency, interval_value, next_execution_date, status
        FROM recurring_transactions
        WHERE id = ? AND workspace_id = ?
      `)
      .get(itemId, auth.workspaceId) as Record<string, unknown> | undefined;

    if (!rec) return fail('Recurring item not found', 404);

    let txId: number;
    try {
      const tx = createTransaction(
        {
          workspaceId: auth.workspaceId,
          userId: auth.user.id,
          walletId: Number(rec.wallet_id),
          transactionType: rec.transaction_type === 'income' ? 'income' : 'expense',
          categoryId: rec.category_id ? Number(rec.category_id) : null,
          description: String(rec.title),
          amountMinor: Number(rec.amount_minor),
          transactionDate: `${execDate}T12:00:00+07:00`,
          notes: 'Executed from recurring schedule',
        },
        db
      );
      txId = tx.id;
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Failed to execute recurring transaction', 400);
    }

    const nextDate = advanceDate(
      String(rec.next_execution_date),
      String(rec.frequency),
      Number(rec.interval_value)
    );
    db.prepare('UPDATE recurring_transactions SET next_execution_date = ? WHERE id = ? AND workspace_id = ?').run(
      nextDate,
      itemId,
      auth.workspaceId
    );

    return ok({ id: itemId, transactionId: txId, nextExecutionDate: nextDate }, 'Recurring transaction executed');
  }

  if (action === 'pay_installment') {
    const inst = db
      .prepare(`
        SELECT id, name, wallet_id, installment_amount_minor, remaining_installments, status
        FROM installments
        WHERE id = ? AND workspace_id = ?
      `)
      .get(itemId, auth.workspaceId) as Record<string, unknown> | undefined;

    if (!inst) return fail('Installment not found', 404);
    const remaining = Number(inst.remaining_installments);
    if (inst.status === 'completed' || remaining <= 0) {
      return fail('Installment is already completed', 400);
    }

    const catRow = db
      .prepare("SELECT id FROM transaction_categories WHERE workspace_id = ? AND type = 'expense' AND name = 'Bills & Transit' LIMIT 1")
      .get(auth.workspaceId) as { id: number } | undefined;

    let txId: number;
    try {
      const tx = createTransaction(
        {
          workspaceId: auth.workspaceId,
          userId: auth.user.id,
          walletId: Number(inst.wallet_id),
          transactionType: 'expense',
          categoryId: catRow ? Number(catRow.id) : null,
          description: `Installment: ${String(inst.name)}`,
          amountMinor: Number(inst.installment_amount_minor),
          transactionDate: `${execDate}T12:00:00+07:00`,
          notes: `Installment payment (${remaining} remaining before payment)`,
        },
        db
      );
      txId = tx.id;
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Failed to post installment payment', 400);
    }

    const nextRemaining = remaining - 1;
    const nextStatus = nextRemaining === 0 ? 'completed' : 'active';
    db.prepare('UPDATE installments SET remaining_installments = ?, status = ? WHERE id = ? AND workspace_id = ?').run(
      nextRemaining,
      nextStatus,
      itemId,
      auth.workspaceId
    );

    return ok(
      { id: itemId, transactionId: txId, remainingInstallments: nextRemaining, status: nextStatus },
      'Installment payment recorded'
    );
  }

  return fail('Unsupported action (expected execute or pay_installment)', 400);
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const itemId = parseIntId(rawId);
  if (!itemId) return fail('Invalid ID', 400);

  const body = (await req.json().catch(() => null)) as { status?: string; kind?: string } | null;
  if (!body) return fail('Invalid JSON body', 400);

  const kind = body.kind ?? req.nextUrl.searchParams.get('kind') ?? 'recurring';
  const db = getDb();

  if (kind === 'installment') {
    const status = body.status === 'completed' ? 'completed' : 'active';
    const res = db
      .prepare('UPDATE installments SET status = ? WHERE id = ? AND workspace_id = ?')
      .run(status, itemId, auth.workspaceId);
    if (Number(res.changes) === 0) return fail('Installment not found', 404);
    return ok({ id: itemId, status }, 'Installment status updated');
  }

  if (body.status !== 'active' && body.status !== 'paused') {
    return fail('Status must be active or paused', 400);
  }

  const res = db
    .prepare('UPDATE recurring_transactions SET status = ? WHERE id = ? AND workspace_id = ?')
    .run(body.status, itemId, auth.workspaceId);
  if (Number(res.changes) === 0) return fail('Recurring item not found', 404);
  return ok({ id: itemId, status: body.status }, 'Recurring status updated');
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const itemId = parseIntId(rawId);
  if (!itemId) return fail('Invalid ID', 400);

  const kind = req.nextUrl.searchParams.get('kind') ?? 'recurring';
  const db = getDb();

  if (kind === 'installment') {
    const res = db
      .prepare('DELETE FROM installments WHERE id = ? AND workspace_id = ?')
      .run(itemId, auth.workspaceId);
    if (Number(res.changes) === 0) return fail('Installment not found', 404);
    return ok({ id: itemId, kind: 'installment' }, 'Installment deleted');
  }

  const res = db
    .prepare('DELETE FROM recurring_transactions WHERE id = ? AND workspace_id = ?')
    .run(itemId, auth.workspaceId);
  if (Number(res.changes) === 0) return fail('Recurring item not found', 404);
  return ok({ id: itemId, kind: 'recurring' }, 'Recurring item deleted');
}
