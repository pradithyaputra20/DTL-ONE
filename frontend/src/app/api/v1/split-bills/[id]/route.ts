import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { toMinor } from '@/lib/finance/money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface PatchSplitBillBody {
  participantId?: number;
  settled?: boolean;
  paidAmount?: number;
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const splitBillId = parseIntId(rawId);
  if (!splitBillId) return fail('Invalid split bill ID', 400);

  const body = (await req.json().catch(() => null)) as PatchSplitBillBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const participantId = Number(body.participantId ?? 0);
  if (!Number.isInteger(participantId) || participantId <= 0) {
    return fail('Valid participantId is required', 400);
  }

  const db = getDb();
  const bill = db
    .prepare('SELECT id FROM split_bills WHERE id = ? AND workspace_id = ?')
    .get(splitBillId, auth.workspaceId);
  if (!bill) return fail('Split bill not found', 404);

  const participant = db
    .prepare(`
      SELECT id, share_amount_minor
      FROM split_bill_participants
      WHERE id = ? AND split_bill_id = ?
    `)
    .get(participantId, splitBillId) as { id: number; share_amount_minor: number } | undefined;
  if (!participant) return fail('Participant not found', 404);

  const shareMinor = Number(participant.share_amount_minor);
  let paidMinor: number;
  let settlementStatus: 'unpaid' | 'partial' | 'settled';

  if (body.paidAmount !== undefined && Number.isFinite(Number(body.paidAmount))) {
    paidMinor = Math.max(0, Math.min(shareMinor, toMinor(Number(body.paidAmount))));
    settlementStatus = paidMinor >= shareMinor ? 'settled' : paidMinor > 0 ? 'partial' : 'unpaid';
  } else {
    const settled = Boolean(body.settled);
    paidMinor = settled ? shareMinor : 0;
    settlementStatus = settled ? 'settled' : 'unpaid';
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      UPDATE split_bill_participants
      SET paid_amount_minor = ?, settlement_status = ?
      WHERE id = ? AND split_bill_id = ?
    `).run(paidMinor, settlementStatus, participantId, splitBillId);

    const remaining = db
      .prepare("SELECT COUNT(*) AS cnt FROM split_bill_participants WHERE split_bill_id = ? AND settlement_status != 'settled'")
      .get(splitBillId) as { cnt: number };
    const parentStatus = Number(remaining.cnt) === 0 ? 'settled' : 'open';

    db.prepare('UPDATE split_bills SET status = ? WHERE id = ? AND workspace_id = ?').run(
      parentStatus,
      splitBillId,
      auth.workspaceId
    );
    db.exec('COMMIT');

    return ok(
      { id: splitBillId, participantId, paidAmountMinor: paidMinor, settlementStatus, status: parentStatus },
      'Participant updated'
    );
  } catch (err) {
    db.exec('ROLLBACK');
    return fail(err instanceof Error ? err.message : 'Failed to update split bill', 500);
  }
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const splitBillId = parseIntId(rawId);
  if (!splitBillId) return fail('Invalid split bill ID', 400);

  const db = getDb();
  const res = db
    .prepare('DELETE FROM split_bills WHERE id = ? AND workspace_id = ?')
    .run(splitBillId, auth.workspaceId);

  if (Number(res.changes) === 0) return fail('Split bill not found', 404);
  return ok({ id: splitBillId }, 'Split bill deleted');
}
