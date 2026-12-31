import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireSuperAdmin } from '@/lib/api/http';
import { reconcileWalletBalance } from '@/lib/finance/ledger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, context: RouteContext) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const walletId = parseIntId(id);
  if (!walletId) return fail('Invalid wallet id', 400);

  try {
    const result = await reconcileWalletBalance(auth.workspaceId, walletId);
    return ok(
      result,
      result.corrected ? 'Wallet balance reconciled and updated' : 'Wallet balance already matches ledger'
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Wallet not found';
    return fail(message, 404);
  }
}
