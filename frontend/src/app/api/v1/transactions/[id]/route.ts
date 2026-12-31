import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireSuperAdmin } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import {
  attachTags,
  deleteTransaction,
  syncWalletBalance,
  writeAudit,
} from '@/lib/finance/ledger';
import { toMinor } from '@/lib/finance/money';
import type {
  AdjustmentDirection,
  TransactionRecord,
  TransactionType,
} from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

async function loadTransaction(workspaceId: number, txId: number): Promise<TransactionRecord | null> {
  const db = await getDb();
  const r = await db.get<Record<string, unknown>>(
    `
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
      WHERE t.id = ? AND t.workspace_id = ? AND t.deleted_at IS NULL
    `,
    txId,
    workspaceId
  );

  if (!r) return null;

  const tagRows = await db.all<{ name: string }>(
    `
      SELECT tg.name
      FROM transaction_tag_relations rel
      JOIN transaction_tags tg ON tg.id = rel.tag_id
      WHERE rel.transaction_id = ?
    `,
    txId
  );

  return {
    id: Number(r.id),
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
    tags: tagRows.map((t) => t.name),
    attachmentId: r.attachment_id ? Number(r.attachment_id) : null,
    attachmentFilename: r.attachment_filename ? String(r.attachment_filename) : null,
    status: String(r.status) as TransactionRecord['status'],
    createdAt: String(r.created_at),
  };
}

export async function GET(req: NextRequest, context: RouteContext) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const txId = parseIntId(id);
  if (!txId) return fail('Invalid transaction id', 400);

  const tx = await loadTransaction(auth.workspaceId, txId);
  if (!tx) return fail('Transaction not found', 404);
  return ok(tx);
}

export async function PUT(req: NextRequest, context: RouteContext) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const txId = parseIntId(id);
  if (!txId) return fail('Invalid transaction id', 400);

  const body = (await req.json().catch(() => null)) as {
    description?: unknown;
    amount?: unknown;
    categoryId?: unknown;
    walletId?: unknown;
    date?: unknown;
    transactionDate?: unknown;
    notes?: unknown;
    tags?: unknown;
  } | null;

  if (!body) return fail('Invalid request body', 400);

  const db = await getDb();
  const existing = await db.get<{
    id: number;
    wallet_id: number;
    category_id: number | null;
    description: string;
    amount_minor: number;
    currency_code: string;
    transaction_date: string;
    notes: string | null;
    transaction_type: string;
  }>(
    `
      SELECT id, wallet_id, category_id, description, amount_minor, currency_code,
             transaction_date, notes, transaction_type
      FROM transactions
      WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL
    `,
    txId,
    auth.workspaceId
  );

  if (!existing) return fail('Transaction not found', 404);

  const nextDescription =
    body.description !== undefined
      ? typeof body.description === 'string'
        ? body.description.trim()
        : ''
      : existing.description;
  if (!nextDescription) return fail('Description cannot be empty', 400);

  let nextAmountMinor = Number(existing.amount_minor);
  if (body.amount !== undefined) {
    const parsed = Number(body.amount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return fail('Amount must be greater than zero', 400);
    }
    nextAmountMinor = toMinor(parsed);
  }

  let nextCategoryId = existing.category_id;
  if (body.categoryId !== undefined) {
    if (body.categoryId === null || body.categoryId === '') {
      nextCategoryId = null;
    } else {
      const parsedCat = Number(body.categoryId);
      if (!Number.isInteger(parsedCat) || parsedCat <= 0) {
        return fail('Invalid categoryId', 400);
      }
      const catExists = await db.get('SELECT id FROM transaction_categories WHERE id = ? AND workspace_id = ?', parsedCat, auth.workspaceId);
      if (!catExists) return fail('Category not found in this workspace', 404);
      nextCategoryId = parsedCat;
    }
  }

  let nextWalletId = Number(existing.wallet_id);
  let nextCurrencyCode = existing.currency_code;
  if (body.walletId !== undefined) {
    const parsedWallet = Number(body.walletId);
    if (!Number.isInteger(parsedWallet) || parsedWallet <= 0) {
      return fail('Invalid walletId', 400);
    }
    const walletRow = await db.get<{ id: number; currency_code: string }>(
      'SELECT id, currency_code FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1',
      parsedWallet,
      auth.workspaceId
    );
    if (!walletRow) return fail('Wallet not found in this workspace', 404);
    nextWalletId = Number(walletRow.id);
    nextCurrencyCode = walletRow.currency_code;
  }

  const rawDate = body.transactionDate !== undefined ? body.transactionDate : body.date;
  const nextDate =
    rawDate !== undefined
      ? typeof rawDate === 'string' && rawDate.trim()
        ? rawDate.trim()
        : existing.transaction_date
      : existing.transaction_date;

  const nextNotes =
    body.notes !== undefined
      ? typeof body.notes === 'string'
        ? body.notes.trim() || null
        : null
      : existing.notes;

  const hasTags = Array.isArray(body.tags);
  const nextTags = hasTags
    ? (body.tags as unknown[]).filter((v): v is string => typeof v === 'string')
    : undefined;

  const touchedWallets = new Set<number>([Number(existing.wallet_id), nextWalletId]);
  const now = new Date().toISOString();

  try {
    await db.transaction(async (tx) => {
      await tx.run(
        `
          UPDATE transactions
          SET wallet_id = ?, category_id = ?, description = ?, amount_minor = ?,
              currency_code = ?, transaction_date = ?, notes = ?, updated_at = ?
          WHERE id = ? AND workspace_id = ?
        `,
        nextWalletId,
        nextCategoryId,
        nextDescription,
        nextAmountMinor,
        nextCurrencyCode,
        nextDate,
        nextNotes,
        now,
        txId,
        auth.workspaceId
      );

      if (hasTags) {
        await attachTags(tx, auth.workspaceId, txId, nextTags);
      }

      for (const wId of touchedWallets) {
        await syncWalletBalance(tx, wId, 'transaction_update');
      }

      await writeAudit(tx, {
        transactionId: txId,
        workspaceId: auth.workspaceId,
        userId: auth.user.id,
        action: 'update',
        oldValues: {
          walletId: existing.wallet_id,
          categoryId: existing.category_id,
          description: existing.description,
          amountMinor: existing.amount_minor,
          transactionDate: existing.transaction_date,
          notes: existing.notes,
        },
        newValues: {
          walletId: nextWalletId,
          categoryId: nextCategoryId,
          description: nextDescription,
          amountMinor: nextAmountMinor,
          transactionDate: nextDate,
          notes: nextNotes,
          ...(hasTags ? { tags: nextTags } : {}),
        },
      });
    });
  } catch (err) {
    console.error('PUT /api/v1/transactions/[id] error:', err);
    return fail('Failed to update transaction', 500);
  }

  const updated = await loadTransaction(auth.workspaceId, txId);
  return ok(updated, 'Transaction updated');
}

export const PATCH = PUT;

export async function DELETE(req: NextRequest, context: RouteContext) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const txId = parseIntId(id);
  if (!txId) return fail('Invalid transaction id', 400);

  const deleted = await deleteTransaction(auth.workspaceId, auth.user.id, txId);
  if (!deleted) return fail('Transaction not found', 404);

  return ok({ id: txId, deleted: true }, 'Transaction deleted');
}
