<?php

namespace App\Console\Commands;

use App\Models\Branch;
use App\Models\TelemetryLog;
use App\Models\Vehicle;
use App\Services\DtcLifecycleService;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class ImportTelemetryCsvCommand extends Command
{
    protected $signature = 'orion:import-telemetry-csv
        {path : Path file CSV hasil ekspor telemetri}
        {--branch-id=1 : ID cabang tujuan}
        {--unit-id= : Override unit_id (opsional)}
        {--dry-run : Hitung baris yang akan diimpor tanpa menulis ke database}';

    protected $description = 'Import idempoten file CSV telemetri ke telemetry_logs, sinkronisasi dtc_events, dan pembaruan vehicles.last_seen';

    public function handle(DtcLifecycleService $dtcLifecycle): int
    {
        $path = (string) $this->argument('path');
        $branchId = (int) $this->option('branch-id');
        $overrideUnit = trim((string) ($this->option('unit-id') ?? ''));
        $dryRun = (bool) $this->option('dry-run');

        if (! is_file($path) || ! is_readable($path)) {
            $this->error("File CSV tidak ditemukan atau tidak dapat dibaca: {$path}");

            return self::FAILURE;
        }

        if ($branchId <= 0 || ! Branch::query()->whereKey($branchId)->exists()) {
            $this->error("Cabang dengan ID {$branchId} tidak ditemukan.");

            return self::FAILURE;
        }

        $handle = fopen($path, 'rb');
        if ($handle === false) {
            $this->error("Gagal membuka file CSV: {$path}");

            return self::FAILURE;
        }

        $headers = fgetcsv($handle);
        if (! is_array($headers) || $headers === []) {
            fclose($handle);
            $this->error('Header CSV kosong atau tidak valid.');

            return self::FAILURE;
        }

        $normalizedHeaders = array_map(
            static fn ($h): string => trim((string) preg_replace('/^\xEF\xBB\xBF/', '', (string) $h)),
            $headers,
        );

        foreach (['unit_id', 'seq', 'boot', 'ts_epoch', 'created_at'] as $requiredCol) {
            if (! in_array($requiredCol, $normalizedHeaders, true)) {
                fclose($handle);
                $this->error("Kolom wajib '{$requiredCol}' tidak ditemukan pada header CSV.");

                return self::FAILURE;
            }
        }

        $rows = [];
        while (($values = fgetcsv($handle)) !== false) {
            if (count($values) < count($normalizedHeaders)) {
                $values = array_pad($values, count($normalizedHeaders), null);
            }
            $assoc = array_combine($normalizedHeaders, array_slice($values, 0, count($normalizedHeaders)));
            if (! is_array($assoc)) {
                continue;
            }

            $unitId = $overrideUnit !== '' ? strtoupper($overrideUnit) : strtoupper(trim((string) ($assoc['unit_id'] ?? '')));
            $createdRaw = trim((string) ($assoc['created_at'] ?? ''));
            if ($unitId === '' || $createdRaw === '') {
                continue;
            }

            try {
                $seenAt = Carbon::parse($createdRaw, 'Asia/Jakarta');
            } catch (\Throwable) {
                continue;
            }

            $rows[] = [
                'unit_id' => $unitId,
                'seq' => (int) ($assoc['seq'] ?? 0),
                'boot' => (int) ($assoc['boot'] ?? 1),
                'ts_epoch' => (int) ($assoc['ts_epoch'] ?? 0),
                'created_at' => $seenAt,
                'v_bat' => round((float) ($assoc['v_bat'] ?? 0), 2),
                'adc_raw_mv' => (int) ($assoc['adc_raw_mv'] ?? 0),
                'rtc_temp_c' => round((float) ($assoc['rtc_temp_c'] ?? 0), 2),
                'shunt_sleep_ua' => (int) ($assoc['shunt_sleep_ua'] ?? 0),
                'engine_on' => (int) ($assoc['engine_on'] ?? 0) === 1,
                'crit_alert' => (int) ($assoc['crit_alert'] ?? 0) === 1,
                'rpm' => (int) ($assoc['rpm'] ?? 0),
                'temp_c' => (int) ($assoc['temp_c'] ?? 0),
                'dtc_cnt' => max(0, (int) ($assoc['dtc_cnt'] ?? 0)),
                'dtc' => trim((string) ($assoc['dtc'] ?? '')) !== '' ? strtoupper(trim((string) $assoc['dtc'])) : 'NONE',
                'rssi' => (int) ($assoc['rssi'] ?? -127),
                'sleep_cfg' => max(0, (int) ($assoc['sleep_cfg'] ?? 300)),
                'buffer_used' => max(0, (int) ($assoc['buffer_used'] ?? 0)),
                'can_ok' => (int) ($assoc['can_ok'] ?? 0) === 1,
                'net_zone' => trim((string) ($assoc['net_zone'] ?? 'YARD')) ?: 'YARD',
                'sync_ssid' => mb_substr(trim((string) ($assoc['sync_ssid'] ?? '')), 0, 64),
                'active_ms' => max(0, (int) ($assoc['active_ms'] ?? 0)),
                'daily_mah' => round((float) ($assoc['daily_mah'] ?? 0), 2),
                'speed_kmh' => (int) ($assoc['speed_kmh'] ?? 0),
                'iat_c' => (int) ($assoc['iat_c'] ?? 0),
                'map_kpa' => (int) ($assoc['map_kpa'] ?? 0),
                'load_pct' => round((float) ($assoc['load_pct'] ?? 0), 1),
                'tps_pct' => round((float) ($assoc['tps_pct'] ?? 0), 1),
                'ign_deg' => round((float) ($assoc['ign_deg'] ?? 0), 1),
                'maf_gs' => round((float) ($assoc['maf_gs'] ?? 0), 2),
                'run_time_s' => (int) ($assoc['run_time_s'] ?? 0),
                'fuel_pct' => round((float) ($assoc['fuel_pct'] ?? 0), 1),
                'fuel_rate_lh' => round((float) ($assoc['fuel_rate_lh'] ?? 0), 2),
                'o2_v' => round((float) ($assoc['o2_v'] ?? 0), 2),
                'stft_pct' => round((float) ($assoc['stft_pct'] ?? 0), 1),
                'mil_on' => (int) ($assoc['mil_on'] ?? 0) === 1,
                'ecu_v' => round((float) ($assoc['ecu_v'] ?? 0), 2),
                'dist_clr_km' => (int) ($assoc['dist_clr_km'] ?? 0),
            ];
        }
        fclose($handle);

        // Urutkan kronologis (terlama ke terbaru) agar transisi siklus DTC akurat
        usort($rows, static function (array $a, array $b): int {
            $cmp = $a['created_at']->getTimestamp() <=> $b['created_at']->getTimestamp();
            if ($cmp !== 0) {
                return $cmp;
            }
            $cmp = $a['boot'] <=> $b['boot'];
            if ($cmp !== 0) {
                return $cmp;
            }

            return $a['seq'] <=> $b['seq'];
        });

        $imported = 0;
        $skipped = 0;
        $dtcSynced = 0;
        $latestByUnit = [];

        foreach ($rows as $row) {
            $createdStr = $row['created_at']->format('Y-m-d H:i:s');
            $exists = TelemetryLog::withoutGlobalScopes()
                ->where('unit_id', $row['unit_id'])
                ->where('boot', $row['boot'])
                ->where('seq', $row['seq'])
                ->where('created_at', $createdStr)
                ->exists();

            if ($exists) {
                $skipped++;

                continue;
            }

            if ($dryRun) {
                $imported++;
                $latestByUnit[$row['unit_id']] = $row;

                continue;
            }

            DB::transaction(function () use ($row, $branchId, $createdStr, $dtcLifecycle, &$dtcSynced): void {
                Vehicle::withoutGlobalScopes()->firstOrCreate(
                    ['unit_id' => $row['unit_id']],
                    [
                        'branch_id' => $branchId,
                        'bay' => 'A-01',
                        'model' => 'MITSUBISHI UNIT',
                        'trim' => 'STANDARD',
                        'vin' => '',
                        'color' => 'White',
                        'v_bat' => $row['v_bat'],
                        'in_yard' => true,
                    ],
                );

                $insertData = $row;
                $insertData['branch_id'] = $branchId;
                $insertData['created_at'] = $createdStr;
                TelemetryLog::withoutGlobalScopes()->create($insertData);

                $dtcLifecycle->syncFromTelemetry($branchId, $row['unit_id'], $row, $row['created_at']);
                if ($row['dtc_cnt'] > 0 || ($row['dtc'] !== '' && $row['dtc'] !== 'NONE')) {
                    $dtcSynced++;
                }
            });

            $imported++;
            $latestByUnit[$row['unit_id']] = $row;
        }

        if (! $dryRun && $latestByUnit !== []) {
            foreach ($latestByUnit as $unitId => $latest) {
                $vehicle = Vehicle::withoutGlobalScopes()->where('unit_id', $unitId)->first();
                if (! $vehicle) {
                    continue;
                }
                $existingLastSeen = $vehicle->last_seen
                    ? Carbon::parse($vehicle->last_seen, 'Asia/Jakarta')
                    : null;

                if ($existingLastSeen === null || $latest['created_at']->greaterThanOrEqualTo($existingLastSeen)) {
                    $vehicle->update([
                        'branch_id' => $branchId,
                        'last_seen' => $latest['created_at']->format('Y-m-d H:i:s'),
                        'last_seq' => $latest['seq'],
                        'last_boot' => $latest['boot'],
                        'last_ts_epoch' => $latest['ts_epoch'],
                        'v_bat' => $latest['v_bat'],
                        'adc_raw_mv' => $latest['adc_raw_mv'],
                        'rtc_temp_c' => $latest['rtc_temp_c'],
                        'rssi' => $latest['rssi'],
                        'can_ok' => $latest['can_ok'],
                        'net_zone' => $latest['net_zone'],
                        'sync_ssid' => $latest['sync_ssid'],
                        'buffer_used' => $latest['buffer_used'],
                    ]);
                }
            }

            Cache::forget("orion:fleet_snapshot:branch:{$branchId}");
            Cache::forget('orion:fleet_snapshot:branch:all');
        }

        $modeLabel = $dryRun ? 'DRY-RUN' : 'SELESAI';
        $this->info("ORION CSV Import [{$modeLabel}]: branch_id={$branchId}, total_csv=".count($rows).", imported={$imported}, skipped={$skipped}, dtc_synced={$dtcSynced}");

        return self::SUCCESS;
    }
}
