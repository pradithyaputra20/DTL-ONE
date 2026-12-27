import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getDb } from '@/lib/db/client';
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

export function generateTransactionNumber(db: DatabaseSync, dateIso: string): string {
  const compact = dateIso.slice(0, 10).replaceAll('-', '');
  const rand = randomUUID().replaceAll('-', '').slice(0, 6).toUpperCase();
  const candidate = `TXN-${compact}-${rand}`;
  const exists = db.prepare('SELECT 1 FROM transactions WHERE transaction_number = ?').get(candidate);
  if (exists) {
    return `TXN-${compact}-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
  }
  return candidate;
}

export function writeAudit(
  db: DatabaseSync,
  params: {
    transactionId: number | null;
    workspaceId: number;
    userId: number;
    action: string;
    oldValues?: Record<string, unknown> | null;
    newValues?: Record<string, unknown> | null;
  }
): void {
  db.prepare(`
    INSERT INTO transaction_audits (transaction_id, workspace_id, changed_by, action, old_values, new_values, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.transactionId,
    params.workspaceId,
    params.userId,
    params.action,
    params.oldValues ? JSON.stringify(params.oldValues) : null,
    params.newValues ? JSON.stringify(params.newValues) : null,
    new Date().toISOString()
  );
}

export function syncWalletBalance(db: DatabaseSync, walletId: number, source = 'ledger'): number {
  const wallet = db
    .prepare('SELECT opening_balance_minor FROM wallets WHERE id = ?')
    .get(walletId) as { opening_balance_minor: number } | undefined;
  if (!wallet) throw new Error('Wallet not found');

  const rows = db
    .prepare(`
      SELECT transaction_type, transfer_direction, adjustment_direction, amount_minor
      FROM transactions
      WHERE wallet_id = ? AND deleted_at IS NULL AND status = 'posted'
    `)
    .all(walletId) as Array<{
    transaction_type: TransactionType;
    transfer_direction: 'out' | 'in' | null;
    adjustment_direction: AdjustmentDirection | null;
    amount_minor: number;
  }>;

  let total = Number(wallet.opening_balance_minor);
  for (const r of rows) {
    total += computeSignedDelta(r.transaction_type, Number(r.amount_minor), r.transfer_direction, r.adjustment_direction);
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE wallets SET current_balance_minor = ?, updated_at = ? WHERE id = ?').run(total, now, walletId);
  db.prepare('INSERT INTO wallet_balance_history (wallet_id, balance_minor, recorded_at, source) VALUES (?, ?, ?, ?)').run(
    walletId,
    total,
    now,
    source
  );
  return total;
}

export function attachTags(db: DatabaseSync, workspaceId: number, transactionId: number, tags: string[] | undefined): void {
  db.prepare('DELETE FROM transaction_tag_relations WHERE transaction_id = ?').run(transactionId);
  if (!tags || tags.length === 0) return;
  const upsertTag = db.prepare('INSERT OR IGNORE INTO transaction_tags (workspace_id, name) VALUES (?, ?)');
  const getTag = db.prepare('SELECT id FROM transaction_tags WHERE workspace_id = ? AND name = ?');
  const link = db.prepare('INSERT OR IGNORE INTO transaction_tag_relations (transaction_id, tag_id) VALUES (?, ?)');
  for (const raw of tags) {
    const clean = raw.trim().slice(0, 40);
    if (!clean) continue;
    upsertTag.run(workspaceId, clean);
    const row = getTag.get(workspaceId, clean) as { id: number } | undefined;
    if (row) link.run(transactionId, row.id);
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

export function createTransaction(input: CreateTransactionInput, db: DatabaseSync = getDb()): { id: number; transactionNumber: string } {
  if (input.amountMinor <= 0) throw new Error('Amount must be greater than zero');

  db.exec('BEGIN IMMEDIATE');
  try {
    if (input.idempotencyKey) {
      const dup = db
        .prepare('SELECT id, transaction_number FROM transactions WHERE workspace_id = ? AND idempotency_key = ? AND deleted_at IS NULL')
        .get(input.workspaceId, input.idempotencyKey) as { id: number; transaction_number: string } | undefined;
      if (dup) {
        db.exec('COMMIT');
        return { id: Number(dup.id), transactionNumber: dup.transaction_number };
      }
    }

    const wallet = db
      .prepare('SELECT id, currency_code FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1')
      .get(input.walletId, input.workspaceId) as { id: number; currency_code: string } | undefined;
    if (!wallet) throw new Error('Wallet not found in active workspace');

    const now = new Date().toISOString();
    const txNumber = generateTransactionNumber(db, input.transactionDate);
    const res = db
      .prepare(`
        INSERT INTO transactions (
          public_id, workspace_id, wallet_id, transaction_number, transaction_type,
          category_id, description, amount_minor, currency_code, transaction_date,
          notes, status, idempotency_key, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?)
      `)
      .run(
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
    attachTags(db, input.workspaceId, txId, input.tags);
    syncWalletBalance(db, input.walletId, 'transaction_create');
    writeAudit(db, {
      transactionId: txId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      action: 'create',
      newValues: { txNumber, type: input.transactionType, amountMinor: input.amountMinor, description: input.description },
    });

    db.exec('COMMIT');
    return { id: txId, transactionNumber: txNumber };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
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

export function createTransfer(input: CreateTransferInput, db: DatabaseSync = getDb()): { groupId: string; outTxId: number; inTxId: number; feeTxId: number | null } {
  if (input.sourceWalletId === input.destinationWalletId) {
    throw new Error('Source and destination wallets must be different');
  }
  if (input.sourceAmountMinor <= 0) {
    throw new Error('Transfer amount must be greater than zero');
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const src = db
      .prepare('SELECT id, name, currency_code FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1')
      .get(input.sourceWalletId, input.workspaceId) as { id: number; name: string; currency_code: string } | undefined;
    const dst = db
      .prepare('SELECT id, name, currency_code FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1')
      .get(input.destinationWalletId, input.workspaceId) as { id: number; name: string; currency_code: string } | undefined;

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

    const outRes = db
      .prepare(`
        INSERT INTO transactions (
          public_id, workspace_id, wallet_id, destination_wallet_id, transaction_group_id,
          transaction_number, transaction_type, transfer_direction, description, amount_minor,
          currency_code, transaction_date, notes, status, idempotency_key, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'transfer', 'out', ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?)
      `)
      .run(
        randomUUID(), input.workspaceId, src.id, dst.id, groupId,
        generateTransactionNumber(db, input.transferDate), desc, input.sourceAmountMinor,
        src.currency_code, input.transferDate, input.notes ?? null, input.idempotencyKey ?? null,
        input.userId, now, now
      );
    const outTxId = Number(outRes.lastInsertRowid);

    const inRes = db
      .prepare(`
        INSERT INTO transactions (
          public_id, workspace_id, wallet_id, destination_wallet_id, transaction_group_id,
          transaction_number, transaction_type, transfer_direction, description, amount_minor,
          currency_code, transaction_date, notes, status, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'transfer', 'in', ?, ?, ?, ?, ?, 'posted', ?, ?, ?)
      `)
      .run(
        randomUUID(), input.workspaceId, dst.id, src.id, groupId,
        generateTransactionNumber(db, input.transferDate), desc, destAmountMinor,
        dst.currency_code, input.transferDate, input.notes ?? `Received from ${src.name}`,
        input.userId, now, now
      );
    const inTxId = Number(inRes.lastInsertRowid);

    db.prepare(`
      INSERT INTO wallet_transfers (
        workspace_id, source_wallet_id, destination_wallet_id, source_amount_minor,
        destination_amount_minor, source_currency, destination_currency, exchange_rate_micros,
        transfer_fee_minor, transfer_date, transaction_group_id, notes, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.workspaceId, src.id, dst.id, input.sourceAmountMinor, destAmountMinor,
      src.currency_code, dst.currency_code, Math.round(rate * 1_000_000), feeMinor,
      input.transferDate, groupId, input.notes ?? null, input.userId, now
    );

    let feeTxId: number | null = null;
    if (feeMinor > 0) {
      const feeCat = db
        .prepare("SELECT id FROM transaction_categories WHERE workspace_id = ? AND name = 'Bills & Transit' LIMIT 1")
        .get(input.workspaceId) as { id: number } | undefined;
      const feeRes = db
        .prepare(`
          INSERT INTO transactions (
            public_id, workspace_id, wallet_id, transaction_group_id, transaction_number,
            transaction_type, category_id, description, amount_minor, currency_code,
            transaction_date, notes, status, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'expense', ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?)
        `)
        .run(
          randomUUID(), input.workspaceId, src.id, groupId,
          generateTransactionNumber(db, input.transferDate), feeCat?.id ?? null,
          `Transfer fee (${src.name} to ${dst.name})`, feeMinor, src.currency_code,
          input.transferDate, 'Recorded separately as expense per accounting rule', input.userId, now, now
        );
      feeTxId = Number(feeRes.lastInsertRowid);
    }

    syncWalletBalance(db, src.id, 'transfer_out');
    syncWalletBalance(db, dst.id, 'transfer_in');
    writeAudit(db, {
      transactionId: outTxId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      action: 'transfer',
      newValues: { groupId, src: src.name, dst: dst.name, sourceAmountMinor: input.sourceAmountMinor, feeMinor },
    });

    db.exec('COMMIT');
    return { groupId, outTxId, inTxId, feeTxId };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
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

export function createBalanceAdjustment(
  input: CreateAdjustmentInput,
  db: DatabaseSync = getDb()
): { id: number; transactionNumber: string; newBalanceMinor: number } {
  if (input.amountMinor <= 0) throw new Error('Adjustment amount must be greater than zero');
  if (!input.reason.trim()) throw new Error('Balance adjustment requires a reason');

  db.exec('BEGIN IMMEDIATE');
  try {
    const wallet = db
      .prepare('SELECT id, currency_code, current_balance_minor FROM wallets WHERE id = ? AND workspace_id = ? AND is_active = 1')
      .get(input.walletId, input.workspaceId) as { id: number; currency_code: string; current_balance_minor: number } | undefined;
    if (!wallet) throw new Error('Wallet not found in workspace');

    const now = new Date().toISOString();
    const txNumber = generateTransactionNumber(db, input.adjustmentDate);
    const res = db
      .prepare(`
        INSERT INTO transactions (
          public_id, workspace_id, wallet_id, transaction_number, transaction_type,
          adjustment_direction, description, amount_minor, currency_code, transaction_date,
          notes, status, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'balance_adjustment', ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?)
      `)
      .run(
        randomUUID(), input.workspaceId, wallet.id, txNumber, input.direction,
        `Balance adjustment (${input.direction})`, input.amountMinor, wallet.currency_code,
        input.adjustmentDate, input.reason.trim(), input.userId, now, now
      );
    const txId = Number(res.lastInsertRowid);
    const newBalanceMinor = syncWalletBalance(db, wallet.id, 'balance_adjustment');
    writeAudit(db, {
      transactionId: txId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      action: 'balance_adjustment',
      oldValues: { balanceMinor: wallet.current_balance_minor },
      newValues: { direction: input.direction, amountMinor: input.amountMinor, reason: input.reason.trim(), newBalanceMinor },
    });

    db.exec('COMMIT');
    return { id: txId, transactionNumber: txNumber, newBalanceMinor };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function deleteTransaction(
  workspaceId: number,
  userId: number,
  transactionId: number,
  db: DatabaseSync = getDb()
): boolean {
  db.exec('BEGIN IMMEDIATE');
  try {
    const row = db
      .prepare(`
        SELECT id, wallet_id, transaction_group_id, transaction_type, amount_minor, description
        FROM transactions
        WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL
      `)
      .get(transactionId, workspaceId) as {
      id: number;
      wallet_id: number;
      transaction_group_id: string | null;
      transaction_type: string;
      amount_minor: number;
      description: string;
    } | undefined;
    if (!row) {
      db.exec('ROLLBACK');
      return false;
    }

    const now = new Date().toISOString();
    const touchedWallets = new Set<number>([Number(row.wallet_id)]);

    if (row.transaction_type === 'transfer' && row.transaction_group_id) {
      const peers = db
        .prepare('SELECT id, wallet_id FROM transactions WHERE transaction_group_id = ? AND workspace_id = ? AND deleted_at IS NULL')
        .all(row.transaction_group_id, workspaceId) as Array<{ id: number; wallet_id: number }>;
      for (const p of peers) {
        db.prepare('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, p.id);
        touchedWallets.add(Number(p.wallet_id));
      }
    } else {
      db.prepare('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.id);
    }

    for (const wId of touchedWallets) {
      syncWalletBalance(db, wId, 'transaction_delete');
    }

    writeAudit(db, {
      transactionId: row.id,
      workspaceId,
      userId,
      action: 'delete',
      oldValues: { type: row.transaction_type, amountMinor: row.amount_minor, description: row.description },
    });

    db.exec('COMMIT');
    return true;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function reconcileWalletBalance(workspaceId: number, walletId: number, db: DatabaseSync = getDb()): {
  previousMinor: number;
  computedMinor: number;
  corrected: boolean;
} {
  const wallet = db
    .prepare('SELECT id, current_balance_minor FROM wallets WHERE id = ? AND workspace_id = ?')
    .get(walletId, workspaceId) as { id: number; current_balance_minor: number } | undefined;
  if (!wallet) throw new Error('Wallet not found');
  const previousMinor = Number(wallet.current_balance_minor);
  const computedMinor = syncWalletBalance(db, walletId, 'reconcile');
  return { previousMinor, computedMinor, corrected: previousMinor !== computedMinor };
}
