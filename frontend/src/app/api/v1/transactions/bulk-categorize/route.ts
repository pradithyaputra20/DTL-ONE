import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { writeAudit } from '@/lib/finance/ledger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as {
    ids?: unknown;
    categoryId?: unknown;
  } | null;

  const rawIds = Array.isArray(body?.ids) ? body.ids : [];
  const ids = Array.from(
    new Set(
      rawIds
        .map((v) => Number(v))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  ).slice(0, 200);

  if (ids.length === 0) {
    return fail('At least one valid transaction id is required', 400);
  }

  let categoryId: number | null = null;
  if (body?.categoryId !== null && body?.categoryId !== undefined && body?.categoryId !== '') {
    const parsedCat = Number(body.categoryId);
    if (!Number.isInteger(parsedCat) || parsedCat <= 0) {
      return fail('Valid categoryId is required', 400);
    }
    categoryId = parsedCat;
  }

  const db = getDb();
  if (categoryId !== null) {
    const cat = db
      .prepare('SELECT id FROM transaction_categories WHERE id = ? AND workspace_id = ?')
      .get(categoryId, auth.workspaceId);
    if (!cat) {
      return fail('Category not found in this workspace', 404);
    }
  }

  const placeholders = ids.map(() => '?').join(',');
  const now = new Date().toISOString();
  let updatedCount = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    const res = db
      .prepare(`
        UPDATE transactions
        SET category_id = ?, updated_at = ?
        WHERE workspace_id = ?
          AND deleted_at IS NULL
          AND transaction_type NOT IN ('transfer', 'balance_adjustment')
          AND id IN (${placeholders})
      `)
      .run(categoryId, now, auth.workspaceId, ...ids);
    updatedCount = Number(res.changes);

    writeAudit(db, {
      transactionId: null,
      workspaceId: auth.workspaceId,
      userId: auth.user.id,
      action: 'bulk_categorize',
      newValues: { ids, categoryId, updatedCount },
    });

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('POST /api/v1/transactions/bulk-categorize error:', err);
    return fail('Failed to categorize transactions', 500);
  }

  return ok({ updatedCount, categoryId }, 'Transactions categorized');
}
