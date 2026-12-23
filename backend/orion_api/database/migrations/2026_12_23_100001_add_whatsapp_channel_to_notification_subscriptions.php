<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('notification_subscriptions')) {
            return;
        }

        $driver = Schema::getConnection()->getDriverName();

        if ($driver === 'mysql' || $driver === 'mariadb') {
            DB::statement(
                "ALTER TABLE notification_subscriptions MODIFY channel ENUM('WEB_PUSH','TELEGRAM','WHATSAPP','WHATSAPP_META') NOT NULL"
            );

            return;
        }

        if ($driver === 'sqlite') {
            $this->rebuildSqliteTable(['WEB_PUSH', 'TELEGRAM', 'WHATSAPP', 'WHATSAPP_META']);
        }
    }

    public function down(): void
    {
        if (! Schema::hasTable('notification_subscriptions')) {
            return;
        }

        DB::table('notification_subscriptions')
            ->where('channel', 'WHATSAPP')
            ->delete();

        $driver = Schema::getConnection()->getDriverName();

        if ($driver === 'mysql' || $driver === 'mariadb') {
            DB::statement(
                "ALTER TABLE notification_subscriptions MODIFY channel ENUM('WEB_PUSH','TELEGRAM','WHATSAPP_META') NOT NULL"
            );

            return;
        }

        if ($driver === 'sqlite') {
            $this->rebuildSqliteTable(['WEB_PUSH', 'TELEGRAM', 'WHATSAPP_META']);
        }
    }

    /**
     * SQLite tidak mendukung ALTER ENUM langsung dan membuat CHECK constraint pada kolom enum.
     * Bangun ulang tabel sambil mempertahankan seluruh baris dan ID.
     *
     * @param  list<string>  $channels
     */
    private function rebuildSqliteTable(array $channels): void
    {
        Schema::disableForeignKeyConstraints();
        try {
            Schema::dropIfExists('notification_subscriptions_tmp');

            Schema::create('notification_subscriptions_tmp', function (Blueprint $table) use ($channels) {
                $table->id();
                $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
                $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
                $table->enum('channel', $channels);
                $table->string('target_address', 255);
                $table->json('metadata_json')->nullable();
                $table->boolean('notify_movement')->default(true);
                $table->boolean('notify_critical')->default(true);
                $table->boolean('notify_dtc')->default(true);
                $table->boolean('is_active')->default(true);
                $table->timestamps();
            });

            DB::statement(
                'INSERT INTO notification_subscriptions_tmp
                    (id, branch_id, user_id, channel, target_address, metadata_json, notify_movement, notify_critical, notify_dtc, is_active, created_at, updated_at)
                 SELECT
                    id, branch_id, user_id, channel, target_address, metadata_json, notify_movement, notify_critical, notify_dtc, is_active, created_at, updated_at
                 FROM notification_subscriptions'
            );

            Schema::drop('notification_subscriptions');
            Schema::rename('notification_subscriptions_tmp', 'notification_subscriptions');

            Schema::table('notification_subscriptions', function (Blueprint $table) {
                $table->index(['branch_id', 'channel', 'is_active'], 'idx_notif_sub_branch_chan');
            });
        } finally {
            Schema::enableForeignKeyConstraints();
        }
    }
};
