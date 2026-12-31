import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin, resolveMinorAmount } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import type { GoalRecord } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const db = await getDb();
  const rows = await db.all<Record<string, unknown>>(
    `
      SELECT id, workspace_id, name, goal_type, target_amount_minor, current_amount_minor,
             currency_code, target_date, status, created_at
      FROM savings_goals
      WHERE workspace_id = ?
      ORDER BY CASE WHEN status = 'active' THEN 0 WHEN status = 'completed' THEN 1 ELSE 2 END,
               target_date IS NULL ASC, target_date ASC, id DESC
    `,
    auth.workspaceId
  );

  const goals: Array<
    GoalRecord & {
      contributions: Array<{
        id: number;
        walletId: number | null;
        walletName: string | null;
        amountMinor: number;
        direction: 'deposit' | 'withdraw';
        contributionDate: string;
        notes: string | null;
        transactionId: number | null;
        createdAt: string;
      }>;
    }
  > = [];

  for (const r of rows) {
    const id = Number(r.id);
    const targetMinor = Number(r.target_amount_minor);
    const currentMinor = Number(r.current_amount_minor);
    const percentage = targetMinor > 0 ? Math.min(100, Math.round((currentMinor / targetMinor) * 1000) / 10) : 0;
    const contribRows = await db.all<Record<string, unknown>>(
      `
        SELECT c.id, c.wallet_id, w.name AS wallet_name, c.amount_minor, c.direction,
               c.contribution_date, c.notes, c.transaction_id, c.created_at
        FROM savings_contributions c
        LEFT JOIN wallets w ON w.id = c.wallet_id
        WHERE c.goal_id = ?
        ORDER BY c.contribution_date DESC, c.id DESC
        LIMIT 20
      `,
      id
    );

    goals.push({
      id,
      workspaceId: Number(r.workspace_id),
      name: String(r.name),
      goalType: String(r.goal_type) as GoalRecord['goalType'],
      targetAmountMinor: targetMinor,
      currentAmountMinor: currentMinor,
      currencyCode: String(r.currency_code),
      targetDate: r.target_date ? String(r.target_date).slice(0, 10) : null,
      status: String(r.status) as GoalRecord['status'],
      percentage,
      contributions: contribRows.map((c) => ({
        id: Number(c.id),
        walletId: c.wallet_id ? Number(c.wallet_id) : null,
        walletName: c.wallet_name ? String(c.wallet_name) : null,
        amountMinor: Number(c.amount_minor),
        direction: c.direction === 'withdraw' ? 'withdraw' : 'deposit',
        contributionDate: String(c.contribution_date).slice(0, 10),
        notes: c.notes ? String(c.notes) : null,
        transactionId: c.transaction_id ? Number(c.transaction_id) : null,
        createdAt: String(c.created_at),
      })),
    });
  }

  return ok(goals);
}

interface CreateGoalBody {
  name?: string;
  goalType?: 'savings' | 'emergency_fund';
  targetAmount?: number;
  targetAmountMinor?: number;
  currentAmount?: number;
  currentAmountMinor?: number;
  currencyCode?: string;
  targetDate?: string | null;
}

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as CreateGoalBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const name = (body.name ?? '').trim();
  const targetMinor = resolveMinorAmount(body.targetAmountMinor, body.targetAmount) ?? 0;
  const currentMinor = resolveMinorAmount(body.currentAmountMinor, body.currentAmount) ?? 0;
  const goalType = body.goalType === 'emergency_fund' ? 'emergency_fund' : 'savings';
  const targetDate = body.targetDate ? String(body.targetDate).slice(0, 10) : null;
  const currencyCode = (body.currencyCode ?? auth.user.defaultCurrency ?? 'IDR').toUpperCase();

  if (!name) return fail('Goal name is required', 400);
  if (!Number.isFinite(targetMinor) || targetMinor <= 0) {
    return fail('targetAmount must be greater than zero', 400);
  }
  if (!Number.isFinite(currentMinor) || currentMinor < 0) {
    return fail('currentAmount cannot be negative', 400);
  }
  if (targetDate && !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    return fail('Invalid targetDate format (expected YYYY-MM-DD)', 400);
  }

  const status = currentMinor >= targetMinor ? 'completed' : 'active';
  const now = new Date().toISOString();

  const db = await getDb();
  const res = await db.run(
    `
      INSERT INTO savings_goals (
        workspace_id, name, goal_type, target_amount_minor, current_amount_minor,
        currency_code, target_date, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    auth.workspaceId,
    name,
    goalType,
    targetMinor,
    currentMinor,
    currencyCode,
    targetDate,
    status,
    now
  );

  return ok({ id: Number(res.lastInsertRowid) }, 'Goal created', 201);
}
