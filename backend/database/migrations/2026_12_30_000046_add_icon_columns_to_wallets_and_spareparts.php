<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('wallets', function (Blueprint $table) {
            if (!Schema::hasColumn('wallets', 'icon')) {
                $table->string('icon', 64)->nullable()->after('name');
            }
        });

        Schema::table('spareparts', function (Blueprint $table) {
            if (!Schema::hasColumn('spareparts', 'icon')) {
                $table->string('icon', 64)->nullable()->after('name');
            }
        });
    }

    public function down(): void
    {
        Schema::table('wallets', function (Blueprint $table) {
            if (Schema::hasColumn('wallets', 'icon')) {
                $table->dropColumn('icon');
            }
        });

        Schema::table('spareparts', function (Blueprint $table) {
            if (Schema::hasColumn('spareparts', 'icon')) {
                $table->dropColumn('icon');
            }
        });
    }
};
