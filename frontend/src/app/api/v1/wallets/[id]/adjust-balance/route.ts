import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireSuperAdmin } from '@/lib/api/http';
import { createBalanceAdjustment } from '@/lib/finance/ledger';
import { todayJakartaISO, toMinor } from '@/lib/finance/money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, context: RouteContext) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const walletId = parseIntId(id);
  if (!walletId) return fail('Invalid wallet id', 400);

  const body = (await req.json().catch(() => null)) as {
    direction?: unknown;
    amount?: unknown;
    reason?: unknown;
    date?: unknown;
  } | null;

  const direction = body?.direction === 'increase' || body?.direction === 'decrease' ? body.direction : null;
  const amount = Number(body?.amount);
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  const rawDate = typeof body?.date === 'string' && body.date.trim() ? body.date.trim() : `${todayJakartaISO()}T12:00:00+07:00`;

  if (!direction) return fail("Direction must be 'increase' or 'decrease'", 400);
  if (!Number.isFinite(amount) || amount <= 0) return fail('Amount must be greater than zero', 400);
  if (!reason) return fail('A reason is required for balance adjustments', 400);

  try {
    const result = await createBalanceAdjustment({
      workspaceId: auth.workspaceId,
      userId: auth.user.id,
      walletId,
      direction,
      amountMinor: toMinor(amount),
      reason,
      adjustmentDate: rawDate,
    });
    return ok(result, 'Balance adjusted', 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to adjust balance';
    return fail(message, message.includes('not found') ? 404 : 400);
  }
}
