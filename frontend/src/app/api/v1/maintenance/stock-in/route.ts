import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getUploadsDir } from '@/lib/config/runtime';
import { getDb } from '@/lib/db/client';
import { MaintenanceError, recordStockIn } from '@/lib/maintenance/inventory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.pdf']);

async function saveMaintenanceAttachment(file: File | null) {
  if (!file || file.size <= 0) return null;
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new MaintenanceError('Evidence attachment must be 5 MB or smaller.', 413);
  }
  const origName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const ext = path.extname(origName).toLowerCase() || '.bin';
  if (!ALLOWED_EXT.has(ext)) {
    throw new MaintenanceError('Allowed evidence formats: PNG, JPG, WEBP, or PDF.', 400);
  }
  const dir = path.join(getUploadsDir(), 'maintenance');
  fs.mkdirSync(dir, { recursive: true });
  const storedName = `${randomUUID()}${ext}`;
  const fullPath = path.join(dir, storedName);
  const bytes = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(fullPath, bytes);

  return {
    fileName: origName,
    storedPath: storedName,
    mimeType: file.type || 'application/octet-stream',
    fileSize: file.size,
  };
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  try {
    const contentType = req.headers.get('content-type') ?? '';
    let categoryId: number | null = null;
    let sparepartId = 0;
    let quantity = 0;
    let date = '';
    let time = '';
    let supplierName: string | null = null;
    let supplierOrigin: string | null = null;
    let invoiceNumber: string | null = null;
    let description: string | null = null;
    let attachment = null;

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      categoryId = Number(form.get('categoryId')) || null;
      sparepartId = Number(form.get('sparepartId'));
      quantity = Number(form.get('quantity'));
      date = String(form.get('date') ?? '');
      time = String(form.get('time') ?? '09:00');
      supplierName = form.get('supplierName') ? String(form.get('supplierName')) : null;
      supplierOrigin = form.get('supplierOrigin') ? String(form.get('supplierOrigin')) : null;
      invoiceNumber = form.get('invoiceNumber') ? String(form.get('invoiceNumber')) : null;
      description = form.get('description') ? String(form.get('description')) : null;
      const file = form.get('evidence');
      if (file instanceof File && file.size > 0) {
        attachment = await saveMaintenanceAttachment(file);
      }
    } else {
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      categoryId = body?.categoryId ? Number(body.categoryId) : null;
      sparepartId = Number(body?.sparepartId);
      quantity = Number(body?.quantity);
      date = typeof body?.date === 'string' ? body.date : '';
      time = typeof body?.time === 'string' ? body.time : '09:00';
      supplierName = typeof body?.supplierName === 'string' ? body.supplierName : null;
      supplierOrigin = typeof body?.supplierOrigin === 'string' ? body.supplierOrigin : null;
      invoiceNumber = typeof body?.invoiceNumber === 'string' ? body.invoiceNumber : null;
      description = typeof body?.description === 'string' ? body.description : null;
    }

    const db = await getDb();
    const tx = await recordStockIn(db, {
      workspaceId: auth.workspaceId,
      userId: auth.user.id,
      categoryId,
      sparepartId,
      quantity,
      date,
      time,
      supplierName,
      supplierOrigin,
      invoiceNumber,
      description,
      attachment,
    });

    return ok(tx, 'Stock In recorded successfully.', 201);
  } catch (err) {
    if (err instanceof MaintenanceError) {
      return fail(err.message, err.status);
    }
    console.error('POST /api/v1/maintenance/stock-in error:', err);
    return fail('Failed to record Stock In transaction.', 500);
  }
}
