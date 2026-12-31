import { randomUUID } from 'node:crypto';
import { getDb, type DbClient } from '@/lib/db/client';
import type { AdjustmentDirection, TransactionType } from '@/types/finance';

export function computeSignedDelta(
  type: TransactionType,
  amountMinor: number,
  transferDirection: 'out' | 'in' | null,
  adjustmentDirection: AdjustmentDirection | null
): number {
  switch (type) {
    case 'income':
    case 'debt_receipt':
    case 'investment_sale':
    case 'asset_sale':
      return amountMinor;
    case 'expense':
    case 'debt_payment':
    case 'investment_purchase':
    case 'asset_purchase':
      return -amountMinor;
    case 'transfer':
      return transferDirection === 'in' ? amountMinor : -amountMinor;
    case 'balance_adjustment':
      return adjustmentDirection === 'increase' ? amountMinor : -amountMinor;
  }
}

export async function generateTransactionNumber(db: DbClient, dateIso: string): Promise<string> {
  const compact = dateIso.slice(0, 10).replaceAll('-', '');
  const rand = randomUUID().replaceAll('-', '').slice(0, 6).toUpperCase();
  const candidate = `TXN-${compact}-${rand}`;
  const exists = await db.get('SELECT 1 FROM transactions WHERE transaction_number = ?', candidate);
  if (exists) {
    return `TXN-${compact}-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
  }
  return candidate;
}

export async function writeAudit(
  db: DbClient,
  params: {
    transactionId: number | null;
    workspaceId: number;
    userId: number;
    action: string;
    oldValues?: Record<string, unknown> | null;
    newValues?: Record<string, unknown> | null;
  }
): Promise<void> {
  await db.run(
    `
      INSERT INTO transaction_audits (transaction_id, workspace_id, changed_by, action, old_values, new_values, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
    params.transactionId,
    params.workspaceId,
    params.userId,
    params.action,
    params.oldValues ? JSON.stringify(params.oldValues) : null,
    params.newValues ? JSON.stringify(params.newValues) : null,
    new Date().toISOString()
  );
}

export async function syncWalletBalance(db: DbClient, walletId: number, source = 'ledger'): Promise<number> {
  const wallet = await db.get<{ opening_balance_minor: number }>(
    'SELECT opening_balance_minor FROM wallets WHERE id = ?',
    walletId
  );
  if (!wallet) throw new Error('Wallet not found');

  const rows = await db.all<{
    transaction_type: TransactionType;
    transfer_direction: 'out' | 'in' | null;
    adjustment_direction: AdjustmentDirection | null;
    amount_minor: number;
  }>(
    `
      SELECT transaction_type, transfer_direction, adjustment_direction, amount_minor
      FROM transactions
      WHERE wallet_id = ? AND deleted_at IS NULL AND status = 'posted'
    `,
    walletId
  );

  let total = Number(wallet.opening_balance_minor);
  for (const r of rows) {
    total += computeSignedDelta(r.transaction_type, Number(r.amount_minor), r.transfer_direction, r.adjustment_direction);
  }

  const now = new Date().toISOString();
  await db.run('UPDATE wallets SET current_balance_minor = ?, updated_at = ? WHERE id = ?', total, now, walletId);
  await db.run(
    'INSERT INTO wallet_balance_history (wallet_id, balance_minor, recorded_at, source) VALUES (?, ?, ?, ?)',
    walletId,
    total,
    now,
    source
  );
  return total;
}

export async function attachTags(
  db: DbClient,
  workspaceId: number,
  transactionId: number,
  tags: string[] | undefined
): Promise<void> {
  await db.run('DELETE FROM transaction_tag_relations WHERE transaction_id = ?', transactionId);
  if (!tags || tags.length === 0) return;
  for (const raw of tags) {
    const clean = raw.trim().slice(0, 40);
    if (!clean) continue;
    await db.run('INSERT OR IGNORE INTO transaction_tags (workspace_id, name) VALUES (?, ?)', workspaceId, clean);
    const row = await db.get<{ id: number }>(
      'SELECT id FROM transaction_tags WHERE workspace_id = ? AND name = ?',
      workspaceId,
      clean
    );
    if (row) {
      await db.run(
        'INSERT OR IGNORE INTO transaction_tag_relations (transaction_id, tag_id) VALUES (?, ?)',
        transactionId,
        row.id
      );
    }
  }
}

export interface CreateTransactionInput {
  workspaceId: number;
  userId: number;
  walletId: number;
  transactionType: Exclude<TransactionType, 'transfer' | 'balance_adjustment'>;
  categoryId: number | null;
  description: string;
  amountMinor: number;
  transactionDate: string;
  notes?: string | null;
  tags?: string[];
  idempotencyKey?: string | null;
}

export async function createTransaction(
  input: CreateTransactionInput,
  db?: DbClient
): Promise<{ id: number; transactionNumber: string }> {
  if (input.amountMinor <= 0) throw new Error('Amount must be greater than zero');
  const database = db ?? (await getDb());

  return database.transaction(async (tx) => {
    if (input.idempotencyKey) {
      const dup = await tx.get<{ id: number; transaction_number: string }>(
        'SELECT id, transaction_number FROM transactions WHERE workspace_id = ? AND idempotency_key = ? AND deleted_at IS NULL',
        input.workspaceId,
        input.idempotencyKey
      );
      if (dup) {
        return { id: Number(dup.id), transactionNumber: dup.transaction_number };
      }
    }

    const wallet = await tx.get<{ id: number; currency_code: string }>(
      'SELECT id, currency_code FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1',
      input.walletId,
      input.workspaceId
    );
    if (!wallet) throw new Error('Wallet not found in active workspace');

    const now = new Date().toISOString();
    const txNumber = await generateTransactionNumber(tx, input.transactionDate);
    const res = await tx.run(
      `
        INSERT INTO transactions (
          public_id, workspace_id, wallet_id, transaction_number, transaction_type,
          category_id, description, amount_minor, currency_code, transaction_date,
          notes, status, idempotency_key, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?)
      `,
      randomUUID(),
      input.workspaceId,
      input.walletId,
      txNumber,
      input.transactionType,
      input.categoryId,
      input.description.trim(),
      input.amountMinor,
      wallet.currency_code,
      input.transactionDate,
      input.notes ?? null,
      input.idempotencyKey ?? null,
      input.userId,
      now,
      now
    );
    const txId = Number(res.lastInsertRowid);
    await attachTags(tx, input.workspaceId, txId, input.tags);
    await syncWalletBalance(tx, input.walletId, 'transaction_create');
    await writeAudit(tx, {
      transactionId: txId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      action: 'create',
      newValues: { txNumber, type: input.transactionType, amountMinor: input.amountMinor, description: input.description },
    });

    return { id: txId, transactionNumber: txNumber };
  });
}

export interface CreateTransferInput {
  workspaceId: number;
  userId: number;
  sourceWalletId: number;
  destinationWalletId: number;
  sourceAmountMinor: number;
  destinationAmountMinor?: number;
  exchangeRate?: number;
  transferFeeMinor?: number;
  transferDate: string;
  description?: string;
  notes?: string | null;
  idempotencyKey?: string | null;
}

export async function createTransfer(
  input: CreateTransferInput,
  db?: DbClient
): Promise<{ groupId: string; outTxId: number; inTxId: number; feeTxId: number | null }> {
  if (input.sourceWalletId === input.destinationWalletId) {
    throw new Error('Source and destination wallets must be different');
  }
  if (input.sourceAmountMinor <= 0) {
    throw new Error('Transfer amount must be greater than zero');
  }
  const database = db ?? (await getDb());

  return database.transaction(async (tx) => {
    const src = await tx.get<{ id: number; name: string; currency_code: string }>(
      'SELECT id, name, currency_code FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1',
      input.sourceWalletId,
      input.workspaceId
    );
    const dst = await tx.get<{ id: number; name: string; currency_code: string }>(
      'SELECT id, name, currency_code FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1',
      input.destinationWalletId,
      input.workspaceId
    );

    if (!src || !dst) throw new Error('Source or destination wallet not found in workspace');

    const rate = input.exchangeRate && input.exchangeRate > 0 ? input.exchangeRate : 1;
    const destAmountMinor =
      input.destinationAmountMinor && input.destinationAmountMinor > 0
        ? input.destinationAmountMinor
        : Math.round(input.sourceAmountMinor * rate);
    const feeMinor = input.transferFeeMinor && input.transferFeeMinor > 0 ? input.transferFeeMinor : 0;
    const groupId = randomUUID();
    const now = new Date().toISOString();
    const desc = (input.description?.trim() || `Transfer ${src.name} to ${dst.name}`).slice(0, 140);

    const outRes = await tx.run(
      `
        INSERT INTO transactions (
          public_id, workspace_id, wallet_id, destination_wallet_id, transaction_group_id,
          transaction_number, transaction_type, transfer_direction, description, amount_minor,
          currency_code, transaction_date, notes, status, idempotency_key, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'transfer', 'out', ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?)
      `,
      randomUUID(),
      input.workspaceId,
      src.id,
      dst.id,
      groupId,
      await generateTransactionNumber(tx, input.transferDate),
      desc,
      input.sourceAmountMinor,
      src.currency_code,
      input.transferDate,
      input.notes ?? null,
      input.idempotencyKey ?? null,
      input.userId,
      now,
      now
    );
    const outTxId = Number(outRes.lastInsertRowid);

    const inRes = await tx.run(
      `
        INSERT INTO transactions (
          public_id, workspace_id, wallet_id, destination_wallet_id, transaction_group_id,
          transaction_number, transaction_type, transfer_direction, description, amount_minor,
          currency_code, transaction_date, notes, status, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'transfer', 'in', ?, ?, ?, ?, ?, 'posted', ?, ?, ?)
      `,
      randomUUID(),
      input.workspaceId,
      dst.id,
      src.id,
      groupId,
      await generateTransactionNumber(tx, input.transferDate),
      desc,
      destAmountMinor,
      dst.currency_code,
      input.transferDate,
      input.notes ?? `Received from ${src.name}`,
      input.userId,
      now,
      now
    );
    const inTxId = Number(inRes.lastInsertRowid);

    await tx.run(
      `
        INSERT INTO wallet_transfers (
          workspace_id, source_wallet_id, destination_wallet_id, source_amount_minor,
          destination_amount_minor, source_currency, destination_currency, exchange_rate_micros,
          transfer_fee_minor, transfer_date, transaction_group_id, notes, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      input.workspaceId,
      src.id,
      dst.id,
      input.sourceAmountMinor,
      destAmountMinor,
      src.currency_code,
      dst.currency_code,
      Math.round(rate * 1_000_000),
      feeMinor,
      input.transferDate,
      groupId,
      input.notes ?? null,
      input.userId,
      now
    );

    let feeTxId: number | null = null;
    if (feeMinor > 0) {
      const feeCat = await tx.get<{ id: number }>(
        "SELECT id FROM transaction_categories WHERE workspace_id = ? AND name = 'Bills & Transit' LIMIT 1",
        input.workspaceId
      );
      const feeRes = await tx.run(
        `
          INSERT INTO transactions (
            public_id, workspace_id, wallet_id, transaction_group_id, transaction_number,
            transaction_type, category_id, description, amount_minor, currency_code,
            transaction_date, notes, status, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'expense', ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?)
        `,
        randomUUID(),
        input.workspaceId,
        src.id,
        groupId,
        await generateTransactionNumber(tx, input.transferDate),
        feeCat?.id ?? null,
        `Transfer fee (${src.name} to ${dst.name})`,
        feeMinor,
        src.currency_code,
        input.transferDate,
        'Recorded separately as expense per accounting rule',
        input.userId,
        now,
        now
      );
      feeTxId = Number(feeRes.lastInsertRowid);
    }

    await syncWalletBalance(tx, src.id, 'transfer_out');
    await syncWalletBalance(tx, dst.id, 'transfer_in');
    await writeAudit(tx, {
      transactionId: outTxId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      action: 'transfer',
      newValues: { groupId, src: src.name, dst: dst.name, sourceAmountMinor: input.sourceAmountMinor, feeMinor },
    });

    return { groupId, outTxId, inTxId, feeTxId };
  });
}

export interface CreateAdjustmentInput {
  workspaceId: number;
  userId: number;
  walletId: number;
  direction: AdjustmentDirection;
  amountMinor: number;
  reason: string;
  adjustmentDate: string;
}

export async function createBalanceAdjustment(
  input: CreateAdjustmentInput,
  db?: DbClient
): Promise<{ id: number; transactionNumber: string; newBalanceMinor: number }> {
  if (input.amountMinor <= 0) throw new Error('Adjustment amount must be greater than zero');
  if (!input.reason.trim()) throw new Error('Balance adjustment requires a reason');
  const database = db ?? (await getDb());

  return database.transaction(async (tx) => {
    const wallet = await tx.get<{ id: number; currency_code: string; current_balance_minor: number }>(
      'SELECT id, currency_code, current_balance_minor FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1',
      input.walletId,
      input.workspaceId
    );
    if (!wallet) throw new Error('Wallet not found in workspace');

    const now = new Date().toISOString();
    const txNumber = await generateTransactionNumber(tx, input.adjustmentDate);
    const res = await tx.run(
      `
        INSERT INTO transactions (
          public_id, workspace_id, wallet_id, transaction_number, transaction_type,
          adjustment_direction, description, amount_minor, currency_code, transaction_date,
          notes, status, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'balance_adjustment', ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?)
      `,
      randomUUID(),
      input.workspaceId,
      wallet.id,
      txNumber,
      input.direction,
      `Balance adjustment (${input.direction})`,
      input.amountMinor,
      wallet.currency_code,
      input.adjustmentDate,
      input.reason.trim(),
      input.userId,
      now,
      now
    );
    const txId = Number(res.lastInsertRowid);
    const newBalanceMinor = await syncWalletBalance(tx, wallet.id, 'balance_adjustment');
    await writeAudit(tx, {
      transactionId: txId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      action: 'balance_adjustment',
      oldValues: { balanceMinor: wallet.current_balance_minor },
      newValues: { direction: input.direction, amountMinor: input.amountMinor, reason: input.reason.trim(), newBalanceMinor },
    });

    return { id: txId, transactionNumber: txNumber, newBalanceMinor };
  });
}

export async function deleteTransaction(
  workspaceId: number,
  userId: number,
  transactionId: number,
  db?: DbClient
): Promise<boolean> {
  const database = db ?? (await getDb());

  return database.transaction(async (tx) => {
    const row = await tx.get<{
      id: number;
      wallet_id: number;
      transaction_group_id: string | null;
      transaction_type: string;
      amount_minor: number;
      description: string;
    }>(
      `
        SELECT id, wallet_id, transaction_group_id, transaction_type, amount_minor, description
        FROM transactions
        WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL
      `,
      transactionId,
      workspaceId
    );
    if (!row) {
      return false;
    }

    const now = new Date().toISOString();
    const touchedWallets = new Set<number>([Number(row.wallet_id)]);

    if (row.transaction_type === 'transfer' && row.transaction_group_id) {
      const peers = await tx.all<{ id: number; wallet_id: number }>(
        'SELECT id, wallet_id FROM transactions WHERE transaction_group_id = ? AND workspace_id = ? AND deleted_at IS NULL',
        row.transaction_group_id,
        workspaceId
      );
      for (const p of peers) {
        await tx.run('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ?', now, now, p.id);
        touchedWallets.add(Number(p.wallet_id));
      }
    } else {
      await tx.run('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ?', now, now, row.id);
    }

    for (const wId of touchedWallets) {
      await syncWalletBalance(tx, wId, 'transaction_delete');
    }

    await writeAudit(tx, {
      transactionId: row.id,
      workspaceId,
      userId,
      action: 'delete',
      oldValues: { type: row.transaction_type, amountMinor: row.amount_minor, description: row.description },
    });

    return true;
  });
}

export async function reconcileWalletBalance(
  workspaceId: number,
  walletId: number,
  db?: DbClient
): Promise<{
  previousMinor: number;
  computedMinor: number;
  corrected: boolean;
}> {
  const database = db ?? (await getDb());
  const wallet = await database.get<{ id: number; current_balance_minor: number }>(
    'SELECT id, current_balance_minor FROM wallets WHERE id = ? AND workspace_id = ?',
    walletId,
    workspaceId
  );
  if (!wallet) throw new Error('Wallet not found');
  const previousMinor = Number(wallet.current_balance_minor);
  const computedMinor = await syncWalletBalance(database, walletId, 'reconcile');
  return { previousMinor, computedMinor, corrected: previousMinor !== computedMinor };
}
