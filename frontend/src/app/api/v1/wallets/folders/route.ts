import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import type { WalletFolder } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const db = await getDb();
  const rows = await db.all('SELECT id, workspace_id, name, sort_order FROM wallet_folders WHERE workspace_id = ? ORDER BY sort_order ASC, id ASC', auth.workspaceId) as Array<{ id: number; workspace_id: number; name: string; sort_order: number }>;

  const folders: WalletFolder[] = rows.map((f) => ({
    id: Number(f.id),
    workspaceId: Number(f.workspace_id),
    name: String(f.name),
    sortOrder: Number(f.sort_order),
  }));

  return ok({ folders });
}

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const body = (await req.json().catch(() => null)) as { name?: unknown; sortOrder?: unknown } | null;
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const sortOrderRaw = body?.sortOrder !== undefined ? Number(body.sortOrder) : 0;

  if (!name || name.length > 60) {
    return fail('Folder name must be between 1 and 60 characters', 400);
  }
  const sortOrder = Number.isInteger(sortOrderRaw) ? sortOrderRaw : 0;

  const db = await getDb();
  const now = new Date().toISOString();
  const res = await db.run('INSERT INTO wallet_folders (workspace_id, name, sort_order, created_at) VALUES (?, ?, ?, ?)', auth.workspaceId, name, sortOrder, now);

  const folder: WalletFolder = {
    id: Number(res.lastInsertRowid),
    workspaceId: auth.workspaceId,
    name,
    sortOrder,
  };
  return ok(folder, 'Folder created', 201);
}
