<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('notification_subscriptions')) {
            Schema::create('notification_subscriptions', function (Blueprint $table) {
                $table->id();
                $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
                $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
                $table->enum('channel', ['WEB_PUSH', 'TELEGRAM', 'WHATSAPP_META']);
                $table->string('target_address', 255);
                $table->json('metadata_json')->nullable();
                $table->boolean('notify_movement')->default(true);
                $table->boolean('notify_critical')->default(true);
                $table->boolean('notify_dtc')->default(true);
                $table->boolean('is_active')->default(true);
                $table->timestamps();

                $table->index(['branch_id', 'channel', 'is_active'], 'idx_notif_sub_branch_chan');
            });
        }

        if (! Schema::hasTable('notification_logs')) {
            Schema::create('notification_logs', function (Blueprint $table) {
                $table->id();
                $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
                $table->string('unit_id', 64)->nullable();
                $table->foreignId('subscription_id')
                    ->nullable()
                    ->constrained('notification_subscriptions')
                    ->nullOnDelete();
                $table->string('channel', 24);
                $table->string('event_type', 32);
                $table->string('dedup_key', 128)->unique();
                $table->text('payload_summary');
                $table->enum('status', ['PENDING', 'SENT', 'SKIPPED', 'FAILED'])->default('PENDING');
                $table->smallInteger('http_code')->nullable();
                $table->string('error_msg', 255)->nullable();
                $table->timestamp('sent_at')->nullable();
                $table->timestamp('created_at')->useCurrent();

                $table->index(['branch_id', 'created_at'], 'idx_notif_log_branch_created');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('notification_logs');
        Schema::dropIfExists('notification_subscriptions');
    }
};
