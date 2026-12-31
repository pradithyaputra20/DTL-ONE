import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { getUploadsDir } from '@/lib/config/runtime';
import { getDb } from '@/lib/db/client';
import { MaintenanceError, recordStockOut, type StockOutItemInput } from '@/lib/maintenance/inventory';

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
    let vehicleId = 0;
    let driverName = '';
    let date = '';
    let time = '';
    let description: string | null = null;
    let items: StockOutItemInput[] = [];
    let attachment = null;

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      vehicleId = Number(form.get('vehicleId'));
      driverName = String(form.get('driver') ?? form.get('driverName') ?? '');
      date = String(form.get('date') ?? '');
      time = String(form.get('time') ?? '09:00');
      description = form.get('description') ? String(form.get('description')) : null;
      const rawItems = form.get('items');
      if (typeof rawItems === 'string') {
        const parsed = JSON.parse(rawItems) as unknown;
        if (Array.isArray(parsed)) {
          items = parsed.map((r) => ({
            categoryId: r.categoryId ? Number(r.categoryId) : null,
            sparepartId: Number(r.sparepartId),
            quantity: Number(r.quantity),
          }));
        }
      }
      const file = form.get('evidence');
      if (file instanceof File && file.size > 0) {
        attachment = await saveMaintenanceAttachment(file);
      }
    } else {
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      vehicleId = Number(body?.vehicleId);
      driverName = typeof body?.driver === 'string'
        ? body.driver
        : typeof body?.driverName === 'string'
          ? body.driverName
          : '';
      date = typeof body?.date === 'string' ? body.date : '';
      time = typeof body?.time === 'string' ? body.time : '09:00';
      description = typeof body?.description === 'string' ? body.description : null;
      if (Array.isArray(body?.items)) {
        items = body.items.map((raw) => {
          const r = raw as Record<string, unknown>;
          return {
            categoryId: r.categoryId ? Number(r.categoryId) : null,
            sparepartId: Number(r.sparepartId),
            quantity: Number(r.quantity),
          };
        });
      }
    }

    const db = await getDb();
    const tx = await recordStockOut(db, {
      workspaceId: auth.workspaceId,
      userId: auth.user.id,
      vehicleId,
      driverName,
      date,
      time,
      description,
      items,
      attachment,
    });

    return ok(tx, 'Stock Out recorded successfully.', 201);
  } catch (err) {
    if (err instanceof MaintenanceError) {
      return fail(err.message, err.status);
    }
    console.error('POST /api/v1/maintenance/stock-out error:', err);
    return fail('Failed to record Stock Out transaction.', 500);
  }
}
