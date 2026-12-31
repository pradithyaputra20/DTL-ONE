import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { fail, parseIntId, requireSuperAdmin } from '@/lib/api/http';
import { getUploadsDir } from '@/lib/config/runtime';
import { getDb } from '@/lib/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, context: RouteContext) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const attachmentId = parseIntId(id);
  if (!attachmentId) return fail('Invalid attachment id', 400);

  const db = await getDb();
  const row = await db.get(`
      SELECT a.stored_filename, a.original_filename, a.mime_type
      FROM transaction_attachments a
      JOIN transactions t ON t.id = a.transaction_id
      WHERE a.id = ? AND t.workspace_id = ? AND t.deleted_at IS NULL
    `, attachmentId, auth.workspaceId) as {
    stored_filename: string;
    original_filename: string;
    mime_type: string;
  } | undefined;

  if (!row) {
    return fail('Attachment not found', 404);
  }

  const uploadsDir = path.resolve(getUploadsDir());
  const safeStored = path.basename(row.stored_filename);
  const fullPath = path.resolve(uploadsDir, safeStored);

  if (!fullPath.startsWith(uploadsDir + path.sep) || !fs.existsSync(fullPath)) {
    return fail('Attachment file is unavailable', 404);
  }

  const bytes = fs.readFileSync(fullPath);
  const safeName = path.basename(row.original_filename).replace(/["\r\n]/g, '');

  return new NextResponse(bytes, {
    status: 200,
    headers: {
      'Content-Type': row.mime_type,
      'Content-Disposition': `inline; filename="${safeName || safeStored}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
