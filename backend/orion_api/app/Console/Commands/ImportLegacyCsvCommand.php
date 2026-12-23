<?php

namespace App\Console\Commands;

use App\Models\Branch;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class ImportLegacyCsvCommand extends Command
{
    protected $signature = 'orion:import-legacy-csv
        {path? : Path CSV RAW (default: ../../scratch/car_test_20261219_raw.csv)}
        {--branch=DIPO-MDN : Kode cabang tujuan}';

    protected $description = 'Impor data telemetri RAW lama (export_csv.php) ke database Laravel ORION secara idempoten';

    public function handle(): int
    {
        $inputPath = $this->argument('path') ?: base_path('../../scratch/car_test_20261219_raw.csv');
        if (! is_file($inputPath)) {
            $this->error("File CSV tidak ditemukan: {$inputPath}");

            return self::FAILURE;
        }

        $branchCode = strtoupper(trim((string) $this->option('branch')));
        $branch = Branch::where('code', $branchCode)->first();
        if (! $branch) {
            $this->error("Cabang '{$branchCode}' belum tersedia. Jalankan php artisan db:seed --class=OrionInitialSeeder terlebih dahulu.");

            return self::FAILURE;
        }

        $handle = fopen($inputPath, 'r');
        if ($handle === false) {
            $this->error("Gagal membuka file CSV: {$inputPath}");

            return self::FAILURE;
        }

        $headers = fgetcsv($handle);
        if (! is_array($headers) || $headers === []) {
            fclose($handle);
            $this->error('Header CSV kosong atau tidak valid.');

            return self::FAILURE;
        }

        // Remove UTF-8 BOM on first header column if present
        $headers[0] = preg_replace('/^\xEF\xBB\xBF/', '', (string) $headers[0]) ?? (string) $headers[0];

        $imported = 0;
        $skipped = 0;
        $seenUnits = [];

        while (($values = fgetcsv($handle)) !== false) {
            if (count($values) !== count($headers)) {
                $skipped++;

                continue;
            }

            /** @var array<string, string> $row */
            $row = array_combine($headers, $values);
            $unitId = trim($row['unit_id'] ?? '');
            if ($unitId === '') {
                $skipped++;

                continue;
            }

            if (! isset($seenUnits[$unitId])) {
                DB::table('vehicles')->insertOrIgnore([
                    'unit_id' => $unitId,
                    'branch_id' => $branch->id,
                    'bay' => 'A-01',
                    'model' => 'XPANDER',
                    'trim' => 'LEGACY IMPORT',
                    'vin' => 'MK2NCWTARHJ000206',
                    'color' => 'Unknown',
                    'status_label' => 'Standby (Deep Sleep)',
                    'state' => 'STANDBY',
                    'in_yard' => 1,
                    'online_status' => 'OFFLINE',
                    'last_seen' => $row['created_at'] ?: null,
                ]);

                DB::table('node_configs')->insertOrIgnore([
                    'unit_id' => $unitId,
                    'branch_id' => $branch->id,
                    'sleep_cfg' => (int) ($row['sleep_cfg'] ?? 300),
                    'fast_poll_s' => 10,
                    'crit_v' => 11.80,
                    'debounce_cnt' => 3,
                    'cal_slope' => 0.0047017,
                    'cal_offset' => 0.5466,
                    'pending_ack' => 0,
                ]);
                $seenUnits[$unitId] = true;
            }

            DB::table('telemetry_logs')->updateOrInsert(
                [
                    'unit_id' => $unitId,
                    'boot' => (int) ($row['boot'] ?? 1),
                    'seq' => (int) ($row['seq'] ?? 0),
                ],
                [
                    'branch_id' => $branch->id,
                    'ts_epoch' => (int) ($row['ts_epoch'] ?? 0),
                    'v_bat' => (float) ($row['v_bat'] ?? 0),
                    'adc_raw_mv' => (int) ($row['adc_raw_mv'] ?? 0),
                    'rtc_temp_c' => (float) ($row['rtc_temp_c'] ?? 0),
                    'shunt_sleep_ua' => (int) ($row['shunt_sleep_ua'] ?? 0),
                    'can_ok' => ((int) ($row['can_ok'] ?? 1)) === 1 ? 1 : 0,
                    'net_zone' => (string) ($row['net_zone'] ?? 'UNKNOWN'),
                    'zone_exit_epoch' => (int) ($row['zone_exit_epoch'] ?? 0),
                    'sync_ssid' => (string) ($row['sync_ssid'] ?? ''),
                    'engine_on' => ((int) ($row['engine_on'] ?? 0)) === 1 ? 1 : 0,
                    'crit_alert' => ((int) ($row['crit_alert'] ?? 0)) === 1 ? 1 : 0,
                    'rpm' => (int) ($row['rpm'] ?? 0),
                    'temp_c' => (int) ($row['temp_c'] ?? 0),
                    'dtc_cnt' => (int) ($row['dtc_cnt'] ?? 0),
                    'dtc' => (string) ($row['dtc'] ?? ''),
                    'rssi' => (int) ($row['rssi'] ?? -60),
                    'sleep_cfg' => (int) ($row['sleep_cfg'] ?? 300),
                    'buffer_used' => (int) ($row['buffer_used'] ?? 0),
                    'active_ms' => (int) ($row['active_ms'] ?? 0),
                    'daily_mah' => (float) ($row['daily_mah'] ?? 0),
                    'speed_kmh' => (int) ($row['speed_kmh'] ?? 0),
                    'iat_c' => (int) ($row['iat_c'] ?? 0),
                    'map_kpa' => (int) ($row['map_kpa'] ?? 0),
                    'load_pct' => (float) ($row['load_pct'] ?? 0),
                    'tps_pct' => (float) ($row['tps_pct'] ?? 0),
                    'ign_deg' => (float) ($row['ign_deg'] ?? 0),
                    'maf_gs' => (float) ($row['maf_gs'] ?? 0),
                    'run_time_s' => (int) ($row['run_time_s'] ?? 0),
                    'fuel_pct' => (float) ($row['fuel_pct'] ?? 0),
                    'fuel_rate_lh' => (float) ($row['fuel_rate_lh'] ?? 0),
                    'o2_v' => (float) ($row['o2_v'] ?? 0),
                    'stft_pct' => (float) ($row['stft_pct'] ?? 0),
                    'mil_on' => ((int) ($row['mil_on'] ?? 0)) === 1 ? 1 : 0,
                    'ecu_v' => (float) ($row['ecu_v'] ?? 0),
                    'dist_clr_km' => (int) ($row['dist_clr_km'] ?? 0),
                    'created_at' => $row['created_at'] ?: now(),
                ]
            );

            $imported++;
        }

        fclose($handle);
        $this->info("Selesai impor CSV ke cabang {$branchCode}: {$imported} baris diproses, {$skipped} baris dilewati.");

        return self::SUCCESS;
    }
}
