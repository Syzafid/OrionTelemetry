<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\DtcEvent;
use App\Models\TelemetryLog;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ImportTelemetryCsvCommandTest extends TestCase
{
    use RefreshDatabase;

    public function test_imports_csv_idempotently_syncs_dtc_events_and_updates_vehicle_last_seen(): void
    {
        $branch = Branch::create([
            'code' => 'DIPO-SMR',
            'name' => 'Mitsubishi DIPO SM Raja',
            'city' => 'Medan',
            'is_active' => true,
        ]);

        $tmpCsv = tempnam(sys_get_temp_dir(), 'orion_csv_');
        $this->assertNotFalse($tmpCsv);

        $csvContent = implode("\n", [
            'id,unit_id,seq,boot,ts_epoch,created_at,v_bat,adc_raw_mv,rtc_temp_c,shunt_sleep_ua,engine_on,crit_alert,rpm,temp_c,dtc_cnt,dtc,rssi,sleep_cfg,buffer_used,can_ok,net_zone,sync_ssid,active_ms,daily_mah,speed_kmh,iat_c,map_kpa,load_pct,tps_pct,ign_deg,maf_gs,run_time_s,fuel_pct,fuel_rate_lh,o2_v,stft_pct,mil_on,ecu_v,dist_clr_km',
            '100,MITSUBISHI-STOCK-01,500,87,1797651100,"2026-12-19 10:30:00",14.50,2960,30.00,0,1,0,750,82,1,,-45,300,0,1,YARD,POCOF6,215,4.82,0,41,31,31.8,13.3,10.0,0.00,60,0.0,0.68,0.12,0.0,0,13.70,0',
            '101,MITSUBISHI-STOCK-01,501,87,1797651105,"2026-12-19 10:30:05",14.58,2984,30.00,0,1,0,760,84,1,P0300,-42,300,0,1,YARD,POCOF6,216,4.82,0,42,31,31.8,13.3,11.0,0.00,65,0.0,0.66,0.18,-1.6,0,13.55,0',
        ])."\n";
        file_put_contents($tmpCsv, $csvContent);

        try {
            // 1. Dry-run tidak menulis apa pun ke DB
            $this->artisan('orion:import-telemetry-csv', [
                'path' => $tmpCsv,
                '--branch-id' => $branch->id,
                '--dry-run' => true,
            ])->assertExitCode(0);
            $this->assertSame(0, TelemetryLog::withoutGlobalScopes()->count());
            $this->assertSame(0, DtcEvent::withoutGlobalScopes()->count());

            // 2. Import pertama menulis 2 baris, sync DTC PENDING + P0300, dan update vehicles.last_seen
            $this->artisan('orion:import-telemetry-csv', [
                'path' => $tmpCsv,
                '--branch-id' => $branch->id,
            ])->assertExitCode(0);

            $this->assertSame(2, TelemetryLog::withoutGlobalScopes()->count());
            $this->assertSame(
                1,
                DtcEvent::withoutGlobalScopes()->where('unit_id', 'MITSUBISHI-STOCK-01')->where('code', 'PENDING')->where('status', 'cleared')->count()
            );
            $this->assertSame(
                1,
                DtcEvent::withoutGlobalScopes()->where('unit_id', 'MITSUBISHI-STOCK-01')->where('code', 'P0300')->where('status', 'active')->count()
            );

            $vehicle = Vehicle::withoutGlobalScopes()->findOrFail('MITSUBISHI-STOCK-01');
            $this->assertSame(501, (int) $vehicle->last_seq);
            $this->assertSame($branch->id, (int) $vehicle->branch_id);
            $this->assertStringContainsString('2026-12-19 10:30:05', (string) $vehicle->last_seen);

            // 3. Import ulang bersifat idempoten (0 baris baru)
            $this->artisan('orion:import-telemetry-csv', [
                'path' => $tmpCsv,
                '--branch-id' => $branch->id,
            ])->assertExitCode(0);

            $this->assertSame(2, TelemetryLog::withoutGlobalScopes()->count());
            $this->assertSame(2, DtcEvent::withoutGlobalScopes()->count());
        } finally {
            @unlink($tmpCsv);
        }
    }
}
