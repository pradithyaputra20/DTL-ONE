<?php

declare(strict_types=1);

namespace App\Domain\Transactions;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use InvalidArgumentException;
use RuntimeException;

/**
 * Core financial ledger service (PRD Sections 3.5, 4.6, and 5.6).
 *
 * Guarantees:
 * - All multi-step balance mutations execute inside DB::transaction().
 * - Wallets are locked with lockForUpdate() in ascending ID order to avoid deadlocks.
 * - Monetary arithmetic uses bcmath at scale 4 (matching DECIMAL(20,4)), never float.
 * - Transfer creates two linked legs (out + in) sharing transaction_group_id plus a
 *   wallet_transfers record; any transfer fee is posted as a separate expense leg.
 * - Balance Adjustment is strictly separate (type = balance_adjustment, never transfer).
 * - Every mutation writes an immutable transaction_audits row and balance history entry.
 */
class TransactionService
{
    private const SCALE = 4;

    private const ALLOWED_TYPES = [
        'income',
        'expense',
        'transfer',
        'balance_adjustment',
        'debt_payment',
        'debt_receipt',
        'investment_purchase',
        'investment_sale',
        'asset_purchase',
        'asset_sale',
    ];

    /**
     * Record a standard transaction (income, expense, debt, investment, or asset).
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function createTransaction(int $workspaceId, int $userId, array $data): array
    {
        $type = (string) ($data['transaction_type'] ?? '');
        if (! in_array($type, self::ALLOWED_TYPES, true)) {
            throw new InvalidArgumentException("Unsupported transaction type: {$type}");
        }
        if ($type === 'transfer') {
            throw new InvalidArgumentException('Use createTransfer() for transfer transactions.');
        }
        if ($type === 'balance_adjustment') {
            throw new InvalidArgumentException('Use createBalanceAdjustment() for balance adjustments.');
        }

        $amount = $this->normalizePositiveDecimal((string) ($data['amount'] ?? '0'));
        $walletId = (int) ($data['wallet_id'] ?? 0);
        $idempotencyKey = isset($data['idempotency_key']) ? trim((string) $data['idempotency_key']) : null;

        return DB::transaction(function () use ($workspaceId, $userId, $type, $amount, $walletId, $idempotencyKey, $data): array {
            if ($idempotencyKey !== null && $idempotencyKey !== '') {
                $existing = DB::table('transactions')
                    ->where('workspace_id', $workspaceId)
                    ->where('idempotency_key', $idempotencyKey)
                    ->whereNull('deleted_at')
                    ->first();

                if ($existing !== null) {
                    return (array) $existing;
                }
            }

            $wallet = $this->lockWallet($workspaceId, $walletId);
            $delta = $this->signedDeltaForType($type, $amount);
            $newBalance = bcadd((string) $wallet->current_balance_cache, $delta, self::SCALE);

            $now = now();
            $txDate = (string) ($data['transaction_date'] ?? $now->toDateTimeString());
            $txNumber = $this->generateTransactionNumber($workspaceId, $type);

            $txId = DB::table('transactions')->insertGetId([
                'public_id' => (string) Str::ulid(),
                'workspace_id' => $workspaceId,
                'wallet_id' => $walletId,
                'transaction_group_id' => null,
                'transaction_number' => $txNumber,
                'transaction_type' => $type,
                'transfer_direction' => null,
                'adjustment_direction' => null,
                'category_id' => isset($data['category_id']) ? (int) $data['category_id'] : null,
                'subcategory_id' => isset($data['subcategory_id']) ? (int) $data['subcategory_id'] : null,
                'description' => trim((string) ($data['description'] ?? 'Untitled Transaction')),
                'amount' => $amount,
                'currency_code' => (string) $wallet->currency_code,
                'exchange_rate' => isset($data['exchange_rate']) ? $this->normalizeDecimal((string) $data['exchange_rate'], 8) : null,
                'transaction_date' => $txDate,
                'notes' => isset($data['notes']) ? (string) $data['notes'] : null,
                'status' => 'posted',
                'idempotency_key' => $idempotencyKey !== '' ? $idempotencyKey : null,
                'created_by' => $userId,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            $this->updateWalletBalanceAndHistory($walletId, $newBalance, $txDate, 'transaction');

            $created = (array) DB::table('transactions')->where('id', $txId)->first();
            $this->writeAudit($txId, $userId, 'created', null, $created);

            return $created;
        });
    }

    /**
     * Atomically transfer funds between two wallets in the same workspace.
     * Creates paired transfer legs (out + in) linked by transaction_group_id.
     * Transfer legs are excluded from consolidated income and expense reports.
     * If transfer_fee > 0, it is recorded as a separate expense on the source wallet.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function createTransfer(int $workspaceId, int $userId, array $data): array
    {
        $sourceWalletId = (int) ($data['source_wallet_id'] ?? 0);
        $destinationWalletId = (int) ($data['destination_wallet_id'] ?? 0);

        if ($sourceWalletId === $destinationWalletId) {
            throw new InvalidArgumentException('Source wallet and destination wallet must be different.');
        }

        $sourceAmount = $this->normalizePositiveDecimal((string) ($data['source_amount'] ?? $data['amount'] ?? '0'));
        $transferFee = $this->normalizeNonNegativeDecimal((string) ($data['transfer_fee'] ?? '0'));
        $exchangeRate = isset($data['exchange_rate'])
            ? $this->normalizePositiveDecimal((string) $data['exchange_rate'], 8)
            : '1.00000000';
        $destinationAmount = isset($data['destination_amount'])
            ? $this->normalizePositiveDecimal((string) $data['destination_amount'])
            : $this->normalizePositiveDecimal(bcmul($sourceAmount, $exchangeRate, 8));

        $idempotencyKey = isset($data['idempotency_key']) ? trim((string) $data['idempotency_key']) : null;

        return DB::transaction(function () use (
            $workspaceId,
            $userId,
            $sourceWalletId,
            $destinationWalletId,
            $sourceAmount,
            $destinationAmount,
            $transferFee,
            $exchangeRate,
            $idempotencyKey,
            $data
        ): array {
            if ($idempotencyKey !== null && $idempotencyKey !== '') {
                $existing = DB::table('wallet_transfers')
                    ->where('workspace_id', $workspaceId)
                    ->where('idempotency_key', $idempotencyKey)
                    ->first();

                if ($existing !== null) {
                    return (array) $existing;
                }
            }

            // Lock wallets in ascending ID order to prevent deadlocks on concurrent transfers.
            $firstId = min($sourceWalletId, $destinationWalletId);
            $secondId = max($sourceWalletId, $destinationWalletId);
            $lockedFirst = $this->lockWallet($workspaceId, $firstId);
            $lockedSecond = $this->lockWallet($workspaceId, $secondId);

            $sourceWallet = $sourceWalletId === $firstId ? $lockedFirst : $lockedSecond;
            $destinationWallet = $destinationWalletId === $firstId ? $lockedFirst : $lockedSecond;

            $now = now();
            $transferDate = (string) ($data['transfer_date'] ?? $now->toDateTimeString());
            $groupId = (string) Str::uuid();
            $description = trim((string) ($data['description'] ?? "Transfer {$sourceWallet->name} to {$destinationWallet->name}"));
            $notes = isset($data['notes']) ? (string) $data['notes'] : "From {$sourceWallet->name} to {$destinationWallet->name}";

            $transferRecordId = DB::table('wallet_transfers')->insertGetId([
                'workspace_id' => $workspaceId,
                'source_wallet_id' => $sourceWalletId,
                'destination_wallet_id' => $destinationWalletId,
                'amount' => $sourceAmount,
                'currency_code' => (string) $sourceWallet->currency_code,
                'exchange_rate' => $exchangeRate,
                'source_amount' => $sourceAmount,
                'destination_amount' => $destinationAmount,
                'transfer_fee' => $transferFee,
                'transfer_date' => $transferDate,
                'transaction_group_id' => $groupId,
                'idempotency_key' => $idempotencyKey !== '' ? $idempotencyKey : null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            $outTxNumber = $this->generateTransactionNumber($workspaceId, 'transfer', 'OUT');
            $outTxId = DB::table('transactions')->insertGetId([
                'public_id' => (string) Str::ulid(),
                'workspace_id' => $workspaceId,
                'wallet_id' => $sourceWalletId,
                'transaction_group_id' => $groupId,
                'transaction_number' => $outTxNumber,
                'transaction_type' => 'transfer',
                'transfer_direction' => 'out',
                'adjustment_direction' => null,
                'category_id' => null,
                'subcategory_id' => null,
                'description' => $description,
                'amount' => $sourceAmount,
                'currency_code' => (string) $sourceWallet->currency_code,
                'exchange_rate' => $exchangeRate,
                'transaction_date' => $transferDate,
                'notes' => $notes,
                'status' => 'posted',
                'idempotency_key' => null,
                'created_by' => $userId,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            $inTxNumber = $this->generateTransactionNumber($workspaceId, 'transfer', 'IN');
            $inTxId = DB::table('transactions')->insertGetId([
                'public_id' => (string) Str::ulid(),
                'workspace_id' => $workspaceId,
                'wallet_id' => $destinationWalletId,
                'transaction_group_id' => $groupId,
                'transaction_number' => $inTxNumber,
                'transaction_type' => 'transfer',
                'transfer_direction' => 'in',
                'adjustment_direction' => null,
                'category_id' => null,
                'subcategory_id' => null,
                'description' => $description,
                'amount' => $destinationAmount,
                'currency_code' => (string) $destinationWallet->currency_code,
                'exchange_rate' => $exchangeRate,
                'transaction_date' => $transferDate,
                'notes' => $notes,
                'status' => 'posted',
                'idempotency_key' => null,
                'created_by' => $userId,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            $totalSourceDebit = bcadd($sourceAmount, $transferFee, self::SCALE);
            $newSourceBalance = bcsub((string) $sourceWallet->current_balance_cache, $totalSourceDebit, self::SCALE);
            $newDestBalance = bcadd((string) $destinationWallet->current_balance_cache, $destinationAmount, self::SCALE);

            $feeTxId = null;
            if (bccomp($transferFee, '0', self::SCALE) === 1) {
                $feeTxId = DB::table('transactions')->insertGetId([
                    'public_id' => (string) Str::ulid(),
                    'workspace_id' => $workspaceId,
                    'wallet_id' => $sourceWalletId,
                    'transaction_group_id' => $groupId,
                    'transaction_number' => $this->generateTransactionNumber($workspaceId, 'expense', 'FEE'),
                    'transaction_type' => 'expense',
                    'transfer_direction' => null,
                    'adjustment_direction' => null,
                    'category_id' => isset($data['fee_category_id']) ? (int) $data['fee_category_id'] : null,
                    'subcategory_id' => null,
                    'description' => "Transfer fee: {$sourceWallet->name} to {$destinationWallet->name}",
                    'amount' => $transferFee,
                    'currency_code' => (string) $sourceWallet->currency_code,
                    'exchange_rate' => null,
                    'transaction_date' => $transferDate,
                    'notes' => $notes,
                    'status' => 'posted',
                    'idempotency_key' => null,
                    'created_by' => $userId,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }

            $this->updateWalletBalanceAndHistory($sourceWalletId, $newSourceBalance, $transferDate, 'transfer');
            $this->updateWalletBalanceAndHistory($destinationWalletId, $newDestBalance, $transferDate, 'transfer');

            $this->writeAudit($outTxId, $userId, 'transfer_created', null, [
                'transaction_group_id' => $groupId,
                'direction' => 'out',
                'amount' => $sourceAmount,
                'transfer_fee' => $transferFee,
            ]);
            $this->writeAudit($inTxId, $userId, 'transfer_created', null, [
                'transaction_group_id' => $groupId,
                'direction' => 'in',
                'amount' => $destinationAmount,
            ]);

            return [
                'transfer_id' => $transferRecordId,
                'transaction_group_id' => $groupId,
                'out_transaction_id' => $outTxId,
                'in_transaction_id' => $inTxId,
                'fee_transaction_id' => $feeTxId,
                'source_balance' => $newSourceBalance,
                'destination_balance' => $newDestBalance,
            ];
        });
    }

    /**
     * Separate balance adjustment operation (never stored as transfer).
     * Requires direction (increase or decrease) and explicit reason for audit compliance.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function createBalanceAdjustment(int $workspaceId, int $userId, int $walletId, array $data): array
    {
        $direction = (string) ($data['adjustment_direction'] ?? '');
        if (! in_array($direction, ['increase', 'decrease'], true)) {
            throw new InvalidArgumentException('adjustment_direction must be increase or decrease.');
        }

        $reason = trim((string) ($data['reason'] ?? ''));
        if ($reason === '') {
            throw new InvalidArgumentException('A reason is required for every balance adjustment.');
        }

        $amount = $this->normalizePositiveDecimal((string) ($data['amount'] ?? '0'));
        $idempotencyKey = isset($data['idempotency_key']) ? trim((string) $data['idempotency_key']) : null;

        return DB::transaction(function () use ($workspaceId, $userId, $walletId, $direction, $reason, $amount, $idempotencyKey, $data): array {
            if ($idempotencyKey !== null && $idempotencyKey !== '') {
                $existing = DB::table('transactions')
                    ->where('workspace_id', $workspaceId)
                    ->where('idempotency_key', $idempotencyKey)
                    ->whereNull('deleted_at')
                    ->first();

                if ($existing !== null) {
                    return (array) $existing;
                }
            }

            $wallet = $this->lockWallet($workspaceId, $walletId);
            $previousBalance = (string) $wallet->current_balance_cache;

            $newBalance = $direction === 'increase'
                ? bcadd($previousBalance, $amount, self::SCALE)
                : bcsub($previousBalance, $amount, self::SCALE);

            $now = now();
            $txDate = (string) ($data['transaction_date'] ?? $now->toDateTimeString());
            $txNumber = $this->generateTransactionNumber($workspaceId, 'balance_adjustment', 'ADJ');

            $txId = DB::table('transactions')->insertGetId([
                'public_id' => (string) Str::ulid(),
                'workspace_id' => $workspaceId,
                'wallet_id' => $walletId,
                'transaction_group_id' => null,
                'transaction_number' => $txNumber,
                'transaction_type' => 'balance_adjustment',
                'transfer_direction' => null,
                'adjustment_direction' => $direction,
                'category_id' => null,
                'subcategory_id' => null,
                'description' => "Balance Adjustment ({$direction})",
                'amount' => $amount,
                'currency_code' => (string) $wallet->currency_code,
                'exchange_rate' => null,
                'transaction_date' => $txDate,
                'notes' => $reason,
                'status' => 'posted',
                'idempotency_key' => $idempotencyKey !== '' ? $idempotencyKey : null,
                'created_by' => $userId,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            $this->updateWalletBalanceAndHistory($walletId, $newBalance, $txDate, 'adjustment');

            $this->writeAudit($txId, $userId, 'balance_adjusted', [
                'balance' => $previousBalance,
            ], [
                'balance' => $newBalance,
                'adjustment_direction' => $direction,
                'amount' => $amount,
                'reason' => $reason,
            ]);

            return [
                'transaction_id' => $txId,
                'transaction_number' => $txNumber,
                'wallet_id' => $walletId,
                'previous_balance' => $previousBalance,
                'new_balance' => $newBalance,
                'adjustment_direction' => $direction,
            ];
        });
    }

    /**
     * Recalculate a wallet's true balance strictly from opening_balance + posted ledger rows.
     */
    public function reconcileWalletBalance(int $workspaceId, int $walletId): array
    {
        return DB::transaction(function () use ($workspaceId, $walletId): array {
            $wallet = $this->lockWallet($workspaceId, $walletId);
            $computed = $this->normalizeDecimal((string) $wallet->opening_balance);

            $rows = DB::table('transactions')
                ->where('workspace_id', $workspaceId)
                ->where('wallet_id', $walletId)
                ->where('status', 'posted')
                ->whereNull('deleted_at')
                ->orderBy('id')
                ->get(['transaction_type', 'transfer_direction', 'adjustment_direction', 'amount']);

            foreach ($rows as $row) {
                $delta = $this->signedDeltaForLedgerRow(
                    (string) $row->transaction_type,
                    $row->transfer_direction !== null ? (string) $row->transfer_direction : null,
                    $row->adjustment_direction !== null ? (string) $row->adjustment_direction : null,
                    (string) $row->amount
                );
                $computed = bcadd($computed, $delta, self::SCALE);
            }

            $cached = $this->normalizeDecimal((string) $wallet->current_balance_cache);
            $drift = bcsub($computed, $cached, self::SCALE);

            if (bccomp($drift, '0', self::SCALE) !== 0) {
                $this->updateWalletBalanceAndHistory($walletId, $computed, now()->toDateTimeString(), 'reconciliation');
            }

            return [
                'wallet_id' => $walletId,
                'previous_cached_balance' => $cached,
                'reconciled_balance' => $computed,
                'drift' => $drift,
                'corrected' => bccomp($drift, '0', self::SCALE) !== 0,
            ];
        });
    }

    /**
     * Lock a wallet scoped strictly to the authorized workspace.
     */
    private function lockWallet(int $workspaceId, int $walletId): object
    {
        $wallet = DB::table('wallets')
            ->where('id', $walletId)
            ->where('workspace_id', $workspaceId)
            ->whereNull('deleted_at')
            ->lockForUpdate()
            ->first();

        if ($wallet === null) {
            throw new RuntimeException('Wallet not found in the active workspace.');
        }

        return $wallet;
    }

    private function updateWalletBalanceAndHistory(int $walletId, string $newBalance, string $recordedAt, string $source): void
    {
        $now = now();

        DB::table('wallets')
            ->where('id', $walletId)
            ->update([
                'current_balance_cache' => $newBalance,
                'updated_at' => $now,
            ]);

        DB::table('wallet_balance_history')->insert([
            'wallet_id' => $walletId,
            'balance' => $newBalance,
            'recorded_at' => $recordedAt,
            'source' => $source,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
    }

    /**
     * @param  array<string, mixed>|null  $oldValues
     * @param  array<string, mixed>|null  $newValues
     */
    private function writeAudit(int $transactionId, int $userId, string $action, ?array $oldValues, ?array $newValues): void
    {
        DB::table('transaction_audits')->insert([
            'transaction_id' => $transactionId,
            'changed_by' => $userId,
            'action' => $action,
            'old_values' => $oldValues !== null ? json_encode($oldValues, JSON_THROW_ON_ERROR) : null,
            'new_values' => $newValues !== null ? json_encode($newValues, JSON_THROW_ON_ERROR) : null,
            'created_at' => now(),
        ]);
    }

    private function signedDeltaForType(string $type, string $amount): string
    {
        return match ($type) {
            'income', 'debt_receipt', 'investment_sale', 'asset_sale' => $amount,
            'expense', 'debt_payment', 'investment_purchase', 'asset_purchase' => bcmul($amount, '-1', self::SCALE),
            default => throw new InvalidArgumentException("Unhandled transaction type delta: {$type}"),
        };
    }

    private function signedDeltaForLedgerRow(
        string $type,
        ?string $transferDirection,
        ?string $adjustmentDirection,
        string $amount
    ): string {
        $normalized = $this->normalizeDecimal($amount);

        if ($type === 'transfer') {
            return $transferDirection === 'in' ? $normalized : bcmul($normalized, '-1', self::SCALE);
        }

        if ($type === 'balance_adjustment') {
            return $adjustmentDirection === 'increase' ? $normalized : bcmul($normalized, '-1', self::SCALE);
        }

        return $this->signedDeltaForType($type, $normalized);
    }

    private function generateTransactionNumber(int $workspaceId, string $type, ?string $suffix = null): string
    {
        $prefix = match ($type) {
            'income' => 'INC',
            'expense' => 'EXP',
            'transfer' => 'TRF',
            'balance_adjustment' => 'ADJ',
            'debt_payment', 'debt_receipt' => 'DBT',
            'investment_purchase', 'investment_sale' => 'INV',
            'asset_purchase', 'asset_sale' => 'AST',
            default => 'TXN',
        };

        $datePart = now()->format('Ymd');
        $rand = strtoupper(Str::random(6));
        $tag = $suffix !== null ? "-{$suffix}" : '';

        return "TXN-{$workspaceId}-{$prefix}-{$datePart}-{$rand}{$tag}";
    }

    private function normalizeDecimal(string $value, int $scale = self::SCALE): string
    {
        $trimmed = trim($value);
        if (! is_numeric($trimmed)) {
            throw new InvalidArgumentException("Invalid numeric amount: {$value}");
        }

        return bcadd($trimmed, '0', $scale);
    }

    private function normalizePositiveDecimal(string $value, int $scale = self::SCALE): string
    {
        $normalized = $this->normalizeDecimal($value, $scale);
        if (bccomp($normalized, '0', $scale) !== 1) {
            throw new InvalidArgumentException('Amount must be greater than zero.');
        }

        return $normalized;
    }

    private function normalizeNonNegativeDecimal(string $value, int $scale = self::SCALE): string
    {
        $normalized = $this->normalizeDecimal($value, $scale);
        if (bccomp($normalized, '0', $scale) === -1) {
            throw new InvalidArgumentException('Amount cannot be negative.');
        }

        return $normalized;
    }
}
