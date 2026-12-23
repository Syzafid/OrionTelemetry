<?php

namespace App\Services;

use App\Models\NodeConfig;
use App\Models\TelemetryLog;
use App\Models\Vehicle;
use App\Support\BranchContext;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Carbon;
use Symfony\Component\HttpFoundation\Response;

class TelemetryTimelapseService
{
    private const SESSION_GAP_SEC = 120;

    private const RESTART_SHORT_GAP_SEC = 600;

    private const DEFAULT_MAX_POINTS = 360;

    private const MIN_MAX_POINTS = 60;

    private const MAX_MAX_POINTS = 1000;

    private const LARGE_DATASET_THRESHOLD = 2000;

    private const CALIBRATION_DELTA_THRESHOLD_V = 0.35;

    private const PID_KEYS = [
        'v_bat',
        'adc_raw_mv',
        'ecu_v',
        'rtc_temp_c',
        'rpm',
        'temp_c',
        'speed_kmh',
        'iat_c',
        'map_kpa',
        'load_pct',
        'tps_pct',
        'ign_deg',
        'maf_gs',
        'fuel_pct',
        'fuel_rate_lh',
        'o2_v',
        'stft_pct',
        'run_time_s',
        'dist_clr_km',
    ];

    private const CSV_COLUMNS = [
        'id', 'unit_id', 'seq', 'boot', 'ts_epoch', 'created_at', 'label_time',
        'engine_on', 'can_ok', 'crit_alert', 'net_zone', 'sync_ssid', 'rssi',
        'buffer_used', 'active_ms', 'v_bat', 'adc_raw_mv', 'ecu_v', 'rtc_temp_c',
        'rpm', 'temp_c', 'speed_kmh', 'iat_c', 'map_kpa', 'load_pct', 'tps_pct',
        'ign_deg', 'maf_gs', 'fuel_pct', 'fuel_rate_lh', 'o2_v', 'stft_pct',
        'run_time_s', 'dist_clr_km', 'mil_on', 'dtc_cnt', 'dtc', 'legacy_sentinel',
    ];

    private const NUMERIC_CSV_COLUMNS = [
        'id', 'seq', 'boot', 'ts_epoch', 'engine_on', 'can_ok', 'crit_alert',
        'rssi', 'buffer_used', 'active_ms', 'v_bat', 'adc_raw_mv', 'ecu_v',
        'rtc_temp_c', 'rpm', 'temp_c', 'speed_kmh', 'iat_c', 'map_kpa',
        'load_pct', 'tps_pct', 'ign_deg', 'maf_gs', 'fuel_pct', 'fuel_rate_lh',
        'o2_v', 'stft_pct', 'run_time_s', 'dist_clr_km', 'mil_on', 'dtc_cnt',
        'legacy_sentinel',
    ];

    public function __construct(
        private readonly BranchContext $branchContext,
    ) {}

    /**
     * @param  array<string, mixed>  $rawFilters
     * @return array<string, mixed>
     */
    public function build(string $unitId, array $rawFilters): array
    {
        $vehicle = $this->resolveAuthorizedVehicle($unitId);
        $resolvedUnitId = (string) $vehicle->unit_id;
        $config = NodeConfig::withoutGlobalScopes()->where('unit_id', $resolvedUnitId)->first();

        $fromInput = trim((string) ($rawFilters['from'] ?? ''));
        $toInput = trim((string) ($rawFilters['to'] ?? ''));
        $phase = strtoupper(trim((string) ($rawFilters['phase'] ?? 'ALL')));
        if (! in_array($phase, ['ALL', 'ENGINE_ON', 'STANDBY', 'DTC_ONLY'], true)) {
            $phase = 'ALL';
        }
        $bootFilter = isset($rawFilters['boot']) && $rawFilters['boot'] !== '' && $rawFilters['boot'] !== null
            ? (int) $rawFilters['boot']
            : null;
        $sessionFilter = trim((string) ($rawFilters['session_id'] ?? ''));
        $maxPoints = isset($rawFilters['max_points']) && $rawFilters['max_points'] !== '' && $rawFilters['max_points'] !== null
            ? max(self::MIN_MAX_POINTS, min(self::MAX_MAX_POINTS, (int) $rawFilters['max_points']))
            : self::DEFAULT_MAX_POINTS;

        $fromDt = $this->parseBoundary($fromInput, isStart: true);
        $toDt = $this->parseBoundary($toInput, isStart: false);

        // Large-dataset guardrail: default to last 24h from newest unit record when no dates given
        $defaulted24h = false;
        if ($fromDt === null && $toDt === null && $bootFilter === null && $sessionFilter === '') {
            $totalForUnit = TelemetryLog::query()->where('unit_id', $resolvedUnitId)->count();
            if ($totalForUnit > self::LARGE_DATASET_THRESHOLD) {
                $newestCreated = TelemetryLog::query()
                    ->where('unit_id', $resolvedUnitId)
                    ->orderByDesc('created_at')
                    ->value('created_at');
                if ($newestCreated) {
                    $toCarbon = Carbon::parse($newestCreated, 'Asia/Jakarta');
                    $fromCarbon = $toCarbon->copy()->subHours(24);
                    $fromDt = $fromCarbon->format('Y-m-d H:i:s');
                    $toDt = $toCarbon->format('Y-m-d H:i:s');
                    $defaulted24h = true;
                }
            }
        }

        // Base query (without phase/session filter) so sessions[] stays discoverable for selector dropdown
        $baseQuery = TelemetryLog::query()->where('unit_id', $resolvedUnitId);
        if ($fromDt !== null) {
            $baseQuery->where('created_at', '>=', $fromDt);
        }
        if ($toDt !== null) {
            $baseQuery->where('created_at', '<=', $toDt);
        }
        if ($bootFilter !== null) {
            $baseQuery->where('boot', $bootFilter);
        }

        $baseRows = $baseQuery
            ->orderBy('created_at')
            ->orderBy('boot')
            ->orderBy('seq')
            ->orderBy('id')
            ->get();

        $allFrames = [];
        $legacySentinelCount = 0;
        foreach ($baseRows as $row) {
            $normalized = $this->normalizeFrame($row, $resolvedUnitId);
            if ($normalized['legacy_sentinel']) {
                $legacySentinelCount++;
            }
            $allFrames[] = $normalized;
        }

        // Detect engine-on sessions across the date/boot range
        $sessionResult = $this->detectSessions($allFrames);
        $sessions = $sessionResult['sessions'];
        $frameSessionMap = $sessionResult['frame_session_map'];

        // Apply phase & session filters
        $filteredFrames = array_values(array_filter(
            $allFrames,
            static function (array $f) use ($phase, $sessionFilter, $frameSessionMap): bool {
                if ($sessionFilter !== '') {
                    $sid = $frameSessionMap[$f['id']] ?? null;
                    if ($sid !== $sessionFilter) {
                        return false;
                    }
                }

                return match ($phase) {
                    'ENGINE_ON' => $f['engine_on'] === true,
                    'STANDBY' => $f['engine_on'] === false,
                    'DTC_ONLY' => $f['dtc_cnt'] > 0 || $f['mil_on'] === true || ($f['dtc'] !== '' && $f['dtc'] !== 'NONE'),
                    default => true,
                };
            }
        ));

        $totalMatched = count($filteredFrames);
        $engineOnCount = 0;
        $standbyCount = 0;
        $dtcCount = 0;
        $canOkCount = 0;
        $dateMin = null;
        $dateMax = null;

        foreach ($filteredFrames as $f) {
            if ($f['engine_on']) {
                $engineOnCount++;
            } else {
                $standbyCount++;
            }
            if ($f['dtc_cnt'] > 0 || $f['mil_on'] || ($f['dtc'] !== '' && $f['dtc'] !== 'NONE')) {
                $dtcCount++;
            }
            if ($f['can_ok']) {
                $canOkCount++;
            }
            if ($dateMin === null || $f['created_at'] < $dateMin) {
                $dateMin = $f['created_at'];
            }
            if ($dateMax === null || $f['created_at'] > $dateMax) {
                $dateMax = $f['created_at'];
            }
        }

        // Compute PID coverage & voltage delta over ALL matched frames (never distorted by downsampling)
        $pidSummary = $this->computePidSummary($filteredFrames);
        $voltageDelta = $this->computeVoltageDelta($filteredFrames);

        // Downsample smartly while keeping peaks, transitions, first/last, and DTC/MIL markers
        $sampledFrames = $this->downsampleFrames($filteredFrames, $maxPoints);
        $downsampled = count($sampledFrames) < $totalMatched;

        return [
            'unit' => [
                'unit_id' => $resolvedUnitId,
                'bay' => (string) $vehicle->bay,
                'model' => (string) $vehicle->model,
                'trim' => (string) $vehicle->trim,
                'vin' => (string) ($vehicle->vin ?? ''),
                'branch_id' => $vehicle->branch_id !== null ? (int) $vehicle->branch_id : null,
                'crit_v' => $config ? (float) $config->crit_v : 11.80,
                'cal_slope' => $config ? (float) $config->cal_slope : 0.0047037,
                'cal_offset' => $config ? (float) $config->cal_offset : 0.1600,
            ],
            'filters_applied' => [
                'from' => $fromDt,
                'to' => $toDt,
                'phase' => $phase,
                'boot' => $bootFilter,
                'session_id' => $sessionFilter !== '' ? $sessionFilter : null,
                'max_points' => $maxPoints,
            ],
            'meta' => [
                'total_matched' => $totalMatched,
                'returned_frames' => count($sampledFrames),
                'downsampled' => $downsampled,
                'defaulted_24h_window' => $defaulted24h,
                'legacy_sentinel_count' => $legacySentinelCount,
                'engine_on_count' => $engineOnCount,
                'standby_count' => $standbyCount,
                'dtc_count' => $dtcCount,
                'can_ok_count' => $canOkCount,
                'date_min' => $dateMin,
                'date_max' => $dateMax,
            ],
            'sessions' => $sessions,
            'pid_summary' => $pidSummary,
            'voltage_delta' => $voltageDelta,
            'frames' => $sampledFrames,
        ];
    }

    /**
     * @param  array<string, mixed>  $rawFilters
     * @return array{filename: string, csv: string}
     */
    public function buildCsv(string $unitId, array $rawFilters): array
    {
        // CSV exports all matched frames up to 5000 (not graph-capped at 360)
        $filters = $rawFilters;
        $filters['max_points'] = 1000;
        $payload = $this->build($unitId, $filters);

        $stream = fopen('php://temp', 'r+');
        fputcsv($stream, self::CSV_COLUMNS, ',', '"', '');

        foreach ($payload['frames'] as $frame) {
            $line = [];
            foreach (self::CSV_COLUMNS as $col) {
                $val = $frame[$col] ?? '';
                if (is_bool($val)) {
                    $line[] = $val ? 1 : 0;
                } elseif (in_array($col, self::NUMERIC_CSV_COLUMNS, true)) {
                    $line[] = $val;
                } else {
                    $line[] = $this->sanitizeCsvCell((string) $val);
                }
            }
            fputcsv($stream, $line, ',', '"', '');
        }

        rewind($stream);
        $csv = stream_get_contents($stream) ?: '';
        fclose($stream);

        $safeUnit = preg_replace('/[^A-Za-z0-9_-]/', '_', $payload['unit']['unit_id']) ?? 'UNIT';
        $filename = "ORION_TIMELAPSE_{$safeUnit}_".now('Asia/Jakarta')->format('Ymd_His').'.csv';

        return ['filename' => $filename, 'csv' => $csv];
    }

    public function resolveAuthorizedVehicle(string $unitId): Vehicle
    {
        $normalized = strtoupper(trim($unitId));
        $vehicle = Vehicle::withoutGlobalScopes()->where('unit_id', $normalized)->first();

        if (! $vehicle) {
            throw new HttpResponseException(response()->json([
                'error' => 'UNIT_NOT_FOUND',
                'message' => "Unit {$normalized} tidak ditemukan.",
            ], Response::HTTP_NOT_FOUND));
        }

        if ($this->branchContext->branchId() !== null && (int) $vehicle->branch_id !== (int) $this->branchContext->branchId()) {
            throw new HttpResponseException(response()->json([
                'error' => 'BRANCH_ACCESS_DENIED',
                'message' => 'Anda tidak diizinkan mengakses data time-lapse milik cabang lain.',
            ], Response::HTTP_FORBIDDEN));
        }

        return $vehicle;
    }

    public function parseBoundary(string $value, bool $isStart): ?string
    {
        if ($value === '') {
            return null;
        }
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) {
            return $isStart ? "{$value} 00:00:00" : "{$value} 23:59:59";
        }
        try {
            return Carbon::parse($value, 'Asia/Jakarta')->format('Y-m-d H:i:s');
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function normalizeFrame(TelemetryLog $row, string $unitId): array
    {
        $rawRpm = (int) ($row->rpm ?? 0);
        $rawTemp = (int) ($row->temp_c ?? 0);
        $hasSentinel = $rawRpm < 0 || $rawTemp <= -40;

        $createdCarbon = $row->created_at
            ? Carbon::parse($row->created_at)->setTimezone('Asia/Jakarta')
            : now('Asia/Jakarta');

        $rawDtc = trim((string) ($row->dtc ?? ''));
        $dtcNormalized = $rawDtc === '' ? 'NONE' : $rawDtc;

        return [
            'id' => (int) $row->id,
            'unit_id' => $unitId,
            'seq' => (int) $row->seq,
            'boot' => (int) $row->boot,
            'ts_epoch' => (int) ($row->ts_epoch ?? 0),
            'created_at' => $createdCarbon->format('Y-m-d H:i:s'),
            'label_time' => $createdCarbon->format('H:i:s'),
            'engine_on' => (bool) $row->engine_on,
            'can_ok' => $row->can_ok === null ? true : (bool) $row->can_ok,
            'crit_alert' => (bool) $row->crit_alert,
            'net_zone' => (string) ($row->net_zone ?: 'YARD'),
            'sync_ssid' => (string) ($row->sync_ssid ?? ''),
            'rssi' => (int) ($row->rssi ?? 0),
            'buffer_used' => (int) ($row->buffer_used ?? 0),
            'active_ms' => (int) ($row->active_ms ?? 0),
            'v_bat' => round((float) $row->v_bat, 2),
            'adc_raw_mv' => (int) ($row->adc_raw_mv ?? 0),
            'ecu_v' => round((float) ($row->ecu_v ?? 0), 2),
            'rtc_temp_c' => round((float) ($row->rtc_temp_c ?? 0), 2),
            'rpm' => max(0, $rawRpm),
            'temp_c' => $rawTemp <= -40 ? 0 : $rawTemp,
            'speed_kmh' => (int) ($row->speed_kmh ?? 0),
            'iat_c' => (int) ($row->iat_c ?? 0),
            'map_kpa' => (int) ($row->map_kpa ?? 0),
            'load_pct' => round((float) ($row->load_pct ?? 0), 1),
            'tps_pct' => round((float) ($row->tps_pct ?? 0), 1),
            'ign_deg' => round((float) ($row->ign_deg ?? 0), 1),
            'maf_gs' => round((float) ($row->maf_gs ?? 0), 2),
            'fuel_pct' => round((float) ($row->fuel_pct ?? 0), 1),
            'fuel_rate_lh' => round((float) ($row->fuel_rate_lh ?? 0), 2),
            'o2_v' => round((float) ($row->o2_v ?? 0), 2),
            'stft_pct' => round((float) ($row->stft_pct ?? 0), 1),
            'run_time_s' => (int) ($row->run_time_s ?? 0),
            'dist_clr_km' => (int) ($row->dist_clr_km ?? 0),
            'mil_on' => (bool) $row->mil_on,
            'dtc_cnt' => (int) ($row->dtc_cnt ?? 0),
            'dtc' => $dtcNormalized,
            'legacy_sentinel' => $hasSentinel,
        ];
    }

    /**
     * Groups consecutive `engine_on = true` rows into deterministic sessions (`S-{boot}-{index}`).
     *
     * @param  list<array<string, mixed>>  $frames
     * @return array{sessions: list<array<string, mixed>>, frame_session_map: array<int, string>}
     */
    public function detectSessions(array $frames): array
    {
        $sessions = [];
        $frameSessionMap = [];
        $bootCounters = [];

        $current = null;
        $prevFrameTs = null;
        $prevSessionEndTs = null;
        $prevSessionRunTimeEnd = null;

        $flush = function () use (&$current, &$sessions, &$bootCounters, &$frameSessionMap, &$prevSessionEndTs, &$prevSessionRunTimeEnd): void {
            if ($current === null) {
                return;
            }
            $boot = $current['boot'];
            $bootCounters[$boot] = ($bootCounters[$boot] ?? 0) + 1;
            $sessionId = "S-{$boot}-{$bootCounters[$boot]}";

            foreach ($current['frame_ids'] as $fid) {
                $frameSessionMap[$fid] = $sessionId;
            }

            $durationSec = max(0, $current['end_ts'] - $current['start_ts']);
            $gapFromPrev = $prevSessionEndTs !== null ? max(0, $current['start_ts'] - $prevSessionEndTs) : null;
            $restartedFromPrev = $prevSessionEndTs !== null && (
                ($prevSessionRunTimeEnd !== null && $current['run_time_start_s'] < $prevSessionRunTimeEnd)
                || ($gapFromPrev !== null && $gapFromPrev <= self::RESTART_SHORT_GAP_SEC)
            );

            $sessions[] = [
                'session_id' => $sessionId,
                'boot' => $boot,
                'start_at' => $current['start_at'],
                'end_at' => $current['end_at'],
                'duration_sec' => $durationSec,
                'sample_count' => $current['sample_count'],
                'peak_rpm' => $current['peak_rpm'],
                'peak_v_bat' => round($current['peak_v_bat'], 2),
                'min_coolant_c' => $current['min_coolant_c'] === PHP_INT_MAX ? 0 : $current['min_coolant_c'],
                'max_coolant_c' => $current['max_coolant_c'],
                'has_dtc' => $current['has_dtc'],
                'run_time_start_s' => $current['run_time_start_s'],
                'run_time_end_s' => $current['run_time_end_s'],
                'restarted_from_prev' => $restartedFromPrev,
            ];

            $prevSessionEndTs = $current['end_ts'];
            $prevSessionRunTimeEnd = $current['run_time_end_s'];
            $current = null;
        };

        foreach ($frames as $f) {
            $frameTs = Carbon::parse($f['created_at'], 'Asia/Jakarta')->getTimestamp();

            if (! $f['engine_on']) {
                $flush();
                $prevFrameTs = $frameTs;

                continue;
            }

            $shouldSplit = false;
            if ($current !== null) {
                $gap = $prevFrameTs !== null ? abs($frameTs - $prevFrameTs) : 0;
                if ($current['boot'] !== $f['boot'] || $gap > self::SESSION_GAP_SEC) {
                    $shouldSplit = true;
                }
            }

            if ($shouldSplit) {
                $flush();
            }

            $hasDtc = $f['dtc_cnt'] > 0 || $f['mil_on'] || ($f['dtc'] !== '' && $f['dtc'] !== 'NONE');

            if ($current === null) {
                $current = [
                    'boot' => $f['boot'],
                    'start_at' => $f['created_at'],
                    'end_at' => $f['created_at'],
                    'start_ts' => $frameTs,
                    'end_ts' => $frameTs,
                    'sample_count' => 1,
                    'peak_rpm' => $f['rpm'],
                    'peak_v_bat' => $f['v_bat'],
                    'min_coolant_c' => $f['temp_c'] > 0 ? $f['temp_c'] : PHP_INT_MAX,
                    'max_coolant_c' => $f['temp_c'],
                    'has_dtc' => $hasDtc,
                    'run_time_start_s' => $f['run_time_s'],
                    'run_time_end_s' => $f['run_time_s'],
                    'frame_ids' => [$f['id']],
                ];
            } else {
                $current['end_at'] = $f['created_at'];
                $current['end_ts'] = $frameTs;
                $current['sample_count']++;
                $current['peak_rpm'] = max($current['peak_rpm'], $f['rpm']);
                $current['peak_v_bat'] = max($current['peak_v_bat'], $f['v_bat']);
                if ($f['temp_c'] > 0) {
                    $current['min_coolant_c'] = min($current['min_coolant_c'], $f['temp_c']);
                }
                $current['max_coolant_c'] = max($current['max_coolant_c'], $f['temp_c']);
                $current['has_dtc'] = $current['has_dtc'] || $hasDtc;
                if ($f['run_time_s'] > 0) {
                    $current['run_time_end_s'] = max($current['run_time_end_s'], $f['run_time_s']);
                }
                $current['frame_ids'][] = $f['id'];
            }

            $prevFrameTs = $frameTs;
        }

        $flush();

        return [
            'sessions' => $sessions,
            'frame_session_map' => $frameSessionMap,
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $frames
     * @return list<array<string, mixed>>
     */
    private function computePidSummary(array $frames): array
    {
        $summary = [];
        $total = count($frames);

        foreach (self::PID_KEYS as $key) {
            if ($total === 0) {
                $summary[] = [
                    'key' => $key,
                    'min' => 0.0,
                    'avg' => 0.0,
                    'max' => 0.0,
                    'non_zero_count' => 0,
                    'status' => $key === 'speed_kmh' ? 'ZERO_STATIONARY' : 'ZERO_OR_UNSUPPORTED',
                ];

                continue;
            }

            $min = INF;
            $max = -INF;
            $sum = 0.0;
            $nonZero = 0;

            foreach ($frames as $f) {
                $val = (float) ($f[$key] ?? 0);
                if ($val < $min) {
                    $min = $val;
                }
                if ($val > $max) {
                    $max = $val;
                }
                $sum += $val;
                if (abs($val) > 1e-6) {
                    $nonZero++;
                }
            }

            $status = $nonZero > 0
                ? 'ACTIVE'
                : ($key === 'speed_kmh' ? 'ZERO_STATIONARY' : 'ZERO_OR_UNSUPPORTED');

            $summary[] = [
                'key' => $key,
                'min' => round($min === INF ? 0.0 : $min, 2),
                'avg' => round($sum / $total, 2),
                'max' => round($max === -INF ? 0.0 : $max, 2),
                'non_zero_count' => $nonZero,
                'status' => $status,
            ];
        }

        return $summary;
    }

    /**
     * Computes `v_bat - ecu_v` delta strictly across `engine_on = true` rows with valid `ecu_v > 0`.
     *
     * @param  list<array<string, mixed>>  $frames
     * @return array{sample_count: int, min_v: float, avg_v: float, max_v: float, calibration_warning: bool}
     */
    public function computeVoltageDelta(array $frames): array
    {
        $deltas = [];
        foreach ($frames as $f) {
            if ($f['engine_on'] && $f['ecu_v'] > 0) {
                $deltas[] = (float) $f['v_bat'] - (float) $f['ecu_v'];
            }
        }

        $count = count($deltas);
        if ($count === 0) {
            return [
                'sample_count' => 0,
                'min_v' => 0.0,
                'avg_v' => 0.0,
                'max_v' => 0.0,
                'calibration_warning' => false,
            ];
        }

        $avg = array_sum($deltas) / $count;

        return [
            'sample_count' => $count,
            'min_v' => round(min($deltas), 2),
            'avg_v' => round($avg, 2),
            'max_v' => round(max($deltas), 2),
            'calibration_warning' => abs($avg) > self::CALIBRATION_DELTA_THRESHOLD_V,
        ];
    }

    /**
     * Smart downsampling that preserves endpoints, engine_on transitions, global peaks, and DTC/MIL points.
     *
     * @param  list<array<string, mixed>>  $frames
     * @return list<array<string, mixed>>
     */
    private function downsampleFrames(array $frames, int $maxPoints): array
    {
        $total = count($frames);
        if ($total <= $maxPoints || $total <= 2) {
            return $frames;
        }

        $pinned = [];
        $pinned[0] = true;
        $pinned[$total - 1] = true;

        $peakRpmIdx = 0;
        $peakVbatIdx = 0;
        $minVbatIdx = 0;
        $maxCoolantIdx = 0;

        for ($i = 0; $i < $total; $i++) {
            $f = $frames[$i];
            if ($f['rpm'] > $frames[$peakRpmIdx]['rpm']) {
                $peakRpmIdx = $i;
            }
            if ($f['v_bat'] > $frames[$peakVbatIdx]['v_bat']) {
                $peakVbatIdx = $i;
            }
            if ($f['v_bat'] < $frames[$minVbatIdx]['v_bat']) {
                $minVbatIdx = $i;
            }
            if ($f['temp_c'] > $frames[$maxCoolantIdx]['temp_c']) {
                $maxCoolantIdx = $i;
            }

            if ($i > 0 && $f['engine_on'] !== $frames[$i - 1]['engine_on']) {
                $pinned[$i - 1] = true;
                $pinned[$i] = true;
            }
        }

        $pinned[$peakRpmIdx] = true;
        $pinned[$peakVbatIdx] = true;
        $pinned[$minVbatIdx] = true;
        $pinned[$maxCoolantIdx] = true;

        // Add DTC/MIL markers if they fit inside budget
        $dtcIndexes = [];
        for ($i = 0; $i < $total; $i++) {
            $f = $frames[$i];
            if ($f['dtc_cnt'] > 0 || $f['mil_on'] || ($f['dtc'] !== '' && $f['dtc'] !== 'NONE')) {
                if (! isset($pinned[$i])) {
                    $dtcIndexes[] = $i;
                }
            }
        }

        $remaining = max(0, $maxPoints - count($pinned));
        if (count($dtcIndexes) <= $remaining) {
            foreach ($dtcIndexes as $idx) {
                $pinned[$idx] = true;
            }
        }

        $remaining = max(0, $maxPoints - count($pinned));
        if ($remaining > 0) {
            $available = [];
            for ($i = 0; $i < $total; $i++) {
                if (! isset($pinned[$i])) {
                    $available[] = $i;
                }
            }
            $availCount = count($available);
            if ($availCount <= $remaining) {
                foreach ($available as $idx) {
                    $pinned[$idx] = true;
                }
            } else {
                $step = ($availCount - 1) / max(1, $remaining - 1);
                $picked = 0;
                for ($k = 0; $k < $remaining && $picked < $remaining; $k++) {
                    $pos = $remaining === 1 ? 0 : (int) round($k * $step);
                    $idx = $available[min($availCount - 1, max(0, $pos))];
                    if (! isset($pinned[$idx])) {
                        $pinned[$idx] = true;
                        $picked++;
                    }
                }
                if ($picked < $remaining) {
                    foreach ($available as $idx) {
                        if (! isset($pinned[$idx])) {
                            $pinned[$idx] = true;
                            $picked++;
                            if ($picked >= $remaining) {
                                break;
                            }
                        }
                    }
                }
            }
        }

        $indices = array_keys($pinned);
        sort($indices);

        // Hard cap if pinned transitions exceeded maxPoints
        if (count($indices) > $maxPoints) {
            $mustKeep = array_unique([0, $total - 1, $peakRpmIdx, $peakVbatIdx, $minVbatIdx, $maxCoolantIdx]);
            $kept = array_fill_keys($mustKeep, true);
            $extraBudget = max(0, $maxPoints - count($kept));
            $candidates = array_values(array_filter($indices, fn (int $idx) => ! isset($kept[$idx])));
            if ($extraBudget > 0 && count($candidates) > 0) {
                $stride = max(1, count($candidates) / $extraBudget);
                for ($c = 0; $c < $extraBudget; $c++) {
                    $pick = (int) floor($c * $stride);
                    if (isset($candidates[$pick])) {
                        $kept[$candidates[$pick]] = true;
                    }
                }
            }
            $indices = array_keys($kept);
            sort($indices);
        }

        return array_values(array_map(fn (int $idx) => $frames[$idx], $indices));
    }

    public function sanitizeCsvCell(string $value): string
    {
        if ($value === '') {
            return '';
        }
        $first = $value[0];
        if (in_array($first, ['=', '+', '-', '@', "\t", "\r"], true)) {
            return "'".$value;
        }

        return $value;
    }
}
