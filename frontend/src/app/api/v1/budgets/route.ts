import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin, resolveMinorAmount } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { todayJakartaISO } from '@/lib/finance/money';
import type { BudgetCategoryItem, BudgetRecord } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type BudgetStatus = 'on_track' | 'needs_attention' | 'over_budget' | 'no_limit';

function computeStatus(spentMinor: number, limitMinor: number, alertThreshold: number): BudgetStatus {
  if (limitMinor <= 0) return 'no_limit';
  const pct = (spentMinor / limitMinor) * 100;
  if (spentMinor > limitMinor) return 'over_budget';
  if (pct >= alertThreshold) return 'needs_attention';
  return 'on_track';
}

function computeRemainingDays(startDate: string, endDate: string): number {
  const today = todayJakartaISO();
  const msPerDay = 86_400_000;
  const startMs = Date.parse(`${startDate.slice(0, 10)}T00:00:00Z`);
  const endMs = Date.parse(`${endDate.slice(0, 10)}T00:00:00Z`);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < todayMs) return 0;
  const fromMs = Math.max(startMs, todayMs);
  return Math.max(1, Math.floor((endMs - fromMs) / msPerDay) + 1);
}

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const db = await getDb();
  const statusFilter = req.nextUrl.searchParams.get('status');
  const clauses = ['workspace_id = ?'];
  const params: Array<string | number> = [auth.workspaceId];
  if (statusFilter && statusFilter !== 'all') {
    clauses.push('status = ?');
    params.push(statusFilter);
  }

  const budgetRows = await db.all<Record<string, unknown>>(
    `
      SELECT id, workspace_id, name, budget_type, period_type, start_date, end_date,
             total_limit_minor, currency_code, alert_threshold, status, created_at
      FROM budgets
      WHERE ${clauses.join(' AND ')}
      ORDER BY start_date DESC, id DESC
    `,
    ...params
  );

  const catMetaRows = await db.all<{ id: number; name: string; icon: string }>(
    'SELECT id, name, icon FROM transaction_categories WHERE workspace_id = ?',
    auth.workspaceId
  );
  const catMetaMap = new Map<number, { name: string; icon: string }>();
  for (const row of catMetaRows) {
    catMetaMap.set(Number(row.id), { name: row.name, icon: row.icon });
  }

  const budgets: BudgetRecord[] = [];
  for (const b of budgetRows) {
    const budgetId = Number(b.id);
    const startDate = String(b.start_date).slice(0, 10);
    const endDate = String(b.end_date).slice(0, 10);
    const totalLimitMinor = Number(b.total_limit_minor);
    const alertThreshold = Number(b.alert_threshold ?? 80);

    const spentRows = await db.all<{ category_id: number; spent_minor: number }>(
      `
        SELECT COALESCE(category_id, 0) AS category_id,
               SUM(amount_minor) AS spent_minor
        FROM transactions
        WHERE workspace_id = ? AND deleted_at IS NULL AND transaction_type = 'expense'
          AND substr(transaction_date, 1, 10) BETWEEN ? AND ?
        GROUP BY COALESCE(category_id, 0)
      `,
      auth.workspaceId,
      startDate,
      endDate
    );
    const spentMap = new Map<number, number>();
    let totalSpentMinor = 0;
    for (const s of spentRows) {
      const amt = Number(s.spent_minor);
      spentMap.set(Number(s.category_id), amt);
      totalSpentMinor += amt;
    }

    const allocRows = await db.all<{
      category_id: number;
      limit_amount_minor: number;
      category_name: string;
      category_icon: string;
    }>(
      `
        SELECT bc.category_id, bc.limit_amount_minor,
               c.name AS category_name, c.icon AS category_icon
        FROM budget_categories bc
        JOIN transaction_categories c ON c.id = bc.category_id
        WHERE bc.budget_id = ?
        ORDER BY bc.limit_amount_minor DESC, c.name ASC
      `,
      budgetId
    );

    const allocatedIds = new Set<number>();
    const categories: BudgetCategoryItem[] = allocRows.map((a) => {
      const catId = Number(a.category_id);
      allocatedIds.add(catId);
      const limitMinor = Number(a.limit_amount_minor);
      const spentMinor = spentMap.get(catId) ?? 0;
      const remainingMinor = limitMinor - spentMinor;
      const percentage = limitMinor > 0 ? Math.round((spentMinor / limitMinor) * 1000) / 10 : 0;
      return {
        categoryId: catId,
        categoryName: a.category_name,
        categoryIcon: a.category_icon,
        limitMinor,
        spentMinor,
        remainingMinor,
        percentage,
        status: computeStatus(spentMinor, limitMinor, alertThreshold),
      };
    });

    for (const [catId, spentMinor] of spentMap.entries()) {
      if (allocatedIds.has(catId) || spentMinor <= 0) continue;
      const meta = catMetaMap.get(catId);
      categories.push({
        categoryId: catId,
        categoryName: meta?.name ?? 'Uncategorized',
        categoryIcon: meta?.icon ?? 'category',
        limitMinor: 0,
        spentMinor,
        remainingMinor: -spentMinor,
        percentage: 0,
        status: 'no_limit',
      });
    }

    const remainingMinor = totalLimitMinor - totalSpentMinor;
    const remainingDays = computeRemainingDays(startDate, endDate);
    const safePerDayMinor =
      totalLimitMinor > 0 && remainingMinor > 0 && remainingDays > 0
        ? Math.floor(remainingMinor / remainingDays)
        : 0;
    const percentage = totalLimitMinor > 0 ? Math.round((totalSpentMinor / totalLimitMinor) * 1000) / 10 : 0;

    budgets.push({
      id: budgetId,
      workspaceId: Number(b.workspace_id),
      name: String(b.name),
      budgetType: String(b.budget_type) as BudgetRecord['budgetType'],
      periodType: String(b.period_type) as BudgetRecord['periodType'],
      startDate,
      endDate,
      totalLimitMinor,
      spentMinor: totalSpentMinor,
      remainingMinor,
      safePerDayMinor,
      percentage,
      status: computeStatus(totalSpentMinor, totalLimitMinor, alertThreshold),
      alertThreshold,
      categories,
    });
  }

  return ok(budgets);
}

interface CreateBudgetBody {
  name?: string;
  budgetType?: 'monthly' | 'weekly' | 'payday' | '50_30_20' | 'custom';
  periodType?: 'weekly' | 'monthly' | 'custom';
  startDate?: string;
  endDate?: string;
  totalLimit?: number;
  totalLimitMinor?: number;
  alertThreshold?: number;
  currencyCode?: string;
  categories?: Array<{ categoryId: number; limitAmount?: number; limitAmountMinor?: number }>;
}

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as CreateBudgetBody | null;
  if (!body) return fail('Invalid JSON body', 400);

  const name = (body.name ?? '').trim();
  const startDate = (body.startDate ?? '').trim().slice(0, 10);
  const endDate = (body.endDate ?? '').trim().slice(0, 10);
  const totalLimitMinor = resolveMinorAmount(body.totalLimitMinor, body.totalLimit) ?? 0;
  const alertThreshold = Math.max(1, Math.min(100, Number(body.alertThreshold ?? 80)));

  if (!name) return fail('Budget name is required', 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return fail('Valid startDate and endDate (YYYY-MM-DD) are required', 400);
  }
  if (endDate < startDate) return fail('endDate must be on or after startDate', 400);
  if (!Number.isFinite(totalLimitMinor) || totalLimitMinor <= 0) {
    return fail('totalLimit must be greater than zero', 400);
  }

  const allowedBudgetTypes = new Set(['monthly', 'weekly', 'payday', '50_30_20', 'custom']);
  const allowedPeriodTypes = new Set(['weekly', 'monthly', 'custom']);
  const budgetType = allowedBudgetTypes.has(body.budgetType ?? '') ? body.budgetType! : 'monthly';
  const periodType = allowedPeriodTypes.has(body.periodType ?? '') ? body.periodType! : 'monthly';
  const currencyCode = (body.currencyCode ?? auth.user.defaultCurrency ?? 'IDR').toUpperCase();

  const db = await getDb();
  const now = new Date().toISOString();
  try {
    const budgetId = await db.transaction(async (tx) => {
      const res = await tx.run(
        `
          INSERT INTO budgets (
            workspace_id, name, budget_type, period_type, start_date, end_date,
            total_limit_minor, currency_code, alert_threshold, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
        `,
        auth.workspaceId,
        name,
        budgetType,
        periodType,
        startDate,
        endDate,
        totalLimitMinor,
        currencyCode,
        alertThreshold,
        now
      );

      const newId = Number(res.lastInsertRowid);
      if (Array.isArray(body.categories) && body.categories.length > 0) {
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
            newId,
            catId,
            amtMinor
          );
        }
      }
      return newId;
    });

    return ok({ id: budgetId }, 'Budget created', 201);
  } catch (err) {
    return fail(err instanceof Error ? err.message : 'Failed to create budget', 500);
  }
}
