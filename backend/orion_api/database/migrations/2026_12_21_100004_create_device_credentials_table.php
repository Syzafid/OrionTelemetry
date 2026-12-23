<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('device_credentials')) {
            Schema::create('device_credentials', function (Blueprint $table) {
                $table->id();
                $table->string('unit_id', 64)->unique();
                $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
                $table->string('token_hash', 64)->unique();
                $table->string('label', 64)->nullable();
                $table->timestamp('last_used_at')->nullable();
                $table->timestamp('revoked_at')->nullable();
                $table->timestamps();

                $table->foreign('unit_id', 'fk_devcred_vehicles')
                    ->references('unit_id')
                    ->on('vehicles')
                    ->cascadeOnDelete()
                    ->cascadeOnUpdate();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('device_credentials');
    }
};
