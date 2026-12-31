import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin, resolveMinorAmount } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { todayJakartaISO } from '@/lib/finance/money';
import type { SplitBillRecord } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const db = await getDb();
  const rows = await db.all<Record<string, unknown>>(
    `
      SELECT id, workspace_id, title, split_method, total_amount_minor, currency_code,
             paid_by, bill_date, status, created_at
      FROM split_bills
      WHERE workspace_id = ?
      ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, bill_date DESC, id DESC
    `,
    auth.workspaceId
  );

  const bills: SplitBillRecord[] = [];
  for (const r of rows) {
    const id = Number(r.id);
    const partRows = await db.all<Record<string, unknown>>(
      `
        SELECT id, participant_name, share_amount_minor, paid_amount_minor, settlement_status
        FROM split_bill_participants
        WHERE split_bill_id = ?
        ORDER BY id ASC
      `,
      id
    );
    const participants = partRows.map((p) => ({
      id: Number(p.id),
      participantName: String(p.participant_name),
      shareAmountMinor: Number(p.share_amount_minor),
      paidAmountMinor: Number(p.paid_amount_minor),
      settlementStatus: String(p.settlement_status) as 'unpaid' | 'partial' | 'settled',
    }));
    bills.push({
      id,
      workspaceId: Number(r.workspace_id),
      title: String(r.title),
      splitMethod: String(r.split_method) as SplitBillRecord['splitMethod'],
      totalAmountMinor: Number(r.total_amount_minor),
      currencyCode: String(r.currency_code),
      paidBy: String(r.paid_by),
      billDate: String(r.bill_date).slice(0, 10),
      status: r.status === 'settled' ? 'settled' : 'open',
      participants,
    });
  }

  return ok(bills);
}

interface ParticipantInput {
  name?: string;
  shareAmount?: number;
  shareAmountMinor?: number;
  percentage?: number;
  settled?: boolean;
}

interface CreateSplitBillBody {
  title?: string;
  splitMethod?: 'equal' | 'custom' | 'percentage' | 'item_based';
  totalAmount?: number;
  totalAmountMinor?: number;
  currencyCode?: string;
  paidBy?: string;
  billDate?: string;
  participants?: ParticipantInput[];
}

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as CreateSplitBillBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const title = (body.title ?? '').trim();
  const totalMinor = resolveMinorAmount(body.totalAmountMinor, body.totalAmount) ?? 0;
  const splitMethod =
    body.splitMethod === 'custom' || body.splitMethod === 'percentage' || body.splitMethod === 'item_based'
      ? body.splitMethod
      : 'equal';
  const paidBy = (body.paidBy ?? auth.user.name).trim();
  const billDate = (body.billDate ?? todayJakartaISO()).slice(0, 10);
  const currencyCode = (body.currencyCode ?? auth.user.defaultCurrency ?? 'IDR').toUpperCase();
  const rawParticipants = Array.isArray(body.participants)
    ? body.participants.filter((p) => (p.name ?? '').trim().length > 0)
    : [];

  if (!title) return fail('Split bill title is required', 400);
  if (!Number.isFinite(totalMinor) || totalMinor <= 0) {
    return fail('totalAmount must be greater than zero', 400);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(billDate)) {
    return fail('Invalid billDate format (expected YYYY-MM-DD)', 400);
  }
  if (rawParticipants.length < 2) {
    return fail('At least two participants are required', 400);
  }

  const calculated: Array<{ name: string; shareMinor: number; paidMinor: number; status: 'unpaid' | 'settled' }> = [];

  if (splitMethod === 'equal') {
    const count = rawParticipants.length;
    const base = Math.floor(totalMinor / count);
    const remainder = totalMinor - base * count;
    rawParticipants.forEach((p, idx) => {
      const name = p.name!.trim();
      const shareMinor = base + (idx < remainder ? 1 : 0);
      const settled = Boolean(p.settled) || name.toLowerCase() === paidBy.toLowerCase();
      calculated.push({ name, shareMinor, paidMinor: settled ? shareMinor : 0, status: settled ? 'settled' : 'unpaid' });
    });
  } else if (splitMethod === 'percentage') {
    const pctSum = rawParticipants.reduce((acc, p) => acc + Number(p.percentage ?? 0), 0);
    if (Math.abs(pctSum - 100) > 0.5) {
      return fail('Participant percentages must sum to 100', 400);
    }
    let assigned = 0;
    rawParticipants.forEach((p, idx) => {
      const name = p.name!.trim();
      const pct = Number(p.percentage ?? 0);
      const isLast = idx === rawParticipants.length - 1;
      const shareMinor = isLast ? Math.max(0, totalMinor - assigned) : Math.round((totalMinor * pct) / 100);
      assigned += shareMinor;
      const settled = Boolean(p.settled) || name.toLowerCase() === paidBy.toLowerCase();
      calculated.push({ name, shareMinor, paidMinor: settled ? shareMinor : 0, status: settled ? 'settled' : 'unpaid' });
    });
  } else {
    for (const p of rawParticipants) {
      const name = p.name!.trim();
      const shareMinor = resolveMinorAmount(p.shareAmountMinor, p.shareAmount) ?? 0;
      if (!Number.isFinite(shareMinor) || shareMinor < 0) {
        return fail('Custom participant share amounts must be non-negative numbers', 400);
      }
      const settled = Boolean(p.settled) || name.toLowerCase() === paidBy.toLowerCase();
      calculated.push({ name, shareMinor, paidMinor: settled ? shareMinor : 0, status: settled ? 'settled' : 'unpaid' });
    }
  }

  const allSettled = calculated.every((c) => c.status === 'settled');
  const now = new Date().toISOString();

  const db = await getDb();
  try {
    const splitBillId = await db.transaction(async (tx) => {
      const res = await tx.run(
        `
          INSERT INTO split_bills (
            workspace_id, title, split_method, total_amount_minor, currency_code,
            paid_by, bill_date, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        auth.workspaceId,
        title,
        splitMethod,
        totalMinor,
        currencyCode,
        paidBy,
        billDate,
        allSettled ? 'settled' : 'open',
        now
      );

      const newId = Number(res.lastInsertRowid);
      for (const p of calculated) {
        await tx.run(
          `
            INSERT INTO split_bill_participants (
              split_bill_id, participant_name, share_amount_minor, paid_amount_minor, settlement_status
            ) VALUES (?, ?, ?, ?, ?)
          `,
          newId,
          p.name,
          p.shareMinor,
          p.paidMinor,
          p.status
        );
      }
      return newId;
    });

    return ok({ id: splitBillId, status: allSettled ? 'settled' : 'open' }, 'Split bill created', 201);
  } catch (err) {
    return fail(err instanceof Error ? err.message : 'Failed to create split bill', 500);
  }
}
