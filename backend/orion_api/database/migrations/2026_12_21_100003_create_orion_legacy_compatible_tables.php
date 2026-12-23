<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('vehicles')) {
            Schema::create('vehicles', function (Blueprint $table) {
                $table->string('unit_id', 64)->primary();
                $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
                $table->string('bay', 16);
                $table->string('model', 64);
                $table->string('trim', 64);
                $table->string('vin', 32);
                $table->string('color', 32);
                $table->string('status_label', 64)->default('Standby (Deep Sleep)');
                $table->enum('state', ['STANDBY', 'WARMUP', 'CRITICAL', 'DEPARTED'])->default('STANDBY');
                $table->boolean('in_yard')->default(true);
                $table->string('online_status', 16)->default('ONLINE');
                $table->decimal('v_bat', 5, 2)->default(12.60);
                $table->integer('adc_raw_mv')->default(2260);
                $table->decimal('rtc_temp_c', 5, 2)->default(30.00);
                $table->boolean('can_ok')->default(true);
                $table->integer('rssi')->default(-60);
                $table->string('net_zone', 24)->default('UNKNOWN');
                $table->string('sync_ssid', 32)->default('');
                $table->unsignedInteger('net_zone_boot')->default(0);
                $table->unsignedInteger('net_zone_seq')->default(0);
                $table->unsignedInteger('net_zone_ts')->default(0);
                $table->integer('buffer_used')->default(0);
                $table->integer('last_boot')->default(1);
                $table->integer('last_seq')->default(0);
                $table->bigInteger('last_ts_epoch')->default(0);
                $table->smallInteger('speed_kmh')->default(0);
                $table->smallInteger('iat_c')->default(0);
                $table->smallInteger('map_kpa')->default(0);
                $table->decimal('load_pct', 5, 1)->default(0.0);
                $table->decimal('tps_pct', 5, 1)->default(0.0);
                $table->decimal('ign_deg', 5, 1)->default(0.0);
                $table->decimal('maf_gs', 6, 2)->default(0.00);
                $table->unsignedInteger('run_time_s')->default(0);
                $table->decimal('fuel_pct', 5, 1)->default(0.0);
                $table->decimal('fuel_rate_lh', 5, 2)->default(0.00);
                $table->decimal('o2_v', 4, 2)->default(0.00);
                $table->decimal('stft_pct', 5, 1)->default(0.0);
                $table->boolean('mil_on')->default(false);
                $table->decimal('ecu_v', 5, 2)->default(0.00);
                $table->unsignedInteger('dist_clr_km')->default(0);
                $table->dateTime('last_seen')->nullable();
                $table->timestamp('updated_at')->useCurrent()->useCurrentOnUpdate();

                $table->index('bay', 'idx_bay');
                $table->index('state', 'idx_state');
                $table->index('branch_id', 'idx_vehicles_branch');
            });
        } elseif (! Schema::hasColumn('vehicles', 'branch_id')) {
            Schema::table('vehicles', function (Blueprint $table) {
                $table->foreignId('branch_id')->nullable()->after('unit_id')->constrained('branches')->nullOnDelete();
                $table->index('branch_id', 'idx_vehicles_branch');
            });
        }

        if (! Schema::hasTable('telemetry_logs')) {
            Schema::create('telemetry_logs', function (Blueprint $table) {
                $table->id();
                $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
                $table->string('unit_id', 64);
                $table->integer('seq');
                $table->integer('boot')->default(1);
                $table->bigInteger('ts_epoch')->default(0);
                $table->decimal('v_bat', 5, 2);
                $table->integer('adc_raw_mv');
                $table->decimal('rtc_temp_c', 5, 2)->default(30.00);
                $table->integer('shunt_sleep_ua')->default(0);
                $table->boolean('can_ok')->default(true)->comment('1 = TWAI CAN Loopback OK, 0 = CAN Fault');
                $table->string('net_zone', 24)->default('UNKNOWN');
                $table->unsignedInteger('zone_exit_epoch')->default(0);
                $table->string('sync_ssid', 32)->default('');
                $table->boolean('engine_on')->default(false);
                $table->boolean('crit_alert')->default(false);
                $table->integer('rpm')->default(-1);
                $table->integer('temp_c')->default(-99);
                $table->integer('dtc_cnt')->default(0);
                $table->string('dtc', 32)->default('NONE');
                $table->integer('rssi')->default(-60);
                $table->integer('sleep_cfg')->default(300);
                $table->integer('buffer_used')->default(0);
                $table->integer('active_ms')->default(0);
                $table->decimal('daily_mah', 6, 2)->default(0.00);
                $table->smallInteger('speed_kmh')->default(0);
                $table->smallInteger('iat_c')->default(0);
                $table->smallInteger('map_kpa')->default(0);
                $table->decimal('load_pct', 5, 1)->default(0.0);
                $table->decimal('tps_pct', 5, 1)->default(0.0);
                $table->decimal('ign_deg', 5, 1)->default(0.0);
                $table->decimal('maf_gs', 6, 2)->default(0.00);
                $table->unsignedInteger('run_time_s')->default(0);
                $table->decimal('fuel_pct', 5, 1)->default(0.0);
                $table->decimal('fuel_rate_lh', 5, 2)->default(0.00);
                $table->decimal('o2_v', 4, 2)->default(0.00);
                $table->decimal('stft_pct', 5, 1)->default(0.0);
                $table->boolean('mil_on')->default(false);
                $table->decimal('ecu_v', 5, 2)->default(0.00);
                $table->unsignedInteger('dist_clr_km')->default(0);
                $table->timestamp('created_at')->useCurrent();

                $table->unique(['unit_id', 'boot', 'seq'], 'uniq_unit_boot_seq');
                $table->index(['unit_id', 'created_at'], 'idx_unit_created');
                $table->index('created_at', 'idx_created_at');
                $table->index(['branch_id', 'unit_id', 'created_at'], 'idx_tl_branch_unit_created');
                $table->index(['unit_id', 'engine_on', 'created_at'], 'idx_tl_unit_eng_created');

                $table->foreign('unit_id', 'fk_telemetry_vehicles')
                    ->references('unit_id')
                    ->on('vehicles')
                    ->cascadeOnDelete()
                    ->cascadeOnUpdate();
            });
        } else {
            Schema::table('telemetry_logs', function (Blueprint $table) {
                if (! Schema::hasColumn('telemetry_logs', 'branch_id')) {
                    $table->foreignId('branch_id')->nullable()->after('id')->constrained('branches')->nullOnDelete();
                }
            });
            $this->ensureIndex('telemetry_logs', 'idx_tl_branch_unit_created', ['branch_id', 'unit_id', 'created_at']);
            $this->ensureIndex('telemetry_logs', 'idx_tl_unit_eng_created', ['unit_id', 'engine_on', 'created_at']);
        }

        if (! Schema::hasTable('node_configs')) {
            Schema::create('node_configs', function (Blueprint $table) {
                $table->string('unit_id', 64)->primary();
                $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
                $table->integer('sleep_cfg')->default(300);
                $table->integer('fast_poll_s')->default(10);
                $table->decimal('crit_v', 4, 2)->default(11.80);
                $table->integer('debounce_cnt')->default(3);
                $table->decimal('cal_slope', 10, 7)->default(0.0054120);
                $table->decimal('cal_offset', 6, 4)->default(0.0690);
                $table->boolean('pending_ack')->default(false);
                $table->timestamp('updated_at')->useCurrent()->useCurrentOnUpdate();

                $table->foreign('unit_id', 'fk_config_vehicles')
                    ->references('unit_id')
                    ->on('vehicles')
                    ->cascadeOnDelete()
                    ->cascadeOnUpdate();
            });
        } elseif (! Schema::hasColumn('node_configs', 'branch_id')) {
            Schema::table('node_configs', function (Blueprint $table) {
                $table->foreignId('branch_id')->nullable()->after('unit_id')->constrained('branches')->nullOnDelete();
            });
        }

        if (! Schema::hasTable('movement_events')) {
            Schema::create('movement_events', function (Blueprint $table) {
                $table->string('id', 32)->primary();
                $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
                $table->string('unit_id', 64);
                $table->string('event_type', 24)->default('EXIT_YARD');
                $table->string('from_zone', 24)->default('YARD');
                $table->string('to_zone', 24)->default('OFFLINE');
                $table->unsignedInteger('event_epoch')->default(0);
                $table->unsignedInteger('boot_id')->default(1);
                $table->unsignedInteger('seq_no')->default(0);
                $table->decimal('v_bat', 5, 2)->default(12.60);
                $table->integer('rpm')->default(0);
                $table->smallInteger('speed_kmh')->default(0);
                $table->dateTime('departed');
                $table->dateTime('returned')->nullable();
                $table->integer('away_min')->nullable();
                $table->integer('debounce_hits')->default(3);
                $table->enum('tag', ['Test Drive', 'PDI Workshop', 'Detailing', 'Customer Delivery'])->nullable();
                $table->timestamp('created_at')->useCurrent();

                $table->unique(['unit_id', 'boot_id', 'seq_no', 'event_type'], 'uniq_mv_unit_boot_seq_type');
                $table->index(['unit_id', 'departed'], 'idx_unit_departed');
                $table->index(['event_epoch', 'departed', 'id'], 'idx_mv_epoch_dep');

                $table->foreign('unit_id', 'fk_movement_vehicles')
                    ->references('unit_id')
                    ->on('vehicles')
                    ->cascadeOnDelete()
                    ->cascadeOnUpdate();
            });
        } elseif (! Schema::hasColumn('movement_events', 'branch_id')) {
            Schema::table('movement_events', function (Blueprint $table) {
                $table->foreignId('branch_id')->nullable()->after('id')->constrained('branches')->nullOnDelete();
            });
        }

        if (! Schema::hasTable('system_events')) {
            Schema::create('system_events', function (Blueprint $table) {
                $table->id();
                $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
                $table->string('unit_id', 64);
                $table->string('event_type', 32);
                $table->enum('severity', ['INFO', 'WARN', 'WARNING', 'CRITICAL'])->default('INFO');
                $table->string('message', 255);
                $table->timestamp('created_at')->useCurrent();

                $table->index(['unit_id', 'created_at'], 'idx_event_unit_created');
            });
        } elseif (! Schema::hasColumn('system_events', 'branch_id')) {
            Schema::table('system_events', function (Blueprint $table) {
                $table->foreignId('branch_id')->nullable()->after('id')->constrained('branches')->nullOnDelete();
            });
        }

        if (! Schema::hasTable('maintenance_tickets')) {
            Schema::create('maintenance_tickets', function (Blueprint $table) {
                $table->id();
                $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
                $table->string('ticket_code', 16);
                $table->string('unit_id', 64);
                $table->string('bay', 16);
                $table->string('issue_summary', 128);
                $table->enum('status', ['OPEN', 'IN_PROGRESS', 'RESOLVED'])->default('OPEN');
                $table->string('assigned_to', 64)->nullable();
                $table->string('handover_note', 255)->nullable();
                $table->timestamp('updated_at')->useCurrent()->useCurrentOnUpdate();

                $table->unique('unit_id', 'uniq_ticket_unit');
                $table->foreign('unit_id', 'fk_ticket_vehicles')
                    ->references('unit_id')
                    ->on('vehicles')
                    ->cascadeOnDelete()
                    ->cascadeOnUpdate();
            });
        } elseif (! Schema::hasColumn('maintenance_tickets', 'branch_id')) {
            Schema::table('maintenance_tickets', function (Blueprint $table) {
                $table->foreignId('branch_id')->nullable()->after('id')->constrained('branches')->nullOnDelete();
            });
        }

        if (! Schema::hasTable('app_settings')) {
            Schema::create('app_settings', function (Blueprint $table) {
                $table->string('setting_key', 64)->primary();
                $table->string('setting_value', 255);
                $table->string('updated_by', 64)->nullable();
                $table->timestamp('updated_at')->useCurrent()->useCurrentOnUpdate();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('maintenance_tickets');
        Schema::dropIfExists('system_events');
        Schema::dropIfExists('movement_events');
        Schema::dropIfExists('node_configs');
        Schema::dropIfExists('telemetry_logs');
        Schema::dropIfExists('vehicles');
        Schema::dropIfExists('app_settings');
    }

    /**
     * @param  array<int, string>  $columns
     */
    private function ensureIndex(string $table, string $indexName, array $columns): void
    {
        if (! Schema::hasIndex($table, $indexName)) {
            Schema::table($table, function (Blueprint $blueprint) use ($columns, $indexName) {
                $blueprint->index($columns, $indexName);
            });
        }
    }
};
