<?php

namespace App\Services;

use App\Models\MaintenanceTicket;
use App\Models\MovementEvent;
use App\Models\NodeConfig;
use App\Models\SystemEvent;
use App\Models\TelemetryLog;
use App\Models\Vehicle;
use App\Support\BranchContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

class FleetSnapshotService
{
    public function __construct(
        private readonly VinDecoderService $vinDecoder,
        private readonly BranchContext $branchContext,
    ) {}

    /**
     * @return array{payload: array<string, mixed>, cache_status: string, cache_age_ms: int}
     */
    public function build(bool $noCache = false): array
    {
        $branchId = $this->branchContext->branchId();
        $cacheKey = 'orion:fleet_snapshot:branch:'.($branchId !== null ? (string) $branchId : 'all');
        $ttlSec = (int) config('orion.snapshot_cache_ttl_sec', 2);

        if (! $noCache) {
            $cached = Cache::get($cacheKey);
            if (is_array($cached) && isset($cached['payload'], $cached['cached_at_ms'])) {
                $ageMs = max(0, (int) round(microtime(true) * 1000) - (int) $cached['cached_at_ms']);
                $payload = $cached['payload'];
                $payload['cache_age_ms'] = $ageMs;

                return [
                    'payload' => $payload,
                    'cache_status' => 'HIT',
                    'cache_age_ms' => $ageMs,
                ];
            }
        }

        $payload = $this->computeFreshPayload();
        $payload['cache_age_ms'] = 0;

        Cache::put($cacheKey, [
            'payload' => $payload,
            'cached_at_ms' => (int) round(microtime(true) * 1000),
        ], now()->addSeconds(max(1, $ttlSec)));

        return [
            'payload' => $payload,
            'cache_status' => 'MISS',
            'cache_age_ms' => 0,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function computeFreshPayload(): array
    {
        $now = time();
        $onlineThresholdSec = (int) config('orion.online_threshold_sec', 10);
        $minValidTripSec = (int) config('orion.min_valid_trip_sec', 60);
        $maxValidTripGapSec = (int) config('orion.max_valid_trip_gap_sec', 30 * 86400);
        $massRatioThreshold = (float) config('orion.mass_disconnect_ratio', 0.66);
        $massMinUnits = (int) config('orion.mass_disconnect_min_units', 2);

        // BelongsToBranch Global Scope automatically isolates by active BranchContext
        $vehicles = Vehicle::orderBy('unit_id')->get();

        if ($vehicles->isEmpty()) {
            return [
                'status' => 'OK',
                'timestamp' => date('c'),
                'server_epoch' => $now,
                'cache_age_ms' => 0,
                'online_threshold_sec' => $onlineThresholdSec,
                'mass_disconnect_guard' => false,
                'mass_disconnect_branches' => [],
                'units' => [],
                'configs' => (object) [],
                'movement' => [],
                'movement_events' => [],
                'movement_pairs' => [],
                'history' => (object) [],
                'audit_logs' => [],
                'tickets' => [],
            ];
        }

        $latestLogs = [];
        $historyMap = [];
        $rawHistoryByUnit = [];

        foreach ($vehicles as $v) {
            $uid = (string) $v->unit_id;
            $latestLog = TelemetryLog::where('unit_id', $uid)
                ->orderByDesc('created_at')
                ->orderByDesc('id')
                ->first();
            if ($latestLog) {
                $latestLogs[$uid] = $latestLog;
            }

            $histRows = TelemetryLog::select(['id', 'v_bat', 'rpm', 'temp_c', 'rtc_temp_c', 'engine_on', 'ts_epoch', 'created_at', 'speed_kmh', 'iat_c', 'map_kpa', 'load_pct', 'tps_pct', 'ign_deg', 'maf_gs', 'run_time_s', 'fuel_pct', 'fuel_rate_lh', 'o2_v', 'stft_pct', 'mil_on', 'ecu_v', 'dist_clr_km', 'dtc_cnt', 'dtc'])
                ->where('unit_id', $uid)
                ->orderByDesc('created_at')
                ->orderByDesc('id')
                ->limit(720)
                ->get()
                ->reverse()
                ->values()
                ->map(function (TelemetryLog $r): array {
                    $createdTs = $r->created_at ? $r->created_at->getTimestamp() : 0;

                    return [
                        'id' => $r->id,
                        'v_bat' => (float) $r->v_bat,
                        'rpm' => (int) $r->rpm,
                        'temp_c' => (int) $r->temp_c,
                        'rtc_temp_c' => $r->rtc_temp_c !== null ? (float) $r->rtc_temp_c : null,
                        'engine_on' => (bool) $r->engine_on,
                        'ts_epoch' => (int) $r->ts_epoch,
                        'created_at' => $r->created_at ? $r->created_at->format('Y-m-d H:i:s') : '',
                        't' => $r->created_at ? $r->created_at->format('H:i:s') : '00:00:00',
                        'created_ts' => $createdTs,
                        'speed_kmh' => (int) $r->speed_kmh,
                        'iat_c' => (int) $r->iat_c,
                        'map_kpa' => (int) $r->map_kpa,
                        'load_pct' => (float) $r->load_pct,
                        'tps_pct' => (float) $r->tps_pct,
                        'ign_deg' => (float) $r->ign_deg,
                        'maf_gs' => (float) $r->maf_gs,
                        'run_time_s' => (int) $r->run_time_s,
                        'fuel_pct' => (float) $r->fuel_pct,
                        'fuel_rate_lh' => (float) $r->fuel_rate_lh,
                        'o2_v' => (float) $r->o2_v,
                        'stft_pct' => (float) $r->stft_pct,
                        'mil_on' => (bool) $r->mil_on,
                        'ecu_v' => (float) $r->ecu_v,
                        'dist_clr_km' => (int) $r->dist_clr_km,
                        'dtc_cnt' => (int) $r->dtc_cnt,
                        'dtc' => (string) $r->dtc,
                    ];
                })
                ->all();

            $downsampled = $this->downsampleTelemetryHistory($histRows, $now);
            $rawHistoryByUnit[$uid] = $downsampled;

            $points = [];
            $lastTs = 0;
            $count = count($downsampled);
            foreach ($downsampled as $idx => $r) {
                $rawTs = (int) ($r['ts_epoch'] ?? 0);
                $createdTs = (int) ($r['created_ts'] ?? 0);
                $ts = $rawTs > 0 ? $rawTs : ($createdTs > 0 ? $createdTs : ($now - ($count - $idx) * 300));
                if ($ts <= $lastTs) {
                    $ts = $lastTs + 1;
                }
                $lastTs = $ts;

                $point = [
                    't' => (string) $r['t'],
                    'v' => (float) $r['v_bat'],
                    'ts' => $ts,
                    'rpm' => (int) ($r['rpm'] ?? 0),
                    'temp_c' => (int) ($r['temp_c'] ?? 0),
                    'engine_on' => ! empty($r['engine_on']),
                ];
                if (isset($r['rtc_temp_c']) && $r['rtc_temp_c'] !== null) {
                    $point['rtc_temp_c'] = (float) $r['rtc_temp_c'];
                }
                $points[] = $point;
            }
            $historyMap[$uid] = $points;
        }

        // Per-branch timeout evaluation for isolated Mass Disconnect Guard
        $branchTotals = [];
        $branchTimedOut = [];
        $unitsData = [];

        foreach ($vehicles as $v) {
            $uid = (string) $v->unit_id;
            $bId = $v->branch_id !== null ? (int) $v->branch_id : 0;
            $log = $latestLogs[$uid] ?? null;

            $sleepCfg = $log ? max(300, (int) $log->sleep_cfg) : 300;
            $timeoutThreshold = max(900, $sleepCfg * 3);

            $lastSeenSec = $v->last_seen
                ? max(0, $now - $v->last_seen->getTimestamp())
                : 999999;

            $hasHardwareCheckin = ((int) ($v->last_seq ?? 0)) >= 500;
            $isTimedOut = $hasHardwareCheckin && ($lastSeenSec > $timeoutThreshold);

            $branchTotals[$bId] = ($branchTotals[$bId] ?? 0) + 1;
            if ($isTimedOut) {
                $branchTimedOut[$bId] = ($branchTimedOut[$bId] ?? 0) + 1;
            }

            $unitsData[] = [
                'vehicle' => $v,
                'branch_id' => $bId,
                'log' => $log,
                'last_seen_sec' => $lastSeenSec,
                'is_timed_out' => $isTimedOut,
            ];
        }

        $guardedBranches = [];
        foreach ($branchTotals as $bId => $totalInBranch) {
            $toCount = $branchTimedOut[$bId] ?? 0;
            $ratio = $totalInBranch > 0 ? ($toCount / $totalInBranch) : 0.0;
            if ($ratio >= $massRatioThreshold && $toCount >= $massMinUnits) {
                $guardedBranches[] = $bId;
            }
        }
        $isAnyBranchGuarded = $guardedBranches !== [];

        $formattedUnits = [];
        foreach ($unitsData as $item) {
            /** @var Vehicle $v */
            $v = $item['vehicle'];
            $uid = (string) $v->unit_id;
            $bId = (int) $item['branch_id'];
            /** @var TelemetryLog|null $log */
            $log = $item['log'];
            $isTimedOut = (bool) $item['is_timed_out'];
            $isBranchGuarded = in_array($bId, $guardedBranches, true);

            $state = (string) $v->state;
            $statusLabel = (string) $v->status_label;
            $inYard = (bool) $v->in_yard;

            if ($isBranchGuarded) {
                if ($isTimedOut) {
                    $statusLabel = 'AP Link Down (Guard Active)';
                    $inYard = true;
                }
            } elseif ($isTimedOut) {
                $state = 'DEPARTED';
                $statusLabel = 'Out of Yard (Test Drive)';
                $inYard = false;
            }

            $hasVehLiveSeq = ((int) ($v->last_seq ?? 0)) > 0;
            $resolvedNetZone = (string) ($v->net_zone ?: ($log ? $log->net_zone : 'UNKNOWN'));
            $resolvedSyncSsid = (string) ($v->sync_ssid ?: ($log ? $log->sync_ssid : ''));

            if ($log) {
                $telemetry = [
                    'unit_id' => $uid,
                    'seq' => $hasVehLiveSeq ? (int) $v->last_seq : (int) $log->seq,
                    'boot' => $hasVehLiveSeq ? (int) $v->last_boot : (int) $log->boot,
                    'ts_epoch' => $hasVehLiveSeq ? (int) $v->last_ts_epoch : (int) $log->ts_epoch,
                    'v_bat' => $hasVehLiveSeq ? (float) $v->v_bat : (float) $log->v_bat,
                    'engine_on' => (bool) $log->engine_on,
                    'crit_alert' => (bool) $log->crit_alert,
                    'can_ok' => $hasVehLiveSeq ? (bool) $v->can_ok : (bool) $log->can_ok,
                    'net_zone' => (string) ($log->net_zone ?: $resolvedNetZone),
                    'zone_exit_epoch' => (int) ($log->zone_exit_epoch ?? 0),
                    'sync_ssid' => (string) ($log->sync_ssid ?: $resolvedSyncSsid),
                    'rpm' => (int) $log->rpm,
                    'temp_c' => (int) $log->temp_c,
                    'dtc_cnt' => (int) $log->dtc_cnt,
                    'dtc' => (string) $log->dtc,
                    'rssi' => ($inYard || $resolvedNetZone === 'TECH_HOTSPOT') ? ($hasVehLiveSeq ? (int) $v->rssi : (int) $log->rssi) : -127,
                    'sleep_cfg' => (int) $log->sleep_cfg,
                    'active_ms' => (int) $log->active_ms,
                    'daily_mah' => (float) $log->daily_mah,
                    'rtc_temp_c' => $hasVehLiveSeq ? (float) $v->rtc_temp_c : (float) $log->rtc_temp_c,
                    'adc_raw_mv' => $hasVehLiveSeq ? (int) $v->adc_raw_mv : (int) $log->adc_raw_mv,
                    'shunt_sleep_ua' => (int) $log->shunt_sleep_ua,
                    'speed_kmh' => (int) ($log->speed_kmh ?? 0),
                    'iat_c' => (int) ($log->iat_c ?? 0),
                    'map_kpa' => (int) ($log->map_kpa ?? 0),
                    'load_pct' => (float) ($log->load_pct ?? 0.0),
                    'tps_pct' => (float) ($log->tps_pct ?? 0.0),
                    'ign_deg' => (float) ($log->ign_deg ?? 0.0),
                    'maf_gs' => (float) ($log->maf_gs ?? 0.0),
                    'run_time_s' => (int) ($log->run_time_s ?? 0),
                    'fuel_pct' => (float) ($log->fuel_pct ?? 0.0),
                    'fuel_rate_lh' => (float) ($log->fuel_rate_lh ?? 0.0),
                    'o2_v' => (float) ($log->o2_v ?? 0.0),
                    'stft_pct' => (float) ($log->stft_pct ?? 0.0),
                    'mil_on' => (bool) ($log->mil_on ?? false),
                    'ecu_v' => (float) ($log->ecu_v ?? 0.0),
                    'dist_clr_km' => (int) ($log->dist_clr_km ?? 0),
                ];
            } else {
                $telemetry = [
                    'unit_id' => $uid,
                    'seq' => (int) ($v->last_seq ?? 1),
                    'boot' => (int) ($v->last_boot ?? 1),
                    'ts_epoch' => (int) ($v->last_ts_epoch ?? 0),
                    'v_bat' => (float) ($v->v_bat ?? 12.60),
                    'engine_on' => false,
                    'crit_alert' => false,
                    'can_ok' => true,
                    'net_zone' => $resolvedNetZone,
                    'zone_exit_epoch' => 0,
                    'sync_ssid' => $resolvedSyncSsid,
                    'rpm' => 0,
                    'temp_c' => 0,
                    'dtc_cnt' => 0,
                    'dtc' => 'NONE',
                    'rssi' => -50,
                    'sleep_cfg' => 300,
                    'active_ms' => 1500,
                    'daily_mah' => 5.0,
                    'rtc_temp_c' => (float) ($v->rtc_temp_c ?? 30.0),
                    'adc_raw_mv' => (int) ($v->adc_raw_mv ?? 2260),
                    'shunt_sleep_ua' => 410,
                    'speed_kmh' => 0,
                    'iat_c' => 0,
                    'map_kpa' => 0,
                    'load_pct' => 0.0,
                    'tps_pct' => 0.0,
                    'ign_deg' => 0.0,
                    'maf_gs' => 0.0,
                    'run_time_s' => 0,
                    'fuel_pct' => 0.0,
                    'fuel_rate_lh' => 0.0,
                    'o2_v' => 0.0,
                    'stft_pct' => 0.0,
                    'mil_on' => false,
                    'ecu_v' => 0.0,
                    'dist_clr_km' => 0,
                ];
            }

            $isLiveOnline = ($item['last_seen_sec'] <= $onlineThresholdSec) && ($inYard || $resolvedNetZone === 'TECH_HOTSPOT');
            $onlineStatus = $isLiveOnline ? 'ONLINE' : 'OFFLINE';
            if ($isLiveOnline) {
                $connectionBadge = ($resolvedNetZone === 'TECH_HOTSPOT') ? 'LIVE / TECH HOTSPOT' : 'LIVE / ONLINE';
            } else {
                $connectionBadge = $inYard ? 'OFFLINE / DEEP SLEEP' : 'OFFLINE / OUT OF YARD';
            }

            $lastObdRow = null;
            $recentRows = $rawHistoryByUnit[$uid] ?? [];
            for ($i = count($recentRows) - 1; $i >= 0; $i--) {
                if ($this->isValidObdLogRow($recentRows[$i])) {
                    $lastObdRow = $recentRows[$i];
                    break;
                }
            }
            if ($lastObdRow === null) {
                $obdModel = TelemetryLog::where('unit_id', $uid)
                    ->where(function ($q) {
                        $q->where('engine_on', true)
                            ->orWhere('rpm', '>', 0)
                            ->orWhere('temp_c', '>', 0)
                            ->orWhere('map_kpa', '>', 0)
                            ->orWhere('ecu_v', '>', 0);
                    })
                    ->orderByDesc('created_at')
                    ->orderByDesc('id')
                    ->first();
                if ($obdModel) {
                    $lastObdRow = $obdModel->toArray();
                    $lastObdRow['created_at'] = $obdModel->created_at ? $obdModel->created_at->format('Y-m-d H:i:s') : date('Y-m-d H:i:s');
                }
            }

            $formattedUnits[] = [
                'unit_id' => $uid,
                'branch_id' => $v->branch_id !== null ? (int) $v->branch_id : null,
                'bay' => (string) $v->bay,
                'model' => (string) $v->model,
                'trim' => (string) $v->trim,
                'vin' => (string) $v->vin,
                'vin_decoded' => $this->vinDecoder->decode((string) $v->vin),
                'color' => (string) $v->color,
                'status_label' => $statusLabel,
                'state' => $state,
                'in_yard' => $inYard,
                'net_zone' => $resolvedNetZone,
                'sync_ssid' => $resolvedSyncSsid,
                'online_status' => $onlineStatus,
                'last_seen_sec' => (int) $item['last_seen_sec'],
                'last_seen' => $v->last_seen ? $v->last_seen->format('Y-m-d H:i:s') : null,
                'connection_badge' => $connectionBadge,
                'online_threshold_sec' => $onlineThresholdSec,
                'buffer_used' => max(0, (int) ($v->buffer_used ?? 0)),
                'last_obd_snapshot' => $lastObdRow ? $this->formatObdSnapshot($lastObdRow) : null,
                'telemetry' => $telemetry,
            ];
        }

        // node_configs
        $configsMap = [];
        foreach (NodeConfig::all() as $c) {
            $configsMap[(string) $c->unit_id] = [
                'unit_id' => (string) $c->unit_id,
                'sleep_cfg' => (int) $c->sleep_cfg,
                'deep_sleep_enabled' => (bool) $c->deep_sleep_enabled,
                'fast_poll_s' => (int) $c->fast_poll_s,
                'crit_v' => (float) $c->crit_v,
                'debounce_cnt' => (int) $c->debounce_cnt,
                'cal_slope' => (float) $c->cal_slope,
                'cal_offset' => (float) $c->cal_offset,
                'pending_ack' => (bool) $c->pending_ack,
            ];
        }

        // movement_events & paired trips with computeSafeElapsed
        [$movementsList, $movementPairs] = $this->buildMovementData($now, $minValidTripSec, $maxValidTripGapSec);

        // audit_logs
        $auditLogsList = SystemEvent::orderByDesc('id')
            ->limit(250)
            ->get()
            ->map(fn (SystemEvent $ev): array => [
                'id' => (int) $ev->id,
                'unit_id' => (string) $ev->unit_id,
                'event_type' => (string) $ev->event_type,
                'severity' => (string) $ev->severity,
                'message' => (string) $ev->message,
                'created_at' => $ev->created_at ? $ev->created_at->format('Y-m-d H:i:s') : '',
            ])
            ->all();

        // tickets
        $ticketsList = MaintenanceTicket::orderBy('id')
            ->get()
            ->map(fn (MaintenanceTicket $tk): array => [
                'id' => (int) $tk->id,
                'ticket_code' => (string) $tk->ticket_code,
                'unit_id' => (string) $tk->unit_id,
                'bay' => (string) $tk->bay,
                'issue_summary' => (string) $tk->issue_summary,
                'status' => (string) $tk->status,
                'assigned_to' => $tk->assigned_to ? (string) $tk->assigned_to : 'Unassigned',
                'handover_note' => $tk->handover_note ? (string) $tk->handover_note : '',
                'updated_at' => $tk->updated_at ? $tk->updated_at->format('Y-m-d H:i:s') : '',
            ])
            ->all();

        return [
            'status' => 'OK',
            'timestamp' => date('c'),
            'server_epoch' => $now,
            'cache_age_ms' => 0,
            'online_threshold_sec' => $onlineThresholdSec,
            'mass_disconnect_guard' => $isAnyBranchGuarded,
            'mass_disconnect_branches' => array_values($guardedBranches),
            'units' => $formattedUnits,
            'configs' => $configsMap !== [] ? $configsMap : (object) [],
            'movement' => $movementsList,
            'movement_events' => $movementsList,
            'movement_pairs' => $movementPairs,
            'history' => $historyMap !== [] ? $historyMap : (object) [],
            'audit_logs' => $auditLogsList,
            'tickets' => $ticketsList,
        ];
    }

    /**
     * @return array{0: array<int, array<string, mixed>>, 1: array<int, array<string, mixed>>}
     */
    private function buildMovementData(int $now, int $minValidTripSec, int $maxValidTripGapSec): array
    {
        $recentSub = MovementEvent::orderByDesc('event_epoch')
            ->orderByDesc('departed')
            ->orderByDesc('id')
            ->limit(500)
            ->get()
            ->sortBy([
                ['unit_id', 'asc'],
                ['boot_id', 'asc'],
                ['seq_no', 'asc'],
                ['event_epoch', 'asc'],
                ['id', 'asc'],
            ])
            ->values();

        $pairedMoves = [];
        $movementPairs = [];
        $glitchMoveIds = [];
        $pendingExitByUnit = [];

        foreach ($recentSub as $m) {
            $uid = (string) $m->unit_id;
            $type = (string) ($m->event_type ?: 'EXIT_YARD');
            $epoch = (int) ($m->event_epoch ?? 0);
            $id = (string) $m->id;
            $fromZone = (string) ($m->from_zone ?: 'YARD');
            $toZone = (string) ($m->to_zone ?: 'OFFLINE');
            $debHits = (int) ($m->debounce_hits ?? 3);
            $tagVal = $m->tag ? (string) $m->tag : null;
            $departedStr = $m->departed ? $m->departed->format('Y-m-d H:i:s') : '';
            $returnedStr = $m->returned ? $m->returned->format('Y-m-d H:i:s') : null;
            $createdAtStr = $m->created_at ? $m->created_at->format('Y-m-d H:i:s') : null;

            if ($type === 'EXIT_YARD') {
                $hasExplicitReturned = $returnedStr !== null && $returnedStr !== $departedStr;
                if ($hasExplicitReturned) {
                    $depTs = $m->departed ? $m->departed->getTimestamp() : false;
                    $retTs = $m->returned ? $m->returned->getTimestamp() : false;
                    $durasiSec = ($depTs !== false && $retTs !== false && $retTs >= $depTs)
                        ? (int) ($retTs - $depTs)
                        : ($m->away_min !== null ? max(0, ((int) $m->away_min) * 60) : 0);
                    if ($durasiSec < $minValidTripSec) {
                        $glitchMoveIds[$id] = true;

                        continue;
                    }
                    $movementPairs[] = [
                        'unit_id' => $uid,
                        'exit_id' => $id,
                        'exit_epoch' => $epoch,
                        'exit_time' => $departedStr,
                        'enter_id' => $id,
                        'enter_epoch' => $retTs !== false ? (int) $retTs : ($epoch + $durasiSec),
                        'enter_time' => $returnedStr,
                        'durasi_di_luar_sec' => $durasiSec,
                        'masih_di_luar' => false,
                        'clock_adjusted' => false,
                        'from_zone' => $fromZone,
                        'to_zone' => $toZone,
                        'return_from_zone' => $toZone,
                        'debounce_hits' => $debHits,
                        'tag' => $tagVal,
                    ];
                    $pairedMoves[$id] = [
                        'durasi_di_luar_sec' => $durasiSec,
                        'masih_di_luar' => false,
                        'clock_adjusted' => false,
                        'paired_return_time' => $returnedStr,
                    ];

                    continue;
                }

                if (isset($pendingExitByUnit[$uid])) {
                    $prev = $pendingExitByUnit[$uid];
                    [$durasiSec, $clkAdj] = $this->computeSafeElapsed($prev['epoch'], $now, $prev['created_at'], null, $now, $maxValidTripGapSec);
                    $movementPairs[] = [
                        'unit_id' => $uid,
                        'exit_id' => $prev['id'],
                        'exit_epoch' => $prev['epoch'],
                        'exit_time' => $prev['departed'],
                        'enter_id' => null,
                        'enter_epoch' => null,
                        'enter_time' => null,
                        'durasi_di_luar_sec' => $durasiSec,
                        'masih_di_luar' => true,
                        'clock_adjusted' => $clkAdj,
                        'from_zone' => $prev['from_zone'],
                        'to_zone' => $prev['to_zone'],
                        'return_from_zone' => null,
                        'debounce_hits' => $prev['debounce_hits'],
                        'tag' => $prev['tag'],
                    ];
                    $pairedMoves[$prev['id']] = [
                        'durasi_di_luar_sec' => $durasiSec,
                        'masih_di_luar' => true,
                        'clock_adjusted' => $clkAdj,
                        'paired_return_time' => null,
                    ];
                }

                $pendingExitByUnit[$uid] = [
                    'id' => $id,
                    'epoch' => $epoch,
                    'departed' => $departedStr,
                    'created_at' => $createdAtStr,
                    'from_zone' => $fromZone,
                    'to_zone' => $toZone,
                    'debounce_hits' => $debHits,
                    'tag' => $tagVal,
                ];
            } elseif ($type === 'ENTER_YARD') {
                if (isset($pendingExitByUnit[$uid])) {
                    $prev = $pendingExitByUnit[$uid];
                    [$durasiSec, $clkAdj] = $this->computeSafeElapsed($prev['epoch'], $epoch, $prev['created_at'], $createdAtStr, $now, $maxValidTripGapSec);
                    $resolvedTag = $tagVal ?? $prev['tag'];
                    if ($durasiSec < $minValidTripSec) {
                        $glitchMoveIds[$prev['id']] = true;
                        $glitchMoveIds[$id] = true;
                        unset($pendingExitByUnit[$uid]);

                        continue;
                    }
                    $movementPairs[] = [
                        'unit_id' => $uid,
                        'exit_id' => $prev['id'],
                        'exit_epoch' => $prev['epoch'],
                        'exit_time' => $prev['departed'],
                        'enter_id' => $id,
                        'enter_epoch' => $epoch,
                        'enter_time' => $departedStr,
                        'durasi_di_luar_sec' => $durasiSec,
                        'masih_di_luar' => false,
                        'clock_adjusted' => $clkAdj,
                        'from_zone' => $prev['from_zone'],
                        'to_zone' => $prev['to_zone'],
                        'return_from_zone' => $fromZone,
                        'debounce_hits' => $prev['debounce_hits'],
                        'tag' => $resolvedTag,
                    ];
                    $pairedMoves[$prev['id']] = [
                        'durasi_di_luar_sec' => $durasiSec,
                        'masih_di_luar' => false,
                        'clock_adjusted' => $clkAdj,
                        'paired_return_time' => $departedStr,
                    ];
                    $pairedMoves[$id] = [
                        'durasi_di_luar_sec' => $durasiSec,
                        'masih_di_luar' => false,
                        'clock_adjusted' => $clkAdj,
                        'paired_return_time' => $departedStr,
                    ];
                    unset($pendingExitByUnit[$uid]);
                } else {
                    $glitchMoveIds[$id] = true;
                }
            }
        }

        foreach ($pendingExitByUnit as $uid => $prev) {
            [$durasiSec, $clkAdj] = $this->computeSafeElapsed($prev['epoch'], $now, $prev['created_at'], null, $now, $maxValidTripGapSec);
            $movementPairs[] = [
                'unit_id' => $uid,
                'exit_id' => $prev['id'],
                'exit_epoch' => $prev['epoch'],
                'exit_time' => $prev['departed'],
                'enter_id' => null,
                'enter_epoch' => null,
                'enter_time' => null,
                'durasi_di_luar_sec' => $durasiSec,
                'masih_di_luar' => true,
                'clock_adjusted' => $clkAdj,
                'from_zone' => $prev['from_zone'],
                'to_zone' => $prev['to_zone'],
                'return_from_zone' => null,
                'debounce_hits' => $prev['debounce_hits'],
                'tag' => $prev['tag'],
            ];
            $pairedMoves[$prev['id']] = [
                'durasi_di_luar_sec' => $durasiSec,
                'masih_di_luar' => true,
                'clock_adjusted' => $clkAdj,
                'paired_return_time' => null,
            ];
        }

        usort($movementPairs, static function (array $a, array $b): int {
            $tA = (int) ($a['enter_epoch'] ?? $a['exit_epoch'] ?? 0);
            $tB = (int) ($b['enter_epoch'] ?? $b['exit_epoch'] ?? 0);
            if ($tB !== $tA) {
                return $tB <=> $tA;
            }

            return ((int) ($b['exit_epoch'] ?? 0)) <=> ((int) ($a['exit_epoch'] ?? 0));
        });

        $recentDesc = $recentSub->sortByDesc(function (MovementEvent $m): string {
            return sprintf('%012d_%s_%s', (int) ($m->event_epoch ?? 0), $m->departed ? $m->departed->format('Y-m-d H:i:s') : '', (string) $m->id);
        })->take(150)->values();

        $movementsList = [];
        foreach ($recentDesc as $m) {
            $id = (string) $m->id;
            if (isset($glitchMoveIds[$id])) {
                continue;
            }
            $durSec = $pairedMoves[$id]['durasi_di_luar_sec'] ?? null;
            $masihDiLuar = (bool) ($pairedMoves[$id]['masih_di_luar'] ?? false);
            $clkAdjusted = ! empty($pairedMoves[$id]['clock_adjusted']);
            $pairedRetTime = $pairedMoves[$id]['paired_return_time'] ?? null;

            $movementsList[] = [
                'id' => $id,
                'unit_id' => (string) $m->unit_id,
                'event_type' => (string) ($m->event_type ?: 'EXIT_YARD'),
                'from_zone' => (string) ($m->from_zone ?: 'YARD'),
                'to_zone' => (string) ($m->to_zone ?: 'OFFLINE'),
                'event_epoch' => (int) ($m->event_epoch ?? 0),
                'boot_id' => (int) ($m->boot_id ?? 1),
                'seq_no' => (int) ($m->seq_no ?? 0),
                'v_bat' => (float) ($m->v_bat ?? 12.60),
                'rpm' => (int) ($m->rpm ?? 0),
                'speed_kmh' => (int) ($m->speed_kmh ?? 0),
                'departed' => $m->departed ? $m->departed->format('Y-m-d H:i:s') : '',
                'returned' => $m->returned ? $m->returned->format('Y-m-d H:i:s') : null,
                'paired_return_time' => $pairedRetTime,
                'away_min' => $durSec !== null ? (int) round($durSec / 60) : ($m->away_min !== null ? (int) $m->away_min : null),
                'durasi_di_luar_sec' => $durSec,
                'masih_di_luar' => $masihDiLuar,
                'clock_adjusted' => $clkAdjusted,
                'debounce_hits' => (int) ($m->debounce_hits ?? 3),
                'tag' => $m->tag ? (string) $m->tag : null,
                'created_at' => $m->created_at ? $m->created_at->format('Y-m-d H:i:s') : null,
            ];
        }

        return [$movementsList, $movementPairs];
    }

    /**
     * @return array{0: int, 1: bool}
     */
    private function computeSafeElapsed(
        int $startEpoch,
        int $endEpoch,
        ?string $startCreatedAt,
        ?string $endCreatedAt,
        int $fallbackEndTs,
        int $maxValidTripGapSec
    ): array {
        $rawDelta = $endEpoch - $startEpoch;
        if ($startEpoch > 0 && $endEpoch >= $startEpoch && $rawDelta <= $maxValidTripGapSec) {
            return [$rawDelta, false];
        }

        $cStart = $startCreatedAt ? Carbon::parse($startCreatedAt)->getTimestamp() : false;
        $cEnd = $endCreatedAt ? Carbon::parse($endCreatedAt)->getTimestamp() : $fallbackEndTs;
        if ($cStart !== false && $cEnd !== false && $cEnd >= $cStart) {
            return [max(0, (int) ($cEnd - $cStart)), true];
        }

        return [0, true];
    }

    /**
     * @param  array<int, array<string, mixed>>  $ascRows
     * @return array<int, array<string, mixed>>
     */
    private function downsampleTelemetryHistory(array $ascRows, int $now): array
    {
        $total = count($ascRows);
        if ($total <= 96) {
            return $ascRows;
        }

        $resolveTs = static function (array $r, int $idx) use ($total, $now): int {
            $rawTs = (int) ($r['ts_epoch'] ?? 0);
            if ($rawTs > 0) {
                return $rawTs;
            }
            $createdTs = (int) ($r['created_ts'] ?? 0);
            if ($createdTs > 0) {
                return $createdTs;
            }

            return $now - ($total - $idx) * 300;
        };

        $latestTs = $resolveTs($ascRows[$total - 1], $total - 1);
        $kept = [];
        $buckets = [];
        $recentRows = [];

        foreach ($ascRows as $idx => $r) {
            $ts = $resolveTs($r, $idx);
            $age = max(0, $latestTs - $ts);
            if ($age <= 900) {
                $recentRows[] = ['idx' => $idx, 'row' => $r];

                continue;
            }
            if ($age <= 3600) {
                $step = 120;
                $tier = '1h';
            } elseif ($age <= 21600) {
                $step = 900;
                $tier = '6h';
            } else {
                $step = 2700;
                $tier = '24h';
            }
            $bKey = $tier.':'.intdiv($ts, $step);
            $buckets[$bKey] = ['idx' => $idx, 'row' => $r];
        }

        foreach ($buckets as $entry) {
            $kept[$entry['idx']] = $entry['row'];
        }

        $recentCount = count($recentRows);
        if ($recentCount <= 36) {
            foreach ($recentRows as $entry) {
                $kept[$entry['idx']] = $entry['row'];
            }
        } else {
            $maxRecent = 36;
            for ($i = 0; $i < $maxRecent; $i++) {
                $pick = (int) round($i * ($recentCount - 1) / ($maxRecent - 1));
                $entry = $recentRows[$pick];
                $kept[$entry['idx']] = $entry['row'];
            }
        }

        $kept[0] = $ascRows[0];
        $kept[$total - 1] = $ascRows[$total - 1];
        ksort($kept);

        return array_values($kept);
    }

    /**
     * @param  array<string, mixed>  $r
     */
    private function isValidObdLogRow(array $r): bool
    {
        return ! empty($r['engine_on'])
            || ((int) ($r['rpm'] ?? 0) > 0)
            || ((int) ($r['temp_c'] ?? 0) > 0)
            || ((int) ($r['map_kpa'] ?? 0) > 0)
            || ((float) ($r['ecu_v'] ?? 0.0) > 0.0);
    }

    /**
     * @param  array<string, mixed>  $r
     * @return array<string, mixed>
     */
    private function formatObdSnapshot(array $r): array
    {
        $rawTemp = (int) ($r['temp_c'] ?? 0);

        return [
            'recorded_at' => (string) ($r['created_at'] ?? date('Y-m-d H:i:s')),
            'ts_epoch' => (int) ($r['ts_epoch'] ?? 0),
            'rpm' => max(0, (int) ($r['rpm'] ?? 0)),
            'temp_c' => $rawTemp > -40 ? max(0, $rawTemp) : 0,
            'speed_kmh' => (int) ($r['speed_kmh'] ?? 0),
            'iat_c' => (int) ($r['iat_c'] ?? 0),
            'map_kpa' => (int) ($r['map_kpa'] ?? 0),
            'load_pct' => (float) ($r['load_pct'] ?? 0.0),
            'tps_pct' => (float) ($r['tps_pct'] ?? 0.0),
            'ign_deg' => (float) ($r['ign_deg'] ?? 0.0),
            'maf_gs' => (float) ($r['maf_gs'] ?? 0.0),
            'run_time_s' => (int) ($r['run_time_s'] ?? 0),
            'fuel_pct' => (float) ($r['fuel_pct'] ?? 0.0),
            'fuel_rate_lh' => (float) ($r['fuel_rate_lh'] ?? 0.0),
            'o2_v' => (float) ($r['o2_v'] ?? 0.0),
            'stft_pct' => (float) ($r['stft_pct'] ?? 0.0),
            'mil_on' => ! empty($r['mil_on']),
            'ecu_v' => (float) ($r['ecu_v'] ?? 0.0),
            'dist_clr_km' => (int) ($r['dist_clr_km'] ?? 0),
            'dtc_cnt' => (int) ($r['dtc_cnt'] ?? 0),
            'dtc' => isset($r['dtc']) && (string) $r['dtc'] !== '' ? (string) $r['dtc'] : 'NONE',
        ];
    }
}
