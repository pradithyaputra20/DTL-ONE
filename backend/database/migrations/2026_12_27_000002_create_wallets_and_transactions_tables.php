<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Migration 2 of 3: Wallets, Credit Cards, Categories, Transactions, Transfers,
 * Attachments, Tags, and Audit Trail (PRD Sections 3.4 & 3.5).
 *
 * Monetary policy:
 * - All monetary values use DECIMAL(20,4), never FLOAT or DOUBLE.
 * - Transfers and balance adjustments are strictly separate transaction types.
 * - Transfers connect both legs via transaction_group_id and wallet_transfers.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('wallet_folders', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('name', 80);
            $table->unsignedInteger('sort_order')->default(0);
            $table->timestamps();

            $table->index(['workspace_id', 'sort_order']);
        });

        Schema::create('wallets', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->ulid('public_id')->unique();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->foreignId('folder_id')->nullable()->constrained('wallet_folders')->nullOnDelete();
            $table->string('name', 120);
            $table->string('wallet_type', 32); // cash, bank_account, e_wallet, savings_account, credit_card, paylater, foreign_currency, gold, stock, crypto, investment_account, other_asset
            $table->char('currency_code', 3)->default('IDR');
            $table->decimal('opening_balance', 20, 4)->default(0);
            $table->decimal('current_balance_cache', 20, 4)->default(0);
            $table->boolean('include_in_total')->default(true);
            $table->string('institution_name', 120)->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->softDeletes();

            $table->index(['workspace_id', 'is_active']);
            $table->index(['workspace_id', 'wallet_type']);
        });

        Schema::create('wallet_balance_history', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('wallet_id')->constrained('wallets')->cascadeOnDelete();
            $table->decimal('balance', 20, 4);
            $table->dateTime('recorded_at');
            $table->string('source', 32); // opening, transaction, transfer, adjustment, reconciliation, snapshot
            $table->timestamps();

            $table->index(['wallet_id', 'recorded_at']);
        });

        Schema::create('credit_cards', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('wallet_id')->unique()->constrained('wallets')->cascadeOnDelete();
            $table->decimal('credit_limit', 20, 4)->default(0);
            $table->unsignedTinyInteger('billing_day')->default(1);
            $table->unsignedTinyInteger('due_day')->default(15);
            $table->decimal('minimum_payment', 20, 4)->default(0);
            $table->timestamps();
        });

        Schema::create('transaction_categories', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('name', 100);
            $table->string('type', 24); // income, expense, transfer, system
            $table->string('icon', 64)->nullable();
            $table->string('color', 16)->nullable();
            $table->foreignId('parent_id')->nullable()->constrained('transaction_categories')->nullOnDelete();
            $table->unsignedInteger('sort_order')->default(0);
            $table->boolean('is_favorite')->default(false);
            $table->boolean('is_default')->default(false);
            $table->timestamps();

            $table->index(['workspace_id', 'type', 'sort_order']);
            $table->index(['parent_id']);
        });

        Schema::create('transactions', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->ulid('public_id')->unique();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->foreignId('wallet_id')->constrained('wallets')->restrictOnDelete();
            $table->uuid('transaction_group_id')->nullable()->index();
            $table->string('transaction_number', 64);
            $table->string('transaction_type', 32); // income, expense, transfer, balance_adjustment, debt_payment, debt_receipt, investment_purchase, investment_sale, asset_purchase, asset_sale
            $table->string('transfer_direction', 8)->nullable(); // in, out (only for transfer)
            $table->string('adjustment_direction', 12)->nullable(); // increase, decrease (only for balance_adjustment)
            $table->foreignId('category_id')->nullable()->constrained('transaction_categories')->nullOnDelete();
            $table->foreignId('subcategory_id')->nullable()->constrained('transaction_categories')->nullOnDelete();
            $table->string('description', 255);
            $table->decimal('amount', 20, 4);
            $table->char('currency_code', 3)->default('IDR');
            $table->decimal('exchange_rate', 20, 8)->nullable();
            $table->dateTime('transaction_date');
            $table->text('notes')->nullable();
            $table->string('status', 24)->default('posted'); // posted, pending, voided
            $table->string('idempotency_key', 100)->nullable();
            $table->foreignId('created_by')->constrained('users')->restrictOnDelete();
            $table->timestamps();
            $table->softDeletes();

            $table->unique(['workspace_id', 'transaction_number']);
            $table->unique(['workspace_id', 'idempotency_key']);
            $table->index(['workspace_id', 'transaction_date']);
            $table->index(['workspace_id', 'transaction_type', 'transaction_date'], 'tx_ws_type_date_idx');
            $table->index(['wallet_id', 'transaction_date']);
            $table->index(['category_id', 'transaction_date']);
        });

        Schema::create('wallet_transfers', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->foreignId('source_wallet_id')->constrained('wallets')->restrictOnDelete();
            $table->foreignId('destination_wallet_id')->constrained('wallets')->restrictOnDelete();
            $table->decimal('amount', 20, 4);
            $table->char('currency_code', 3)->default('IDR');
            $table->decimal('exchange_rate', 20, 8)->default(1);
            $table->decimal('source_amount', 20, 4);
            $table->decimal('destination_amount', 20, 4);
            $table->decimal('transfer_fee', 20, 4)->default(0);
            $table->dateTime('transfer_date');
            $table->uuid('transaction_group_id')->unique();
            $table->string('idempotency_key', 100)->nullable();
            $table->timestamps();

            $table->unique(['workspace_id', 'idempotency_key']);
            $table->index(['workspace_id', 'transfer_date']);
            $table->index(['source_wallet_id', 'destination_wallet_id'], 'wt_src_dst_idx');
        });

        Schema::create('transaction_attachments', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('transaction_id')->constrained('transactions')->cascadeOnDelete();
            $table->string('file_path', 512); // private storage path only, never exposed directly
            $table->string('original_filename', 255);
            $table->string('mime_type', 120);
            $table->unsignedBigInteger('file_size');
            $table->foreignId('uploaded_by')->constrained('users')->restrictOnDelete();
            $table->timestamps();

            $table->index(['transaction_id']);
        });

        Schema::create('transaction_tags', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('name', 60);
            $table->timestamps();

            $table->unique(['workspace_id', 'name']);
        });

        Schema::create('transaction_tag_relations', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->foreignId('transaction_id')->constrained('transactions')->cascadeOnDelete();
            $table->foreignId('tag_id')->constrained('transaction_tags')->cascadeOnDelete();

            $table->primary(['transaction_id', 'tag_id']);
        });

        Schema::create('transaction_audits', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('transaction_id')->constrained('transactions')->cascadeOnDelete();
            $table->foreignId('changed_by')->constrained('users')->restrictOnDelete();
            $table->string('action', 32); // created, updated, deleted, transfer_created, balance_adjusted, restored
            $table->json('old_values')->nullable();
            $table->json('new_values')->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['transaction_id', 'created_at']);
            $table->index(['changed_by', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('transaction_audits');
        Schema::dropIfExists('transaction_tag_relations');
        Schema::dropIfExists('transaction_tags');
        Schema::dropIfExists('transaction_attachments');
        Schema::dropIfExists('wallet_transfers');
        Schema::dropIfExists('transactions');
        Schema::dropIfExists('transaction_categories');
        Schema::dropIfExists('credit_cards');
        Schema::dropIfExists('wallet_balance_history');
        Schema::dropIfExists('wallets');
        Schema::dropIfExists('wallet_folders');
    }
};
