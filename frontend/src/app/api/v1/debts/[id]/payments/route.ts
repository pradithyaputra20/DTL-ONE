import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireSuperAdmin, resolveMinorAmount } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { createTransaction } from '@/lib/finance/ledger';
import { todayJakartaISO } from '@/lib/finance/money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface PaymentBody {
  walletId?: number;
  amount?: number;
  amountMinor?: number;
  date?: string;
  notes?: string | null;
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const debtId = parseIntId(rawId);
  if (!debtId) return fail('Invalid debt ID', 400);

  const body = (await req.json().catch(() => null)) as PaymentBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const walletId = Number(body.walletId ?? 0);
  const amountMinor = resolveMinorAmount(body.amountMinor, body.amount) ?? 0;
  const date = (body.date ?? todayJakartaISO()).slice(0, 10);
  const notes = body.notes ? String(body.notes).trim().slice(0, 500) : null;

  if (!Number.isInteger(walletId) || walletId <= 0) {
    return fail('Valid walletId is required', 400);
  }
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
    return fail('Payment amount must be greater than zero', 400);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return fail('Invalid payment date format (expected YYYY-MM-DD)', 400);
  }

  const db = await getDb();
  const debt = await db.get<{
    id: number;
    record_kind: 'debt' | 'receivable';
    counterparty_name: string;
    outstanding_amount_minor: number;
    status: string;
  }>(
    `
      SELECT id, record_kind, counterparty_name, outstanding_amount_minor, status
      FROM debts
      WHERE id = ? AND workspace_id = ?
    `,
    debtId,
    auth.workspaceId
  );

  if (!debt) return fail('Debt record not found', 404);
  if (debt.status === 'settled' || Number(debt.outstanding_amount_minor) <= 0) {
    return fail('This record is already settled', 400);
  }

  const currentOutstanding = Number(debt.outstanding_amount_minor);
  if (amountMinor > currentOutstanding) {
    return fail('Payment amount exceeds outstanding balance', 400);
  }

  const wallet = await db.get('SELECT id FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1', walletId, auth.workspaceId);
  if (!wallet) return fail('Wallet not found in active workspace', 404);

  const txType = debt.record_kind === 'receivable' ? 'debt_receipt' : 'debt_payment';
  const desc =
    debt.record_kind === 'receivable'
      ? `Receivable collected: ${debt.counterparty_name}`
      : `Debt payment: ${debt.counterparty_name}`;

  const nextOutstanding = Math.max(0, currentOutstanding - amountMinor);
  const nextStatus = nextOutstanding === 0 ? 'settled' : 'active';
  const now = new Date().toISOString();

  try {
    const txId = await db.transaction(async (tx) => {
      const created = await createTransaction(
        {
          workspaceId: auth.workspaceId,
          userId: auth.user.id,
          walletId,
          transactionType: txType,
          categoryId: null,
          description: desc,
          amountMinor,
          transactionDate: `${date}T12:00:00+07:00`,
          notes: notes ?? desc,
        },
        tx
      );

      await tx.run(
        `
          INSERT INTO debt_payments (debt_id, amount_minor, payment_date, wallet_id, transaction_id, notes, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `,
        debtId,
        amountMinor,
        date,
        walletId,
        created.id,
        notes,
        now
      );

      await tx.run(
        'UPDATE debts SET outstanding_amount_minor = ?, status = ? WHERE id = ? AND workspace_id = ?',
        nextOutstanding,
        nextStatus,
        debtId,
        auth.workspaceId
      );

      return created.id;
    });

    return ok(
      {
        debtId,
        outstandingAmountMinor: nextOutstanding,
        status: nextStatus,
        transactionId: txId,
      },
      debt.record_kind === 'receivable' ? 'Receipt recorded' : 'Payment recorded',
      201
    );
  } catch (err) {
    return fail(err instanceof Error ? err.message : 'Failed to record payment', 400);
  }
}
