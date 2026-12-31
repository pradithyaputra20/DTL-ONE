import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PUT(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as { periodKey?: string; content?: string } | null;
  if (!body) return fail('Invalid JSON body', 400);

  const periodKey = (body.periodKey ?? '').trim();
  const content = (body.content ?? '').trim().slice(0, 4000);
  if (!periodKey || !/^[0-9A-Za-z\-_]{4,32}$/.test(periodKey)) {
    return fail('Valid periodKey is required (e.g. 2026-12)', 400);
  }

  const now = new Date().toISOString();
  const db = await getDb();
  await db.run(`
    INSERT INTO evaluation_notes (workspace_id, period_key, content, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(workspace_id, period_key)
    DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at
  `, auth.workspaceId, periodKey, content, now);

  return ok({ periodKey, content, updatedAt: now }, 'Evaluation note saved');
}
