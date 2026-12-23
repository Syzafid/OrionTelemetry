<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('dtc_events')) {
            Schema::create('dtc_events', function (Blueprint $table) {
                $table->id();
                $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
                $table->string('unit_id', 64);
                $table->string('code', 16);
                $table->char('system', 1)->default('P');
                $table->enum('severity', ['critical', 'warning', 'info'])->default('warning');
                $table->enum('status', ['active', 'acknowledged', 'cleared'])->default('active');
                $table->timestamp('first_seen_at')->useCurrent();
                $table->timestamp('last_seen_at')->useCurrent();
                $table->timestamp('cleared_at')->nullable();
                $table->unsignedInteger('occurrence_count')->default(1);
                $table->json('freeze_frame')->nullable();
                $table->foreignId('acknowledged_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('acknowledged_at')->nullable();
                $table->string('resolution_note', 500)->nullable();
                $table->foreignId('ticket_id')->nullable()->constrained('maintenance_tickets')->nullOnDelete();
                $table->timestamps();

                $table->index(['branch_id', 'status', 'severity'], 'idx_dtc_branch_status');
                $table->index(['unit_id', 'code', 'status'], 'idx_dtc_unit_code_status');
                $table->index(['branch_id', 'last_seen_at'], 'idx_dtc_last_seen');
                $table->index('code', 'idx_dtc_code');

                $table->foreign('unit_id', 'fk_dtc_events_vehicles')
                    ->references('unit_id')
                    ->on('vehicles')
                    ->cascadeOnDelete()
                    ->cascadeOnUpdate();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('dtc_events');
    }
};
