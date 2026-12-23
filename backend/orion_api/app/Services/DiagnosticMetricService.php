<?php

namespace App\Services;

use App\Models\NodeConfig;
use App\Models\TelemetryLog;
use App\Models\Vehicle;
use App\Support\ObdMetricRegistry;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Carbon;
use Symfony\Component\HttpFoundation\Response;

class DiagnosticMetricService
{
    private const AUTO_WINDOW_ROW_THRESHOLD = 5000;

    private const AUTO_WINDOW_DAYS = 7;

    private const DEFAULT_MAX_POINTS = 400;

    private const MIN_MAX_POINTS = 60;

    private const MAX_MAX_POINTS = 600;

    private const SPARKLINE_LIMIT = 20;

    public function __construct(
        private readonly TelemetryTimelapseService $timelapseService,
    ) {}

    /**
     * @param  array<string, mixed>  $rawFilters
     * @return array<string, mixed>
     */
    public function getOverview(string $unitId, array $rawFilters = []): array
    {
        $vehicle = $this->timelapseService->resolveAuthorizedVehicle($unitId);
        $resolvedUnitId = (string) $vehicle->unit_id;
        $config = NodeConfig::withoutGlobalScopes()->where('unit_id', $resolvedUnitId)->first();
        $unitCritV = $config ? (float) $config->crit_v : ObdMetricRegistry::DEFAULT_CRIT_V;

        $preset = $this->normalizePreset($rawFilters);
        $phase = $this->normalizePhase((string) ($rawFilters['phase'] ?? 'ALL'));
        $sessionFilter = trim((string) ($rawFilters['session_id'] ?? ''));

        $window = $this->resolveDateWindow($resolvedUnitId, $preset, $rawFilters);

        $allFrames = $this->fetchNormalizedFrames($resolvedUnitId, $window['from'], $window['to'], null);
        $sessionResult = $this->timelapseService->detectSessions($allFrames);
        $sessions = $sessionResult['sessions'];
        $frameSessionMap = $sessionResult['frame_session_map'];

        $filteredFrames = $this->applyContextFilters($allFrames, $phase, $sessionFilter, $frameSessionMap);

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
            if ($this->frameHasDtc($f)) {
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

        $totalMatched = count($filteredFrames);
        $metricsOutput = [];

        foreach (ObdMetricRegistry::all() as $key => $meta) {
            $thresholds = ObdMetricRegistry::resolveThresholds($key, $unitCritV);
            $values = [];
            $nonZeroCount = 0;
            $anomalyCount = 0;
            $sum = 0.0;
            $min = INF;
            $max = -INF;
            $latestValue = 0.0;
            $latestAt = null;

            foreach ($filteredFrames as $f) {
                $val = ObdMetricRegistry::normalizeValue($key, $f[$key] ?? 0);
                $values[] = $val;
                $sum += $val;
                if ($val < $min) {
                    $min = $val;
                }
                if ($val > $max) {
                    $max = $val;
                }
                if (abs($val) > 1e-6) {
                    $nonZeroCount++;
                }
                if (ObdMetricRegistry::isAnomaly($key, $val, (bool) $f['engine_on'], $unitCritV)) {
                    $anomalyCount++;
                }
                $latestValue = $val;
                $latestAt = $f['created_at'];
            }

            $decimals = (int) ($meta['decimals'] ?? 2);
            $status = $this->resolveMetricStatus($meta, $nonZeroCount, $anomalyCount);
            $sparkline = $this->buildSparkline($values);

            $metricsOutput[] = array_merge($meta, [
                'thresholds' => $thresholds,
                'latest_value' => $totalMatched > 0 ? round($latestValue, $decimals) : null,
                'latest_at' => $latestAt,
                'min' => $totalMatched > 0 ? round($min, $decimals) : 0.0,
                'avg' => $totalMatched > 0 ? round($sum / $totalMatched, $decimals) : 0.0,
                'max' => $totalMatched > 0 ? round($max, $decimals) : 0.0,
                'sample_count' => $totalMatched,
                'non_zero_count' => $nonZeroCount,
                'anomaly_count' => $anomalyCount,
                'status' => $status,
                'sparkline' => $sparkline,
            ]);
        }

        return [
            'unit' => $this->formatUnitPayload($vehicle, $config),
            'filters_applied' => [
                'preset' => $window['preset'],
                'from' => $window['from'],
                'to' => $window['to'],
                'phase' => $phase,
                'session_id' => $sessionFilter !== '' ? $sessionFilter : null,
            ],
            'meta' => [
                'total_matched' => $totalMatched,
                'engine_on_count' => $engineOnCount,
                'standby_count' => $standbyCount,
                'dtc_count' => $dtcCount,
                'can_ok_count' => $canOkCount,
                'date_min' => $dateMin,
                'date_max' => $dateMax,
                'auto_windowed' => $window['auto_windowed'],
            ],
            'sessions' => $sessions,
            'voltage_delta' => $this->timelapseService->computeVoltageDelta($filteredFrames),
            'metrics' => $metricsOutput,
        ];
    }

    /**
     * @param  array<string, mixed>  $rawFilters
     * @return array<string, mixed>
     */
    public function getMetricDetail(string $unitId, string $metricKey, array $rawFilters = []): array
    {
        $vehicle = $this->timelapseService->resolveAuthorizedVehicle($unitId);
        $resolvedUnitId = (string) $vehicle->unit_id;
        $config = NodeConfig::withoutGlobalScopes()->where('unit_id', $resolvedUnitId)->first();
        $unitCritV = $config ? (float) $config->crit_v : ObdMetricRegistry::DEFAULT_CRIT_V;

        $normalizedMetric = strtolower(trim($metricKey));
        $metricMeta = ObdMetricRegistry::find($normalizedMetric);
        if ($metricMeta === null) {
            throw new HttpResponseException(response()->json([
                'error' => 'INVALID_METRIC',
                'message' => "Metrik '{$metricKey}' tidak dikenali dalam registry OBD-II ORION.",
            ], Response::HTTP_UNPROCESSABLE_ENTITY));
        }

        $compareRaw = trim((string) ($rawFilters['compare'] ?? ''));
        $compareKey = null;
        $compareMeta = null;
        if ($compareRaw !== '') {
            $candidate = strtolower($compareRaw);
            $foundCompare = ObdMetricRegistry::find($candidate);
            if ($foundCompare === null || $candidate === $normalizedMetric) {
                throw new HttpResponseException(response()->json([
                    'error' => 'INVALID_COMPARE_METRIC',
                    'message' => $candidate === $normalizedMetric
                        ? 'Metrik pembanding tidak boleh sama dengan metrik utama.'
                        : "Metrik pembanding '{$compareRaw}' tidak dikenali dalam registry.",
                ], Response::HTTP_UNPROCESSABLE_ENTITY));
            }
            $compareKey = $candidate;
            $compareMeta = array_merge($foundCompare, [
                'thresholds' => ObdMetricRegistry::resolveThresholds($compareKey, $unitCritV),
            ]);
        }

        $preset = $this->normalizePreset($rawFilters);
        $phase = $this->normalizePhase((string) ($rawFilters['phase'] ?? 'ALL'));
        $sessionFilter = trim((string) ($rawFilters['session_id'] ?? ''));
        $bootFilter = isset($rawFilters['boot']) && $rawFilters['boot'] !== '' && $rawFilters['boot'] !== null
            ? (int) $rawFilters['boot']
            : null;
        $minVal = isset($rawFilters['min_val']) && $rawFilters['min_val'] !== '' && $rawFilters['min_val'] !== null
            ? (float) $rawFilters['min_val']
            : null;
        $maxVal = isset($rawFilters['max_val']) && $rawFilters['max_val'] !== '' && $rawFilters['max_val'] !== null
            ? (float) $rawFilters['max_val']
            : null;
        $anomalyOnly = filter_var($rawFilters['anomaly_only'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $search = trim((string) ($rawFilters['search'] ?? ''));
        $sort = strtolower(trim((string) ($rawFilters['sort'] ?? 'desc'))) === 'asc' ? 'asc' : 'desc';
        $page = max(1, (int) ($rawFilters['page'] ?? 1));
        $perPageRaw = (int) ($rawFilters['per_page'] ?? 25);
        $perPage = in_array($perPageRaw, [25, 50, 100], true) ? $perPageRaw : 25;
        $maxPoints = isset($rawFilters['max_points']) && $rawFilters['max_points'] !== '' && $rawFilters['max_points'] !== null
            ? max(self::MIN_MAX_POINTS, min(self::MAX_MAX_POINTS, (int) $rawFilters['max_points']))
            : self::DEFAULT_MAX_POINTS;

        $window = $this->resolveDateWindow($resolvedUnitId, $preset, $rawFilters);

        // 1. Rentang tanggal -> hitung sesi pada rentang aktif
        $windowFrames = $this->fetchNormalizedFrames($resolvedUnitId, $window['from'], $window['to'], null);
        $totalInWindow = count($windowFrames);
        $sessionResult = $this->timelapseService->detectSessions($windowFrames);
        $sessions = $sessionResult['sessions'];
        $frameSessionMap = $sessionResult['frame_session_map'];

        // 2. Filter konteks: session_id, boot, phase
        $contextFrames = $this->applyContextFilters($windowFrames, $phase, $sessionFilter, $frameSessionMap, $bootFilter);

        // 3. Hitung delta kronologis sebelum filter nilai/search/paginasi
        $decimals = (int) ($metricMeta['decimals'] ?? 2);
        $prevValue = null;
        $enriched = [];
        foreach ($contextFrames as $f) {
            $val = ObdMetricRegistry::normalizeValue($normalizedMetric, $f[$normalizedMetric] ?? 0);
            $delta = $prevValue !== null ? round($val - $prevValue, $decimals) : null;
            $prevValue = $val;

            $compareVal = $compareKey !== null
                ? ObdMetricRegistry::normalizeValue($compareKey, $f[$compareKey] ?? 0)
                : null;
            $isAnomaly = ObdMetricRegistry::isAnomaly($normalizedMetric, $val, (bool) $f['engine_on'], $unitCritV);
            $hasDtc = $this->frameHasDtc($f);

            $enriched[] = [
                'id' => $f['id'],
                'created_at' => $f['created_at'],
                'label_time' => $f['label_time'],
                'ts_epoch' => $f['ts_epoch'],
                'boot' => $f['boot'],
                'seq' => $f['seq'],
                'engine_on' => (bool) $f['engine_on'],
                'can_ok' => (bool) $f['can_ok'],
                'value' => $val,
                'delta' => $delta,
                'compare_value' => $compareVal,
                'is_anomaly' => $isAnomaly,
                'has_dtc' => $hasDtc,
                'mil_on' => (bool) $f['mil_on'],
                'dtc_cnt' => (int) $f['dtc_cnt'],
                'dtc' => (string) $f['dtc'],
                'net_zone' => (string) $f['net_zone'],
                'buffer_used' => (int) $f['buffer_used'],
                'v_bat' => (float) $f['v_bat'],
                'ecu_v' => (float) $f['ecu_v'],
            ];
        }

        // 4. Filter fokus nilai: min_val, max_val, anomaly_only, search
        $searchLower = mb_strtolower($search);
        $matched = array_values(array_filter(
            $enriched,
            static function (array $row) use ($minVal, $maxVal, $anomalyOnly, $searchLower): bool {
                if ($minVal !== null && $row['value'] < $minVal) {
                    return false;
                }
                if ($maxVal !== null && $row['value'] > $maxVal) {
                    return false;
                }
                if ($anomalyOnly && ! $row['is_anomaly']) {
                    return false;
                }
                if ($searchLower !== '') {
                    $haystack = mb_strtolower(
                        "{$row['seq']} {$row['boot']} {$row['dtc']} {$row['created_at']}"
                    );
                    if (! str_contains($haystack, $searchLower)) {
                        return false;
                    }
                }

                return true;
            }
        ));

        $totalMatched = count($matched);
        $values = [];
        $nonZeroCount = 0;
        $anomalyCount = 0;
        $sum = 0.0;
        $min = INF;
        $max = -INF;
        $latest = null;
        $latestAt = null;
        $dateMin = null;
        $dateMax = null;

        foreach ($matched as $row) {
            $v = (float) $row['value'];
            $values[] = $v;
            $sum += $v;
            if ($v < $min) {
                $min = $v;
            }
            if ($v > $max) {
                $max = $v;
            }
            if (abs($v) > 1e-6) {
                $nonZeroCount++;
            }
            if ($row['is_anomaly']) {
                $anomalyCount++;
            }
            $latest = $v;
            $latestAt = $row['created_at'];
            if ($dateMin === null || $row['created_at'] < $dateMin) {
                $dateMin = $row['created_at'];
            }
            if ($dateMax === null || $row['created_at'] > $dateMax) {
                $dateMax = $row['created_at'];
            }
        }

        $includeVoltageDelta = in_array($normalizedMetric, ['v_bat', 'ecu_v'], true)
            || in_array($compareKey, ['v_bat', 'ecu_v'], true);
        $voltageDelta = $includeVoltageDelta
            ? $this->timelapseService->computeVoltageDelta($matched)
            : null;

        // Chart series (kronologis asc, smart peak & anomaly preserving downsample)
        $chartSeries = $this->downsampleChartSeries($matched, $maxPoints, $compareKey !== null);
        $downsampled = count($chartSeries) < $totalMatched;

        // Strip internal helper keys from response rows
        $formatLogRow = static fn (array $r): array => [
            'id' => $r['id'],
            'created_at' => $r['created_at'],
            'label_time' => $r['label_time'],
            'ts_epoch' => $r['ts_epoch'],
            'boot' => $r['boot'],
            'seq' => $r['seq'],
            'engine_on' => $r['engine_on'],
            'can_ok' => $r['can_ok'],
            'value' => $r['value'],
            'delta' => $r['delta'],
            'compare_value' => $r['compare_value'],
            'is_anomaly' => $r['is_anomaly'],
            'mil_on' => $r['mil_on'],
            'dtc_cnt' => $r['dtc_cnt'],
            'dtc' => $r['dtc'],
            'net_zone' => $r['net_zone'],
            'buffer_used' => $r['buffer_used'],
        ];

        $sortedLogs = $sort === 'desc' ? array_reverse($matched) : $matched;
        $lastPage = max(1, (int) ceil($totalMatched / $perPage));
        $currentPage = min($page, $lastPage);
        $offset = ($currentPage - 1) * $perPage;
        $pageRows = array_map($formatLogRow, array_slice($sortedLogs, $offset, $perPage));

        $chartFormatted = array_map(static fn (array $r): array => [
            'id' => $r['id'],
            'created_at' => $r['created_at'],
            'label_time' => $r['label_time'],
            'ts_epoch' => $r['ts_epoch'],
            'boot' => $r['boot'],
            'seq' => $r['seq'],
            'engine_on' => $r['engine_on'],
            'value' => $r['value'],
            'delta' => $r['delta'],
            'compare_value' => $r['compare_value'],
            'is_anomaly' => $r['is_anomaly'],
            'has_dtc' => $r['has_dtc'],
        ], $chartSeries);

        return [
            'unit' => $this->formatUnitPayload($vehicle, $config),
            'metric' => array_merge($metricMeta, [
                'thresholds' => ObdMetricRegistry::resolveThresholds($normalizedMetric, $unitCritV),
            ]),
            'compare_metric' => $compareMeta,
            'filters_applied' => [
                'preset' => $window['preset'],
                'from' => $window['from'],
                'to' => $window['to'],
                'phase' => $phase,
                'session_id' => $sessionFilter !== '' ? $sessionFilter : null,
                'boot' => $bootFilter,
                'min_val' => $minVal,
                'max_val' => $maxVal,
                'anomaly_only' => $anomalyOnly,
                'compare' => $compareKey,
                'search' => $search !== '' ? $search : null,
                'sort' => $sort,
                'page' => $currentPage,
                'per_page' => $perPage,
                'max_points' => $maxPoints,
            ],
            'sessions' => $sessions,
            'meta' => [
                'total_in_window' => $totalInWindow,
                'total_matched' => $totalMatched,
                'chart_points' => count($chartFormatted),
                'downsampled' => $downsampled,
                'date_min' => $dateMin,
                'date_max' => $dateMax,
                'auto_windowed' => $window['auto_windowed'],
            ],
            'stats' => [
                'sample_count' => $totalMatched,
                'non_zero_count' => $nonZeroCount,
                'anomaly_count' => $anomalyCount,
                'latest' => $latest,
                'latest_at' => $latestAt,
                'min' => $totalMatched > 0 ? round($min, $decimals) : 0.0,
                'avg' => $totalMatched > 0 ? round($sum / $totalMatched, $decimals) : 0.0,
                'max' => $totalMatched > 0 ? round($max, $decimals) : 0.0,
                'p95' => $this->computePercentile($values, 0.95, $decimals),
                'status' => $this->resolveMetricStatus($metricMeta, $nonZeroCount, $anomalyCount),
                'voltage_delta' => $voltageDelta,
            ],
            'chart_series' => $chartFormatted,
            'logs' => [
                'data' => $pageRows,
                'current_page' => $currentPage,
                'per_page' => $perPage,
                'total' => $totalMatched,
                'last_page' => $lastPage,
            ],
        ];
    }

    /**
     * Mengembalikan seluruh baris hasil filter (tanpa paginasi maupun downsampling) untuk ekspor CSV fokus.
     *
     * @param  array<string, mixed>  $rawFilters
     * @return array{filename: string, csv: string}
     */
    public function buildMetricCsv(string $unitId, string $metricKey, array $rawFilters = [], int $maxRows = 50000): array
    {
        $rows = $this->getExportRows($unitId, $metricKey, $rawFilters, $maxRows);
        $normalizedMetric = strtolower(trim($metricKey));
        $compareKey = $rows['compare_key'];

        $columns = [
            'created_at_wib',
            'ts_epoch',
            'boot',
            'seq',
            'engine_on',
            'can_ok',
            $normalizedMetric,
            "{$normalizedMetric}_delta",
        ];
        if ($compareKey !== null) {
            $columns[] = $compareKey;
        }
        $columns = array_merge($columns, [
            'is_anomaly',
            'mil_on',
            'dtc_cnt',
            'dtc',
            'net_zone',
            'buffer_used',
        ]);

        $stream = fopen('php://temp', 'r+');
        fputcsv($stream, $columns, ',', '"', '');

        foreach ($rows['rows'] as $row) {
            $line = [
                $this->timelapseService->sanitizeCsvCell((string) $row['created_at']),
                $row['ts_epoch'],
                $row['boot'],
                $row['seq'],
                $row['engine_on'] ? 1 : 0,
                $row['can_ok'] ? 1 : 0,
                $row['value'],
                $row['delta'] === null ? '' : $row['delta'],
            ];
            if ($compareKey !== null) {
                $line[] = $row['compare_value'] === null ? '' : $row['compare_value'];
            }
            $line[] = $row['is_anomaly'] ? 1 : 0;
            $line[] = $row['mil_on'] ? 1 : 0;
            $line[] = $row['dtc_cnt'];
            $line[] = $this->timelapseService->sanitizeCsvCell((string) $row['dtc']);
            $line[] = $this->timelapseService->sanitizeCsvCell((string) $row['net_zone']);
            $line[] = $row['buffer_used'];

            fputcsv($stream, $line, ',', '"', '');
        }

        rewind($stream);
        $csv = stream_get_contents($stream) ?: '';
        fclose($stream);

        $safeUnit = preg_replace('/[^A-Za-z0-9_-]/', '_', $rows['unit_id']) ?? 'UNIT';
        $filename = "orion_{$safeUnit}_{$normalizedMetric}.csv";

        return ['filename' => $filename, 'csv' => $csv];
    }

    /**
     * @param  array<string, mixed>  $rawFilters
     * @return array{unit_id: string, compare_key: string|null, rows: list<array<string, mixed>>}
     */
    public function getExportRows(string $unitId, string $metricKey, array $rawFilters = [], int $maxRows = 50000): array
    {
        $vehicle = $this->timelapseService->resolveAuthorizedVehicle($unitId);
        $resolvedUnitId = (string) $vehicle->unit_id;
        $config = NodeConfig::withoutGlobalScopes()->where('unit_id', $resolvedUnitId)->first();
        $unitCritV = $config ? (float) $config->crit_v : ObdMetricRegistry::DEFAULT_CRIT_V;

        $normalizedMetric = strtolower(trim($metricKey));
        $metricMeta = ObdMetricRegistry::find($normalizedMetric);
        if ($metricMeta === null) {
            throw new HttpResponseException(response()->json([
                'error' => 'INVALID_METRIC',
                'message' => "Metrik '{$metricKey}' tidak dikenali dalam registry OBD-II ORION.",
            ], Response::HTTP_UNPROCESSABLE_ENTITY));
        }

        $compareRaw = trim((string) ($rawFilters['compare'] ?? ''));
        $compareKey = null;
        if ($compareRaw !== '') {
            $candidate = strtolower($compareRaw);
            if (ObdMetricRegistry::find($candidate) === null || $candidate === $normalizedMetric) {
                throw new HttpResponseException(response()->json([
                    'error' => 'INVALID_COMPARE_METRIC',
                    'message' => $candidate === $normalizedMetric
                        ? 'Metrik pembanding tidak boleh sama dengan metrik utama.'
                        : "Metrik pembanding '{$compareRaw}' tidak dikenali dalam registry.",
                ], Response::HTTP_UNPROCESSABLE_ENTITY));
            }
            $compareKey = $candidate;
        }

        $preset = $this->normalizePreset($rawFilters);
        $phase = $this->normalizePhase((string) ($rawFilters['phase'] ?? 'ALL'));
        $sessionFilter = trim((string) ($rawFilters['session_id'] ?? ''));
        $bootFilter = isset($rawFilters['boot']) && $rawFilters['boot'] !== '' && $rawFilters['boot'] !== null
            ? (int) $rawFilters['boot']
            : null;
        $minVal = isset($rawFilters['min_val']) && $rawFilters['min_val'] !== '' && $rawFilters['min_val'] !== null
            ? (float) $rawFilters['min_val']
            : null;
        $maxVal = isset($rawFilters['max_val']) && $rawFilters['max_val'] !== '' && $rawFilters['max_val'] !== null
            ? (float) $rawFilters['max_val']
            : null;
        $anomalyOnly = filter_var($rawFilters['anomaly_only'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $search = trim((string) ($rawFilters['search'] ?? ''));
        $sort = strtolower(trim((string) ($rawFilters['sort'] ?? 'desc'))) === 'asc' ? 'asc' : 'desc';

        $window = $this->resolveDateWindow($resolvedUnitId, $preset, $rawFilters);
        $windowFrames = $this->fetchNormalizedFrames($resolvedUnitId, $window['from'], $window['to'], $maxRows);
        $sessionResult = $this->timelapseService->detectSessions($windowFrames);
        $contextFrames = $this->applyContextFilters(
            $windowFrames,
            $phase,
            $sessionFilter,
            $sessionResult['frame_session_map'],
            $bootFilter
        );

        $decimals = (int) ($metricMeta['decimals'] ?? 2);
        $prevValue = null;
        $searchLower = mb_strtolower($search);
        $rows = [];

        foreach ($contextFrames as $f) {
            $val = ObdMetricRegistry::normalizeValue($normalizedMetric, $f[$normalizedMetric] ?? 0);
            $delta = $prevValue !== null ? round($val - $prevValue, $decimals) : null;
            $prevValue = $val;
            $compareVal = $compareKey !== null
                ? ObdMetricRegistry::normalizeValue($compareKey, $f[$compareKey] ?? 0)
                : null;
            $isAnomaly = ObdMetricRegistry::isAnomaly($normalizedMetric, $val, (bool) $f['engine_on'], $unitCritV);

            if ($minVal !== null && $val < $minVal) {
                continue;
            }
            if ($maxVal !== null && $val > $maxVal) {
                continue;
            }
            if ($anomalyOnly && ! $isAnomaly) {
                continue;
            }
            if ($searchLower !== '') {
                $haystack = mb_strtolower("{$f['seq']} {$f['boot']} {$f['dtc']} {$f['created_at']}");
                if (! str_contains($haystack, $searchLower)) {
                    continue;
                }
            }

            $rows[] = [
                'created_at' => $f['created_at'],
                'ts_epoch' => $f['ts_epoch'],
                'boot' => $f['boot'],
                'seq' => $f['seq'],
                'engine_on' => (bool) $f['engine_on'],
                'can_ok' => (bool) $f['can_ok'],
                'value' => $val,
                'delta' => $delta,
                'compare_value' => $compareVal,
                'is_anomaly' => $isAnomaly,
                'mil_on' => (bool) $f['mil_on'],
                'dtc_cnt' => (int) $f['dtc_cnt'],
                'dtc' => (string) $f['dtc'],
                'net_zone' => (string) $f['net_zone'],
                'buffer_used' => (int) $f['buffer_used'],
            ];
        }

        if ($sort === 'desc') {
            $rows = array_reverse($rows);
        }

        return [
            'unit_id' => $resolvedUnitId,
            'compare_key' => $compareKey,
            'rows' => $rows,
        ];
    }

    /**
     * @param  array<string, mixed>  $rawFilters
     */
    private function normalizePreset(array $rawFilters): string
    {
        $raw = strtoupper(trim((string) ($rawFilters['preset'] ?? '')));
        if (in_array($raw, ['TODAY', '7D', '30D', 'CUSTOM', 'ALL'], true)) {
            return $raw;
        }
        if (trim((string) ($rawFilters['from'] ?? '')) !== '' || trim((string) ($rawFilters['to'] ?? '')) !== '') {
            return 'CUSTOM';
        }

        return 'ALL';
    }

    private function normalizePhase(string $phase): string
    {
        $up = strtoupper(trim($phase));

        return in_array($up, ['ALL', 'ENGINE_ON', 'STANDBY', 'DTC_ONLY'], true) ? $up : 'ALL';
    }

    /**
     * @param  array<string, mixed>  $rawFilters
     * @return array{preset: string, from: string|null, to: string|null, auto_windowed: bool}
     */
    private function resolveDateWindow(string $unitId, string $preset, array $rawFilters): array
    {
        $now = now('Asia/Jakarta');

        if ($preset === 'TODAY') {
            return [
                'preset' => 'TODAY',
                'from' => $now->copy()->startOfDay()->format('Y-m-d H:i:s'),
                'to' => $now->copy()->endOfDay()->format('Y-m-d H:i:s'),
                'auto_windowed' => false,
            ];
        }

        if ($preset === '7D') {
            return [
                'preset' => '7D',
                'from' => $now->copy()->subDays(6)->startOfDay()->format('Y-m-d H:i:s'),
                'to' => $now->copy()->endOfDay()->format('Y-m-d H:i:s'),
                'auto_windowed' => false,
            ];
        }

        if ($preset === '30D') {
            return [
                'preset' => '30D',
                'from' => $now->copy()->subDays(29)->startOfDay()->format('Y-m-d H:i:s'),
                'to' => $now->copy()->endOfDay()->format('Y-m-d H:i:s'),
                'auto_windowed' => false,
            ];
        }

        if ($preset === 'CUSTOM') {
            return [
                'preset' => 'CUSTOM',
                'from' => $this->timelapseService->parseBoundary(trim((string) ($rawFilters['from'] ?? '')), isStart: true),
                'to' => $this->timelapseService->parseBoundary(trim((string) ($rawFilters['to'] ?? '')), isStart: false),
                'auto_windowed' => false,
            ];
        }

        // ALL: auto-window ke 7 hari terakhir dari rekaman terbaru bila > 5000 baris
        $totalCount = TelemetryLog::query()->where('unit_id', $unitId)->count();
        if ($totalCount > self::AUTO_WINDOW_ROW_THRESHOLD) {
            $newest = TelemetryLog::query()
                ->where('unit_id', $unitId)
                ->orderByDesc('created_at')
                ->value('created_at');
            if ($newest) {
                $toCarbon = Carbon::parse($newest, 'Asia/Jakarta');
                $fromCarbon = $toCarbon->copy()->subDays(self::AUTO_WINDOW_DAYS);

                return [
                    'preset' => 'ALL',
                    'from' => $fromCarbon->format('Y-m-d H:i:s'),
                    'to' => $toCarbon->format('Y-m-d H:i:s'),
                    'auto_windowed' => true,
                ];
            }
        }

        return [
            'preset' => 'ALL',
            'from' => null,
            'to' => null,
            'auto_windowed' => false,
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function fetchNormalizedFrames(string $unitId, ?string $from, ?string $to, ?int $limit): array
    {
        $query = TelemetryLog::query()->where('unit_id', $unitId);
        if ($from !== null) {
            $query->where('created_at', '>=', $from);
        }
        if ($to !== null) {
            $query->where('created_at', '<=', $to);
        }

        $query->orderBy('created_at')
            ->orderBy('boot')
            ->orderBy('seq')
            ->orderBy('id');

        if ($limit !== null && $limit > 0) {
            $query->limit($limit);
        }

        $rows = $query->get();
        $frames = [];
        foreach ($rows as $row) {
            $frames[] = $this->timelapseService->normalizeFrame($row, $unitId);
        }

        return $frames;
    }

    /**
     * @param  list<array<string, mixed>>  $frames
     * @param  array<int, string>  $frameSessionMap
     * @return list<array<string, mixed>>
     */
    private function applyContextFilters(
        array $frames,
        string $phase,
        string $sessionFilter,
        array $frameSessionMap,
        ?int $bootFilter = null,
    ): array {
        return array_values(array_filter(
            $frames,
            function (array $f) use ($phase, $sessionFilter, $frameSessionMap, $bootFilter): bool {
                if ($bootFilter !== null && (int) $f['boot'] !== $bootFilter) {
                    return false;
                }
                if ($sessionFilter !== '') {
                    $sid = $frameSessionMap[$f['id']] ?? null;
                    if ($sid !== $sessionFilter) {
                        return false;
                    }
                }

                return match ($phase) {
                    'ENGINE_ON' => $f['engine_on'] === true,
                    'STANDBY' => $f['engine_on'] === false,
                    'DTC_ONLY' => $this->frameHasDtc($f),
                    default => true,
                };
            }
        ));
    }

    /**
     * @param  array<string, mixed>  $frame
     */
    private function frameHasDtc(array $frame): bool
    {
        return ((int) ($frame['dtc_cnt'] ?? 0)) > 0
            || ! empty($frame['mil_on'])
            || (($frame['dtc'] ?? '') !== '' && ($frame['dtc'] ?? 'NONE') !== 'NONE');
    }

    /**
     * @param  array<string, mixed>  $meta
     */
    private function resolveMetricStatus(array $meta, int $nonZeroCount, int $anomalyCount): string
    {
        if ($anomalyCount > 0) {
            return 'ANOMALY';
        }
        if ($nonZeroCount > 0) {
            return 'ACTIVE';
        }
        if (($meta['zero_kind'] ?? null) === 'STATIONARY') {
            return 'ZERO_STATIONARY';
        }

        return 'ZERO_OR_UNSUPPORTED';
    }

    /**
     * @param  list<float>  $values
     * @return list<float>
     */
    private function buildSparkline(array $values): array
    {
        $total = count($values);
        if ($total === 0) {
            return [];
        }
        if ($total <= self::SPARKLINE_LIMIT) {
            return array_values($values);
        }

        $out = [];
        $step = ($total - 1) / (self::SPARKLINE_LIMIT - 1);
        for ($i = 0; $i < self::SPARKLINE_LIMIT; $i++) {
            $idx = (int) round($i * $step);
            $out[] = $values[min($total - 1, max(0, $idx))];
        }

        return $out;
    }

    /**
     * @param  list<float>  $values
     */
    private function computePercentile(array $values, float $p, int $decimals): float
    {
        $count = count($values);
        if ($count === 0) {
            return 0.0;
        }
        sort($values);
        $pos = ($count - 1) * $p;
        $low = (int) floor($pos);
        $high = (int) ceil($pos);
        if ($low === $high) {
            return round($values[$low], $decimals);
        }
        $frac = $pos - $low;

        return round($values[$low] + ($values[$high] - $values[$low]) * $frac, $decimals);
    }

    /**
     * Downsample peak- & anomaly-preserving khusus grafik fokus + pembanding opsional.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    private function downsampleChartSeries(array $rows, int $maxPoints, bool $hasCompare): array
    {
        $total = count($rows);
        if ($total <= $maxPoints || $total <= 2) {
            return $rows;
        }

        $pinned = [0 => true, $total - 1 => true];
        $minIdx = 0;
        $maxIdx = 0;
        $cmpMinIdx = 0;
        $cmpMaxIdx = 0;

        for ($i = 0; $i < $total; $i++) {
            $r = $rows[$i];
            if ($r['value'] < $rows[$minIdx]['value']) {
                $minIdx = $i;
            }
            if ($r['value'] > $rows[$maxIdx]['value']) {
                $maxIdx = $i;
            }
            if ($hasCompare && $r['compare_value'] !== null) {
                if ($rows[$cmpMinIdx]['compare_value'] === null || $r['compare_value'] < $rows[$cmpMinIdx]['compare_value']) {
                    $cmpMinIdx = $i;
                }
                if ($rows[$cmpMaxIdx]['compare_value'] === null || $r['compare_value'] > $rows[$cmpMaxIdx]['compare_value']) {
                    $cmpMaxIdx = $i;
                }
            }
            if ($i > 0 && $r['engine_on'] !== $rows[$i - 1]['engine_on']) {
                $pinned[$i - 1] = true;
                $pinned[$i] = true;
            }
        }

        $pinned[$minIdx] = true;
        $pinned[$maxIdx] = true;
        if ($hasCompare) {
            $pinned[$cmpMinIdx] = true;
            $pinned[$cmpMaxIdx] = true;
        }

        $special = [];
        for ($i = 0; $i < $total; $i++) {
            if (($rows[$i]['is_anomaly'] || $rows[$i]['has_dtc']) && ! isset($pinned[$i])) {
                $special[] = $i;
            }
        }

        $remaining = max(0, $maxPoints - count($pinned));
        if ($remaining > 0 && count($special) > 0) {
            if (count($special) <= $remaining) {
                foreach ($special as $idx) {
                    $pinned[$idx] = true;
                }
            } else {
                $step = (count($special) - 1) / max(1, $remaining - 1);
                for ($k = 0; $k < $remaining; $k++) {
                    $pos = $remaining === 1 ? 0 : (int) round($k * $step);
                    $pinned[$special[min(count($special) - 1, max(0, $pos))]] = true;
                }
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

        if (count($indices) > $maxPoints) {
            $mustKeep = array_unique([0, $total - 1, $minIdx, $maxIdx]);
            $kept = array_fill_keys($mustKeep, true);
            $extraBudget = max(0, $maxPoints - count($kept));
            $candidates = array_values(array_filter($indices, static fn (int $idx) => ! isset($kept[$idx])));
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

        return array_values(array_map(static fn (int $idx) => $rows[$idx], $indices));
    }

    /**
     * @return array<string, mixed>
     */
    private function formatUnitPayload(Vehicle $vehicle, ?NodeConfig $config): array
    {
        return [
            'unit_id' => (string) $vehicle->unit_id,
            'bay' => (string) $vehicle->bay,
            'model' => (string) $vehicle->model,
            'trim' => (string) $vehicle->trim,
            'vin' => (string) ($vehicle->vin ?? ''),
            'branch_id' => $vehicle->branch_id !== null ? (int) $vehicle->branch_id : null,
            'crit_v' => $config ? (float) $config->crit_v : ObdMetricRegistry::DEFAULT_CRIT_V,
            'cal_slope' => $config ? (float) $config->cal_slope : 0.0047037,
            'cal_offset' => $config ? (float) $config->cal_offset : 0.1600,
        ];
    }
}
