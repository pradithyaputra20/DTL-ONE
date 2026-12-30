import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { fail, requireAuth } from '@/lib/api/http';
import { getUploadsDir } from '@/lib/config/runtime';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return fail('Invalid attachment ID.', 400);

  const db = getDb();
  const row = db
    .prepare(`
      SELECT a.file_name, a.stored_path, a.mime_type
      FROM maintenance_attachments a
      JOIN maintenance_transactions t ON t.id = a.transaction_id
      WHERE a.id = ? AND t.workspace_id = ?
    `)
    .get(id, auth.workspaceId) as { file_name: string; stored_path: string; mime_type: string } | undefined;

  if (!row) return fail('Attachment not found.', 404);

  const safeName = path.basename(row.stored_path);
  const fullPath = path.join(getUploadsDir(), 'maintenance', safeName);
  if (!fs.existsSync(fullPath)) {
    return fail('Attachment file is no longer available on this server.', 404);
  }

  const buffer = fs.readFileSync(fullPath);
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'content-type': row.mime_type || 'application/octet-stream',
      'content-disposition': `inline; filename="${row.file_name.replace(/"/g, '')}"`,
      'cache-control': 'private, max-age=300',
    },
  });
}
