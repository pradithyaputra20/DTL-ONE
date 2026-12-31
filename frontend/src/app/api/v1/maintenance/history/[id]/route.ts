import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { getMaintenanceTransactionById, roundQty } from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid transaction ID.', 400);

  const db = await getDb();
  const tx = await getMaintenanceTransactionById(db, auth.workspaceId, id);
  if (!tx) return fail('Transaction not found.', 404);
  return ok(tx);
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid transaction ID.', 400);

  const db = await getDb();
  const record = await getMaintenanceTransactionById(db, auth.workspaceId, id);
  if (!record) return fail('Transaction not found.', 404);

  const now = new Date().toISOString();
  await db.transaction(async (tx) => {
    for (const item of record.items) {
      if (!item.sparepartId) continue;
      const sp = await tx.get<{ current_stock: number }>(
        'SELECT current_stock FROM spareparts WHERE id = ? AND workspace_id = ?',
        item.sparepartId,
        auth.workspaceId
      );
      if (!sp) continue;
      const reverted =
        record.type === 'stock_in'
          ? roundQty(Math.max(0, Number(sp.current_stock) - item.quantity))
          : roundQty(Number(sp.current_stock) + item.quantity);
      await tx.run('UPDATE spareparts SET current_stock = ?, updated_at = ? WHERE id = ?', reverted, now, item.sparepartId);
    }
    await tx.run('DELETE FROM maintenance_transactions WHERE id = ? AND workspace_id = ?', id, auth.workspaceId);
  });

  return ok({ deleted: true }, 'Transaction deleted and stock reversed');
}
