<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('maintenance_transactions', function (Blueprint $table) {
            $table->string('supplier_name', 150)->nullable()->after('driver_name');
            $table->string('supplier_origin', 150)->nullable()->after('supplier_name');
            $table->string('invoice_number', 100)->nullable()->after('supplier_origin');
        });
    }

    public function down(): void
    {
        Schema::table('maintenance_transactions', function (Blueprint $table) {
            $table->dropColumn(['supplier_name', 'supplier_origin', 'invoice_number']);
        });
    }
};
