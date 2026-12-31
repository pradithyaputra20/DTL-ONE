import { NextRequest } from 'next/server';
import { fail, ok, parseIntId, requireSuperAdmin } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { toMinor } from '@/lib/finance/money';
import { listWallets } from '@/lib/finance/reports';
import type { AdjustmentDirection, TransactionRecord, TransactionType } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, context: RouteContext) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const walletId = parseIntId(id);
  if (!walletId) return fail('Invalid wallet id', 400);

  const db = await getDb();
  const wallet = (await listWallets(auth.workspaceId, db)).find((w) => w.id === walletId);
  if (!wallet) return fail('Wallet not found', 404);

  const txRows = await db.all<Record<string, unknown>>(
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
      WHERE t.workspace_id = ? AND t.wallet_id = ? AND t.deleted_at IS NULL
      ORDER BY t.transaction_date DESC, t.id DESC
      LIMIT 20
    `,
    auth.workspaceId,
    walletId
  );

  const tagsByTx = new Map<number, string[]>();
  if (txRows.length > 0) {
    const ids = txRows.map((r) => Number(r.id));
    const placeholders = ids.map(() => '?').join(',');
    const tagRows = await db.all<{ transaction_id: number; name: string }>(
      `
        SELECT r.transaction_id, tg.name
        FROM transaction_tag_relations r
        JOIN transaction_tags tg ON tg.id = r.tag_id
        WHERE r.transaction_id IN (${placeholders})
      `,
      ...ids
    );
    for (const tr of tagRows) {
      const list = tagsByTx.get(Number(tr.transaction_id)) ?? [];
      list.push(tr.name);
      tagsByTx.set(Number(tr.transaction_id), list);
    }
  }

  const recentTransactions: TransactionRecord[] = txRows.map((r) => {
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

  return ok({ wallet, recentTransactions });
}

export async function PUT(req: NextRequest, context: RouteContext) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const walletId = parseIntId(id);
  if (!walletId) return fail('Invalid wallet id', 400);

  const db = await getDb();
  const existing = await db.get<{
    id: number;
    name: string;
    icon: string | null;
    folder_id: number | null;
    include_in_total: number;
    institution_name: string | null;
    wallet_type: string;
  }>(
    'SELECT id, name, icon, folder_id, include_in_total, institution_name, wallet_type FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1',
    walletId,
    auth.workspaceId
  );

  if (!existing) return fail('Wallet not found', 404);

  try {
    const body = (await req.json().catch(() => null)) as {
      name?: unknown;
      icon?: unknown;
      folderId?: unknown;
      includeInTotal?: unknown;
      institutionName?: unknown;
      creditCard?: {
        creditLimit?: unknown;
        billingDay?: unknown;
        dueDay?: unknown;
        minimumPayment?: unknown;
      } | null;
    } | null;

    const nextName =
      body?.name !== undefined
        ? typeof body.name === 'string'
          ? body.name.trim()
          : ''
        : existing.name;
    if (!nextName || nextName.length > 80) {
      return fail('Wallet name must be between 1 and 80 characters', 400);
    }

    let nextFolderId = existing.folder_id;
    if (body?.folderId !== undefined) {
      if (body.folderId === null || body.folderId === '') {
        nextFolderId = null;
      } else {
        const parsedFolder = Number(body.folderId);
        if (!Number.isInteger(parsedFolder) || parsedFolder <= 0) {
          return fail('Invalid folderId', 400);
        }
        const folderExists = await db.get('SELECT id FROM wallet_folders WHERE id = ? AND workspace_id = ?', parsedFolder, auth.workspaceId);
        if (!folderExists) return fail('Folder not found in this workspace', 404);
        nextFolderId = parsedFolder;
      }
    }

    const nextInclude =
      body?.includeInTotal !== undefined ? (body.includeInTotal ? 1 : 0) : existing.include_in_total;

    const nextInstitution =
      body?.institutionName !== undefined
        ? typeof body.institutionName === 'string' && body.institutionName.trim()
          ? body.institutionName.trim().slice(0, 80)
          : null
        : existing.institution_name;

    const nextIcon =
      body?.icon !== undefined
        ? typeof body.icon === 'string' && body.icon.trim()
          ? body.icon.trim().slice(0, 64)
          : null
        : existing.icon;

    const now = new Date().toISOString();

    try {
      await db.transaction(async (tx) => {
        await tx.run(
          `
            UPDATE wallets
            SET name = ?, icon = ?, folder_id = ?, include_in_total = ?, institution_name = ?, updated_at = ?
            WHERE id = ? AND workspace_id = ?
          `,
          nextName,
          nextIcon,
          nextFolderId,
          nextInclude,
          nextInstitution,
          now,
          walletId,
          auth.workspaceId
        );

        if (body?.creditCard) {
          const existingCc = await tx.get<{
            id: number;
            credit_limit_minor: number;
            billing_day: number;
            due_day: number;
            minimum_payment_minor: number;
          }>(
            'SELECT id, credit_limit_minor, billing_day, due_day, minimum_payment_minor FROM credit_cards WHERE wallet_id = ?',
            walletId
          );

          const limitMinor =
            body.creditCard.creditLimit !== undefined
              ? toMinor(Number(body.creditCard.creditLimit))
              : existingCc?.credit_limit_minor ?? 0;
          const billingDay =
            body.creditCard.billingDay !== undefined
              ? Number(body.creditCard.billingDay)
              : existingCc?.billing_day ?? 25;
          const dueDay =
            body.creditCard.dueDay !== undefined ? Number(body.creditCard.dueDay) : existingCc?.due_day ?? 5;
          const minPayMinor =
            body.creditCard.minimumPayment !== undefined
              ? toMinor(Number(body.creditCard.minimumPayment))
              : existingCc?.minimum_payment_minor ?? 0;

          if (!Number.isInteger(billingDay) || billingDay < 1 || billingDay > 31) {
            throw new Error('Billing day must be between 1 and 31');
          }
          if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
            throw new Error('Due day must be between 1 and 31');
          }

          if (existingCc) {
            await tx.run(
              `
                UPDATE credit_cards
                SET credit_limit_minor = ?, billing_day = ?, due_day = ?, minimum_payment_minor = ?
                WHERE wallet_id = ?
              `,
              limitMinor,
              billingDay,
              dueDay,
              minPayMinor,
              walletId
            );
          } else {
            await tx.run(
              `
                INSERT INTO credit_cards (wallet_id, credit_limit_minor, billing_day, due_day, minimum_payment_minor)
                VALUES (?, ?, ?, ?, ?)
              `,
              walletId,
              limitMinor,
              billingDay,
              dueDay,
              minPayMinor
            );
          }
        }
      });
    } catch (txErr) {
      const msg = txErr instanceof Error ? txErr.message : 'Failed to update wallet';
      return fail(msg, 400);
    }

    const updated = (await listWallets(auth.workspaceId, db)).find((w) => w.id === walletId);
    return ok(updated, 'Wallet updated');
  } catch (err) {
    console.error('PUT /api/v1/wallets/[id] error:', err);
    return fail('Failed to update wallet', 500);
  }
}

export const PATCH = PUT;

export async function DELETE(req: NextRequest, context: RouteContext) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const walletId = parseIntId(id);
  if (!walletId) return fail('Invalid wallet id', 400);

  const db = await getDb();
  const res = await db.run(
    'UPDATE wallets SET is_active = 0, updated_at = ? WHERE id = ? AND workspace_id = ? AND is_active = 1',
    new Date().toISOString(),
    walletId,
    auth.workspaceId
  );

  if (Number(res.changes) === 0) {
    return fail('Wallet not found', 404);
  }

  return ok({ id: walletId, archived: true }, 'Wallet archived');
}
