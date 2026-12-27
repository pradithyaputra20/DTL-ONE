import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { toMinor } from '@/lib/finance/money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface UpdateGoalBody {
  name?: string;
  goalType?: 'savings' | 'emergency_fund';
  targetAmount?: number;
  currentAmount?: number;
  targetDate?: string | null;
  status?: 'active' | 'completed' | 'archived';
}

export async function PUT(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const goalId = parseIntId(rawId);
  if (!goalId) return fail('Invalid goal ID', 400);

  const body = (await req.json().catch(() => null)) as UpdateGoalBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const db = getDb();
  const existing = db
    .prepare(`
      SELECT id, name, goal_type, target_amount_minor, current_amount_minor, target_date, status
      FROM savings_goals
      WHERE id = ? AND workspace_id = ?
    `)
    .get(goalId, auth.workspaceId) as Record<string, unknown> | undefined;

  if (!existing) return fail('Goal not found', 404);

  const name = body.name !== undefined ? body.name.trim() : String(existing.name);
  const goalType =
    body.goalType === 'emergency_fund' || body.goalType === 'savings'
      ? body.goalType
      : String(existing.goal_type);
  const targetMinor =
    body.targetAmount !== undefined ? toMinor(Number(body.targetAmount)) : Number(existing.target_amount_minor);
  const currentMinor =
    body.currentAmount !== undefined ? toMinor(Number(body.currentAmount)) : Number(existing.current_amount_minor);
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

  db.prepare(`
    UPDATE savings_goals
    SET name = ?, goal_type = ?, target_amount_minor = ?, current_amount_minor = ?, target_date = ?, status = ?
    WHERE id = ? AND workspace_id = ?
  `).run(name, goalType, targetMinor, currentMinor, targetDate, status, goalId, auth.workspaceId);

  return ok({ id: goalId, status }, 'Goal updated');
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const goalId = parseIntId(rawId);
  if (!goalId) return fail('Invalid goal ID', 400);

  const db = getDb();
  const res = db
    .prepare('DELETE FROM savings_goals WHERE id = ? AND workspace_id = ?')
    .run(goalId, auth.workspaceId);

  if (Number(res.changes) === 0) return fail('Goal not found', 404);
  return ok({ id: goalId }, 'Goal deleted');
}
