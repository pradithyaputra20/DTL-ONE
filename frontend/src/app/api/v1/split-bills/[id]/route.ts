import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireSuperAdmin, resolveMinorAmount } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface PatchSplitBillBody {
  participantId?: number;
  settled?: boolean;
  paidAmount?: number;
  paidAmountMinor?: number;
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSuperAdmin(req);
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

  const db = await getDb();
  const bill = await db.get('SELECT id FROM split_bills WHERE id = ? AND workspace_id = ?', splitBillId, auth.workspaceId);
  if (!bill) return fail('Split bill not found', 404);

  const participant = await db.get<{ id: number; share_amount_minor: number }>(
    `
      SELECT id, share_amount_minor
      FROM split_bill_participants
      WHERE id = ? AND split_bill_id = ?
    `,
    participantId,
    splitBillId
  );
  if (!participant) return fail('Participant not found', 404);

  const shareMinor = Number(participant.share_amount_minor);
  const resolvedPaid = resolveMinorAmount(body.paidAmountMinor, body.paidAmount);
  let paidMinor: number;
  let settlementStatus: 'unpaid' | 'partial' | 'settled';

  if (resolvedPaid !== undefined && Number.isFinite(resolvedPaid)) {
    paidMinor = Math.max(0, Math.min(shareMinor, resolvedPaid));
    settlementStatus = paidMinor >= shareMinor ? 'settled' : paidMinor > 0 ? 'partial' : 'unpaid';
  } else {
    const settled = Boolean(body.settled);
    paidMinor = settled ? shareMinor : 0;
    settlementStatus = settled ? 'settled' : 'unpaid';
  }

  try {
    const parentStatus = await db.transaction(async (tx) => {
      await tx.run(
        `
          UPDATE split_bill_participants
          SET paid_amount_minor = ?, settlement_status = ?
          WHERE id = ? AND split_bill_id = ?
        `,
        paidMinor,
        settlementStatus,
        participantId,
        splitBillId
      );

      const remaining = await tx.get<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM split_bill_participants WHERE split_bill_id = ? AND settlement_status != 'settled'",
        splitBillId
      );
      const nextStatus = Number(remaining?.cnt ?? 0) === 0 ? 'settled' : 'open';

      await tx.run(
        'UPDATE split_bills SET status = ? WHERE id = ? AND workspace_id = ?',
        nextStatus,
        splitBillId,
        auth.workspaceId
      );
      return nextStatus;
    });

    return ok(
      { id: splitBillId, participantId, paidAmountMinor: paidMinor, settlementStatus, status: parentStatus },
      'Participant updated'
    );
  } catch (err) {
    return fail(err instanceof Error ? err.message : 'Failed to update split bill', 500);
  }
}

export const PUT = PATCH;

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const splitBillId = parseIntId(rawId);
  if (!splitBillId) return fail('Invalid split bill ID', 400);

  const db = await getDb();
  const res = await db.run('DELETE FROM split_bills WHERE id = ? AND workspace_id = ?', splitBillId, auth.workspaceId);

  if (Number(res.changes) === 0) return fail('Split bill not found', 404);
  return ok({ id: splitBillId }, 'Split bill deleted');
}
