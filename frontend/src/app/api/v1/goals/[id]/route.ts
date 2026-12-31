import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireSuperAdmin, resolveMinorAmount } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface UpdateGoalBody {
  name?: string;
  goalType?: 'savings' | 'emergency_fund';
  targetAmount?: number;
  targetAmountMinor?: number;
  currentAmount?: number;
  currentAmountMinor?: number;
  targetDate?: string | null;
  status?: 'active' | 'completed' | 'archived';
}

export async function PUT(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const goalId = parseIntId(rawId);
  if (!goalId) return fail('Invalid goal ID', 400);

  const body = (await req.json().catch(() => null)) as UpdateGoalBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const db = await getDb();
  const existing = await db.get<Record<string, unknown>>(
    `
      SELECT id, name, goal_type, target_amount_minor, current_amount_minor, target_date, status
      FROM savings_goals
      WHERE id = ? AND workspace_id = ?
    `,
    goalId,
    auth.workspaceId
  );

  if (!existing) return fail('Goal not found', 404);

  const name = body.name !== undefined ? body.name.trim() : String(existing.name);
  const goalType =
    body.goalType === 'emergency_fund' || body.goalType === 'savings'
      ? body.goalType
      : String(existing.goal_type);
  const resolvedTarget = resolveMinorAmount(body.targetAmountMinor, body.targetAmount);
  const targetMinor = resolvedTarget !== undefined ? resolvedTarget : Number(existing.target_amount_minor);
  const resolvedCurrent = resolveMinorAmount(body.currentAmountMinor, body.currentAmount);
  const currentMinor = resolvedCurrent !== undefined ? resolvedCurrent : Number(existing.current_amount_minor);
  const targetDate =
    body.targetDate !== undefined
      ? body.targetDate
        ? String(body.targetDate).slice(0, 10)
        : null
      : existing.target_date
        ? String(existing.target_date).slice(0, 10)
        : null;

  if (!name) return fail('Goal name cannot be empty', 400);
  if (!Number.isFinite(targetMinor) || targetMinor <= 0) {
    return fail('Target amount must be greater than zero', 400);
  }
  if (!Number.isFinite(currentMinor) || currentMinor < 0) {
    return fail('Current amount cannot be negative', 400);
  }
  if (targetDate && !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
    return fail('Invalid targetDate format (expected YYYY-MM-DD)', 400);
  }

  let status = String(existing.status);
  if (body.status === 'active' || body.status === 'completed' || body.status === 'archived') {
    status = body.status;
  } else if (currentMinor >= targetMinor && status === 'active') {
    status = 'completed';
  }

  await db.run(
    `
      UPDATE savings_goals
      SET name = ?, goal_type = ?, target_amount_minor = ?, current_amount_minor = ?, target_date = ?, status = ?
      WHERE id = ? AND workspace_id = ?
    `,
    name,
    goalType,
    targetMinor,
    currentMinor,
    targetDate,
    status,
    goalId,
    auth.workspaceId
  );

  return ok({ id: goalId, status }, 'Goal updated');
}

export const PATCH = PUT;

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const goalId = parseIntId(rawId);
  if (!goalId) return fail('Invalid goal ID', 400);

  const db = await getDb();
  const res = await db.run('DELETE FROM savings_goals WHERE id = ? AND workspace_id = ?', goalId, auth.workspaceId);

  if (Number(res.changes) === 0) return fail('Goal not found', 404);
  return ok({ id: goalId }, 'Goal deleted');
}
