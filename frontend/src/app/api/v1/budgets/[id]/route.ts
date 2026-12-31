import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireSuperAdmin, resolveMinorAmount } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface UpdateBudgetBody {
  name?: string;
  budgetType?: 'monthly' | 'weekly' | 'payday' | '50_30_20' | 'custom';
  periodType?: 'weekly' | 'monthly' | 'custom';
  startDate?: string;
  endDate?: string;
  totalLimit?: number;
  totalLimitMinor?: number;
  alertThreshold?: number;
  status?: 'active' | 'archived';
  categories?: Array<{ categoryId: number; limitAmount?: number; limitAmountMinor?: number }>;
}

export async function PUT(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const budgetId = parseIntId(rawId);
  if (!budgetId) return fail('Invalid budget ID', 400);

  const body = (await req.json().catch(() => null)) as UpdateBudgetBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const db = await getDb();
  const existing = await db.get<Record<string, unknown>>(
    `
      SELECT id, name, budget_type, period_type, start_date, end_date,
             total_limit_minor, alert_threshold, status
      FROM budgets
      WHERE id = ? AND workspace_id = ?
    `,
    budgetId,
    auth.workspaceId
  );

  if (!existing) return fail('Budget not found', 404);

  const name = body.name !== undefined ? body.name.trim() : String(existing.name);
  const startDate = body.startDate ? body.startDate.slice(0, 10) : String(existing.start_date).slice(0, 10);
  const endDate = body.endDate ? body.endDate.slice(0, 10) : String(existing.end_date).slice(0, 10);
  const resolvedLimit = resolveMinorAmount(body.totalLimitMinor, body.totalLimit);
  const totalLimitMinor = resolvedLimit !== undefined ? resolvedLimit : Number(existing.total_limit_minor);
  const alertThreshold =
    body.alertThreshold !== undefined
      ? Math.max(1, Math.min(100, Number(body.alertThreshold)))
      : Number(existing.alert_threshold);
  const budgetType = body.budgetType ?? String(existing.budget_type);
  const periodType = body.periodType ?? String(existing.period_type);
  const status = body.status === 'archived' ? 'archived' : body.status === 'active' ? 'active' : String(existing.status);

  if (!name) return fail('Budget name cannot be empty', 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) {
    return fail('Invalid budget date range', 400);
  }
  if (!Number.isFinite(totalLimitMinor) || totalLimitMinor <= 0) {
    return fail('Total limit must be greater than zero', 400);
  }

  try {
    await db.transaction(async (tx) => {
      await tx.run(
        `
          UPDATE budgets
          SET name = ?, budget_type = ?, period_type = ?, start_date = ?, end_date = ?,
              total_limit_minor = ?, alert_threshold = ?, status = ?
          WHERE id = ? AND workspace_id = ?
        `,
        name,
        budgetType,
        periodType,
        startDate,
        endDate,
        totalLimitMinor,
        alertThreshold,
        status,
        budgetId,
        auth.workspaceId
      );

      if (Array.isArray(body.categories)) {
        await tx.run('DELETE FROM budget_categories WHERE budget_id = ?', budgetId);
        for (const item of body.categories) {
          const catId = Number(item.categoryId);
          const amtMinor = resolveMinorAmount(item.limitAmountMinor, item.limitAmount) ?? 0;
          if (!Number.isInteger(catId) || catId <= 0 || !Number.isFinite(amtMinor) || amtMinor <= 0) continue;
          const catExists = await tx.get(
            'SELECT id FROM transaction_categories WHERE id = ? AND workspace_id = ?',
            catId,
            auth.workspaceId
          );
          if (!catExists) continue;
          await tx.run(
            `
              INSERT OR REPLACE INTO budget_categories (budget_id, category_id, limit_amount_minor)
              VALUES (?, ?, ?)
            `,
            budgetId,
            catId,
            amtMinor
          );
        }
      }
    });

    return ok({ id: budgetId }, 'Budget updated');
  } catch (err) {
    return fail(err instanceof Error ? err.message : 'Failed to update budget', 500);
  }
}

export const PATCH = PUT;

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const budgetId = parseIntId(rawId);
  if (!budgetId) return fail('Invalid budget ID', 400);

  const db = await getDb();
  const res = await db.run('DELETE FROM budgets WHERE id = ? AND workspace_id = ?', budgetId, auth.workspaceId);

  if (Number(res.changes) === 0) return fail('Budget not found', 404);
  return ok({ id: budgetId }, 'Budget deleted');
}
