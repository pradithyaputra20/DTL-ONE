import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { getMaintenanceTransactionById, roundQty } from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid transaction ID.', 400);

  const db = getDb();
  const tx = getMaintenanceTransactionById(db, auth.workspaceId, id);
  if (!tx) return fail('Transaction not found.', 404);
  return ok(tx);
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid transaction ID.', 400);

  const db = getDb();
  const tx = getMaintenanceTransactionById(db, auth.workspaceId, id);
  if (!tx) return fail('Transaction not found.', 404);

  const now = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    // Reverse inventory impact safely before deleting transaction.
    for (const item of tx.items) {
      if (!item.sparepartId) continue;
      const sp = db
        .prepare('SELECT current_stock FROM spareparts WHERE id = ? AND workspace_id = ?')
        .get(item.sparepartId, auth.workspaceId) as { current_stock: number } | undefined;
      if (!sp) continue;
      const reverted =
        tx.type === 'stock_in'
          ? roundQty(Math.max(0, Number(sp.current_stock) - item.quantity))
          : roundQty(Number(sp.current_stock) + item.quantity);
      db.prepare('UPDATE spareparts SET current_stock = ?, updated_at = ? WHERE id = ?').run(
        reverted,
        now,
        item.sparepartId
      );
    }
    db.prepare('DELETE FROM maintenance_transactions WHERE id = ? AND workspace_id = ?').run(
      id,
      auth.workspaceId
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return ok({ deleted: true }, 'Transaction deleted and stock reversed');
}
