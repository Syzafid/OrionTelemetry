<?php

namespace Tests\Feature;

use App\Events\OrionTelemetryAlertRaised;
use App\Models\Branch;
use App\Models\DeviceCredential;
use App\Models\NodeConfig;
use App\Models\TelemetryLog;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Tests\TestCase;

class TelemetryIngestTest extends TestCase
{
    use RefreshDatabase;

    private Branch $medan;

    private Branch $jakarta;

    protected function setUp(): void
    {
        parent::setUp();

        $this->medan = Branch::create([
            'code' => 'DIPO-MDN',
            'name' => 'Mitsubishi DIPO Medan',
            'city' => 'Medan',
            'timezone' => 'Asia/Jakarta',
            'is_active' => true,
        ]);

        $this->jakarta = Branch::create([
            'code' => 'DIPO-JKT',
            'name' => 'Mitsubishi DIPO Jakarta',
            'city' => 'Jakarta',
            'timezone' => 'Asia/Jakarta',
            'is_active' => true,
        ]);
    }

    public function test_single_json_ingest_creates_vehicle_and_returns_compact_ack_false(): void
    {
        $response = $this->withHeader('X-Orion-Node', 'MITSUBISHI-STOCK-01')
            ->postJson('/api/v1/ingest', [
                'unit_id' => 'MITSUBISHI-STOCK-01',
                'boot' => 10,
                'seq' => 100,
                'ts_epoch' => time(),
                'v_bat' => 12.64,
                'adc_raw_mv' => 2560,
                'rtc_temp_c' => 28.5,
                'net_zone' => 'YARD',
                'rssi' => -42,
                'can_ok' => true,
                'sleep_cfg' => '6 Hours',
            ]);

        $response->assertOk();
        $raw = $response->getContent();
        $this->assertStringContainsString('"pending_ack":false', $raw);
        $this->assertSame(1, $response->json('saved'));

        $this->assertDatabaseHas('vehicles', [
            'unit_id' => 'MITSUBISHI-STOCK-01',
            'branch_id' => $this->medan->id,
            'last_boot' => 10,
            'last_seq' => 100,
            'buffer_used' => 0,
        ]);
        $this->assertDatabaseHas('telemetry_logs', [
            'unit_id' => 'MITSUBISHI-STOCK-01',
            'boot' => 10,
            'seq' => 100,
            'sleep_cfg' => 21600,
        ]);
    }

    public function test_burst_sync_is_idempotent_and_logs_burst_sync(): void
    {
        $batch = [];
        $baseTs = time() - 30;
        for ($i = 1; $i <= 5; $i++) {
            $batch[] = [
                'unit_id' => 'MITSUBISHI-STOCK-02',
                'boot' => 2,
                'seq' => 200 + $i,
                'ts_epoch' => $baseTs + ($i * 5),
                'v_bat' => 12.50,
                'adc_raw_mv' => 2540,
                'net_zone' => 'YARD',
                'buffer_used' => 5 - $i,
            ];
        }

        $this->withHeader('X-Orion-Node', 'MITSUBISHI-STOCK-02')
            ->withHeader('X-Burst-Sync', 'true')
            ->postJson('/api/v1/dipo_api/simpan_data.php', $batch)
            ->assertOk()
            ->assertJsonPath('saved', 5);

        // Re-sending same batch must not duplicate rows
        $this->withHeader('X-Orion-Node', 'MITSUBISHI-STOCK-02')
            ->withHeader('X-Burst-Sync', 'true')
            ->postJson('/api/v1/dipo_api/simpan_data.php', $batch)
            ->assertOk();

        $this->assertSame(5, TelemetryLog::withoutGlobalScopes()->where('unit_id', 'MITSUBISHI-STOCK-02')->count());
        $this->assertDatabaseHas('system_events', [
            'unit_id' => 'MITSUBISHI-STOCK-02',
            'event_type' => 'BURST_SYNC',
        ]);
    }

    public function test_node_mismatch_returns_403(): void
    {
        $response = $this->withHeader('X-Orion-Node', 'MITSUBISHI-STOCK-01')
            ->postJson('/api/v1/ingest', [
                'unit_id' => 'MITSUBISHI-STOCK-99',
                'boot' => 1,
                'seq' => 1,
                'v_bat' => 12.6,
            ]);

        $response->assertStatus(403)
            ->assertJsonPath('error', 'NODE_MISMATCH');
    }

    public function test_device_token_maps_branch_updates_last_used_and_rejects_invalid_or_revoked(): void
    {
        $vehicle = Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'ORION-JKT-01',
            'branch_id' => $this->jakarta->id,
            'bay' => 'J-01',
            'model' => 'XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'UNREGISTERED',
            'color' => 'Black',
        ]);

        $plainToken = 'dev-secret-jkt-01-token';
        $cred = DeviceCredential::withoutGlobalScopes()->create([
            'unit_id' => $vehicle->unit_id,
            'branch_id' => $this->jakarta->id,
            'token_hash' => hash('sha256', $plainToken),
            'label' => 'ESP32 JKT #1',
        ]);

        // Valid token maps to Jakarta branch
        $this->withHeader('X-Orion-Node', 'ORION-JKT-01')
            ->withHeader('X-Device-Token', $plainToken)
            ->postJson('/api/v1/ingest', [
                'unit_id' => 'ORION-JKT-01',
                'boot' => 1,
                'seq' => 10,
                'v_bat' => 12.70,
                'adc_raw_mv' => 2580,
                'net_zone' => 'YARD',
            ])->assertOk();

        $this->assertNotNull($cred->fresh()->last_used_at);
        $this->assertDatabaseHas('telemetry_logs', [
            'unit_id' => 'ORION-JKT-01',
            'branch_id' => $this->jakarta->id,
            'seq' => 10,
        ]);

        // Wrong token rejected 401
        $this->withHeader('X-Orion-Node', 'ORION-JKT-01')
            ->withHeader('X-Device-Token', 'wrong-token')
            ->postJson('/api/v1/ingest', [
                'unit_id' => 'ORION-JKT-01',
                'boot' => 1,
                'seq' => 11,
                'v_bat' => 12.70,
            ])->assertStatus(401);

        // Revoked token rejected 401
        $cred->revoked_at = now();
        $cred->save();

        $this->withHeader('X-Orion-Node', 'ORION-JKT-01')
            ->withHeader('X-Device-Token', $plainToken)
            ->postJson('/api/v1/ingest', [
                'unit_id' => 'ORION-JKT-01',
                'boot' => 1,
                'seq' => 12,
                'v_bat' => 12.70,
            ])->assertStatus(401);
    }

    public function test_piggyback_ack_returns_compact_true_and_resets_pending_flag(): void
    {
        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-STOCK-01',
            'branch_id' => $this->medan->id,
            'bay' => 'A-01',
            'model' => 'XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000206',
            'color' => 'White',
        ]);

        NodeConfig::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-STOCK-01',
            'branch_id' => $this->medan->id,
            'sleep_cfg' => 300,
            'fast_poll_s' => 10,
            'crit_v' => 11.75,
            'debounce_cnt' => 4,
            'cal_slope' => 0.0047017,
            'cal_offset' => 0.5466,
            'pending_ack' => true,
        ]);

        $response = $this->withHeader('X-Orion-Node', 'MITSUBISHI-STOCK-01')
            ->postJson('/api/v1/ingest', [
                'unit_id' => 'MITSUBISHI-STOCK-01',
                'boot' => 1,
                'seq' => 50,
                'v_bat' => 12.50,
                'adc_raw_mv' => 2540,
                'net_zone' => 'YARD',
            ]);

        $response->assertOk();
        $raw = $response->getContent();
        $this->assertStringContainsString('"pending_ack":true', $raw);
        $this->assertStringContainsString('"crit_v":11.75', $raw);
        $this->assertStringContainsString('"slope_m":0.0047017', $raw);
        $this->assertStringContainsString('"offset_c":0.5466', $raw);
        $this->assertStringContainsString('"sleep_cfg":"300"', $raw);
        $this->assertStringContainsString('"deep_sleep":false', $raw);

        $this->assertFalse((bool) NodeConfig::withoutGlobalScopes()->where('unit_id', 'MITSUBISHI-STOCK-01')->value('pending_ack'));

        // Re-stage with deep_sleep_enabled = true and verify compact "deep_sleep":true
        NodeConfig::withoutGlobalScopes()->where('unit_id', 'MITSUBISHI-STOCK-01')->update([
            'deep_sleep_enabled' => true,
            'pending_ack' => true,
        ]);

        $responseOn = $this->withHeader('X-Orion-Node', 'MITSUBISHI-STOCK-01')
            ->postJson('/api/v1/ingest', [
                'unit_id' => 'MITSUBISHI-STOCK-01',
                'boot' => 1,
                'seq' => 51,
                'v_bat' => 12.50,
                'adc_raw_mv' => 2540,
                'net_zone' => 'YARD',
            ]);

        $responseOn->assertOk();
        $this->assertStringContainsString('"deep_sleep":true', $responseOn->getContent());
        $this->assertFalse((bool) NodeConfig::withoutGlobalScopes()->where('unit_id', 'MITSUBISHI-STOCK-01')->value('pending_ack'));
    }

    public function test_auto_vin_decodes_xpander_and_logs_vin_auto_detected(): void
    {
        $this->withHeader('X-Orion-Node', 'MITSUBISHI-STOCK-01')
            ->postJson('/api/v1/ingest', [
                'unit_id' => 'MITSUBISHI-STOCK-01',
                'boot' => 1,
                'seq' => 1,
                'v_bat' => 14.20,
                'adc_raw_mv' => 2900,
                'net_zone' => 'YARD',
                'engine_on' => true,
                'ecu_vin' => 'MK2NCWTARHJ000206',
            ])->assertOk();

        $this->assertDatabaseHas('vehicles', [
            'unit_id' => 'MITSUBISHI-STOCK-01',
            'vin' => 'MK2NCWTARHJ000206',
            'model' => 'MITSUBISHI XPANDER',
        ]);

        $event = \App\Models\SystemEvent::withoutGlobalScopes()
            ->where('event_type', 'VIN_AUTO_DETECTED')
            ->first();
        $this->assertNotNull($event);
        $this->assertStringContainsString('MITSUBISHI XPANDER (2017, Indonesia)', $event->message);
    }

    public function test_silent_dtc_with_healthy_voltage_does_not_trigger_critical_battery(): void
    {
        $this->withHeader('X-Orion-Node', 'MITSUBISHI-STOCK-01')
            ->postJson('/api/v1/ingest', [
                'unit_id' => 'MITSUBISHI-STOCK-01',
                'boot' => 1,
                'seq' => 10,
                'v_bat' => 14.60,
                'adc_raw_mv' => 2990,
                'net_zone' => 'YARD',
                'engine_on' => true,
                'crit_alert' => true,
                'dtc_cnt' => 1,
                'dtc' => '',
            ])->assertOk();

        $this->assertDatabaseMissing('system_events', [
            'unit_id' => 'MITSUBISHI-STOCK-01',
            'event_type' => 'CRITICAL_BATTERY',
        ]);
        $this->assertDatabaseHas('system_events', [
            'unit_id' => 'MITSUBISHI-STOCK-01',
            'event_type' => 'DTC_ALERT',
            'severity' => 'WARNING',
        ]);
    }

    public function test_zone_transitions_record_exit_and_enter_and_dispatch_events(): void
    {
        Event::fake([OrionTelemetryAlertRaised::class]);
        $t0 = time() - 300;

        $this->withHeader('X-Orion-Node', 'MITSUBISHI-STOCK-01')
            ->postJson('/api/v1/ingest', [
                'unit_id' => 'MITSUBISHI-STOCK-01',
                'boot' => 5,
                'seq' => 1,
                'ts_epoch' => $t0,
                'v_bat' => 12.60,
                'net_zone' => 'YARD',
            ])->assertOk();

        $this->withHeader('X-Orion-Node', 'MITSUBISHI-STOCK-01')
            ->postJson('/api/v1/ingest', [
                'unit_id' => 'MITSUBISHI-STOCK-01',
                'boot' => 5,
                'seq' => 2,
                'ts_epoch' => $t0 + 120,
                'v_bat' => 14.10,
                'net_zone' => 'OFFLINE',
            ])->assertOk();

        $this->withHeader('X-Orion-Node', 'MITSUBISHI-STOCK-01')
            ->postJson('/api/v1/ingest', [
                'unit_id' => 'MITSUBISHI-STOCK-01',
                'boot' => 5,
                'seq' => 3,
                'ts_epoch' => $t0 + 300,
                'v_bat' => 12.70,
                'net_zone' => 'YARD',
            ])->assertOk();

        $this->assertDatabaseHas('movement_events', [
            'unit_id' => 'MITSUBISHI-STOCK-01',
            'event_type' => 'EXIT_YARD',
            'from_zone' => 'YARD',
            'to_zone' => 'OFFLINE',
        ]);
        $this->assertDatabaseHas('movement_events', [
            'unit_id' => 'MITSUBISHI-STOCK-01',
            'event_type' => 'ENTER_YARD',
            'from_zone' => 'OFFLINE',
            'to_zone' => 'YARD',
        ]);

        Event::assertDispatched(OrionTelemetryAlertRaised::class, fn ($e) => $e->eventType === 'EXIT_YARD');
        Event::assertDispatched(OrionTelemetryAlertRaised::class, fn ($e) => $e->eventType === 'ENTER_YARD');
    }

    public function test_auto_discover_unregistered_unit_defaults_to_dipo_smr(): void
    {
        $smRaja = Branch::create([
            'code' => 'DIPO-SMR',
            'name' => 'Mitsubishi DIPO SM Raja',
            'city' => 'Medan',
            'timezone' => 'Asia/Jakarta',
            'is_active' => true,
        ]);

        // Even though DIPO-MDN was created first in setUp(), auto-discover must prefer DIPO-SMR.
        $this->assertLessThan($smRaja->id, $this->medan->id);

        $this->withHeader('X-Orion-Node', 'ORION-NEW-99')
            ->postJson('/api/v1/ingest', [
                'unit_id' => 'ORION-NEW-99',
                'boot' => 1,
                'seq' => 1,
                'v_bat' => 12.60,
                'adc_raw_mv' => 2550,
                'net_zone' => 'YARD',
            ])->assertOk();

        $this->assertDatabaseHas('vehicles', [
            'unit_id' => 'ORION-NEW-99',
            'branch_id' => $smRaja->id,
        ]);
        $this->assertDatabaseHas('node_configs', [
            'unit_id' => 'ORION-NEW-99',
            'branch_id' => $smRaja->id,
            'deep_sleep_enabled' => 0,
        ]);
    }
}
