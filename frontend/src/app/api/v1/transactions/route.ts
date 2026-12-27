import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { fail, ok, requireAuth } from '@/lib/api/http';
import { assertLocalStorageAllowed, getUploadsDir } from '@/lib/config/runtime';
import { getDb } from '@/lib/db/client';
import {
  createBalanceAdjustment,
  createTransaction,
  createTransfer,
} from '@/lib/finance/ledger';
import { todayJakartaISO, toMinor } from '@/lib/finance/money';
import type {
  AdjustmentDirection,
  TransactionRecord,
  TransactionType,
} from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_MIME_EXTENSIONS: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

const STANDARD_TX_TYPES = new Set<string>([
  'income',
  'expense',
  'debt_payment',
  'debt_receipt',
  'investment_purchase',
  'investment_sale',
  'asset_purchase',
  'asset_sale',
]);

const ALL_TX_TYPES = new Set<string>([
  ...STANDARD_TX_TYPES,
  'transfer',
  'balance_adjustment',
]);

function parseTags(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((v): v is string => typeof v === 'string').map((s) => s.trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((v): v is string => typeof v === 'string').map((s) => s.trim()).filter(Boolean);
      }
    } catch {
      return raw.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  return [];
}

async function persistReceipt(
  file: File,
  transactionId: number,
  userId: number
): Promise<{ attachmentId: number; attachmentFilename: string }> {
  const mime = file.type.toLowerCase();
  const ext = ALLOWED_MIME_EXTENSIONS[mime];
  if (!ext) {
    throw new Error('Receipt file must be PNG, JPEG, WEBP, or PDF');
  }
  if (file.size <= 0 || file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error('Receipt file must be between 1 byte and 5 MB');
  }

  assertLocalStorageAllowed();
  const uploadsDir = getUploadsDir();
  fs.mkdirSync(uploadsDir, { recursive: true });
  const storedFilename = `${randomUUID()}${ext}`;
  const fullPath = path.join(uploadsDir, storedFilename);
  const bytes = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(fullPath, bytes);

  const safeOriginal = path.basename(file.name || `receipt${ext}`).slice(0, 120);
  const db = getDb();
  const res = db
    .prepare(`
      INSERT INTO transaction_attachments (
        transaction_id, stored_filename, original_filename, mime_type, file_size, uploaded_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .run(transactionId, storedFilename, safeOriginal, mime, bytes.length, userId, new Date().toISOString());

  return { attachmentId: Number(res.lastInsertRowid), attachmentFilename: safeOriginal };
}

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const sp = req.nextUrl.searchParams;
  const search = (sp.get('search') ?? '').trim();
  const typeParam = (sp.get('type') ?? '').trim();
  const categoryParam = (sp.get('categoryId') ?? '').trim();
  const walletParam = (sp.get('walletId') ?? '').trim();
  const startDate = (sp.get('startDate') ?? '').trim();
  const endDate = (sp.get('endDate') ?? '').trim();
  const sort = (sp.get('sort') ?? 'date_desc').trim();
  const rawLimit = Number(sp.get('limit') ?? '100');
  const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(500, rawLimit)) : 100;

  const conditions: string[] = ['t.workspace_id = ?', 't.deleted_at IS NULL'];
  const params: Array<string | number> = [auth.workspaceId];

  if (search) {
    const like = `%${search}%`;
    conditions.push(
      '(t.description LIKE ? OR COALESCE(t.notes, \'\') LIKE ? OR t.transaction_number LIKE ? OR COALESCE(c.name, \'\') LIKE ? OR w.name LIKE ?)'
    );
    params.push(like, like, like, like, like);
  }

  if (typeParam && typeParam !== 'all') {
    const types = typeParam
      .split(',')
      .map((s) => s.trim())
      .filter((s) => ALL_TX_TYPES.has(s));
    if (types.length > 0) {
      const ph = types.map(() => '?').join(',');
      conditions.push(`t.transaction_type IN (${ph})`);
      params.push(...types);
    }
  }

  if (categoryParam) {
    if (categoryParam === 'uncategorized') {
      conditions.push('t.category_id IS NULL');
    } else {
      const catId = Number(categoryParam);
      if (Number.isInteger(catId) && catId > 0) {
        conditions.push('t.category_id = ?');
        params.push(catId);
      }
    }
  }

  if (walletParam) {
    const walletId = Number(walletParam);
    if (Number.isInteger(walletId) && walletId > 0) {
      conditions.push('t.wallet_id = ?');
      params.push(walletId);
    }
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    conditions.push('substr(t.transaction_date, 1, 10) >= ?');
    params.push(startDate);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    conditions.push('substr(t.transaction_date, 1, 10) <= ?');
    params.push(endDate);
  }

  let orderBy = 't.transaction_date DESC, t.id DESC';
  if (sort === 'date_asc') orderBy = 't.transaction_date ASC, t.id ASC';
  else if (sort === 'amount_desc') orderBy = 't.amount_minor DESC, t.id DESC';
  else if (sort === 'amount_asc') orderBy = 't.amount_minor ASC, t.id ASC';

  const whereClause = conditions.join(' AND ');
  const db = getDb();

  const totalRow = db
    .prepare(`
      SELECT COUNT(*) AS cnt
      FROM transactions t
      JOIN wallets w ON w.id = t.wallet_id
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      WHERE ${whereClause}
    `)
    .get(...params) as { cnt: number };

  const rows = db
    .prepare(`
      SELECT
        t.*,
        w.name AS wallet_name,
        dw.name AS destination_wallet_name,
        c.name AS category_name,
        c.icon AS category_icon,
        c.kind AS category_kind,
        (SELECT a.id FROM transaction_attachments a WHERE a.transaction_id = t.id ORDER BY a.id DESC LIMIT 1) AS attachment_id,
        (SELECT a.original_filename FROM transaction_attachments a WHERE a.transaction_id = t.id ORDER BY a.id DESC LIMIT 1) AS attachment_filename
      FROM transactions t
      JOIN wallets w ON w.id = t.wallet_id
      LEFT JOIN wallets dw ON dw.id = t.destination_wallet_id
      LEFT JOIN transaction_categories c ON c.id = t.category_id
      WHERE ${whereClause}
      ORDER BY ${orderBy}
      LIMIT ?
    `)
    .all(...params, limit) as Array<Record<string, unknown>>;

  const tagsByTx = new Map<number, string[]>();
  if (rows.length > 0) {
    const ids = rows.map((r) => Number(r.id));
    const ph = ids.map(() => '?').join(',');
    const tagRows = db
      .prepare(`
        SELECT r.transaction_id, tg.name
        FROM transaction_tag_relations r
        JOIN transaction_tags tg ON tg.id = r.tag_id
        WHERE r.transaction_id IN (${ph})
      `)
      .all(...ids) as Array<{ transaction_id: number; name: string }>;
    for (const tr of tagRows) {
      const list = tagsByTx.get(Number(tr.transaction_id)) ?? [];
      list.push(tr.name);
      tagsByTx.set(Number(tr.transaction_id), list);
    }
  }

  const transactions: TransactionRecord[] = rows.map((r) => {
    const txId = Number(r.id);
    return {
      id: txId,
      publicId: String(r.public_id),
      workspaceId: Number(r.workspace_id),
      walletId: Number(r.wallet_id),
      walletName: String(r.wallet_name),
      destinationWalletId: r.destination_wallet_id ? Number(r.destination_wallet_id) : null,
      destinationWalletName: r.destination_wallet_name ? String(r.destination_wallet_name) : null,
      transactionGroupId: r.transaction_group_id ? String(r.transaction_group_id) : null,
      transactionNumber: String(r.transaction_number),
      transactionType: String(r.transaction_type) as TransactionType,
      transferDirection: r.transfer_direction ? (String(r.transfer_direction) as 'out' | 'in') : null,
      adjustmentDirection: r.adjustment_direction ? (String(r.adjustment_direction) as AdjustmentDirection) : null,
      categoryId: r.category_id ? Number(r.category_id) : null,
      categoryName: r.category_name ? String(r.category_name) : null,
      categoryIcon: r.category_icon ? String(r.category_icon) : null,
      categoryKind: r.category_kind ? (String(r.category_kind) as TransactionRecord['categoryKind']) : null,
      description: String(r.description),
      amountMinor: Number(r.amount_minor),
      currencyCode: String(r.currency_code),
      transactionDate: String(r.transaction_date),
      notes: r.notes ? String(r.notes) : null,
      tags: tagsByTx.get(txId) ?? [],
      attachmentId: r.attachment_id ? Number(r.attachment_id) : null,
      attachmentFilename: r.attachment_filename ? String(r.attachment_filename) : null,
      status: String(r.status) as TransactionRecord['status'],
      createdAt: String(r.created_at),
    };
  });

  return ok({ transactions, total: Number(totalRow.cnt) });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (auth.error) return auth.error;

  const contentType = req.headers.get('content-type') ?? '';
  let fields: Record<string, unknown> = {};
  let receiptFile: File | null = null;

  if (contentType.includes('multipart/form-data')) {
    const formData = await req.formData();
    formData.forEach((value, key) => {
      if (value instanceof File) {
        if (key === 'receipt' || key === 'attachment' || key === 'file') {
          if (value.size > 0) receiptFile = value;
        }
      } else {
        fields[key] = value;
      }
    });
  } else {
    const json = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!json) return fail('Invalid request body', 400);
    fields = json;
  }

  if (receiptFile) {
    const f = receiptFile as File;
    if (!ALLOWED_MIME_EXTENSIONS[f.type.toLowerCase()]) {
      return fail('Receipt file must be PNG, JPEG, WEBP, or PDF', 400);
    }
    if (f.size > MAX_ATTACHMENT_BYTES) {
      return fail('Receipt file exceeds the 5 MB limit', 400);
    }
  }

  const rawType = String(fields.transactionType ?? fields.type ?? 'expense').trim();
  const walletId = Number(fields.walletId ?? fields.sourceWalletId);
  const amount = Number(fields.amount);
  const rawDate = typeof fields.date === 'string' && fields.date.trim()
    ? fields.date.trim()
    : typeof fields.transactionDate === 'string' && fields.transactionDate.trim()
      ? fields.transactionDate.trim()
      : `${todayJakartaISO()}T12:00:00+07:00`;
  const description = typeof fields.description === 'string' ? fields.description.trim() : '';
  const notes = typeof fields.notes === 'string' ? fields.notes.trim() || null : null;
  const idempotencyKey = typeof fields.idempotencyKey === 'string' && fields.idempotencyKey.trim()
    ? fields.idempotencyKey.trim()
    : null;

  if (!ALL_TX_TYPES.has(rawType)) {
    return fail('Invalid transaction type', 400);
  }
  if (!Number.isInteger(walletId) || walletId <= 0) {
    return fail('Valid walletId is required', 400);
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return fail('Amount must be greater than zero', 400);
  }

  try {
    const db = getDb();

    if (rawType === 'transfer') {
      const destinationWalletId = Number(fields.destinationWalletId);
      if (!Number.isInteger(destinationWalletId) || destinationWalletId <= 0) {
        return fail('Valid destinationWalletId is required for transfer', 400);
      }
      const exchangeRateRaw = fields.exchangeRate !== undefined && fields.exchangeRate !== ''
        ? Number(fields.exchangeRate)
        : undefined;
      const feeRaw = fields.fee !== undefined && fields.fee !== ''
        ? Number(fields.fee)
        : 0;

      const result = createTransfer({
        workspaceId: auth.workspaceId,
        userId: auth.user.id,
        sourceWalletId: walletId,
        destinationWalletId,
        sourceAmountMinor: toMinor(amount),
        exchangeRate: exchangeRateRaw && Number.isFinite(exchangeRateRaw) ? exchangeRateRaw : undefined,
        transferFeeMinor: Number.isFinite(feeRaw) && feeRaw >= 0 ? toMinor(feeRaw) : 0,
        transferDate: rawDate,
        description: description || undefined,
        notes,
        idempotencyKey,
      }, db);

      let attachment: { attachmentId: number; attachmentFilename: string } | null = null;
      if (receiptFile) {
        attachment = await persistReceipt(receiptFile, result.outTxId, auth.user.id);
      }
      return ok({ ...result, ...(attachment ?? {}) }, 'Transfer recorded', 201);
    }

    if (rawType === 'balance_adjustment') {
      const dirRaw = String(fields.adjustmentDirection ?? fields.direction ?? '').trim();
      if (dirRaw !== 'increase' && dirRaw !== 'decrease') {
        return fail("Adjustment direction must be 'increase' or 'decrease'", 400);
      }
      const reason = typeof fields.reason === 'string' && fields.reason.trim()
        ? fields.reason.trim()
        : (notes || description);
      if (!reason) {
        return fail('Balance adjustment requires a reason', 400);
      }

      const result = createBalanceAdjustment({
        workspaceId: auth.workspaceId,
        userId: auth.user.id,
        walletId,
        direction: dirRaw,
        amountMinor: toMinor(amount),
        reason,
        adjustmentDate: rawDate,
      }, db);

      let attachment: { attachmentId: number; attachmentFilename: string } | null = null;
      if (receiptFile) {
        attachment = await persistReceipt(receiptFile, result.id, auth.user.id);
      }
      return ok({ ...result, ...(attachment ?? {}) }, 'Balance adjustment recorded', 201);
    }

    if (!description) {
      return fail('Description is required', 400);
    }

    let categoryId: number | null = null;
    if (fields.categoryId !== undefined && fields.categoryId !== null && fields.categoryId !== '') {
      const parsedCat = Number(fields.categoryId);
      if (!Number.isInteger(parsedCat) || parsedCat <= 0) {
        return fail('Invalid categoryId', 400);
      }
      const catRow = db
        .prepare('SELECT id FROM transaction_categories WHERE id = ? AND workspace_id = ?')
        .get(parsedCat, auth.workspaceId);
      if (!catRow) {
        return fail('Category not found in this workspace', 404);
      }
      categoryId = parsedCat;
    }

    const tags = parseTags(fields.tags);
    const result = createTransaction({
      workspaceId: auth.workspaceId,
      userId: auth.user.id,
      walletId,
      transactionType: rawType as Exclude<TransactionType, 'transfer' | 'balance_adjustment'>,
      categoryId,
      description,
      amountMinor: toMinor(amount),
      transactionDate: rawDate,
      notes,
      tags,
      idempotencyKey,
    }, db);

    let attachment: { attachmentId: number; attachmentFilename: string } | null = null;
    if (receiptFile) {
      attachment = await persistReceipt(receiptFile, result.id, auth.user.id);
    }

    return ok({ ...result, ...(attachment ?? {}) }, 'Transaction recorded', 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to create transaction';
    return fail(message, message.includes('not found') ? 404 : 400);
  }
}
