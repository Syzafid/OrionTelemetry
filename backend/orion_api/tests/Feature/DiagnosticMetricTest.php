<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\Branch;
use App\Models\NodeConfig;
use App\Models\TelemetryLog;
use App\Models\User;
use App\Models\Vehicle;
use App\Support\ObdMetricRegistry;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class DiagnosticMetricTest extends TestCase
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

    public function test_overview_returns_22_metrics_sessions_sparklines_and_statuses(): void
    {
        $this->artisan('orion:import-legacy-csv', ['--branch' => 'DIPO-MDN'])
            ->assertExitCode(0);

        Sanctum::actingAs($this->adminMdn);

        $res = $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/diagnostics/overview');
        $res->assertOk()
            ->assertJsonPath('unit.unit_id', 'MITSUBISHI-STOCK-01')
            ->assertJsonPath('meta.total_matched', 98)
            ->assertJsonPath('meta.engine_on_count', 79)
            ->assertJsonPath('meta.standby_count', 19)
            ->assertJsonPath('meta.auto_windowed', false);

        $metrics = $res->json('metrics');
        $this->assertCount(22, $metrics);

        $categories = collect($metrics)->pluck('category')->unique()->sort()->values()->all();
        $this->assertSame(['electrical_system', 'fuel_ignition', 'powertrain', 'thermal_air'], $categories);

        foreach ($metrics as $m) {
            $this->assertLessThanOrEqual(20, count($m['sparkline']));
        }

        $byKey = collect($metrics)->keyBy('key');
        $this->assertSame(1140, (int) $byKey['rpm']['max']);
        $this->assertSame('ACTIVE', $byKey['rpm']['status']);
        $this->assertSame(84, (int) $byKey['temp_c']['max']);
        $this->assertSame('ZERO_STATIONARY', $byKey['speed_kmh']['status']);
        $this->assertSame('ZERO_OR_UNSUPPORTED', $byKey['maf_gs']['status']);
        $this->assertSame('ZERO_OR_UNSUPPORTED', $byKey['fuel_pct']['status']);

        $sessions = $res->json('sessions');
        $this->assertCount(2, $sessions);
        $this->assertSame('S-87-1', $sessions[0]['session_id']);
        $this->assertSame('S-87-2', $sessions[1]['session_id']);
    }

    public function test_metric_detail_filters_min_val_and_computes_chronological_delta(): void
    {
        $this->artisan('orion:import-legacy-csv', ['--branch' => 'DIPO-MDN'])
            ->assertExitCode(0);

        Sanctum::actingAs($this->adminMdn);

        $res = $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/diagnostics/metrics/temp_c?phase=ENGINE_ON&min_val=80');
        $res->assertOk()
            ->assertJsonPath('metric.key', 'temp_c')
            ->assertJsonPath('meta.total_in_window', 98);

        $minStat = (float) $res->json('stats.min');
        $maxStat = (float) $res->json('stats.max');
        $this->assertGreaterThanOrEqual(80, $minStat);
        $this->assertSame(84.0, $maxStat);

        $logs = $res->json('logs.data');
        $this->assertNotEmpty($logs);
        // Default sort desc
        $this->assertGreaterThanOrEqual($logs[count($logs) - 1]['created_at'], $logs[0]['created_at']);
        foreach ($logs as $row) {
            $this->assertGreaterThanOrEqual(80, $row['value']);
            $this->assertArrayHasKey('delta', $row);
        }
    }

    public function test_metric_detail_compare_mode_and_voltage_delta_warning(): void
    {
        $this->artisan('orion:import-legacy-csv', ['--branch' => 'DIPO-MDN'])
            ->assertExitCode(0);

        Sanctum::actingAs($this->adminMdn);

        $res = $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/diagnostics/metrics/v_bat?compare=ecu_v&phase=ENGINE_ON');
        $res->assertOk()
            ->assertJsonPath('metric.key', 'v_bat')
            ->assertJsonPath('compare_metric.key', 'ecu_v')
            ->assertJsonPath('stats.voltage_delta.calibration_warning', true);

        $avgV = (float) $res->json('stats.voltage_delta.avg_v');
        $this->assertEqualsWithDelta(0.82, $avgV, 0.05);

        $series = $res->json('chart_series');
        $this->assertCount(79, $series);
        $this->assertArrayHasKey('value', $series[0]);
        $this->assertArrayHasKey('compare_value', $series[0]);
        $this->assertGreaterThan(0, (float) $series[0]['compare_value']);
    }

    public function test_anomaly_only_and_standby_rpm_zero_is_not_anomalous(): void
    {
        $vehicle = Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-TEST-ANOM',
            'branch_id' => $this->mdn->id,
            'bay' => 'B-01',
            'model' => 'XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000999',
            'color' => 'White',
        ]);

        NodeConfig::withoutGlobalScopes()->create([
            'unit_id' => $vehicle->unit_id,
            'branch_id' => $this->mdn->id,
            'crit_v' => 11.80,
            'sleep_cfg' => 300,
            'deep_sleep_enabled' => false,
            'fast_poll_s' => 10,
            'debounce_cnt' => 3,
            'cal_slope' => 0.0047037,
            'cal_offset' => 0.1600,
            'pending_ack' => false,
        ]);

        // Baris 1: sehat standby (rpm = 0 tidak boleh dianggap anomali)
        TelemetryLog::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'unit_id' => $vehicle->unit_id,
            'boot' => 1,
            'seq' => 1,
            'ts_epoch' => 1766114400,
            'v_bat' => 12.60,
            'adc_raw_mv' => 2645,
            'rtc_temp_c' => 28.0,
            'shunt_sleep_ua' => 380,
            'engine_on' => false,
            'crit_alert' => false,
            'rpm' => 0,
            'temp_c' => 0,
            'dtc_cnt' => 0,
            'dtc' => 'NONE',
            'rssi' => -55,
            'sleep_cfg' => 300,
            'buffer_used' => 0,
            'can_ok' => true,
            'net_zone' => 'YARD',
            'active_ms' => 200,
            'daily_mah' => 3.5,
            'created_at' => '2026-12-19 10:00:00',
        ]);

        // Baris 2: aki kritis saat standby (v_bat 11.20 < crit_v 11.80)
        TelemetryLog::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'unit_id' => $vehicle->unit_id,
            'boot' => 1,
            'seq' => 2,
            'ts_epoch' => 1766114460,
            'v_bat' => 11.20,
            'adc_raw_mv' => 2340,
            'rtc_temp_c' => 28.0,
            'shunt_sleep_ua' => 380,
            'engine_on' => false,
            'crit_alert' => true,
            'rpm' => 0,
            'temp_c' => 0,
            'dtc_cnt' => 0,
            'dtc' => 'NONE',
            'rssi' => -55,
            'sleep_cfg' => 300,
            'buffer_used' => 0,
            'can_ok' => true,
            'net_zone' => 'YARD',
            'active_ms' => 200,
            'daily_mah' => 3.5,
            'created_at' => '2026-12-19 10:01:00',
        ]);

        $this->assertFalse(ObdMetricRegistry::isAnomaly('rpm', 0.0, false, 11.80));
        $this->assertTrue(ObdMetricRegistry::isAnomaly('v_bat', 11.20, false, 11.80));

        Sanctum::actingAs($this->adminMdn);

        $vbatAnom = $this->getJson('/api/v1/units/MITSUBISHI-TEST-ANOM/diagnostics/metrics/v_bat?anomaly_only=true');
        $vbatAnom->assertOk()
            ->assertJsonPath('meta.total_matched', 1)
            ->assertJsonPath('logs.data.0.seq', 2)
            ->assertJsonPath('logs.data.0.is_anomaly', true);

        $rpmAnom = $this->getJson('/api/v1/units/MITSUBISHI-TEST-ANOM/diagnostics/metrics/rpm?anomaly_only=true');
        $rpmAnom->assertOk()
            ->assertJsonPath('meta.total_matched', 0);
    }

    public function test_pagination_search_and_chart_downsampling_preserve_full_log_total(): void
    {
        $this->artisan('orion:import-legacy-csv', ['--branch' => 'DIPO-MDN'])
            ->assertExitCode(0);

        Sanctum::actingAs($this->adminMdn);

        $page2 = $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/diagnostics/metrics/rpm?per_page=25&page=2&max_points=60');
        $page2->assertOk()
            ->assertJsonPath('logs.total', 98)
            ->assertJsonPath('logs.current_page', 2)
            ->assertJsonPath('logs.per_page', 25)
            ->assertJsonPath('logs.last_page', 4)
            ->assertJsonPath('meta.downsampled', true);

        $this->assertCount(25, $page2->json('logs.data'));
        $this->assertLessThanOrEqual(60, count($page2->json('chart_series')));

        $firstSeq = (string) $page2->json('logs.data.0.seq');
        $searched = $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/diagnostics/metrics/rpm?search='.$firstSeq);
        $searched->assertOk();
        $this->assertGreaterThanOrEqual(1, (int) $searched->json('logs.total'));
        $this->assertTrue(
            collect($searched->json('logs.data'))->contains(fn (array $r) => str_contains((string) $r['seq'], $firstSeq))
        );
    }

    public function test_validation_rejects_invalid_and_duplicate_metrics(): void
    {
        $this->artisan('orion:import-legacy-csv', ['--branch' => 'DIPO-MDN'])
            ->assertExitCode(0);

        Sanctum::actingAs($this->adminMdn);

        $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/diagnostics/metrics/foo_bar')
            ->assertStatus(422)
            ->assertJsonPath('error', 'INVALID_METRIC');

        $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/diagnostics/metrics/rpm?compare=rpm')
            ->assertStatus(422)
            ->assertJsonPath('error', 'INVALID_COMPARE_METRIC');

        $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/diagnostics/metrics/rpm?compare=invalid_pid')
            ->assertStatus(422)
            ->assertJsonPath('error', 'INVALID_COMPARE_METRIC');
    }

    public function test_branch_isolation_and_csv_export_with_formula_sanitization(): void
    {
        $this->artisan('orion:import-legacy-csv', ['--branch' => 'DIPO-MDN'])
            ->assertExitCode(0);

        // Sisipkan 1 baris dengan DTC formula-injection untuk uji sanitasi CSV
        TelemetryLog::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'unit_id' => 'MITSUBISHI-STOCK-01',
            'boot' => 88,
            'seq' => 99999,
            'ts_epoch' => 1766118000,
            'v_bat' => 14.10,
            'adc_raw_mv' => 2950,
            'rtc_temp_c' => 29.0,
            'shunt_sleep_ua' => 0,
            'ecu_v' => 13.50,
            'engine_on' => true,
            'crit_alert' => false,
            'rpm' => 900,
            'temp_c' => 82,
            'dtc' => '=CMD|calc',
            'dtc_cnt' => 1,
            'rssi' => -50,
            'sleep_cfg' => 300,
            'buffer_used' => 0,
            'can_ok' => true,
            'net_zone' => 'YARD',
            'active_ms' => 210,
            'daily_mah' => 3.5,
            'created_at' => '2026-12-19 11:00:00',
        ]);

        // Admin Jakarta ditolak mengakses unit Medan pada semua 3 endpoint
        Sanctum::actingAs($this->adminJkt);
        $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/diagnostics/overview')
            ->assertStatus(403)
            ->assertJsonPath('error', 'BRANCH_ACCESS_DENIED');
        $this->getJson('/api/v1/units/MITSUBISHI-STOCK-01/diagnostics/metrics/v_bat')
            ->assertStatus(403)
            ->assertJsonPath('error', 'BRANCH_ACCESS_DENIED');
        $this->get('/api/v1/units/MITSUBISHI-STOCK-01/diagnostics/metrics/v_bat/csv')
            ->assertStatus(403)
            ->assertJsonPath('error', 'BRANCH_ACCESS_DENIED');

        // Admin Medan dapat mengunduh CSV fokus dengan compare=ecu_v
        Sanctum::actingAs($this->adminMdn);
        $csvRes = $this->get('/api/v1/units/MITSUBISHI-STOCK-01/diagnostics/metrics/v_bat/csv?compare=ecu_v');
        $csvRes->assertOk();
        $this->assertStringContainsString('text/csv', (string) $csvRes->headers->get('Content-Type'));
        $body = $csvRes->getContent();
        $this->assertStringContainsString('created_at_wib,ts_epoch,boot,seq,engine_on,can_ok,v_bat,v_bat_delta,ecu_v,is_anomaly,mil_on,dtc_cnt,dtc,net_zone,buffer_used', $body);
        $this->assertStringContainsString("'=CMD|calc", $body);
    }
}
