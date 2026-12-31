<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('pending_registrations', function (Blueprint $table) {
            $table->id();
            $table->string('email', 160)->unique();
            $table->string('username', 120)->unique();
            $table->string('first_name', 80);
            $table->string('last_name', 80)->default('');
            $table->string('phone', 32);
            $table->string('password_hash', 255);
            $table->string('requested_role', 32)->default('admin');
            $table->string('otp_hash', 128);
            $table->timestamp('otp_expires_at');
            $table->unsignedTinyInteger('attempts')->default(0);
            $table->timestamp('resend_available_at');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pending_registrations');
    }
};
