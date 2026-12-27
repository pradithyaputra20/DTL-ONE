import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { createTransaction } from '@/lib/finance/ledger';
import { todayJakartaISO, toMinor } from '@/lib/finance/money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface ContributionBody {
  walletId?: number | null;
  amount?: number;
  direction?: 'deposit' | 'withdraw';
  date?: string;
  notes?: string | null;
  recordTransaction?: boolean;
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const goalId = parseIntId(rawId);
  if (!goalId) return fail('Invalid goal ID', 400);

  const body = (await req.json().catch(() => null)) as ContributionBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const amount = Number(body.amount ?? 0);
  const direction: 'deposit' | 'withdraw' = body.direction === 'withdraw' ? 'withdraw' : 'deposit';
  const date = (body.date ?? todayJakartaISO()).slice(0, 10);
  const notes = body.notes ? String(body.notes).trim().slice(0, 500) : null;
  const walletId = body.walletId ? Number(body.walletId) : null;
  const shouldPostTx = body.recordTransaction !== false && walletId !== null && Number.isInteger(walletId) && walletId > 0;

  if (!Number.isFinite(amount) || amount <= 0) {
    return fail('Contribution amount must be greater than zero', 400);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return fail('Invalid date format (expected YYYY-MM-DD)', 400);
  }

  const db = getDb();
  const goal = db
    .prepare(`
      SELECT id, name, target_amount_minor, current_amount_minor, status
      FROM savings_goals
      WHERE id = ? AND workspace_id = ?
    `)
    .get(goalId, auth.workspaceId) as
    | { id: number; name: string; target_amount_minor: number; current_amount_minor: number; status: string }
    | undefined;

  if (!goal) return fail('Goal not found', 404);

  const amountMinor = toMinor(amount);
  if (direction === 'withdraw' && amountMinor > Number(goal.current_amount_minor)) {
    return fail('Withdrawal amount exceeds current goal balance', 400);
  }

  let validatedWalletId: number | null = null;
  if (walletId) {
    const w = db
      .prepare('SELECT id FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1')
      .get(walletId, auth.workspaceId) as { id: number } | undefined;
    if (!w) return fail('Selected wallet not found in active workspace', 404);
    validatedWalletId = Number(w.id);
  }

  let transactionId: number | null = null;
  if (shouldPostTx && validatedWalletId) {
    const txType = direction === 'deposit' ? 'expense' : 'income';
    const catRow = db
      .prepare('SELECT id FROM transaction_categories WHERE workspace_id = ? AND type = ? ORDER BY is_default DESC, id ASC LIMIT 1')
      .get(auth.workspaceId, txType) as { id: number } | undefined;
    try {
      const tx = createTransaction(
        {
          workspaceId: auth.workspaceId,
          userId: auth.user.id,
          walletId: validatedWalletId,
          transactionType: txType,
          categoryId: catRow ? Number(catRow.id) : null,
          description: direction === 'deposit' ? `Goal deposit: ${goal.name}` : `Goal withdrawal: ${goal.name}`,
          amountMinor,
          transactionDate: `${date}T12:00:00+07:00`,
          notes: notes ?? `Savings goal ${direction}`,
        },
        db
      );
      transactionId = tx.id;
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Failed to post linked transaction', 400);
    }
  }

  const nextMinor =
    direction === 'deposit'
      ? Number(goal.current_amount_minor) + amountMinor
      : Number(goal.current_amount_minor) - amountMinor;
  const nextStatus =
    goal.status === 'archived'
      ? 'archived'
      : nextMinor >= Number(goal.target_amount_minor)
        ? 'completed'
        : 'active';
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      INSERT INTO savings_contributions (
        goal_id, wallet_id, amount_minor, direction, contribution_date, notes, transaction_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(goalId, validatedWalletId, amountMinor, direction, date, notes, transactionId, now);

    db.prepare('UPDATE savings_goals SET current_amount_minor = ?, status = ? WHERE id = ? AND workspace_id = ?').run(
      nextMinor,
      nextStatus,
      goalId,
      auth.workspaceId
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    return fail(err instanceof Error ? err.message : 'Failed to save contribution', 500);
  }

  const targetMinor = Number(goal.target_amount_minor);
  const percentage = targetMinor > 0 ? Math.min(100, Math.round((nextMinor / targetMinor) * 1000) / 10) : 0;

  return ok(
    {
      goalId,
      currentAmountMinor: nextMinor,
      status: nextStatus,
      percentage,
      transactionId,
    },
    direction === 'deposit' ? 'Contribution recorded' : 'Withdrawal recorded',
    201
  );
}
