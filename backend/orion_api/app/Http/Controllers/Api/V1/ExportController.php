<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\MaintenanceTicket;
use App\Models\NodeConfig;
use App\Models\SystemEvent;
use App\Models\TelemetryLog;
use App\Models\Vehicle;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

class ExportController extends Controller
{
    private const ONLINE_THRESHOLD_SEC = 10;

    private const CSV_COLUMNS = [
        'id', 'unit_id', 'seq', 'boot', 'ts_epoch', 'created_at',
        'v_bat', 'adc_raw_mv', 'rtc_temp_c', 'shunt_sleep_ua',
        'engine_on', 'crit_alert', 'rpm', 'temp_c', 'dtc_cnt', 'dtc',
        'rssi', 'sleep_cfg', 'buffer_used', 'can_ok', 'net_zone', 'sync_ssid',
        'active_ms', 'daily_mah', 'speed_kmh', 'iat_c', 'map_kpa',
        'load_pct', 'tps_pct', 'ign_deg', 'maf_gs', 'run_time_s',
        'fuel_pct', 'fuel_rate_lh', 'o2_v', 'stft_pct', 'mil_on',
        'ecu_v', 'dist_clr_km',
    ];

    private const NUMERIC_CSV_COLUMNS = [
        'id', 'seq', 'boot', 'ts_epoch', 'v_bat', 'adc_raw_mv', 'rtc_temp_c',
        'shunt_sleep_ua', 'engine_on', 'crit_alert', 'rpm', 'temp_c', 'dtc_cnt',
        'rssi', 'sleep_cfg', 'buffer_used', 'can_ok', 'active_ms', 'daily_mah',
        'speed_kmh', 'iat_c', 'map_kpa', 'load_pct', 'tps_pct', 'ign_deg',
        'maf_gs', 'run_time_s', 'fuel_pct', 'fuel_rate_lh', 'o2_v', 'stft_pct',
        'mil_on', 'ecu_v', 'dist_clr_km',
    ];

    public function csv(Request $request): Response
    {
        $filters = $this->parseFilters($request, defaultAllTimeLimit: 10000, maxLimit: 50000);
        $rows = $this->queryTelemetryRows($filters);

        $stream = fopen('php://temp', 'r+');
        fputcsv($stream, self::CSV_COLUMNS, ',', '"', '');

        foreach ($rows as $row) {
            $line = [];
            foreach (self::CSV_COLUMNS as $col) {
                $rawVal = $row[$col] ?? '';
                if (in_array($col, self::NUMERIC_CSV_COLUMNS, true)) {
                    $line[] = $rawVal;
                } else {
                    $line[] = $this->sanitizeCsvCell((string) $rawVal);
                }
            }
            fputcsv($stream, $line, ',', '"', '');
        }

        rewind($stream);
        $csvContent = stream_get_contents($stream) ?: '';
        fclose($stream);

        $filename = "ORION_TELEMETRY_{$filters['file_unit']}_{$filters['file_slug']}_".now()->format('Ymd_His').'.csv';

        return response($csvContent, 200, [
            'Content-Type' => 'text/csv; charset=utf-8',
            'Content-Disposition' => "attachment; filename=\"{$filename}\"",
            'Cache-Control' => 'no-store, no-cache, must-revalidate, max-age=0',
            'Pragma' => 'no-cache',
        ]);
    }

    public function excel(Request $request): Response
    {
        $filters = $this->parseFilters($request, defaultAllTimeLimit: 10000, maxLimit: 50000);
        $dateHuman = now()->format('Y-m-d H:i:s');

        $vehicleQuery = Vehicle::query()->orderBy('bay')->orderBy('unit_id');
        if (! $filters['is_all']) {
            $vehicleQuery->whereIn('unit_id', $filters['selected_ids']);
        }
        $vehicles = $vehicleQuery->get();

        $configs = NodeConfig::query()->get()->keyBy('unit_id');

        $bayMap = [];
        $summaryRows = [];

        foreach ($vehicles as $v) {
            $uid = (string) $v->unit_id;
            $bayMap[$uid] = (string) $v->bay;

            $latest = TelemetryLog::query()
                ->where('unit_id', $uid)
                ->orderByDesc('id')
                ->first();
            $hasLog = $latest !== null;

            $histRaw = TelemetryLog::query()
                ->where('unit_id', $uid)
                ->orderByDesc('id')
                ->limit(24)
                ->get(['v_bat', 'ts_epoch', 'created_at'])
                ->reverse()
                ->values();

            $histPts = [];
            $lastTs = 0;
            foreach ($histRaw as $r) {
                $createdTs = $r->created_at ? Carbon::parse($r->created_at)->getTimestamp() : 0;
                $ts = (int) ($r->ts_epoch ?? 0) > 0 ? (int) $r->ts_epoch : $createdTs;
                if ($ts <= $lastTs) {
                    $ts = $lastTs + 1;
                }
                $lastTs = $ts;
                $histPts[] = ['v' => (float) $r->v_bat, 'ts' => $ts];
            }

            $cfg = $configs->get($uid);
            $critV = $cfg ? (float) $cfg->crit_v : 11.80;
            $vBat = $hasLog ? (float) $latest->v_bat : (float) ($v->v_bat ?? 0.0);
            $rtcTempC = $hasLog ? (float) $latest->rtc_temp_c : (float) ($v->rtc_temp_c ?? 25.0);
            $dtc = $hasLog ? (string) ($latest->dtc ?? 'NONE') : 'BELUM ADA LOG';
            $dtcCnt = $hasLog ? (int) ($latest->dtc_cnt ?? 0) : 0;
            $sleepUa = $hasLog ? (int) ($latest->shunt_sleep_ua ?? 0) : 0;
            $engineOn = $hasLog && (bool) $latest->engine_on;
            $canOk = $hasLog ? (bool) ($latest->can_ok ?? true) : (bool) ($v->can_ok ?? true);

            $inYard = (bool) $v->in_yard;
            $netZone = (string) ($latest->net_zone ?? $v->net_zone ?? 'UNKNOWN');
            $syncSsid = trim((string) ($latest->sync_ssid ?? $v->sync_ssid ?? ''));
            $wifiLabel = $syncSsid !== '' ? "{$netZone} / {$syncSsid}" : $netZone;

            $lastSeenSec = $v->last_seen ? max(0, (int) Carbon::parse($v->last_seen)->diffInSeconds(now())) : 999999;
            $isLiveOnline = ($lastSeenSec <= self::ONLINE_THRESHOLD_SEC) && ($inYard || $netZone === 'TECH_HOTSPOT');
            if ($isLiveOnline) {
                $connectionBadge = $netZone === 'TECH_HOTSPOT' ? 'LIVE / TECH HOTSPOT' : 'LIVE / ONLINE';
            } else {
                $connectionBadge = $inYard ? 'OFFLINE / DEEP SLEEP' : 'OFFLINE / OUT OF YARD';
            }
            $lastSeenStr = $v->last_seen ? Carbon::parse($v->last_seen)->format('Y-m-d H:i:s') : 'BELUM SINKRON';

            $pred = $this->computeBatteryForecast($histPts, $vBat, $critV, $engineOn, $rtcTempC);

            if (! $hasLog) {
                $dtcCanText = 'BELUM ADA LOG';
                $pdiVerdict = 'PDI HOLD (BELUM ADA LOG)';
                $pdiTone = 'warn';
                $forecastText = 'Menunggu Log Pertama';
            } else {
                $dtcHasCode = ($dtc !== 'NONE' && $dtc !== '');
                $dtcCanText = ($dtcHasCode || $dtcCnt > 0)
                    ? "{$dtc} ({$dtcCnt}) · ".($canOk ? 'CAN OK' : 'CAN FAULT')
                    : ($canOk ? 'NONE · CAN OK (500 kbps)' : 'NONE · CAN FAULT');

                $pdiPassed = ($vBat >= 12.20 && $dtcCnt === 0 && ! $dtcHasCode && $sleepUa <= 500 && $canOk);
                $pdiVerdict = $pdiPassed ? 'PDI PASSED' : 'PDI HOLD / ACTION REQUIRED';
                if ($vBat < $critV || $dtcHasCode || ! $canOk) {
                    $pdiTone = 'crit';
                } elseif (! $pdiPassed || $vBat < 12.20) {
                    $pdiTone = 'warn';
                } else {
                    $pdiTone = 'pass';
                }
                $forecastText = $pred['status'];
            }

            $summaryRows[] = [
                'bay' => (string) $v->bay,
                'unit_id' => $uid,
                'model_trim' => trim("{$v->model} {$v->trim}"),
                'connection' => $connectionBadge,
                'is_online' => $isLiveOnline,
                'last_seen' => $lastSeenStr,
                'wifi_label' => $wifiLabel,
                'v_bat' => $vBat,
                'compensated_v25' => $pred['compensated_v25'],
                'soc_percent' => $pred['soc_percent'],
                'rtc_temp_c' => $rtcTempC,
                'thermal_factor' => $pred['thermal_factor'],
                'sleep_ua' => $sleepUa,
                'slope_v_day' => $pred['slope_v_day'],
                'forecast' => $forecastText,
                'dtc_can' => $dtcCanText,
                'pdi_verdict' => $pdiVerdict,
                'pdi_tone' => $pdiTone,
                'has_log' => $hasLog,
            ];
        }

        $logRows = $this->queryTelemetryRows($filters);

        $ticketQuery = MaintenanceTicket::query()->orderByDesc('id')->limit(500);
        if (! $filters['is_all']) {
            $ticketQuery->whereIn('unit_id', $filters['selected_ids']);
        }
        if ($filters['start_dt'] !== null && $filters['end_dt'] !== null) {
            $ticketQuery->whereBetween('updated_at', [$filters['start_dt'], $filters['end_dt']]);
        }
        $ticketRows = $ticketQuery->get();

        $auditQuery = SystemEvent::query()->orderByDesc('id')->limit(500);
        if (! $filters['is_all']) {
            $auditQuery->whereIn('unit_id', $filters['selected_ids']);
        }
        if ($filters['start_dt'] !== null && $filters['end_dt'] !== null) {
            $auditQuery->whereBetween('created_at', [$filters['start_dt'], $filters['end_dt']]);
        }
        $auditRows = $auditQuery->get();

        $sheet3Records = [];
        foreach ($ticketRows as $tk) {
            $st = strtoupper((string) $tk->status);
            $prio = $st === 'OPEN' ? 'HIGH' : ($st === 'IN_PROGRESS' ? 'MEDIUM' : 'NORMAL');
            $note = trim((string) ($tk->handover_note ?? ''));
            $detail = (string) $tk->issue_summary.($note !== '' ? ' | Handover: '.$note : '');
            $sheet3Records[] = [
                'category' => 'TIKET',
                'ref_id' => (string) $tk->ticket_code,
                'time' => $tk->updated_at ? Carbon::parse($tk->updated_at)->format('Y-m-d H:i:s') : '',
                'unit_id' => (string) $tk->unit_id,
                'bay' => (string) $tk->bay,
                'priority' => $prio,
                'status' => $st,
                'actor' => $tk->assigned_to ?: 'Unassigned',
                'detail' => $detail,
                'tone' => $st === 'OPEN' ? 'crit' : ($st === 'IN_PROGRESS' ? 'warn' : 'pass'),
            ];
        }
        foreach ($auditRows as $ev) {
            $sev = strtoupper((string) $ev->severity);
            $uid = (string) $ev->unit_id;
            $sheet3Records[] = [
                'category' => 'AUDIT',
                'ref_id' => 'EVT-'.str_pad((string) $ev->id, 4, '0', STR_PAD_LEFT),
                'time' => $ev->created_at ? Carbon::parse($ev->created_at)->format('Y-m-d H:i:s') : '',
                'unit_id' => $uid,
                'bay' => $bayMap[$uid] ?? '-',
                'priority' => $sev,
                'status' => (string) $ev->event_type,
                'actor' => 'ORION System / Operator',
                'detail' => (string) $ev->message,
                'tone' => $sev === 'CRITICAL' ? 'crit' : (in_array($sev, ['WARN', 'WARNING'], true) ? 'warn' : 'pass'),
            ];
        }

        $xml = $this->renderSpreadsheetXml($filters, $dateHuman, $summaryRows, $logRows, $sheet3Records, $configs);
        $filename = "ORION_TELEMETRY_REPORT_{$filters['file_unit']}_{$filters['file_slug']}_".now()->format('Ymd_His').'.xls';

        return response($xml, 200, [
            'Content-Type' => 'application/vnd.ms-excel; charset=utf-8',
            'Content-Disposition' => "attachment; filename=\"{$filename}\"",
            'Cache-Control' => 'no-store, no-cache, must-revalidate, max-age=0',
            'Pragma' => 'no-cache',
        ]);
    }

    /**
     * @return array{
     *   is_all: bool,
     *   selected_ids: list<string>,
     *   file_unit: string,
     *   unit_label: string,
     *   period: string,
     *   period_label: string,
     *   resolution: string,
     *   resolution_label: string,
     *   start_dt: string|null,
     *   end_dt: string|null,
     *   file_slug: string,
     *   limit: int
     * }
     */
    private function parseFilters(Request $request, int $defaultAllTimeLimit, int $maxLimit): array
    {
        $rawUnit = trim((string) $request->query('unit_id', ''));
        $isAll = ($rawUnit === '' || strtoupper($rawUnit) === 'ALL');
        $selectedIds = [];
        if (! $isAll) {
            foreach (explode(',', $rawUnit) as $part) {
                $cleanId = preg_replace('/[^A-Za-z0-9_-]/', '', trim($part)) ?? '';
                if ($cleanId !== '' && strtoupper($cleanId) !== 'ALL') {
                    $selectedIds[] = $cleanId;
                }
            }
            $selectedIds = array_values(array_unique($selectedIds));
            if ($selectedIds === []) {
                $isAll = true;
            }
        }

        if ($isAll) {
            $fileUnit = 'ALL_FLEET';
            $unitLabel = 'SELURUH ARMADA';
        } elseif (count($selectedIds) === 1) {
            $fileUnit = $selectedIds[0];
            $unitLabel = $selectedIds[0];
        } else {
            $fileUnit = 'FILTERED_'.count($selectedIds).'UNITS';
            $unitLabel = count($selectedIds).' UNIT ('.implode(', ', $selectedIds).')';
        }

        $rawPeriod = strtoupper(trim((string) $request->query('period', 'ALL_TIME')));
        $period = in_array($rawPeriod, ['DAILY', '7_DAYS', 'MONTHLY', 'YEARLY', 'CUSTOM', 'ALL_TIME'], true)
            ? $rawPeriod
            : 'ALL_TIME';

        $rawRes = strtoupper(trim((string) $request->query('resolution', 'RAW')));
        $resolution = in_array($rawRes, ['RAW', 'HOURLY', 'DAILY_SUMMARY'], true) ? $rawRes : 'RAW';
        $resolutionLabel = match ($resolution) {
            'HOURLY' => 'RINGKASAN PER JAM',
            'DAILY_SUMMARY' => 'RINGKASAN PER HARI',
            default => 'DATA MENTAH (RAW)',
        };

        $startDt = null;
        $endDt = null;
        $fileSlug = 'ALL_TIME';
        $periodLabel = 'SELURUH RIWAYAT';

        if ($period === 'DAILY') {
            $rawDate = trim((string) $request->query('date', ''));
            $d = preg_match('/^\d{4}-\d{2}-\d{2}$/', $rawDate) ? $rawDate : now()->format('Y-m-d');
            $startDt = "{$d} 00:00:00";
            $endDt = "{$d} 23:59:59";
            $fileSlug = "HARIAN_{$d}";
            $periodLabel = "HARIAN ({$d})";
        } elseif ($period === '7_DAYS') {
            $startD = now()->subDays(6)->format('Y-m-d');
            $endD = now()->format('Y-m-d');
            $startDt = "{$startD} 00:00:00";
            $endDt = "{$endD} 23:59:59";
            $fileSlug = "7HARI_{$endD}";
            $periodLabel = "7 HARI TERAKHIR ({$startD} s/d {$endD})";
        } elseif ($period === 'MONTHLY') {
            $rawMonth = trim((string) $request->query('month', ''));
            $ym = preg_match('/^\d{4}-\d{2}$/', $rawMonth) ? $rawMonth : now()->format('Y-m');
            $lastDay = Carbon::createFromFormat('Y-m-d', "{$ym}-01")->endOfMonth()->format('Y-m-d');
            $startDt = "{$ym}-01 00:00:00";
            $endDt = "{$lastDay} 23:59:59";
            $fileSlug = "BULANAN_{$ym}";
            $periodLabel = "BULANAN ({$ym})";
        } elseif ($period === 'YEARLY') {
            $rawYear = trim((string) $request->query('year', ''));
            $y = preg_match('/^\d{4}$/', $rawYear) ? $rawYear : now()->format('Y');
            $startDt = "{$y}-01-01 00:00:00";
            $endDt = "{$y}-12-31 23:59:59";
            $fileSlug = "TAHUNAN_{$y}";
            $periodLabel = "TAHUNAN ({$y})";
        } elseif ($period === 'CUSTOM') {
            $rawStart = trim((string) $request->query('start_date', ''));
            $rawEnd = trim((string) $request->query('end_date', ''));
            $s = preg_match('/^\d{4}-\d{2}-\d{2}$/', $rawStart) ? $rawStart : now()->format('Y-m-d');
            $e = preg_match('/^\d{4}-\d{2}-\d{2}$/', $rawEnd) ? $rawEnd : $s;
            if ($e < $s) {
                [$s, $e] = [$e, $s];
            }
            $startDt = "{$s} 00:00:00";
            $endDt = "{$e} 23:59:59";
            $fileSlug = "RENTANG_{$s}_{$e}";
            $periodLabel = "RENTANG ({$s} s/d {$e})";
        }

        $rawLimit = (int) $request->query('limit', 0);
        if ($rawLimit <= 0) {
            $limit = $period !== 'ALL_TIME' ? $maxLimit : $defaultAllTimeLimit;
        } else {
            $limit = max(1, min($maxLimit, $rawLimit));
        }

        return [
            'is_all' => $isAll,
            'selected_ids' => $selectedIds,
            'file_unit' => $fileUnit,
            'unit_label' => $unitLabel,
            'period' => $period,
            'period_label' => $periodLabel,
            'resolution' => $resolution,
            'resolution_label' => $resolutionLabel,
            'start_dt' => $startDt,
            'end_dt' => $endDt,
            'file_slug' => $fileSlug,
            'limit' => $limit,
        ];
    }

    /**
     * Queries telemetry_logs through Eloquent so BelongsToBranch global scope is always applied.
     *
     * @param  array<string, mixed>  $filters
     * @return list<array<string, mixed>>
     */
    private function queryTelemetryRows(array $filters): array
    {
        $query = TelemetryLog::query();
        if (! $filters['is_all']) {
            $query->whereIn('unit_id', $filters['selected_ids']);
        }
        if ($filters['start_dt'] !== null && $filters['end_dt'] !== null) {
            $query->whereBetween('created_at', [$filters['start_dt'], $filters['end_dt']]);
        }

        $rawLimit = $filters['resolution'] === 'RAW'
            ? (int) $filters['limit']
            : min(50000, max((int) $filters['limit'] * 10, 5000));

        $records = $query->orderByDesc('id')->limit($rawLimit)->get();

        if ($filters['resolution'] === 'RAW') {
            return $records->map(function (TelemetryLog $r): array {
                return [
                    'id' => (int) $r->id,
                    'unit_id' => (string) $r->unit_id,
                    'seq' => (int) $r->seq,
                    'boot' => (int) $r->boot,
                    'ts_epoch' => (int) ($r->ts_epoch ?? 0),
                    'created_at' => $r->created_at ? Carbon::parse($r->created_at)->format('Y-m-d H:i:s') : '',
                    'v_bat' => round((float) $r->v_bat, 2),
                    'adc_raw_mv' => (int) ($r->adc_raw_mv ?? 0),
                    'rtc_temp_c' => round((float) ($r->rtc_temp_c ?? 25.0), 1),
                    'shunt_sleep_ua' => (int) ($r->shunt_sleep_ua ?? 0),
                    'engine_on' => $r->engine_on ? 1 : 0,
                    'crit_alert' => $r->crit_alert ? 1 : 0,
                    'rpm' => (int) ($r->rpm ?? 0),
                    'temp_c' => (int) ($r->temp_c ?? 0),
                    'dtc_cnt' => (int) ($r->dtc_cnt ?? 0),
                    'dtc' => (string) ($r->dtc ?: 'NONE'),
                    'rssi' => (int) ($r->rssi ?? 0),
                    'sleep_cfg' => (int) ($r->sleep_cfg ?? 300),
                    'buffer_used' => (int) ($r->buffer_used ?? 0),
                    'can_ok' => ($r->can_ok ?? true) ? 1 : 0,
                    'net_zone' => (string) ($r->net_zone ?: 'YARD'),
                    'sync_ssid' => (string) ($r->sync_ssid ?? ''),
                    'active_ms' => (int) ($r->active_ms ?? 0),
                    'daily_mah' => round((float) ($r->daily_mah ?? 0), 2),
                    'speed_kmh' => (int) ($r->speed_kmh ?? 0),
                    'iat_c' => (int) ($r->iat_c ?? 0),
                    'map_kpa' => (int) ($r->map_kpa ?? 0),
                    'load_pct' => round((float) ($r->load_pct ?? 0), 1),
                    'tps_pct' => round((float) ($r->tps_pct ?? 0), 1),
                    'ign_deg' => round((float) ($r->ign_deg ?? 0), 1),
                    'maf_gs' => round((float) ($r->maf_gs ?? 0), 2),
                    'run_time_s' => (int) ($r->run_time_s ?? 0),
                    'fuel_pct' => round((float) ($r->fuel_pct ?? 0), 1),
                    'fuel_rate_lh' => round((float) ($r->fuel_rate_lh ?? 0), 2),
                    'o2_v' => round((float) ($r->o2_v ?? 0), 2),
                    'stft_pct' => round((float) ($r->stft_pct ?? 0), 1),
                    'mil_on' => $r->mil_on ? 1 : 0,
                    'ecu_v' => round((float) ($r->ecu_v ?? 0), 2),
                    'dist_clr_km' => (int) ($r->dist_clr_km ?? 0),
                ];
            })->all();
        }

        // Portable HOURLY / DAILY_SUMMARY bucketing in PHP (works identically on SQLite & MySQL)
        $format = $filters['resolution'] === 'HOURLY' ? 'Y-m-d H:00:00' : 'Y-m-d';
        $groups = [];
        foreach ($records as $r) {
            $bucket = $r->created_at ? Carbon::parse($r->created_at)->format($format) : 'unknown';
            $key = $r->unit_id.'|'.$bucket;
            $groups[$key][] = $r;
        }

        $aggregated = [];
        foreach ($groups as $items) {
            $count = count($items);
            /** @var TelemetryLog $first */
            $first = $items[0];
            $bucket = $first->created_at ? Carbon::parse($first->created_at)->format($format) : '';
            $dtcNonNone = collect($items)->pluck('dtc')->filter(fn ($d) => $d && $d !== 'NONE')->first();

            $avg = fn (callable $fn) => array_sum(array_map($fn, $items)) / $count;

            $aggregated[] = [
                'id' => max(array_map(fn ($i) => (int) $i->id, $items)),
                'unit_id' => (string) $first->unit_id,
                'seq' => max(array_map(fn ($i) => (int) $i->seq, $items)),
                'boot' => max(array_map(fn ($i) => (int) $i->boot, $items)),
                'ts_epoch' => max(array_map(fn ($i) => (int) ($i->ts_epoch ?? 0), $items)),
                'created_at' => $bucket,
                'v_bat' => round($avg(fn ($i) => (float) $i->v_bat), 2),
                'adc_raw_mv' => (int) round($avg(fn ($i) => (float) ($i->adc_raw_mv ?? 0))),
                'rtc_temp_c' => round($avg(fn ($i) => (float) ($i->rtc_temp_c ?? 25.0)), 1),
                'shunt_sleep_ua' => (int) round($avg(fn ($i) => (float) ($i->shunt_sleep_ua ?? 0))),
                'engine_on' => max(array_map(fn ($i) => $i->engine_on ? 1 : 0, $items)),
                'crit_alert' => max(array_map(fn ($i) => $i->crit_alert ? 1 : 0, $items)),
                'rpm' => (int) round($avg(fn ($i) => max(0, (int) ($i->rpm ?? 0)))),
                'temp_c' => (int) round($avg(fn ($i) => (int) ($i->temp_c ?? -99) > -40 ? (int) $i->temp_c : 0)),
                'dtc_cnt' => max(array_map(fn ($i) => (int) ($i->dtc_cnt ?? 0), $items)),
                'dtc' => (string) ($dtcNonNone ?: 'NONE'),
                'rssi' => (int) round($avg(fn ($i) => (float) ($i->rssi ?? 0))),
                'sleep_cfg' => max(array_map(fn ($i) => (int) ($i->sleep_cfg ?? 300), $items)),
                'buffer_used' => max(array_map(fn ($i) => (int) ($i->buffer_used ?? 0), $items)),
                'can_ok' => min(array_map(fn ($i) => ($i->can_ok ?? true) ? 1 : 0, $items)),
                'net_zone' => (string) ($first->net_zone ?: 'YARD'),
                'sync_ssid' => (string) ($first->sync_ssid ?? ''),
                'active_ms' => (int) round($avg(fn ($i) => (float) ($i->active_ms ?? 0))),
                'daily_mah' => round(max(array_map(fn ($i) => (float) ($i->daily_mah ?? 0), $items)), 2),
                'speed_kmh' => max(array_map(fn ($i) => (int) ($i->speed_kmh ?? 0), $items)),
                'iat_c' => (int) round($avg(fn ($i) => (float) ($i->iat_c ?? 0))),
                'map_kpa' => (int) round($avg(fn ($i) => (float) ($i->map_kpa ?? 0))),
                'load_pct' => round($avg(fn ($i) => (float) ($i->load_pct ?? 0)), 1),
                'tps_pct' => round($avg(fn ($i) => (float) ($i->tps_pct ?? 0)), 1),
                'ign_deg' => round($avg(fn ($i) => (float) ($i->ign_deg ?? 0)), 1),
                'maf_gs' => round($avg(fn ($i) => (float) ($i->maf_gs ?? 0)), 2),
                'run_time_s' => max(array_map(fn ($i) => (int) ($i->run_time_s ?? 0), $items)),
                'fuel_pct' => round($avg(fn ($i) => (float) ($i->fuel_pct ?? 0)), 1),
                'fuel_rate_lh' => round($avg(fn ($i) => (float) ($i->fuel_rate_lh ?? 0)), 2),
                'o2_v' => round($avg(fn ($i) => (float) ($i->o2_v ?? 0)), 2),
                'stft_pct' => round($avg(fn ($i) => (float) ($i->stft_pct ?? 0)), 1),
                'mil_on' => max(array_map(fn ($i) => $i->mil_on ? 1 : 0, $items)),
                'ecu_v' => round($avg(fn ($i) => (float) ($i->ecu_v ?? 0)), 2),
                'dist_clr_km' => max(array_map(fn ($i) => (int) ($i->dist_clr_km ?? 0), $items)),
            ];
        }

        usort($aggregated, fn (array $a, array $b): int => $b['id'] <=> $a['id']);

        return array_slice($aggregated, 0, (int) $filters['limit']);
    }

    private function sanitizeCsvCell(string $value): string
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

    /**
     * @param  list<array{v: float, ts: int}>  $chronologicalLogs
     * @return array<string, mixed>
     */
    private function computeBatteryForecast(
        array $chronologicalLogs,
        float $currentV,
        float $critV,
        bool $engineOn,
        float $rtcTempC = 25.0
    ): array {
        $compensatedV25 = round($currentV + 0.018 * (25.0 - $rtcTempC), 2);
        $socPercent = ($engineOn || $currentV >= 13.5)
            ? 100
            : (int) round(max(0.0, min(100.0, (($compensatedV25 - 11.6) / (12.7 - 11.6)) * 100.0)));
        $thermalFactor = $rtcTempC > 25.0
            ? round(pow(2.0, max(0.0, $rtcTempC - 25.0) / 10.0), 2)
            : 1.0;

        $n = count($chronologicalLogs);
        $rawSlopeVPerHour = 0.0;
        if ($n >= 2) {
            $firstTs = $chronologicalLogs[0]['ts'];
            $lastTs = $chronologicalLogs[$n - 1]['ts'];
            $useReal = ($lastTs - $firstTs) >= 60;
            $xs = [];
            $ys = [];
            foreach ($chronologicalLogs as $i => $pt) {
                $xs[] = $useReal ? (($pt['ts'] - $firstTs) / 3600.0) : (float) $i;
                $ys[] = (float) $pt['v'];
            }
            $mx = array_sum($xs) / $n;
            $my = array_sum($ys) / $n;
            $sxy = 0.0;
            $sxx = 0.0;
            for ($i = 0; $i < $n; $i++) {
                $dx = $xs[$i] - $mx;
                $sxy += $dx * ($ys[$i] - $my);
                $sxx += $dx * $dx;
            }
            if ($sxx > 1e-12) {
                $rawSlopeVPerHour = $sxy / $sxx;
            }
        }

        $slopeMvPerHour = (int) round($rawSlopeVPerHour * 1000);
        $effectiveSlope = ($rawSlopeVPerHour < -0.002 && $rtcTempC > 30.0 && $thermalFactor > 1.0)
            ? ($rawSlopeVPerHour * $thermalFactor)
            : $rawSlopeVPerHour;
        $slopeVPerDay = round($effectiveSlope * 24.0, 3);

        if ($currentV <= $critV) {
            return [
                'slope_v_hour' => $rawSlopeVPerHour,
                'slope_mv_hour' => $slopeMvPerHour,
                'slope_v_day' => $slopeVPerDay,
                'ttc_hours' => 0.0,
                'status' => 'Critical Now (0.0h)',
                'tone' => 'crimson',
                'compensated_v25' => $compensatedV25,
                'soc_percent' => $socPercent,
                'thermal_factor' => $thermalFactor,
            ];
        }

        if ($engineOn || $rawSlopeVPerHour > 0.002) {
            $label = $slopeMvPerHour > 0 ? "+{$slopeMvPerHour} mV/h" : 'Alternator Active';

            return [
                'slope_v_hour' => $rawSlopeVPerHour,
                'slope_mv_hour' => $slopeMvPerHour,
                'slope_v_day' => $slopeVPerDay,
                'ttc_hours' => null,
                'status' => "Charging ({$label})",
                'tone' => 'emerald',
                'compensated_v25' => $compensatedV25,
                'soc_percent' => $socPercent,
                'thermal_factor' => $thermalFactor,
            ];
        }

        if ($rawSlopeVPerHour < -0.002) {
            $baseRawTtc = ($currentV - $critV) / abs($rawSlopeVPerHour);
            $adjusted = ($rtcTempC > 30.0 && $thermalFactor > 1.0) ? ($baseRawTtc / $thermalFactor) : $baseRawTtc;
            $ttcHours = round(max(0.1, $adjusted), 1);

            return [
                'slope_v_hour' => $rawSlopeVPerHour,
                'slope_mv_hour' => $slopeMvPerHour,
                'slope_v_day' => $slopeVPerDay,
                'ttc_hours' => $ttcHours,
                'status' => sprintf('Est. Critical in %.1fh (%d mV/h)', $ttcHours, $slopeMvPerHour),
                'tone' => $ttcHours <= 12.0 ? 'crimson' : ($ttcHours <= 36.0 ? 'amber' : 'emerald'),
                'compensated_v25' => $compensatedV25,
                'soc_percent' => $socPercent,
                'thermal_factor' => $thermalFactor,
            ];
        }

        return [
            'slope_v_hour' => $rawSlopeVPerHour,
            'slope_mv_hour' => $slopeMvPerHour,
            'slope_v_day' => $slopeVPerDay,
            'ttc_hours' => null,
            'status' => 'Stable (> 72h Safe)',
            'tone' => 'emerald',
            'compensated_v25' => $compensatedV25,
            'soc_percent' => $socPercent,
            'thermal_factor' => $thermalFactor,
        ];
    }

    /**
     * @param  array<string, mixed>  $filters
     * @param  list<array<string, mixed>>  $summaryRows
     * @param  list<array<string, mixed>>  $logRows
     * @param  list<array<string, mixed>>  $sheet3Records
     * @param  Collection<string, NodeConfig>  $configs
     */
    private function renderSpreadsheetXml(
        array $filters,
        string $dateHuman,
        array $summaryRows,
        array $logRows,
        array $sheet3Records,
        Collection $configs
    ): string {
        $out = [];
        $out[] = '<?xml version="1.0" encoding="UTF-8"?>';
        $out[] = '<?mso-application progid="Excel.Sheet"?>';
        $out[] = '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet" xmlns:html="http://www.w3.org/TR/REC-html40">';
        $out[] = ' <DocumentProperties xmlns="urn:schemas-microsoft-com:office:office"><Title>ORION Telemetry &amp; PDI Health Workbook</Title><Author>ORION Stock Yard Telemetry</Author><Created>'.$this->escXml(now()->toIso8601String()).'</Created></DocumentProperties>';
        $out[] = ' <ExcelWorkbook xmlns="urn:schemas-microsoft-com:office:excel"><ProtectStructure>False</ProtectStructure><ProtectWindows>False</ProtectWindows></ExcelWorkbook>';
        $out[] = ' <Styles>'
            .'<Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="10" ss:Color="#0F172A"/></Style>'
            .'<Style ss:ID="BannerTitle"><Alignment ss:Horizontal="Left" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="12" ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#0F172A" ss:Pattern="Solid"/></Style>'
            .'<Style ss:ID="BannerMeta"><Alignment ss:Horizontal="Left" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5" ss:Color="#334155"/><Interior ss:Color="#F8FAFC" ss:Pattern="Solid"/></Style>'
            .'<Style ss:ID="SectionHdr"><Alignment ss:Horizontal="Left" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#0F172A"/><Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/></Style>'
            .'<Style ss:ID="TblHdr"><Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/><Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#1E293B" ss:Pattern="Solid"/></Style>'
            .'<Style ss:ID="DataText"><Alignment ss:Horizontal="Left" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5" ss:Color="#0F172A"/></Style>'
            .'<Style ss:ID="DataCenter"><Alignment ss:Horizontal="Center" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5" ss:Color="#0F172A"/></Style>'
            .'<Style ss:ID="DataNum"><Alignment ss:Horizontal="Right" ss:Vertical="Center"/><Font ss:FontName="Consolas" ss:Size="9.5" ss:Color="#0F172A"/><NumberFormat ss:Format="0"/></Style>'
            .'<Style ss:ID="DataDec1"><Alignment ss:Horizontal="Right" ss:Vertical="Center"/><Font ss:FontName="Consolas" ss:Size="9.5" ss:Color="#0F172A"/><NumberFormat ss:Format="0.0"/></Style>'
            .'<Style ss:ID="DataDec2"><Alignment ss:Horizontal="Right" ss:Vertical="Center"/><Font ss:FontName="Consolas" ss:Size="9.5" ss:Color="#0F172A"/><NumberFormat ss:Format="0.00"/></Style>'
            .'<Style ss:ID="DataDec3"><Alignment ss:Horizontal="Right" ss:Vertical="Center"/><Font ss:FontName="Consolas" ss:Size="9.5" ss:Color="#0F172A"/><NumberFormat ss:Format="0.000"/></Style>'
            .'<Style ss:ID="DataDec6"><Alignment ss:Horizontal="Right" ss:Vertical="Center"/><Font ss:FontName="Consolas" ss:Size="9.5" ss:Color="#0F172A"/><NumberFormat ss:Format="0.000000"/></Style>'
            .'<Style ss:ID="StatusPass"><Alignment ss:Horizontal="Center" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#166534"/><Interior ss:Color="#DCFCE7" ss:Pattern="Solid"/></Style>'
            .'<Style ss:ID="StatusWarn"><Alignment ss:Horizontal="Center" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#92400E"/><Interior ss:Color="#FEF3C7" ss:Pattern="Solid"/></Style>'
            .'<Style ss:ID="StatusCrit"><Alignment ss:Horizontal="Center" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5" ss:Bold="1" ss:Color="#991B1B"/><Interior ss:Color="#FEE2E2" ss:Pattern="Solid"/></Style>'
            .'<Style ss:ID="StatusMuted"><Alignment ss:Horizontal="Center" ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="9.5" ss:Color="#475569"/><Interior ss:Color="#F1F5F9" ss:Pattern="Solid"/></Style>'
            .'</Styles>';

        // Sheet 1: 1_Ringkasan_PDI_Armada (16 columns)
        $s1Headers = [
            'Lokasi Bay', 'Unit ID', 'Model & Trim', 'Status Koneksi', 'Sinkronisasi Terakhir (WIB)',
            'Zona & SSID Wi-Fi', 'V_Bat Aktual (V)', 'V_OCV Komp 25C (V)', 'Estimasi SOC (%)',
            'Suhu RTC (C)', 'Faktor Arrhenius (x)', 'Arus Sleep (uA)', 'Laju Kuras OLS (V/Hari)',
            'Estimasi Habis / TTC', 'Status DTC & CAN', 'Keputusan PDI',
        ];
        $s1RowCount = 4 + max(1, count($summaryRows));
        $out[] = ' <Worksheet ss:Name="1_Ringkasan_PDI_Armada">';
        $out[] = '  <Table ss:ExpandedColumnCount="16" ss:ExpandedRowCount="'.$s1RowCount.'" x:FullColumns="1" x:FullRows="1">';
        $out[] = '   <Row ss:Height="26"><Cell ss:MergeAcross="15" ss:StyleID="BannerTitle"><Data ss:Type="String">ORION TELEMETRI &amp; DIGITAL TWIN DIPO STOCK YARD - LAPORAN EKSEKUTIF PDI &amp; KESEHATAN BATERAI</Data></Cell></Row>';
        $out[] = '   <Row ss:Height="20"><Cell ss:MergeAcross="15" ss:StyleID="BannerMeta"><Data ss:Type="String">'.$this->escXml("Waktu Ekspor (WIB): {$dateHuman} | Cakupan Filter: {$filters['unit_label']} | Periode: {$filters['period_label']} | Resolusi: {$filters['resolution_label']} | Total Unit: ".count($summaryRows)).'</Data></Cell></Row>';
        $out[] = '   <Row ss:Height="20"><Cell ss:MergeAcross="15" ss:StyleID="SectionHdr"><Data ss:Type="String">1. Ringkasan Eksekutif Kesehatan Baterai, Kompensasi Termal 25C, &amp; Kesiapan PDI Armada</Data></Cell></Row>';
        $out[] = '   <Row ss:Height="26">'.implode('', array_map(fn ($h) => $this->xmlStr($h, 'TblHdr'), $s1Headers)).'</Row>';

        if ($summaryRows === []) {
            $out[] = '   <Row ss:Height="20">'.$this->xmlStr('-', 'DataCenter').$this->xmlStr('TIDAK ADA UNIT TERDAFTAR', 'StatusMuted').str_repeat($this->xmlStr('-', 'DataCenter'), 14).'</Row>';
        } else {
            foreach ($summaryRows as $s) {
                $connStyle = $s['is_online'] ? 'StatusPass' : 'StatusMuted';
                $pdiStyle = $s['pdi_tone'] === 'crit' ? 'StatusCrit' : ($s['pdi_tone'] === 'warn' ? 'StatusWarn' : 'StatusPass');
                $dtcStyle = (str_contains($s['dtc_can'], 'FAULT') || ($s['has_log'] && ! str_starts_with($s['dtc_can'], 'NONE')))
                    ? 'StatusCrit'
                    : ($s['has_log'] ? 'StatusPass' : 'StatusMuted');
                $out[] = '   <Row ss:Height="20">'
                    .$this->xmlStr($s['bay'], 'DataCenter')
                    .$this->xmlStr($s['unit_id'], 'DataText')
                    .$this->xmlStr($s['model_trim'], 'DataText')
                    .$this->xmlStr($s['connection'], $connStyle)
                    .$this->xmlStr($s['last_seen'], 'DataCenter')
                    .$this->xmlStr($s['wifi_label'], 'DataText')
                    .$this->xmlNum($s['v_bat'], 'DataDec2', 2)
                    .$this->xmlNum($s['compensated_v25'], 'DataDec2', 2)
                    .$this->xmlNum((float) $s['soc_percent'], 'DataNum', 0)
                    .$this->xmlNum($s['rtc_temp_c'], 'DataDec1', 1)
                    .$this->xmlNum($s['thermal_factor'], 'DataDec2', 2)
                    .$this->xmlNum((float) $s['sleep_ua'], 'DataNum', 0)
                    .$this->xmlNum($s['slope_v_day'], 'DataDec3', 3)
                    .$this->xmlStr($s['forecast'], $pdiStyle)
                    .$this->xmlStr($s['dtc_can'], $dtcStyle)
                    .$this->xmlStr($s['pdi_verdict'], $pdiStyle)
                    .'</Row>';
            }
        }
        $out[] = '  </Table>';
        $out[] = '  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><Selected/><FreezePanes/><FrozenNoSplit/><SplitHorizontal>4</SplitHorizontal><TopRowBottomPane>4</TopRowBottomPane><ActivePane>2</ActivePane></WorksheetOptions>';
        $out[] = '  <AutoFilter x:Range="R4C1:R'.$s1RowCount.'C16" xmlns="urn:schemas-microsoft-com:office:excel"></AutoFilter>';
        $out[] = ' </Worksheet>';

        // Sheet 2: 2_Log_Telemetri_OBD (41 columns)
        $s2Headers = [
            'No', 'Timestamp (WIB)', 'Epoch (s)', 'Unit ID', 'Seq #', 'Boot #',
            'V_Bat (V)', 'ADC Raw (mV)', 'Slope (m)', 'Offset (c)', 'RTC Temp (C)', 'Sleep Current (uA)',
            'Engine Status', 'Crit Alert', 'RPM', 'Coolant (C)', 'DTC Count', 'Active DTC',
            'RSSI (dBm)', 'Sleep Config', 'Buffer Used', 'CAN Health', 'Net Zone', 'Sync SSID',
            'Active (ms)', 'Daily (mAh)', 'Speed (km/h)', 'IAT (C)', 'MAP (kPa)', 'Load (%)',
            'TPS (%)', 'Ign Timing (deg)', 'MAF (g/s)', 'Run Time (s)', 'Fuel Level (%)', 'Fuel Rate (L/h)',
            'O2 Sensor (V)', 'STFT (%)', 'MIL Status', 'ECU Voltage (V)', 'Dist Clr (km)',
        ];
        $s2RowCount = 4 + max(1, count($logRows));
        $out[] = ' <Worksheet ss:Name="2_Log_Telemetri_OBD">';
        $out[] = '  <Table ss:ExpandedColumnCount="41" ss:ExpandedRowCount="'.$s2RowCount.'" x:FullColumns="1" x:FullRows="1">';
        $out[] = '   <Row ss:Height="26"><Cell ss:MergeAcross="40" ss:StyleID="BannerTitle"><Data ss:Type="String">ORION TELEMETRI - LOG KRONOLOGIS WAKE-CYCLE &amp; 15 PARAMETER OBD-II (READ-ONLY MODE 01/03)</Data></Cell></Row>';
        $out[] = '   <Row ss:Height="20"><Cell ss:MergeAcross="40" ss:StyleID="BannerMeta"><Data ss:Type="String">'.$this->escXml("Waktu Ekspor (WIB): {$dateHuman} | Cakupan Filter: {$filters['unit_label']} | Periode: {$filters['period_label']} | Resolusi: {$filters['resolution_label']} | Jumlah Baris Log: ".count($logRows)).'</Data></Cell></Row>';
        $out[] = '   <Row ss:Height="20"><Cell ss:MergeAcross="40" ss:StyleID="SectionHdr"><Data ss:Type="String">2. Log Kronologis Siklus Bangun Telemetri &amp; Parameter ECU OBD-II Mode 01/03</Data></Cell></Row>';
        $out[] = '   <Row ss:Height="26">'.implode('', array_map(fn ($h) => $this->xmlStr($h, 'TblHdr'), $s2Headers)).'</Row>';

        if ($logRows === []) {
            $out[] = '   <Row ss:Height="20">'.$this->xmlNum(0, 'DataNum', 0).$this->xmlStr('BELUM ADA LOG TELEMETRI TERCATAT DI DATABASE', 'StatusMuted').str_repeat($this->xmlStr('-', 'DataCenter'), 39).'</Row>';
        } else {
            foreach ($logRows as $idx => $r) {
                $uid = (string) $r['unit_id'];
                $cfg = $configs->get($uid);
                $critV = $cfg ? (float) $cfg->crit_v : 11.80;
                $calSlope = $cfg ? (float) $cfg->cal_slope : 0.005412;
                $calOffset = $cfg ? (float) $cfg->cal_offset : 0.069;

                $isCrit = ((int) $r['crit_alert'] === 1) || ((float) $r['v_bat'] < $critV);
                $isEngineOn = (int) $r['engine_on'] === 1;
                $canOk = (int) $r['can_ok'] === 1;
                $milOn = (int) $r['mil_on'] === 1;

                $out[] = '   <Row ss:Height="19">'
                    .$this->xmlNum((float) ($idx + 1), 'DataNum', 0)
                    .$this->xmlStr((string) $r['created_at'], 'DataCenter')
                    .$this->xmlNum((float) $r['ts_epoch'], 'DataNum', 0)
                    .$this->xmlStr($uid, $isCrit ? 'StatusCrit' : 'DataText')
                    .$this->xmlNum((float) $r['seq'], 'DataNum', 0)
                    .$this->xmlNum((float) $r['boot'], 'DataNum', 0)
                    .$this->xmlNum((float) $r['v_bat'], $isCrit ? 'StatusCrit' : 'DataDec2', 2)
                    .$this->xmlNum((float) $r['adc_raw_mv'], 'DataNum', 0)
                    .$this->xmlNum($calSlope, 'DataDec6', 6)
                    .$this->xmlNum($calOffset, 'DataDec3', 3)
                    .$this->xmlNum((float) $r['rtc_temp_c'], 'DataDec1', 1)
                    .$this->xmlNum((float) $r['shunt_sleep_ua'], 'DataNum', 0)
                    .$this->xmlStr($isEngineOn ? 'RUNNING (WARM-UP)' : 'STANDBY (SLEEP)', $isEngineOn ? 'StatusPass' : 'DataCenter')
                    .$this->xmlStr($isCrit ? 'CRITICAL' : 'NORMAL', $isCrit ? 'StatusCrit' : 'DataCenter')
                    .$this->xmlNum((float) ($isEngineOn ? max(0, (int) $r['rpm']) : 0), 'DataNum', 0)
                    .$this->xmlNum((float) ($isEngineOn && (int) $r['temp_c'] > -40 ? (int) $r['temp_c'] : 0), 'DataNum', 0)
                    .$this->xmlNum((float) $r['dtc_cnt'], 'DataNum', 0)
                    .$this->xmlStr((string) $r['dtc'], ($r['dtc'] !== 'NONE' && $r['dtc'] !== '') ? 'StatusCrit' : 'DataCenter')
                    .$this->xmlNum((float) $r['rssi'], 'DataNum', 0)
                    .$this->xmlNum((float) $r['sleep_cfg'], 'DataNum', 0)
                    .$this->xmlNum((float) $r['buffer_used'], 'DataNum', 0)
                    .$this->xmlStr($canOk ? 'OK (TWAI 500k)' : 'CAN FAULT', $canOk ? 'StatusPass' : 'StatusCrit')
                    .$this->xmlStr((string) $r['net_zone'], 'DataCenter')
                    .$this->xmlStr((string) $r['sync_ssid'], 'DataText')
                    .$this->xmlNum((float) $r['active_ms'], 'DataNum', 0)
                    .$this->xmlNum((float) $r['daily_mah'], 'DataDec2', 2)
                    .$this->xmlNum((float) $r['speed_kmh'], 'DataNum', 0)
                    .$this->xmlNum((float) $r['iat_c'], 'DataNum', 0)
                    .$this->xmlNum((float) $r['map_kpa'], 'DataNum', 0)
                    .$this->xmlNum((float) $r['load_pct'], 'DataDec1', 1)
                    .$this->xmlNum((float) $r['tps_pct'], 'DataDec1', 1)
                    .$this->xmlNum((float) $r['ign_deg'], 'DataDec1', 1)
                    .$this->xmlNum((float) $r['maf_gs'], 'DataDec2', 2)
                    .$this->xmlNum((float) $r['run_time_s'], 'DataNum', 0)
                    .$this->xmlNum((float) $r['fuel_pct'], 'DataDec1', 1)
                    .$this->xmlNum((float) $r['fuel_rate_lh'], 'DataDec2', 2)
                    .$this->xmlNum((float) $r['o2_v'], 'DataDec2', 2)
                    .$this->xmlNum((float) $r['stft_pct'], 'DataDec1', 1)
                    .$this->xmlStr($milOn ? 'MIL ON' : 'OFF', $milOn ? 'StatusCrit' : 'DataCenter')
                    .$this->xmlNum((float) $r['ecu_v'], 'DataDec2', 2)
                    .$this->xmlNum((float) $r['dist_clr_km'], 'DataNum', 0)
                    .'</Row>';
            }
        }
        $out[] = '  </Table>';
        $out[] = '  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>4</SplitHorizontal><TopRowBottomPane>4</TopRowBottomPane><ActivePane>2</ActivePane></WorksheetOptions>';
        $out[] = '  <AutoFilter x:Range="R4C1:R'.$s2RowCount.'C41" xmlns="urn:schemas-microsoft-com:office:excel"></AutoFilter>';
        $out[] = ' </Worksheet>';

        // Sheet 3: 3_Tiket_dan_Audit_Log (9 columns)
        $s3Headers = [
            'Kategori Rekaman', 'ID Referensi', 'Waktu Kejadian (WIB)', 'Unit ID', 'Lokasi Bay',
            'Prioritas / Severity', 'Status', 'Teknisi / Aktor', 'Rincian Tindakan & Catatan Diagnostik',
        ];
        $s3RowCount = 4 + max(1, count($sheet3Records));
        $out[] = ' <Worksheet ss:Name="3_Tiket_dan_Audit_Log">';
        $out[] = '  <Table ss:ExpandedColumnCount="9" ss:ExpandedRowCount="'.$s3RowCount.'" x:FullColumns="1" x:FullRows="1">';
        $out[] = '   <Row ss:Height="26"><Cell ss:MergeAcross="8" ss:StyleID="BannerTitle"><Data ss:Type="String">ORION TELEMETRI - REKAMAN TIKET PEMELIHARAAN &amp; JEJAK AUDIT OPERASIONAL</Data></Cell></Row>';
        $out[] = '   <Row ss:Height="20"><Cell ss:MergeAcross="8" ss:StyleID="BannerMeta"><Data ss:Type="String">'.$this->escXml("Waktu Ekspor (WIB): {$dateHuman} | Cakupan Filter: {$filters['unit_label']} | Periode: {$filters['period_label']} | Resolusi: {$filters['resolution_label']} | Total Rekaman: ".count($sheet3Records)).'</Data></Cell></Row>';
        $out[] = '   <Row ss:Height="20"><Cell ss:MergeAcross="8" ss:StyleID="SectionHdr"><Data ss:Type="String">3. Rekaman Tiket Pemeliharaan (Shift Handover) &amp; Log Audit Operasional</Data></Cell></Row>';
        $out[] = '   <Row ss:Height="26">'.implode('', array_map(fn ($h) => $this->xmlStr($h, 'TblHdr'), $s3Headers)).'</Row>';

        if ($sheet3Records === []) {
            $out[] = '   <Row ss:Height="20">'
                .$this->xmlStr('INFO', 'StatusMuted')
                .$this->xmlStr('-', 'DataCenter')
                .$this->xmlStr($dateHuman, 'DataCenter')
                .$this->xmlStr('-', 'DataCenter')
                .$this->xmlStr('-', 'DataCenter')
                .$this->xmlStr('INFO', 'StatusMuted')
                .$this->xmlStr('KOSONG', 'StatusMuted')
                .$this->xmlStr('ORION System', 'DataText')
                .$this->xmlStr('BELUM ADA TIKET / LOG AUDIT TERCATAT DI DATABASE', 'DataText')
                .'</Row>';
        } else {
            foreach ($sheet3Records as $rec) {
                $toneStyle = $rec['tone'] === 'crit' ? 'StatusCrit' : ($rec['tone'] === 'warn' ? 'StatusWarn' : 'StatusPass');
                $out[] = '   <Row ss:Height="20">'
                    .$this->xmlStr($rec['category'], 'DataCenter')
                    .$this->xmlStr($rec['ref_id'], 'DataCenter')
                    .$this->xmlStr($rec['time'], 'DataCenter')
                    .$this->xmlStr($rec['unit_id'], 'DataText')
                    .$this->xmlStr($rec['bay'], 'DataCenter')
                    .$this->xmlStr($rec['priority'], $toneStyle)
                    .$this->xmlStr($rec['status'], $toneStyle)
                    .$this->xmlStr($rec['actor'], 'DataText')
                    .$this->xmlStr($rec['detail'], 'DataText')
                    .'</Row>';
            }
        }
        $out[] = '  </Table>';
        $out[] = '  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>4</SplitHorizontal><TopRowBottomPane>4</TopRowBottomPane><ActivePane>2</ActivePane></WorksheetOptions>';
        $out[] = '  <AutoFilter x:Range="R4C1:R'.$s3RowCount.'C9" xmlns="urn:schemas-microsoft-com:office:excel"></AutoFilter>';
        $out[] = ' </Worksheet>';
        $out[] = '</Workbook>';

        return implode("\n", $out)."\n";
    }

    private function escXml(string $val): string
    {
        $clean = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/', '', $val) ?? '';

        return htmlspecialchars($clean, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }

    private function xmlStr(string $val, string $styleId): string
    {
        return '<Cell ss:StyleID="'.$styleId.'"><Data ss:Type="String">'.$this->escXml($val).'</Data></Cell>';
    }

    private function xmlNum(float $val, string $styleId, int $decimals): string
    {
        return '<Cell ss:StyleID="'.$styleId.'"><Data ss:Type="Number">'.number_format($val, $decimals, '.', '').'</Data></Cell>';
    }
}
