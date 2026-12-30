<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            if (!Schema::hasColumn('users', 'first_name')) {
                $table->string('first_name', 80)->nullable()->after('name');
            }
            if (!Schema::hasColumn('users', 'last_name')) {
                $table->string('last_name', 80)->nullable()->after('first_name');
            }
            if (!Schema::hasColumn('users', 'phone')) {
                $table->string('phone', 30)->nullable()->after('email');
            }
            if (!Schema::hasColumn('users', 'username')) {
                $table->string('username', 120)->nullable()->unique()->after('phone');
            }
            if (!Schema::hasColumn('users', 'email_verified_at')) {
                $table->timestamp('email_verified_at')->nullable()->after('username');
            }
            if (!Schema::hasColumn('users', 'verification_token_hash')) {
                $table->string('verification_token_hash', 128)->nullable()->after('email_verified_at');
            }
            if (!Schema::hasColumn('users', 'verification_expires_at')) {
                $table->timestamp('verification_expires_at')->nullable()->after('verification_token_hash');
            }
            if (!Schema::hasColumn('users', 'reset_token_hash')) {
                $table->string('reset_token_hash', 128)->nullable()->after('verification_expires_at');
            }
            if (!Schema::hasColumn('users', 'reset_expires_at')) {
                $table->timestamp('reset_expires_at')->nullable()->after('reset_token_hash');
            }
            if (!Schema::hasColumn('users', 'google_id')) {
                $table->string('google_id', 128)->nullable()->unique()->after('reset_expires_at');
            }
            if (!Schema::hasColumn('users', 'requested_role')) {
                $table->string('requested_role', 32)->nullable()->after('role');
            }
            if (!Schema::hasColumn('users', 'role_approval_status')) {
                $table->string('role_approval_status', 20)->default('approved')->after('requested_role');
            }
        });

        Schema::table('allowed_emails', function (Blueprint $table) {
            if (!Schema::hasColumn('allowed_emails', 'invited_role')) {
                $table->string('invited_role', 32)->default('admin')->after('invitation_status');
            }
        });
    }

    public function down(): void
    {
        Schema::table('allowed_emails', function (Blueprint $table) {
            if (Schema::hasColumn('allowed_emails', 'invited_role')) {
                $table->dropColumn('invited_role');
            }
        });
    }
};
