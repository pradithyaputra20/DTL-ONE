<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('user_settings', function (Blueprint $table) {
            $table->string('language', 10)->default('en')->after('payday_day');
        });

        Schema::table('allowed_emails', function (Blueprint $table) {
            $table->unsignedBigInteger('workspace_id')->nullable()->after('invited_role');
            $table->string('auth_code', 32)->nullable()->after('workspace_id');
        });

        Schema::table('pending_registrations', function (Blueprint $table) {
            $table->string('auth_code', 32)->nullable()->after('requested_role');
        });
    }

    public function down(): void
    {
        Schema::table('user_settings', function (Blueprint $table) {
            $table->dropColumn('language');
        });

        Schema::table('allowed_emails', function (Blueprint $table) {
            $table->dropColumn(['workspace_id', 'auth_code']);
        });

        Schema::table('pending_registrations', function (Blueprint $table) {
            $table->dropColumn('auth_code');
        });
    }
};
