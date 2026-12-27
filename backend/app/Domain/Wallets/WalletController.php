<?php

declare(strict_types=1);

namespace App\Domain\Wallets;

use App\Domain\Transactions\TransactionService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * Wallet management REST controller (PRD Sections 1.7, 4.3, 4.4, and 5.5).
 *
 * Security invariants:
 * - Never trusts user_id from request input; always reads $request->user()->id.
 * - Verifies active workspace membership before reading or mutating any wallet.
 * - Returns standard JSON envelopes: { success, message, data | errors }.
 */
class WalletController extends Controller
{
    public function __construct(
        private readonly TransactionService $transactions
    ) {
    }

    public function index(Request $request): JsonResponse
    {
        $workspaceId = $this->resolveAuthorizedWorkspaceId($request);
        if ($workspaceId === null) {
            return $this->error('Forbidden: workspace access denied.', 403);
        }

        $wallets = DB::table('wallets')
            ->leftJoin('wallet_folders', 'wallet_folders.id', '=', 'wallets.folder_id')
            ->leftJoin('credit_cards', 'credit_cards.wallet_id', '=', 'wallets.id')
            ->where('wallets.workspace_id', $workspaceId)
            ->whereNull('wallets.deleted_at')
            ->orderBy('wallet_folders.sort_order')
            ->orderBy('wallets.name')
            ->get([
                'wallets.id',
                'wallets.public_id',
                'wallets.workspace_id',
                'wallets.folder_id',
                'wallet_folders.name as folder_name',
                'wallets.name',
                'wallets.wallet_type',
                'wallets.currency_code',
                'wallets.opening_balance',
                'wallets.current_balance_cache',
                'wallets.include_in_total',
                'wallets.institution_name',
                'wallets.is_active',
                'credit_cards.credit_limit',
                'credit_cards.billing_day',
                'credit_cards.due_day',
                'credit_cards.minimum_payment',
            ]);

        return $this->success('Wallets retrieved successfully', $wallets);
    }

    public function store(Request $request): JsonResponse
    {
        $workspaceId = $this->resolveAuthorizedWorkspaceId($request);
        if ($workspaceId === null) {
            return $this->error('Forbidden: workspace access denied.', 403);
        }

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'wallet_type' => [
                'required',
                Rule::in([
                    'cash',
                    'bank_account',
                    'e_wallet',
                    'savings_account',
                    'credit_card',
                    'paylater',
                    'foreign_currency',
                    'gold',
                    'stock',
                    'crypto',
                    'investment_account',
                    'other_asset',
                ]),
            ],
            'currency_code' => ['required', 'string', 'size:3'],
            'opening_balance' => ['nullable', 'numeric'],
            'include_in_total' => ['nullable', 'boolean'],
            'institution_name' => ['nullable', 'string', 'max:120'],
            'folder_id' => ['nullable', 'integer'],
        ]);

        $opening = bcadd((string) ($validated['opening_balance'] ?? '0'), '0', 4);
        $now = now();

        $walletId = DB::transaction(function () use ($workspaceId, $validated, $opening, $now): int {
            $id = DB::table('wallets')->insertGetId([
                'public_id' => (string) Str::ulid(),
                'workspace_id' => $workspaceId,
                'folder_id' => $validated['folder_id'] ?? null,
                'name' => $validated['name'],
                'wallet_type' => $validated['wallet_type'],
                'currency_code' => strtoupper($validated['currency_code']),
                'opening_balance' => $opening,
                'current_balance_cache' => $opening,
                'include_in_total' => (bool) ($validated['include_in_total'] ?? true),
                'institution_name' => $validated['institution_name'] ?? null,
                'is_active' => true,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            DB::table('wallet_balance_history')->insert([
                'wallet_id' => $id,
                'balance' => $opening,
                'recorded_at' => $now->toDateTimeString(),
                'source' => 'opening',
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            return $id;
        });

        $wallet = DB::table('wallets')->where('id', $walletId)->first();

        return $this->success('Wallet created successfully', $wallet, 201);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $workspaceId = $this->resolveAuthorizedWorkspaceId($request);
        if ($workspaceId === null) {
            return $this->error('Forbidden: workspace access denied.', 403);
        }

        $wallet = DB::table('wallets')
            ->where('id', $id)
            ->where('workspace_id', $workspaceId)
            ->whereNull('deleted_at')
            ->first();

        if ($wallet === null) {
            return $this->error('Wallet not found.', 404);
        }

        return $this->success('Wallet retrieved successfully', $wallet);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $workspaceId = $this->resolveAuthorizedWorkspaceId($request);
        if ($workspaceId === null) {
            return $this->error('Forbidden: workspace access denied.', 403);
        }

        $validated = $request->validate([
            'name' => ['sometimes', 'string', 'max:120'],
            'folder_id' => ['nullable', 'integer'],
            'include_in_total' => ['sometimes', 'boolean'],
            'institution_name' => ['nullable', 'string', 'max:120'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $affected = DB::table('wallets')
            ->where('id', $id)
            ->where('workspace_id', $workspaceId)
            ->whereNull('deleted_at')
            ->update(array_merge($validated, ['updated_at' => now()]));

        if ($affected === 0) {
            return $this->error('Wallet not found.', 404);
        }

        $wallet = DB::table('wallets')->where('id', $id)->first();

        return $this->success('Wallet updated successfully', $wallet);
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        $workspaceId = $this->resolveAuthorizedWorkspaceId($request);
        if ($workspaceId === null) {
            return $this->error('Forbidden: workspace access denied.', 403);
        }

        $hasHistory = DB::table('transactions')
            ->where('workspace_id', $workspaceId)
            ->where('wallet_id', $id)
            ->whereNull('deleted_at')
            ->exists();

        if ($hasHistory) {
            return $this->error(
                'Cannot delete wallet with existing transactions. Archive the wallet instead.',
                409
            );
        }

        $affected = DB::table('wallets')
            ->where('id', $id)
            ->where('workspace_id', $workspaceId)
            ->whereNull('deleted_at')
            ->update(['deleted_at' => now(), 'updated_at' => now()]);

        if ($affected === 0) {
            return $this->error('Wallet not found.', 404);
        }

        return $this->success('Wallet deleted successfully', ['id' => $id]);
    }

    public function transfer(Request $request): JsonResponse
    {
        $workspaceId = $this->resolveAuthorizedWorkspaceId($request);
        if ($workspaceId === null) {
            return $this->error('Forbidden: workspace access denied.', 403);
        }

        $validated = $request->validate([
            'source_wallet_id' => ['required', 'integer', 'different:destination_wallet_id'],
            'destination_wallet_id' => ['required', 'integer'],
            'source_amount' => ['required', 'numeric', 'gt:0'],
            'destination_amount' => ['nullable', 'numeric', 'gt:0'],
            'exchange_rate' => ['nullable', 'numeric', 'gt:0'],
            'transfer_fee' => ['nullable', 'numeric', 'min:0'],
            'transfer_date' => ['nullable', 'date'],
            'description' => ['nullable', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'idempotency_key' => ['nullable', 'string', 'max:100'],
        ]);

        $result = $this->transactions->createTransfer(
            $workspaceId,
            (int) $request->user()->id,
            $validated
        );

        return $this->success('Transfer recorded successfully', $result, 201);
    }

    public function adjustBalance(Request $request, int $id): JsonResponse
    {
        $workspaceId = $this->resolveAuthorizedWorkspaceId($request);
        if ($workspaceId === null) {
            return $this->error('Forbidden: workspace access denied.', 403);
        }

        $validated = $request->validate([
            'adjustment_direction' => ['required', Rule::in(['increase', 'decrease'])],
            'amount' => ['required', 'numeric', 'gt:0'],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
            'transaction_date' => ['nullable', 'date'],
            'idempotency_key' => ['nullable', 'string', 'max:100'],
        ]);

        $result = $this->transactions->createBalanceAdjustment(
            $workspaceId,
            (int) $request->user()->id,
            $id,
            $validated
        );

        return $this->success('Balance adjustment recorded successfully', $result, 201);
    }

    public function history(Request $request, int $id): JsonResponse
    {
        $workspaceId = $this->resolveAuthorizedWorkspaceId($request);
        if ($workspaceId === null) {
            return $this->error('Forbidden: workspace access denied.', 403);
        }

        $exists = DB::table('wallets')
            ->where('id', $id)
            ->where('workspace_id', $workspaceId)
            ->whereNull('deleted_at')
            ->exists();

        if (! $exists) {
            return $this->error('Wallet not found.', 404);
        }

        $history = DB::table('wallet_balance_history')
            ->where('wallet_id', $id)
            ->orderByDesc('recorded_at')
            ->orderByDesc('id')
            ->limit(200)
            ->get(['id', 'balance', 'recorded_at', 'source']);

        return $this->success('Wallet balance history retrieved successfully', $history);
    }

    public function reconcile(Request $request, int $id): JsonResponse
    {
        $workspaceId = $this->resolveAuthorizedWorkspaceId($request);
        if ($workspaceId === null) {
            return $this->error('Forbidden: workspace access denied.', 403);
        }

        $result = $this->transactions->reconcileWalletBalance($workspaceId, $id);

        return $this->success('Wallet reconciliation completed', $result);
    }

    private function resolveAuthorizedWorkspaceId(Request $request): ?int
    {
        $user = $request->user();
        if ($user === null) {
            return null;
        }

        $requestedId = $request->header('X-Workspace-Id') ?? $request->query('workspace_id');
        if ($requestedId !== null && is_numeric($requestedId)) {
            $member = DB::table('workspace_members')
                ->where('workspace_id', (int) $requestedId)
                ->where('user_id', (int) $user->id)
                ->where('status', 'active')
                ->exists();

            return $member ? (int) $requestedId : null;
        }

        $defaultId = DB::table('workspace_members')
            ->where('user_id', (int) $user->id)
            ->where('status', 'active')
            ->orderBy('id')
            ->value('workspace_id');

        return $defaultId !== null ? (int) $defaultId : null;
    }

    private function success(string $message, mixed $data, int $status = 200): JsonResponse
    {
        return response()->json([
            'success' => true,
            'message' => $message,
            'data' => $data,
        ], $status);
    }

    /**
     * @param  array<string, mixed>  $errors
     */
    private function error(string $message, int $status, array $errors = []): JsonResponse
    {
        return response()->json([
            'success' => false,
            'message' => $message,
            'errors' => $errors,
        ], $status);
    }
}
