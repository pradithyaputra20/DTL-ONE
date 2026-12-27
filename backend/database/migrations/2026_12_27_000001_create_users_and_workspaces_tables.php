<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Migration 1 of 3: Users, Allowlist, Settings, and Workspaces (PRD Section 3.3).
 *
 * Conventions:
 * - MySQL 8.0+, InnoDB, utf8mb4 / utf8mb4_unicode_ci
 * - BIGINT UNSIGNED internal PKs, ULID/UUID public identifiers where exposed
 * - Soft deletes only on recoverable entities
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('users', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->ulid('public_id')->unique();
            $table->string('name', 120);
            $table->string('email', 191)->unique();
            $table->string('password');
            $table->string('role', 32)->default('user'); // super_admin, user
            $table->timestamp('email_verified_at')->nullable();
            $table->string('status', 24)->default('active'); // active, invited, suspended, deactivated
            $table->timestamp('last_login_at')->nullable();
            $table->rememberToken();
            $table->timestamps();
            $table->softDeletes();

            $table->index(['status', 'role']);
        });

        Schema::create('allowed_emails', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->string('email', 191)->unique();
            $table->string('invitation_status', 24)->default('invited'); // invited, registered, revoked, expired
            $table->foreignId('invited_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('invitation_token_hash', 64)->nullable()->unique();
            $table->timestamp('expires_at')->nullable();
            $table->timestamps();

            $table->index(['invitation_status', 'expires_at']);
        });

        Schema::create('user_settings', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('user_id')->unique()->constrained('users')->cascadeOnDelete();
            $table->char('default_currency', 3)->default('IDR');
            $table->string('timezone', 64)->default('Asia/Jakarta');
            $table->string('date_format', 24)->default('DD/MM/YYYY');
            $table->string('theme', 16)->default('light'); // light, dark, system
            $table->boolean('hide_balance')->default(false);
            $table->unsignedTinyInteger('payday_day')->default(25);
            $table->json('notification_preferences')->nullable();
            $table->timestamps();
        });

        Schema::create('workspaces', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->ulid('public_id')->unique();
            $table->string('name', 120);
            $table->string('type', 24)->default('personal'); // personal, couple, business
            $table->foreignId('owner_user_id')->constrained('users')->restrictOnDelete();
            $table->char('default_currency', 3)->default('IDR');
            $table->timestamps();
            $table->softDeletes();

            $table->index(['owner_user_id', 'type']);
        });

        Schema::create('workspace_members', function (Blueprint $table): void {
            $table->engine = 'InnoDB';
            $table->charset = 'utf8mb4';
            $table->collation = 'utf8mb4_unicode_ci';

            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('role', 32)->default('workspace_member'); // workspace_owner, workspace_member, business_manager, viewer
            $table->string('status', 24)->default('active'); // active, invited, suspended, removed
            $table->timestamp('joined_at')->nullable();
            $table->timestamps();

            $table->unique(['workspace_id', 'user_id']);
            $table->index(['user_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('workspace_members');
        Schema::dropIfExists('workspaces');
        Schema::dropIfExists('user_settings');
        Schema::dropIfExists('allowed_emails');
        Schema::dropIfExists('users');
    }
};
