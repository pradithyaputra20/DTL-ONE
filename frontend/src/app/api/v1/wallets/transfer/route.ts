import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin } from '@/lib/api/http';
import { createTransfer } from '@/lib/finance/ledger';
import { todayJakartaISO, toMinor } from '@/lib/finance/money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as {
    sourceWalletId?: unknown;
    destinationWalletId?: unknown;
    amount?: unknown;
    destinationAmount?: unknown;
    exchangeRate?: unknown;
    fee?: unknown;
    date?: unknown;
    description?: unknown;
    notes?: unknown;
    idempotencyKey?: unknown;
  } | null;

  const sourceWalletId = Number(body?.sourceWalletId);
  const destinationWalletId = Number(body?.destinationWalletId);
  const amount = Number(body?.amount);
  const destinationAmountRaw = body?.destinationAmount !== undefined && body?.destinationAmount !== null && body?.destinationAmount !== ''
    ? Number(body.destinationAmount)
    : undefined;
  const exchangeRateRaw = body?.exchangeRate !== undefined && body?.exchangeRate !== null && body?.exchangeRate !== ''
    ? Number(body.exchangeRate)
    : undefined;
  const feeRaw = body?.fee !== undefined && body?.fee !== null && body?.fee !== ''
    ? Number(body.fee)
    : 0;

  if (!Number.isInteger(sourceWalletId) || sourceWalletId <= 0) {
    return fail('Valid sourceWalletId is required', 400);
  }
  if (!Number.isInteger(destinationWalletId) || destinationWalletId <= 0) {
    return fail('Valid destinationWalletId is required', 400);
  }
  if (sourceWalletId === destinationWalletId) {
    return fail('Source and destination wallets must be different', 400);
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return fail('Transfer amount must be greater than zero', 400);
  }
  if (destinationAmountRaw !== undefined && (!Number.isFinite(destinationAmountRaw) || destinationAmountRaw <= 0)) {
    return fail('Destination amount must be greater than zero', 400);
  }
  if (exchangeRateRaw !== undefined && (!Number.isFinite(exchangeRateRaw) || exchangeRateRaw <= 0)) {
    return fail('Exchange rate must be greater than zero', 400);
  }
  if (!Number.isFinite(feeRaw) || feeRaw < 0) {
    return fail('Transfer fee must be a non-negative number', 400);
  }

  const transferDate = typeof body?.date === 'string' && body.date.trim()
    ? body.date.trim()
    : `${todayJakartaISO()}T12:00:00+07:00`;
  const description = typeof body?.description === 'string' ? body.description.trim() : undefined;
  const notes = typeof body?.notes === 'string' ? body.notes.trim() || null : null;
  const idempotencyKey = typeof body?.idempotencyKey === 'string' && body.idempotencyKey.trim()
    ? body.idempotencyKey.trim()
    : null;

  try {
    const result = await createTransfer({
      workspaceId: auth.workspaceId,
      userId: auth.user.id,
      sourceWalletId,
      destinationWalletId,
      sourceAmountMinor: toMinor(amount),
      destinationAmountMinor: destinationAmountRaw !== undefined ? toMinor(destinationAmountRaw) : undefined,
      exchangeRate: exchangeRateRaw,
      transferFeeMinor: toMinor(feeRaw),
      transferDate,
      description,
      notes,
      idempotencyKey,
    });
    return ok(result, 'Transfer completed', 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Transfer failed';
    return fail(message, message.includes('not found') ? 404 : 400);
  }
}
