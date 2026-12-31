import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { fail, ok, requireSuperAdmin } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { toMinor } from '@/lib/finance/money';
import { listWallets } from '@/lib/finance/reports';
import type { WalletFolder, WalletType } from '@/types/finance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_WALLET_TYPES: WalletType[] = [
  'cash',
  'bank',
  'e_wallet',
  'savings',
  'credit_card',
  'paylater',
  'foreign_currency',
  'gold',
  'stock',
  'crypto',
  'investment',
  'other_asset',
];

export async function GET(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  const db = await getDb();
  const wallets = await listWallets(auth.workspaceId, db);
  const folderRows = await db.all<{ id: number; workspace_id: number; name: string; sort_order: number }>(
    'SELECT id, workspace_id, name, sort_order FROM wallet_folders WHERE workspace_id = ? ORDER BY sort_order ASC, id ASC',
    auth.workspaceId
  );

  const folders: WalletFolder[] = folderRows.map((f) => ({
    id: Number(f.id),
    workspaceId: Number(f.workspace_id),
    name: String(f.name),
    sortOrder: Number(f.sort_order),
  }));

  return ok({ wallets, folders });
}

export async function POST(req: NextRequest) {
  const auth = await requireSuperAdmin(req);
  if (auth.error) return auth.error;

  try {
    const body = (await req.json().catch(() => null)) as {
      name?: unknown;
      icon?: unknown;
      walletType?: unknown;
      currencyCode?: unknown;
      openingBalance?: unknown;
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

    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const rawType = typeof body?.walletType === 'string' ? body.walletType.trim() : '';
    const rawCurrency = typeof body?.currencyCode === 'string' ? body.currencyCode.trim().toUpperCase() : 'IDR';
    const openingRaw =
      body?.openingBalance === undefined || body?.openingBalance === null || body?.openingBalance === ''
        ? 0
        : Number(body.openingBalance);
    const folderIdRaw =
      body?.folderId === undefined || body?.folderId === null || body?.folderId === ''
        ? null
        : Number(body.folderId);
    const institutionName =
      typeof body?.institutionName === 'string' && body.institutionName.trim()
        ? body.institutionName.trim().slice(0, 80)
        : null;
    const icon = typeof body?.icon === 'string' && body.icon.trim() ? body.icon.trim().slice(0, 64) : null;

    if (!name || name.length > 80) {
      return fail('Wallet name must be between 1 and 80 characters', 400);
    }
    if (!VALID_WALLET_TYPES.includes(rawType as WalletType)) {
      return fail('Invalid wallet type', 400);
    }
    if (!/^[A-Z]{3}$/.test(rawCurrency)) {
      return fail('Currency code must be a 3-letter ISO code', 400);
    }
    if (!Number.isFinite(openingRaw)) {
      return fail('Opening balance must be a valid number', 400);
    }
    if (folderIdRaw !== null && (!Number.isInteger(folderIdRaw) || folderIdRaw <= 0)) {
      return fail('Invalid folderId', 400);
    }

    const walletType = rawType as WalletType;
    const includeInTotal =
      typeof body?.includeInTotal === 'boolean'
        ? body.includeInTotal
          ? 1
          : 0
        : walletType === 'credit_card' || walletType === 'paylater'
          ? 0
          : 1;

    const db = await getDb();
    if (folderIdRaw !== null) {
      const folder = await db.get('SELECT id FROM wallet_folders WHERE id = ? AND workspace_id = ?', folderIdRaw, auth.workspaceId);
      if (!folder) {
        return fail('Selected folder does not exist in this workspace', 404);
      }
    }

    const openingMinor = toMinor(openingRaw);
    const now = new Date().toISOString();

    let walletId = 0;
    try {
      walletId = await db.transaction(async (tx) => {
        const res = await tx.run(
          `
            INSERT INTO wallets (
              public_id, workspace_id, folder_id, name, icon, wallet_type, currency_code,
              opening_balance_minor, current_balance_minor, include_in_total, institution_name,
              is_active, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
          `,
          randomUUID(),
          auth.workspaceId,
          folderIdRaw,
          name,
          icon,
          walletType,
          rawCurrency,
          openingMinor,
          openingMinor,
          includeInTotal,
          institutionName,
          now,
          now
        );
        const newId = Number(res.lastInsertRowid);

        await tx.run(
          `
            INSERT INTO wallet_balance_history (wallet_id, balance_minor, recorded_at, source)
            VALUES (?, ?, ?, 'opening')
          `,
          newId,
          openingMinor,
          now
        );

        if ((walletType === 'credit_card' || walletType === 'paylater') && body?.creditCard) {
          const limitRaw = Number(body.creditCard.creditLimit ?? 0);
          const billingDay = Number(body.creditCard.billingDay ?? 25);
          const dueDay = Number(body.creditCard.dueDay ?? 5);
          const minPayRaw = Number(body.creditCard.minimumPayment ?? 0);

          if (!Number.isFinite(limitRaw) || limitRaw < 0) {
            throw new Error('Credit limit must be a non-negative number');
          }
          if (!Number.isInteger(billingDay) || billingDay < 1 || billingDay > 31) {
            throw new Error('Billing day must be between 1 and 31');
          }
          if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
            throw new Error('Due day must be between 1 and 31');
          }
          if (!Number.isFinite(minPayRaw) || minPayRaw < 0) {
            throw new Error('Minimum payment must be a non-negative number');
          }

          await tx.run(
            `
              INSERT INTO credit_cards (wallet_id, credit_limit_minor, billing_day, due_day, minimum_payment_minor)
              VALUES (?, ?, ?, ?, ?)
            `,
            newId,
            toMinor(limitRaw),
            billingDay,
            dueDay,
            toMinor(minPayRaw)
          );
        }
        return newId;
      });
    } catch (txErr) {
      const msg = txErr instanceof Error ? txErr.message : 'Failed to create wallet';
      return fail(msg, 400);
    }

    const created = (await listWallets(auth.workspaceId, db)).find((w) => w.id === walletId);
    return ok(created ?? { id: walletId }, 'Wallet created', 201);
  } catch (err) {
    console.error('POST /api/v1/wallets error:', err);
    return fail('Failed to create wallet', 500);
  }
}
