<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\Branch;
use App\Models\MaintenanceTicket;
use App\Models\NodeConfig;
use App\Models\SystemEvent;
use App\Models\TelemetryLog;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ExportTest extends TestCase
{
    use RefreshDatabase;

    private Branch $mdn;

    private Branch $jkt;

    private User $superAdmin;

    private User $branchAdminMdn;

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

        $this->superAdmin = User::create([
            'name' => 'Super',
            'email' => 'super@orion.test',
            'password' => Hash::make('secret12345'),
            'role' => UserRole::SUPER_ADMIN->value,
            'branch_id' => null,
            'is_active' => true,
        ]);

        $this->branchAdminMdn = User::create([
            'name' => 'Admin Medan',
            'email' => 'mdn@orion.test',
            'password' => Hash::make('secret12345'),
            'role' => UserRole::BRANCH_ADMIN->value,
            'branch_id' => $this->mdn->id,
            'is_active' => true,
        ]);

        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-MDN-01',
            'branch_id' => $this->mdn->id,
            'bay' => 'A-01',
            'model' => 'MITSUBISHI XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000206',
            'color' => 'White Diamond',
            'v_bat' => 12.60,
            'status_label' => 'Standby',
            'state' => 'STANDBY',
            'in_yard' => true,
            'online_status' => 'ONLINE',
            'last_seen' => now(),
        ]);

        NodeConfig::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-MDN-01',
            'branch_id' => $this->mdn->id,
            'crit_v' => 11.80,
            'sleep_cfg' => 300,
            'cal_slope' => 0.0047037,
            'cal_offset' => 0.1600,
            'updated_at' => now(),
        ]);

        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-JKT-01',
            'branch_id' => $this->jkt->id,
            'bay' => 'B-01',
            'model' => 'MITSUBISHI PAJERO',
            'trim' => 'DAKAR',
            'vin' => 'MMBGXKS10JH000100',
            'color' => 'Black Mica',
            'v_bat' => 12.40,
            'status_label' => 'Standby',
            'state' => 'STANDBY',
            'in_yard' => true,
            'online_status' => 'ONLINE',
            'last_seen' => now(),
        ]);

        TelemetryLog::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'unit_id' => 'MITSUBISHI-MDN-01',
            'seq' => 1,
            'boot' => 1,
            'ts_epoch' => 1766100000,
            'v_bat' => 12.60,
            'adc_raw_mv' => 2645,
            'rtc_temp_c' => 27.5,
            'shunt_sleep_ua' => 380,
            'engine_on' => false,
            'crit_alert' => false,
            'rpm' => 0,
            'temp_c' => 28,
            'dtc_cnt' => 0,
            'dtc' => 'NONE',
            'rssi' => -55,
            'sleep_cfg' => 300,
            'buffer_used' => 0,
            'can_ok' => true,
            'net_zone' => 'YARD',
            'sync_ssid' => '=SUM(1+1)',
            'active_ms' => 210,
            'daily_mah' => 3.5,
            'created_at' => '2026-12-19 09:10:00',
        ]);

        TelemetryLog::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'unit_id' => 'MITSUBISHI-MDN-01',
            'seq' => 2,
            'boot' => 1,
            'ts_epoch' => 1766100300,
            'v_bat' => 14.20,
            'adc_raw_mv' => 2980,
            'rtc_temp_c' => 28.5,
            'shunt_sleep_ua' => 380,
            'engine_on' => true,
            'crit_alert' => false,
            'rpm' => 850,
            'temp_c' => 80,
            'dtc_cnt' => 0,
            'dtc' => 'NONE',
            'rssi' => -50,
            'sleep_cfg' => 300,
            'buffer_used' => 0,
            'can_ok' => true,
            'net_zone' => 'YARD',
            'sync_ssid' => 'DIPO-YARD',
            'active_ms' => 190,
            'daily_mah' => 4.1,
            'created_at' => '2026-12-19 09:20:00',
        ]);

        TelemetryLog::withoutGlobalScopes()->create([
            'branch_id' => $this->jkt->id,
            'unit_id' => 'MITSUBISHI-JKT-01',
            'seq' => 1,
            'boot' => 1,
            'ts_epoch' => 1766100300,
            'v_bat' => 12.10,
            'adc_raw_mv' => 2550,
            'rtc_temp_c' => 30.0,
            'shunt_sleep_ua' => 400,
            'engine_on' => false,
            'crit_alert' => false,
            'rpm' => 0,
            'temp_c' => 30,
            'dtc_cnt' => 0,
            'dtc' => 'NONE',
            'rssi' => -60,
            'sleep_cfg' => 300,
            'buffer_used' => 0,
            'can_ok' => true,
            'net_zone' => 'YARD',
            'sync_ssid' => 'JKT-YARD',
            'active_ms' => 200,
            'daily_mah' => 3.8,
            'created_at' => '2026-12-19 09:25:00',
        ]);

        MaintenanceTicket::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'ticket_code' => 'TKT-MDN-100',
            'unit_id' => 'MITSUBISHI-MDN-01',
            'bay' => 'A-01',
            'issue_summary' => 'Inspeksi rutin',
            'status' => 'OPEN',
            'updated_at' => '2026-12-19 09:30:00',
        ]);

        SystemEvent::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'unit_id' => 'MITSUBISHI-MDN-01',
            'event_type' => 'VIN_AUTO_DETECTED',
            'severity' => 'INFO',
            'message' => 'MITSUBISHI XPANDER terdeteksi',
            'created_at' => '2026-12-19 09:15:00',
        ]);
    }

    public function test_csv_export_has_39_columns_formula_sanitization_and_branch_isolation(): void
    {
        Sanctum::actingAs($this->branchAdminMdn);

        $res = $this->get('/api/v1/exports/csv?unit_id=ALL&period=DAILY&date=2026-12-19&resolution=RAW');
        $res->assertOk();
        $this->assertStringContainsString('text/csv', (string) $res->headers->get('Content-Type'));

        $lines = array_values(array_filter(explode("\n", trim((string) $res->getContent()))));
        $headers = str_getcsv($lines[0], ',', '"', '');
        $this->assertCount(39, $headers);
        $this->assertCount(3, $lines); // 1 header + 2 MDN rows (JKT excluded)

        $content = (string) $res->getContent();
        $this->assertStringContainsString('MITSUBISHI-MDN-01', $content);
        $this->assertStringNotContainsString('MITSUBISHI-JKT-01', $content);
        $this->assertStringContainsString("'=SUM(1+1)", $content);

        // Attempting to export explicit Jakarta unit_id yields header only (no data leak)
        $crossRes = $this->get('/api/v1/dipo_api/export_csv.php?unit_id=MITSUBISHI-JKT-01&period=ALL_TIME&resolution=RAW');
        $crossRes->assertOk();
        $this->assertStringNotContainsString('MITSUBISHI-JKT-01', (string) $crossRes->getContent());
    }

    public function test_csv_export_supports_hourly_and_daily_summary_resolutions(): void
    {
        Sanctum::actingAs($this->branchAdminMdn);

        $hourly = $this->get('/api/v1/exports/csv?unit_id=MITSUBISHI-MDN-01&period=DAILY&date=2026-12-19&resolution=HOURLY');
        $hourly->assertOk();
        $hourlyLines = array_values(array_filter(explode("\n", trim((string) $hourly->getContent()))));
        $this->assertCount(2, $hourlyLines); // 1 header + 1 bucket (09:00:00)
        $this->assertStringContainsString('2026-12-19 09:00:00', $hourlyLines[1]);

        $daily = $this->get('/api/v1/exports/csv?unit_id=MITSUBISHI-MDN-01&period=DAILY&date=2026-12-19&resolution=DAILY_SUMMARY');
        $daily->assertOk();
        $dailyLines = array_values(array_filter(explode("\n", trim((string) $daily->getContent()))));
        $this->assertCount(2, $dailyLines);
        $this->assertStringContainsString('13.4', $dailyLines[1]); // avg(12.6, 14.2)
    }

    public function test_excel_export_renders_three_sheets_with_branch_isolation(): void
    {
        Sanctum::actingAs($this->branchAdminMdn);

        $res = $this->get('/api/v1/exports/excel?unit_id=ALL&period=DAILY&date=2026-12-19&resolution=RAW');
        $res->assertOk();
        $this->assertStringContainsString('application/vnd.ms-excel', (string) $res->headers->get('Content-Type'));

        $xml = (string) $res->getContent();
        $this->assertStringContainsString('ss:Name="1_Ringkasan_PDI_Armada"', $xml);
        $this->assertStringContainsString('ss:Name="2_Log_Telemetri_OBD"', $xml);
        $this->assertStringContainsString('ss:Name="3_Tiket_dan_Audit_Log"', $xml);
        $this->assertStringContainsString('FreezePanes', $xml);
        $this->assertStringContainsString('AutoFilter', $xml);
        $this->assertStringContainsString('MITSUBISHI-MDN-01', $xml);
        $this->assertStringNotContainsString('MITSUBISHI-JKT-01', $xml);
        $this->assertStringContainsString('TKT-MDN-100', $xml);

        // Super admin sees both branches
        Sanctum::actingAs($this->superAdmin);
        $allRes = $this->get('/api/v1/dipo_api/export_excel.php?unit_id=ALL&period=DAILY&date=2026-12-19&resolution=RAW');
        $allRes->assertOk();
        $this->assertStringContainsString('MITSUBISHI-MDN-01', (string) $allRes->getContent());
        $this->assertStringContainsString('MITSUBISHI-JKT-01', (string) $allRes->getContent());
    }
}
