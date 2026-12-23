<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\Branch;
use App\Models\TelemetryLog;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class TelemetryTimelapseTest extends TestCase
{
    use RefreshDatabase;

    private Branch $mdn;

    private Branch $jkt;

    private User $adminMdn;

    private User $adminJkt;

    protected function setUp(): void
    {
        parent::setUp();

        $this->mdn = Branch::create([
            'code' => 'DIPO-MDN',
            'name' => 'Mitsubishi DIPO Medan',
            'city' => 'Medan',
            'is_active' => true,
        ]);

        $this->jkt = Branch::create([
            'code' => 'DIPO-JKT',
            'name' => 'Mitsubishi DIPO Jakarta',
            'city' => 'Jakarta',
            'is_active' => true,
        ]);

        $this->adminMdn = User::create([
            'name' => 'Admin Medan',
            'email' => 'admin.mdn@orion.test',
            'password' => Hash::make('secret12345'),
            'role' => UserRole::BRANCH_ADMIN->value,
            'branch_id' => $this->mdn->id,
            'is_active' => true,
        ]);

        $this->adminJkt = User::create([
            'name' => 'Admin Jakarta',
            'email' => 'admin.jkt@orion.test',
            'password' => Hash::make('secret12345'),
            'role' => UserRole::BRANCH_ADMIN->value,
            'branch_id' => $this->jkt->id,
            'is_active' => true,
        ]);
    }

    public function test_real_xpander_dataset_stats_sessions_and_delta_warning(): void
    {
        $this->artisan('orion:import-legacy-csv', ['--branch' => 'DIPO-MDN'])
            ->assertExitCode(0);

        Sanctum::actingAs($this->adminMdn);

        $res = $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/telemetry/timelapse');
        $res->assertOk()
            ->assertJsonPath('unit.unit_id', 'MITSUBISHI-STOCK-01')
            ->assertJsonPath('meta.total_matched', 98)
            ->assertJsonPath('meta.returned_frames', 98)
            ->assertJsonPath('meta.downsampled', false)
            ->assertJsonPath('meta.engine_on_count', 79)
            ->assertJsonPath('meta.standby_count', 19)
            ->assertJsonPath('meta.dtc_count', 79)
            ->assertJsonPath('voltage_delta.calibration_warning', true);

        $avgDelta = (float) $res->json('voltage_delta.avg_v');
        $this->assertEqualsWithDelta(0.82, $avgDelta, 0.05);

        $sessions = $res->json('sessions');
        $this->assertCount(2, $sessions);
        $this->assertSame('S-87-1', $sessions[0]['session_id']);
        $this->assertSame(1140, $sessions[0]['peak_rpm']);
        $this->assertEqualsWithDelta(14.97, $sessions[0]['peak_v_bat'], 0.01);
        $this->assertFalse($sessions[0]['restarted_from_prev']);

        $this->assertSame('S-87-2', $sessions[1]['session_id']);
        $this->assertSame(84, $sessions[1]['max_coolant_c']);
        $this->assertTrue($sessions[1]['restarted_from_prev']);
        $this->assertSame('2026-12-19 10:30:43', $sessions[1]['start_at']);

        $pidMap = collect($res->json('pid_summary'))->keyBy('key');
        $this->assertSame('ZERO_OR_UNSUPPORTED', $pidMap['maf_gs']['status']);
        $this->assertSame('ZERO_OR_UNSUPPORTED', $pidMap['fuel_pct']['status']);
        $this->assertSame('ZERO_OR_UNSUPPORTED', $pidMap['dist_clr_km']['status']);
        $this->assertSame('ZERO_STATIONARY', $pidMap['speed_kmh']['status']);
        $this->assertSame('ACTIVE', $pidMap['rpm']['status']);
        $this->assertSame('ACTIVE', $pidMap['map_kpa']['status']);
    }

    public function test_filters_session_and_smart_downsampling_preserve_peaks_and_transitions(): void
    {
        $this->artisan('orion:import-legacy-csv', ['--branch' => 'DIPO-MDN'])
            ->assertExitCode(0);

        Sanctum::actingAs($this->adminMdn);

        $engOnly = $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/telemetry/timelapse?phase=ENGINE_ON&from=2026-12-19&to=2026-12-19');
        $engOnly->assertOk()
            ->assertJsonPath('meta.total_matched', 79)
            ->assertJsonPath('meta.standby_count', 0);

        $dtcOnly = $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/telemetry/timelapse?phase=DTC_ONLY');
        $dtcOnly->assertOk()
            ->assertJsonPath('meta.total_matched', 79);

        $s2 = $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/telemetry/timelapse?session_id=S-87-2');
        $s2->assertOk()
            ->assertJsonPath('meta.total_matched', 22);

        $sampled = $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/telemetry/timelapse?max_points=60');
        $sampled->assertOk()
            ->assertJsonPath('meta.total_matched', 98)
            ->assertJsonPath('meta.returned_frames', 60)
            ->assertJsonPath('meta.downsampled', true);

        $frames = collect($sampled->json('frames'));
        $this->assertTrue($frames->contains(fn (array $f) => $f['rpm'] === 1140));
        $this->assertTrue($frames->contains(fn (array $f) => $f['engine_on'] === true));
        $this->assertTrue($frames->contains(fn (array $f) => $f['engine_on'] === false));
    }

    public function test_normalizes_legacy_sentinels_and_enforces_branch_isolation_and_csv_sanitization(): void
    {
        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-MDN-SENTINEL',
            'branch_id' => $this->mdn->id,
            'bay' => 'A-09',
            'model' => 'MITSUBISHI XPANDER',
            'trim' => 'EXCEED',
            'vin' => 'MK2NCWTARHJ000999',
            'color' => 'Silver',
            'v_bat' => 12.50,
            'status_label' => 'Standby',
            'state' => 'STANDBY',
            'in_yard' => true,
            'online_status' => 'ONLINE',
            'last_seen' => now(),
        ]);

        TelemetryLog::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'unit_id' => 'MITSUBISHI-MDN-SENTINEL',
            'seq' => 1,
            'boot' => 1,
            'ts_epoch' => 1766100000,
            'v_bat' => 12.40,
            'adc_raw_mv' => 2600,
            'rtc_temp_c' => 28.0,
            'shunt_sleep_ua' => 380,
            'engine_on' => false,
            'crit_alert' => false,
            'rpm' => -1,
            'temp_c' => -99,
            'dtc_cnt' => 0,
            'dtc' => 'NONE',
            'rssi' => -55,
            'sleep_cfg' => 300,
            'buffer_used' => 0,
            'can_ok' => true,
            'net_zone' => 'YARD',
            'sync_ssid' => '=CMD(1)',
            'active_ms' => 200,
            'daily_mah' => 3.5,
            'created_at' => '2026-12-19 10:00:00',
        ]);

        // Cross-branch request must be rejected 403
        Sanctum::actingAs($this->adminJkt);
        $this->getJson('/api/v1/units/MITSUBISHI-MDN-SENTINEL/telemetry/timelapse')
            ->assertStatus(403)
            ->assertJsonPath('error', 'BRANCH_ACCESS_DENIED');

        // Owner branch receives normalized values
        Sanctum::actingAs($this->adminMdn);
        $res = $this->getJson('/api/v1/units/MITSUBISHI-MDN-SENTINEL/telemetry/timelapse');
        $res->assertOk()
            ->assertJsonPath('meta.legacy_sentinel_count', 1)
            ->assertJsonPath('frames.0.rpm', 0)
            ->assertJsonPath('frames.0.temp_c', 0)
            ->assertJsonPath('frames.0.legacy_sentinel', true);

        // CSV endpoint sanitizes formula injection and returns text/csv
        $csvRes = $this->get('/api/v1/units/MITSUBISHI-MDN-SENTINEL/telemetry/timelapse/csv');
        $csvRes->assertOk();
        $this->assertStringContainsString('text/csv', (string) $csvRes->headers->get('Content-Type'));
        $this->assertStringContainsString("'=CMD(1)", (string) $csvRes->getContent());
    }
}
