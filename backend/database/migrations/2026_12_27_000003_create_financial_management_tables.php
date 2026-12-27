<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Migration 3 of 3: Budgets, Goals, Debts & Receivables, Recurring & Installments,
 * Assets & Investments, Split Bills, Calendar, Notifications, Imports/Exports,
 * and AI Assistant tables (PRD Sections 3.6 to 3.14).
 */
return new class extends Migration
{
    public function up(): void
    {
        // --- 3.6 Budgets ---
        Schema::create('budgets', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('name', 120);
            $table->string('budget_type', 32)->default('expense'); // income, expense, category, 50_30_20, payday, custom
            $table->string('period_type', 24)->default('monthly'); // weekly, monthly, payday, custom
            $table->date('start_date');
            $table->date('end_date');
            $table->decimal('total_limit', 20, 4)->default(0);
            $table->char('currency_code', 3)->default('IDR');
            $table->string('status', 24)->default('active'); // active, paused, archived
            $table->timestamps();
            $table->softDeletes();

            $table->index(['workspace_id', 'period_type', 'start_date']);
        });

        Schema::create('budget_categories', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('budget_id')->constrained('budgets')->cascadeOnDelete();
            $table->foreignId('category_id')->constrained('transaction_categories')->cascadeOnDelete();
            $table->decimal('limit_amount', 20, 4)->default(0);
            $table->timestamps();

            $table->unique(['budget_id', 'category_id']);
        });

        Schema::create('budget_alerts', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('budget_id')->constrained('budgets')->cascadeOnDelete();
            $table->unsignedSmallInteger('threshold_percentage')->default(80);
            $table->boolean('is_enabled')->default(true);
            $table->timestamps();

            $table->index(['budget_id', 'is_enabled']);
        });

        // --- 3.7 Savings Goals ---
        Schema::create('savings_goals', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('name', 120);
            $table->decimal('target_amount', 20, 4);
            $table->decimal('current_amount_cache', 20, 4)->default(0);
            $table->char('currency_code', 3)->default('IDR');
            $table->date('target_date')->nullable();
            $table->string('status', 24)->default('active'); // active, completed, archived
            $table->timestamps();
            $table->softDeletes();

            $table->index(['workspace_id', 'status']);
        });

        Schema::create('savings_contributions', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('goal_id')->constrained('savings_goals')->cascadeOnDelete();
            $table->foreignId('wallet_id')->nullable()->constrained('wallets')->nullOnDelete();
            $table->decimal('amount', 20, 4);
            $table->dateTime('contribution_date');
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['goal_id', 'contribution_date']);
        });

        // --- 3.8 Debts & Receivables ---
        Schema::create('debts', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('creditor_name', 120);
            $table->decimal('principal_amount', 20, 4);
            $table->decimal('outstanding_amount_cache', 20, 4);
            $table->decimal('interest_rate', 7, 4)->default(0);
            $table->date('start_date');
            $table->date('due_date')->nullable();
            $table->string('status', 24)->default('active'); // active, settled, overdue, archived
            $table->timestamps();
            $table->softDeletes();

            $table->index(['workspace_id', 'status', 'due_date']);
        });

        Schema::create('receivables', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('borrower_name', 120);
            $table->decimal('total_amount', 20, 4);
            $table->decimal('outstanding_amount_cache', 20, 4);
            $table->date('due_date')->nullable();
            $table->string('status', 24)->default('active'); // active, settled, overdue, archived
            $table->timestamps();
            $table->softDeletes();

            $table->index(['workspace_id', 'status', 'due_date']);
        });

        Schema::create('debt_payments', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('debt_id')->constrained('debts')->cascadeOnDelete();
            $table->decimal('amount', 20, 4);
            $table->dateTime('payment_date');
            $table->foreignId('wallet_id')->nullable()->constrained('wallets')->nullOnDelete();
            $table->foreignId('transaction_id')->nullable()->constrained('transactions')->nullOnDelete();
            $table->timestamps();

            $table->index(['debt_id', 'payment_date']);
        });

        Schema::create('receivable_payments', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('receivable_id')->constrained('receivables')->cascadeOnDelete();
            $table->decimal('amount', 20, 4);
            $table->dateTime('received_date');
            $table->foreignId('wallet_id')->nullable()->constrained('wallets')->nullOnDelete();
            $table->foreignId('transaction_id')->nullable()->constrained('transactions')->nullOnDelete();
            $table->timestamps();

            $table->index(['receivable_id', 'received_date']);
        });

        // --- 3.9 Recurring & Installments ---
        Schema::create('recurring_transactions', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('transaction_type', 32); // income, expense, transfer
            $table->foreignId('wallet_id')->constrained('wallets')->restrictOnDelete();
            $table->foreignId('category_id')->nullable()->constrained('transaction_categories')->nullOnDelete();
            $table->decimal('amount', 20, 4);
            $table->char('currency_code', 3)->default('IDR');
            $table->string('frequency', 24); // daily, weekly, monthly, yearly, custom
            $table->unsignedInteger('interval_value')->default(1);
            $table->date('start_date');
            $table->date('end_date')->nullable();
            $table->dateTime('next_execution_at')->nullable();
            $table->boolean('confirmation_required')->default(true);
            $table->string('status', 24)->default('active'); // active, paused, completed
            $table->timestamps();

            $table->index(['next_execution_at', 'status']);
            $table->index(['workspace_id', 'status']);
        });

        Schema::create('recurring_occurrences', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('recurring_transaction_id')->constrained('recurring_transactions')->cascadeOnDelete();
            $table->date('scheduled_date');
            $table->foreignId('transaction_id')->nullable()->constrained('transactions')->nullOnDelete();
            $table->string('status', 24)->default('pending'); // pending, confirmed, skipped, posted
            $table->timestamps();

            $table->unique(['recurring_transaction_id', 'scheduled_date'], 'rec_occ_unique_idx');
        });

        Schema::create('installments', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('name', 120);
            $table->decimal('principal_amount', 20, 4);
            $table->unsignedInteger('total_installments');
            $table->decimal('installment_amount', 20, 4);
            $table->unsignedInteger('remaining_installments');
            $table->date('start_date');
            $table->unsignedTinyInteger('due_day')->default(1);
            $table->string('status', 24)->default('active'); // active, completed, defaulted, archived
            $table->timestamps();

            $table->index(['workspace_id', 'status', 'due_day']);
        });

        Schema::create('installment_payments', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('installment_id')->constrained('installments')->cascadeOnDelete();
            $table->unsignedInteger('installment_number');
            $table->date('due_date');
            $table->decimal('paid_amount', 20, 4)->default(0);
            $table->dateTime('payment_date')->nullable();
            $table->foreignId('transaction_id')->nullable()->constrained('transactions')->nullOnDelete();
            $table->string('status', 24)->default('pending'); // pending, paid, overdue, partial
            $table->timestamps();

            $table->unique(['installment_id', 'installment_number']);
            $table->index(['due_date', 'status']);
        });

        // --- 3.10 Assets & Investments ---
        Schema::create('assets', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('name', 120);
            $table->string('asset_type', 32); // gold, stocks, mutual_fund, crypto, property, vehicle, deposit, other
            $table->decimal('purchase_price', 20, 4)->default(0);
            $table->decimal('current_value', 20, 4)->default(0);
            $table->date('purchase_date')->nullable();
            $table->char('currency_code', 3)->default('IDR');
            $table->foreignId('wallet_id')->nullable()->constrained('wallets')->nullOnDelete();
            $table->timestamps();
            $table->softDeletes();

            $table->index(['workspace_id', 'asset_type']);
        });

        Schema::create('investment_holdings', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('asset_type', 32); // stock, mutual_fund, etf, gold, bond, crypto, deposit
            $table->string('symbol', 32);
            $table->string('asset_name', 120);
            $table->decimal('quantity', 20, 8)->default(0);
            $table->decimal('average_purchase_price', 20, 4)->default(0);
            $table->char('currency_code', 3)->default('IDR');
            $table->timestamps();

            $table->unique(['workspace_id', 'asset_type', 'symbol']);
        });

        Schema::create('investment_transactions', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('holding_id')->constrained('investment_holdings')->cascadeOnDelete();
            $table->string('transaction_type', 24); // buy, sell, dividend, split
            $table->decimal('quantity', 20, 8);
            $table->decimal('unit_price', 20, 4);
            $table->decimal('fees', 20, 4)->default(0);
            $table->dateTime('transaction_date');
            $table->timestamps();

            $table->index(['holding_id', 'transaction_date']);
        });

        Schema::create('investment_prices', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('holding_id')->constrained('investment_holdings')->cascadeOnDelete();
            $table->decimal('price', 20, 4);
            $table->dateTime('recorded_at');
            $table->string('source', 64)->default('manual'); // manual, external_provider
            $table->timestamps();

            $table->index(['holding_id', 'recorded_at']);
        });

        // --- 3.11 Split Bills ---
        Schema::create('split_bills', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('title', 160);
            $table->decimal('total_amount', 20, 4);
            $table->char('currency_code', 3)->default('IDR');
            $table->foreignId('paid_by')->constrained('users')->restrictOnDelete();
            $table->string('status', 24)->default('open'); // open, partial, settled, cancelled
            $table->timestamps();

            $table->index(['workspace_id', 'status']);
        });

        Schema::create('split_bill_participants', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('split_bill_id')->constrained('split_bills')->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('participant_name', 120);
            $table->decimal('share_amount', 20, 4);
            $table->decimal('paid_amount', 20, 4)->default(0);
            $table->string('settlement_status', 24)->default('unpaid'); // unpaid, partial, settled
            $table->timestamps();

            $table->index(['split_bill_id', 'settlement_status']);
        });

        // --- 3.12 Calendar & Notifications ---
        Schema::create('calendar_events', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('title', 160);
            $table->string('event_type', 32); // bill, recurring, debt_due, installment_due, goal_milestone, custom
            $table->date('event_date');
            $table->string('related_record_type', 64)->nullable();
            $table->unsignedBigInteger('related_record_id')->nullable();
            $table->timestamps();

            $table->index(['workspace_id', 'event_date']);
            $table->index(['related_record_type', 'related_record_id'], 'cal_related_idx');
        });

        Schema::create('notifications', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('title', 160);
            $table->text('message');
            $table->string('notification_type', 32); // budget_alert, bill_due, export_ready, import_done, security, ai_action
            $table->timestamp('read_at')->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['user_id', 'read_at', 'created_at']);
        });

        // --- 3.13 Import & Export ---
        Schema::create('import_jobs', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('user_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('source_filename', 255);
            $table->string('file_path', 512); // private storage path
            $table->string('status', 24)->default('pending'); // pending, previewed, processing, completed, failed
            $table->unsignedInteger('total_rows')->default(0);
            $table->unsignedInteger('successful_rows')->default(0);
            $table->unsignedInteger('failed_rows')->default(0);
            $table->string('error_report_path', 512)->nullable();
            $table->timestamps();

            $table->index(['workspace_id', 'status', 'created_at']);
        });

        Schema::create('export_jobs', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('user_id')->constrained('users')->restrictOnDelete();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('format', 8); // csv, xlsx
            $table->string('period_type', 16); // monthly, yearly, custom
            $table->date('start_date');
            $table->date('end_date');
            $table->string('file_path', 512)->nullable(); // private storage path
            $table->string('status', 24)->default('pending'); // pending, processing, completed, failed
            $table->text('error_message')->nullable();
            $table->timestamp('generated_at')->nullable();
            $table->timestamps();

            $table->index(['workspace_id', 'status', 'created_at']);
        });

        Schema::create('export_history', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('export_job_id')->constrained('export_jobs')->cascadeOnDelete();
            $table->unsignedInteger('download_count')->default(0);
            $table->timestamp('last_downloaded_at')->nullable();
            $table->timestamps();

            $table->unique(['export_job_id']);
        });

        // --- 3.14 AI Assistant ---
        Schema::create('ai_conversations', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('title', 160);
            $table->timestamp('created_at')->useCurrent();

            $table->index(['user_id', 'workspace_id', 'created_at']);
        });

        Schema::create('ai_messages', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('conversation_id')->constrained('ai_conversations')->cascadeOnDelete();
            $table->string('role', 16); // user, assistant, system
            $table->longText('content');
            $table->timestamp('created_at')->useCurrent();

            $table->index(['conversation_id', 'created_at']);
        });

        Schema::create('ai_action_requests', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('action_type', 64); // create_transaction, update_budget, create_goal, etc.
            $table->json('payload');
            $table->string('approval_status', 24)->default('pending'); // pending, approved, rejected, executed, failed
            $table->timestamp('executed_at')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'approval_status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_action_requests');
        Schema::dropIfExists('ai_messages');
        Schema::dropIfExists('ai_conversations');
        Schema::dropIfExists('export_history');
        Schema::dropIfExists('export_jobs');
        Schema::dropIfExists('import_jobs');
        Schema::dropIfExists('notifications');
        Schema::dropIfExists('calendar_events');
        Schema::dropIfExists('split_bill_participants');
        Schema::dropIfExists('split_bills');
        Schema::dropIfExists('investment_prices');
        Schema::dropIfExists('investment_transactions');
        Schema::dropIfExists('investment_holdings');
        Schema::dropIfExists('assets');
        Schema::dropIfExists('installment_payments');
        Schema::dropIfExists('installments');
        Schema::dropIfExists('recurring_occurrences');
        Schema::dropIfExists('recurring_transactions');
        Schema::dropIfExists('receivable_payments');
        Schema::dropIfExists('debt_payments');
        Schema::dropIfExists('receivables');
        Schema::dropIfExists('debts');
        Schema::dropIfExists('savings_contributions');
        Schema::dropIfExists('savings_goals');
        Schema::dropIfExists('budget_alerts');
        Schema::dropIfExists('budget_categories');
        Schema::dropIfExists('budgets');
    }
};
