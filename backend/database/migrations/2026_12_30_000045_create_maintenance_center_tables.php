<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        // Maintenance Center stores sparepart quantities and vehicle schedules only.
        // Intentionally ZERO monetary, price, or cost columns.
        Schema::create('maintenance_categories', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('name', 100);
            $table->string('icon', 64)->default('package');
            $table->string('color', 16)->default('#1B1E17');
            $table->text('description')->nullable();
            $table->timestamps();
            $table->unique(['workspace_id', 'name']);
        });

        Schema::create('spareparts', function (Blueprint $table) {
            $table->id();
            $table->uuid('public_id')->unique();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->foreignId('category_id')->constrained('maintenance_categories')->restrictOnDelete();
            $table->string('name', 150);
            $table->string('item_type', 20)->default('solid');
            $table->string('unit', 32);
            $table->decimal('current_stock', 14, 4)->default(0);
            $table->decimal('min_stock', 14, 4)->default(0);
            $table->text('description')->nullable();
            $table->string('image_path', 255)->nullable();
            $table->timestamps();
        });

        Schema::create('vehicles', function (Blueprint $table) {
            $table->id();
            $table->uuid('public_id')->unique();
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->string('plate_number', 32);
            $table->string('name', 120);
            $table->string('vehicle_type', 80);
            $table->string('specification', 200)->nullable();
            $table->string('driver', 120);
            $table->string('icon_type', 16)->default('preset');
            $table->string('icon_value', 255)->default('truck');
            $table->date('kir_due_date');
            $table->date('stnk_due_date');
            $table->json('reminder_days_json')->nullable();
            $table->text('description')->nullable();
            $table->timestamps();
        });

        Schema::create('maintenance_transactions', function (Blueprint $table) {
            $table->id();
            $table->uuid('public_id')->unique();
            $table->string('transaction_code', 40);
            $table->foreignId('workspace_id')->constrained('workspaces')->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('type', 16);
            $table->foreignId('vehicle_id')->nullable()->constrained('vehicles')->nullOnDelete();
            $table->string('driver_name', 120)->nullable();
            $table->date('transaction_date');
            $table->string('transaction_time', 8);
            $table->text('description')->nullable();
            $table->timestamps();
            $table->index(['workspace_id', 'transaction_date']);
        });

        Schema::create('maintenance_transaction_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('transaction_id')->constrained('maintenance_transactions')->cascadeOnDelete();
            $table->foreignId('sparepart_id')->nullable()->constrained('spareparts')->nullOnDelete();
            $table->foreignId('category_id')->nullable()->constrained('maintenance_categories')->nullOnDelete();
            $table->decimal('quantity', 14, 4);
            $table->string('unit', 32);
            $table->string('sparepart_name_snapshot', 150);
            $table->string('category_name_snapshot', 100);
        });

        Schema::create('maintenance_attachments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('transaction_id')->constrained('maintenance_transactions')->cascadeOnDelete();
            $table->string('file_name', 255);
            $table->string('stored_path', 255)->unique();
            $table->string('mime_type', 120);
            $table->unsignedBigInteger('file_size');
            $table->timestamp('created_at')->useCurrent();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('maintenance_attachments');
        Schema::dropIfExists('maintenance_transaction_items');
        Schema::dropIfExists('maintenance_transactions');
        Schema::dropIfExists('vehicles');
        Schema::dropIfExists('spareparts');
        Schema::dropIfExists('maintenance_categories');
    }
};
