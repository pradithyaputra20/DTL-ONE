import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getUploadsDir } from '@/lib/config/runtime';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const MAX_ICON_BYTES = 2 * 1024 * 1024;

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid vehicle ID.', 400);

  const db = getDb();
  const v = db
    .prepare('SELECT icon_type, icon_value FROM vehicles WHERE id = ? AND workspace_id = ?')
    .get(id, auth.workspaceId) as { icon_type: string; icon_value: string } | undefined;
  if (!v || v.icon_type !== 'upload') return fail('Custom vehicle icon not found.', 404);

  const safeName = path.basename(v.icon_value);
  const fullPath = path.join(getUploadsDir(), 'maintenance', 'vehicles', safeName);
  if (!fs.existsSync(fullPath)) return fail('Icon file missing.', 404);

  const ext = path.extname(safeName).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  const buf = fs.readFileSync(fullPath);

  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'content-type': mime,
      'cache-control': 'private, max-age=600',
    },
  });
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid vehicle ID.', 400);

  const db = getDb();
  const existing = db
    .prepare('SELECT id FROM vehicles WHERE id = ? AND workspace_id = ?')
    .get(id, auth.workspaceId);
  if (!existing) return fail('Vehicle not found.', 404);

  const form = await req.formData().catch(() => null);
  const file = form?.get('icon');
  if (!(file instanceof File) || file.size <= 0) {
    return fail('Please choose an image file.', 400);
  }
  if (file.size > MAX_ICON_BYTES) {
    return fail('Vehicle icon must be 2 MB or smaller.', 413);
  }
  const ext = path.extname(file.name).toLowerCase();
  if (!ALLOWED_EXT.has(ext)) {
    return fail('Allowed icon formats: PNG, JPG, or WEBP.', 400);
  }

  const dir = path.join(getUploadsDir(), 'maintenance', 'vehicles');
  fs.mkdirSync(dir, { recursive: true });
  const storedName = `${randomUUID()}${ext}`;
  const fullPath = path.join(dir, storedName);
  fs.writeFileSync(fullPath, Buffer.from(await file.arrayBuffer()));

  db.prepare(
    "UPDATE vehicles SET icon_type = 'upload', icon_value = ?, updated_at = ? WHERE id = ? AND workspace_id = ?"
  ).run(storedName, new Date().toISOString(), id, auth.workspaceId);

  return ok(
    { iconType: 'upload', iconValue: storedName, iconUrl: `/api/v1/maintenance/vehicles/${id}/icon` },
    'Vehicle icon uploaded'
  );
}
