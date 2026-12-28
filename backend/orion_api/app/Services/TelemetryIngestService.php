<?php

namespace App\Services;

use App\Events\OrionTelemetryAlertRaised;
use App\Models\Branch;
use App\Models\DeviceCredential;
use App\Models\MaintenanceTicket;
use App\Models\MovementEvent;
use App\Models\NodeConfig;
use App\Models\SystemEvent;
use App\Models\TelemetryLog;
use App\Models\Vehicle;
use App\Support\BranchContext;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

class TelemetryIngestService
{
    private const VALID_NODE_ID_REGEX = '/^(MITSUBISHI|ORION)-[A-Za-z0-9_-]{2,48}$/';

    private const MAX_RECORDS_PER_REQUEST = 50;

    private const VALID_ZONES = ['YARD', 'TECH_HOTSPOT', 'OFFLINE'];

    public function __construct(
        private readonly VinDecoderService $vinDecoder,
        private readonly BranchContext $branchContext,
        private readonly DtcLifecycleService $dtcLifecycle,
    ) {}

    /**
     * @return array{response: array<string, mixed>, status: int}
     */
    public function handle(Request $request): array
    {
        $payload = json_decode((string) $request->getContent(), true);
        if (! is_array($payload) || $payload === []) {
            $this->abortJson(['error' => 'INVALID_JSON', 'message' => 'Request body must be valid JSON object or array.'], 400);
        }

        $headerNodeId = trim((string) $request->header('X-Orion-Node', ''));
        $isBurstHeader = strtolower(trim((string) $request->header('X-Burst-Sync', ''))) === 'true';
        $headerSyncSsid = $this->sanitizeSyncSsid((string) $request->header('X-Sync-SSID', ''));

        $rawRecords = $this->extractRecords($payload);
        if ($rawRecords === []) {
            $this->abortJson(['error' => 'NO_RECORDS', 'message' => 'No valid records found in payload.'], 400);
        }

        if (count($rawRecords) > self::MAX_RECORDS_PER_REQUEST) {
            $this->abortJson(['error' => 'BATCH_TOO_LARGE', 'message' => 'Maximum 50 records per request.'], 422);
        }

        if ($headerNodeId === '') {
            $firstUid = trim((string) ($rawRecords[0]['unit_id'] ?? ''));
            $headerNodeId = $firstUid;
        }

        if ($headerNodeId === '' || ! preg_match(self::VALID_NODE_ID_REGEX, $headerNodeId)) {
            $this->abortJson([
                'error' => 'NODE_MISMATCH',
                'message' => 'Invalid or missing X-Orion-Node header.',
            ], Response::HTTP_FORBIDDEN);
        }

        $branchId = $this->authenticateAndResolveBranch($request, $headerNodeId);

        $normalized = $this->normalizeAndValidateRecords($rawRecords, $payload, $headerNodeId, $headerSyncSsid);
        if ($normalized === []) {
            $this->abortJson(['error' => 'NO_RECORDS', 'message' => 'No valid records with unit_id found in payload.'], 400);
        }

        usort($normalized, static function (array $a, array $b): int {
            if ($a['boot'] !== $b['boot']) {
                return $a['boot'] <=> $b['boot'];
            }
            if ($a['seq'] !== $b['seq']) {
                return $a['seq'] <=> $b['seq'];
            }

            return $a['ts_epoch'] <=> $b['ts_epoch'];
        });

        $isBurstSync = $isBurstHeader || count($normalized) > 1;
        $alertsToDispatch = [];

        $ackPayload = DB::transaction(function () use (
            $headerNodeId,
            $branchId,
            $normalized,
            $isBurstSync,
            $isBurstHeader,
            &$alertsToDispatch
        ): array {
            $this->branchContext->setBranchId($branchId);

            // Ensure vehicle & node_config exist (auto-discover)
            $vehicle = Vehicle::withoutGlobalScopes()->where('unit_id', $headerNodeId)->lockForUpdate()->first();
            if (! $vehicle) {
                $vehicle = Vehicle::withoutGlobalScopes()->create([
                    'unit_id' => $headerNodeId,
                    'branch_id' => $branchId,
                    'bay' => 'NEW',
                    'model' => 'MITSUBISHI NODE',
                    'trim' => 'AUTO-DISCOVERED',
                    'vin' => 'UNREGISTERED',
                    'color' => 'Unknown',
                    'status_label' => 'Standby (Deep Sleep)',
                    'state' => 'STANDBY',
                    'in_yard' => true,
                    'online_status' => 'ONLINE',
                    'last_boot' => 0,
                    'last_seq' => 0,
                    'last_ts_epoch' => 0,
                    'buffer_used' => 0,
                    'last_seen' => now(),
                ]);

                NodeConfig::withoutGlobalScopes()->insertOrIgnore([
                    'unit_id' => $headerNodeId,
                    'branch_id' => $branchId,
                    'sleep_cfg' => 300,
                    'deep_sleep_enabled' => false,
                    'fast_poll_s' => 10,
                    'crit_v' => 11.80,
                    'debounce_cnt' => 3,
                    'cal_slope' => 0.0047037,
                    'cal_offset' => 0.1600,
                    'pending_ack' => 0,
                    'updated_at' => now(),
                ]);

                SystemEvent::withoutGlobalScopes()->create([
                    'branch_id' => $branchId,
                    'unit_id' => $headerNodeId,
                    'event_type' => 'NODE_AUTO_DISCOVERED',
                    'severity' => 'INFO',
                    'message' => "Node baru {$headerNodeId} terdaftar otomatis saat paket pertama masuk.",
                    'created_at' => now(),
                ]);

                $vehicle = Vehicle::withoutGlobalScopes()->where('unit_id', $headerNodeId)->lockForUpdate()->firstOrFail();
            } elseif ($vehicle->branch_id === null) {
                $vehicle->branch_id = $branchId;
                $vehicle->save();
            }

            $curBoot = (int) $vehicle->last_boot;
            $curSeq = (int) $vehicle->last_seq;
            $curTs = (int) $vehicle->last_ts_epoch;
            $totalNormalized = count($normalized);

            $saved = 0;
            $maxSeqInBatch = $curSeq;
            $newestBatchRec = null;

            foreach ($normalized as $recIdx => $rec) {
                $nowStr = now()->format('Y-m-d H:i:s');
                $exists = DB::table('telemetry_logs')
                    ->where('unit_id', $rec['unit_id'])
                    ->where('boot', $rec['boot'])
                    ->where('seq', $rec['seq'])
                    ->exists();

                $logData = [
                    'branch_id' => $branchId,
                    'ts_epoch' => $rec['ts_epoch'],
                    'v_bat' => $rec['v_bat'],
                    'adc_raw_mv' => $rec['adc_raw_mv'],
                    'rtc_temp_c' => $rec['rtc_temp_c'],
                    'shunt_sleep_ua' => $rec['shunt_sleep_ua'],
                    'can_ok' => $rec['can_ok'],
                    'net_zone' => $rec['net_zone'],
                    'zone_exit_epoch' => $rec['zone_exit_epoch'],
                    'sync_ssid' => $rec['sync_ssid'],
                    'engine_on' => $rec['engine_on'],
                    'crit_alert' => $rec['crit_alert'],
                    'rpm' => $rec['rpm'],
                    'temp_c' => $rec['temp_c'],
                    'dtc_cnt' => $rec['dtc_cnt'],
                    'dtc' => $rec['dtc'],
                    'rssi' => $rec['rssi'],
                    'sleep_cfg' => $rec['sleep_cfg'],
                    'buffer_used' => $rec['buffer_used'],
                    'active_ms' => $rec['active_ms'],
                    'daily_mah' => $rec['daily_mah'],
                    'speed_kmh' => $rec['speed_kmh'],
                    'iat_c' => $rec['iat_c'],
                    'map_kpa' => $rec['map_kpa'],
                    'load_pct' => $rec['load_pct'],
                    'tps_pct' => $rec['tps_pct'],
                    'ign_deg' => $rec['ign_deg'],
                    'maf_gs' => $rec['maf_gs'],
                    'run_time_s' => $rec['run_time_s'],
                    'fuel_pct' => $rec['fuel_pct'],
                    'fuel_rate_lh' => $rec['fuel_rate_lh'],
                    'o2_v' => $rec['o2_v'],
                    'stft_pct' => $rec['stft_pct'],
                    'mil_on' => $rec['mil_on'],
                    'ecu_v' => $rec['ecu_v'],
                    'dist_clr_km' => $rec['dist_clr_km'],
                ];

                if ($exists) {
                    DB::table('telemetry_logs')
                        ->where('unit_id', $rec['unit_id'])
                        ->where('boot', $rec['boot'])
                        ->where('seq', $rec['seq'])
                        ->update($logData);
                } else {
                    $logData['unit_id'] = $rec['unit_id'];
                    $logData['boot'] = $rec['boot'];
                    $logData['seq'] = $rec['seq'];
                    $logData['created_at'] = $nowStr;
                    DB::table('telemetry_logs')->insert($logData);
                }

                $saved++;
                if ($rec['seq'] > $maxSeqInBatch) {
                    $maxSeqInBatch = $rec['seq'];
                }

                // Track newest record strictly by (boot, seq, ts_epoch)
                if (
                    $newestBatchRec === null
                    || $rec['boot'] > $newestBatchRec['boot']
                    || ($rec['boot'] === $newestBatchRec['boot'] && $rec['seq'] > $newestBatchRec['seq'])
                    || ($rec['boot'] === $newestBatchRec['boot'] && $rec['seq'] === $newestBatchRec['seq'] && $rec['ts_epoch'] >= $newestBatchRec['ts_epoch'])
                ) {
                    $newestBatchRec = $rec;
                }

                // Movement zone transition detection (predecessor + historical successor re-evaluation)
                $this->evaluateMovementTransition($rec, $branchId, $alertsToDispatch);

                $isHistoricalInsert = ($rec['boot'] < $curBoot)
                    || ($rec['boot'] === $curBoot && $rec['seq'] < $curSeq);
                $nextRec = ($recIdx + 1 < $totalNormalized) ? $normalized[$recIdx + 1] : null;
                $hasContiguousNextInBatch = $nextRec !== null
                    && $nextRec['unit_id'] === $rec['unit_id']
                    && $nextRec['boot'] === $rec['boot']
                    && $nextRec['seq'] === ($rec['seq'] + 1)
                    && in_array($nextRec['net_zone'], self::VALID_ZONES, true);

                if ($isHistoricalInsert && ! $hasContiguousNextInBatch) {
                    $succ = $this->findSuccessor($rec['unit_id'], $rec['boot'], $rec['seq'], $rec['ts_epoch']);
                    if ($succ && in_array((string) $succ->net_zone, self::VALID_ZONES, true)) {
                        $this->evaluateMovementTransition((array) $succ, $branchId, $alertsToDispatch);
                    }
                }
            }

            if ($isBurstHeader && $saved > 0) {
                SystemEvent::withoutGlobalScopes()->create([
                    'branch_id' => $branchId,
                    'unit_id' => $headerNodeId,
                    'event_type' => 'BURST_SYNC',
                    'severity' => 'INFO',
                    'message' => "Burst sync ingested {$saved} offline record(s) from Two-Tier RTC/Flash buffer (seq up to #{$maxSeqInBatch}).",
                    'created_at' => now(),
                ]);
            }

            $nodeConfig = NodeConfig::withoutGlobalScopes()->where('unit_id', $headerNodeId)->lockForUpdate()->first();
            $critV = $nodeConfig ? (float) $nodeConfig->crit_v : 11.80;

            if ($newestBatchRec !== null) {
                $isNewer = ($newestBatchRec['boot'] > $curBoot)
                    || ($newestBatchRec['boot'] === $curBoot && $newestBatchRec['seq'] > $curSeq)
                    || ($newestBatchRec['boot'] === $curBoot && $newestBatchRec['seq'] === $curSeq && $newestBatchRec['ts_epoch'] >= $curTs);

                if ($isNewer) {
                    $vBat = (float) $newestBatchRec['v_bat'];
                    $engineOn = ($newestBatchRec['engine_on'] === 1)
                        || ($newestBatchRec['rpm'] > 0)
                        || ($newestBatchRec['temp_c'] > 0)
                        || ($newestBatchRec['map_kpa'] > 0)
                        || ($newestBatchRec['ecu_v'] > 0.0);
                    $altCharging = ($vBat >= 13.50);
                    $isWarmupActive = $engineOn || $altCharging;
                    $canOk = $newestBatchRec['can_ok'] === 1;
                    $critAlertFlag = $newestBatchRec['crit_alert'] === 1;
                    $dtcCode = strtoupper(trim((string) $newestBatchRec['dtc']));
                    $dtcCnt = (int) $newestBatchRec['dtc_cnt'];
                    $hasActiveDtc = ($dtcCnt > 0 && $dtcCode !== '' && $dtcCode !== 'NONE' && $dtcCode !== 'PENDING');
                    $hasSilentDtc = ($dtcCnt > 0 && ! $hasActiveDtc);
                    $isBatteryCrit = ($vBat < $critV);

                    if ($isBatteryCrit) {
                        $newState = 'CRITICAL';
                        $newStatusLabel = 'Critical Battery Drain';
                    } elseif ($isWarmupActive) {
                        $newState = 'WARMUP';
                        $newStatusLabel = $altCharging ? 'Alternator Charging' : 'Engine Warm-Up Active';
                    } elseif ($hasActiveDtc) {
                        $newState = 'CRITICAL';
                        $newStatusLabel = "DTC {$dtcCode} Active";
                    } elseif (! $canOk) {
                        $newState = 'STANDBY';
                        $newStatusLabel = 'CAN Loopback Fault';
                    } elseif ($vBat < 12.20) {
                        $newState = 'STANDBY';
                        $newStatusLabel = 'Low Battery Warning';
                    } elseif ($dtcCnt > 0 || $critAlertFlag) {
                        $newState = 'STANDBY';
                        $newStatusLabel = 'DTC Check Pending';
                    } else {
                        $newState = 'STANDBY';
                        $newStatusLabel = 'Standby (Deep Sleep)';
                    }

                    // Preserve "Warm-Up Dispatched" if set within last 45 minutes and vehicle is still standby
                    $recentDispatch = SystemEvent::withoutGlobalScopes()
                        ->where('unit_id', $headerNodeId)
                        ->where('event_type', 'WARMUP_DISPATCH')
                        ->where('created_at', '>=', now()->subMinutes(45))
                        ->exists();
                    if ($recentDispatch && $newState === 'STANDBY') {
                        $newStatusLabel = 'Warm-Up Dispatched';
                    }

                    $resolvedZone = in_array($newestBatchRec['net_zone'], self::VALID_ZONES, true)
                        ? $newestBatchRec['net_zone']
                        : ((string) $vehicle->net_zone ?: 'UNKNOWN');
                    $inYard = ($resolvedZone === 'YARD' || $resolvedZone === 'UNKNOWN');

                    $vehUpdates = [
                        'status_label' => $newStatusLabel,
                        'state' => $newState,
                        'in_yard' => $inYard,
                        'online_status' => ($resolvedZone === 'OFFLINE') ? 'OFFLINE' : 'ONLINE',
                        'v_bat' => $vBat,
                        'adc_raw_mv' => (int) $newestBatchRec['adc_raw_mv'],
                        'rtc_temp_c' => (float) $newestBatchRec['rtc_temp_c'],
                        'can_ok' => $canOk,
                        'rssi' => (int) $newestBatchRec['rssi'],
                        'net_zone' => $resolvedZone,
                        'sync_ssid' => (string) $newestBatchRec['sync_ssid'],
                        'net_zone_boot' => max(0, (int) $newestBatchRec['boot']),
                        'net_zone_seq' => max(0, (int) $newestBatchRec['seq']),
                        'net_zone_ts' => max(0, (int) $newestBatchRec['ts_epoch']),
                        'buffer_used' => max(0, min(5000, (int) $newestBatchRec['buffer_used'])),
                        'last_boot' => (int) $newestBatchRec['boot'],
                        'last_seq' => (int) $newestBatchRec['seq'],
                        'last_ts_epoch' => (int) $newestBatchRec['ts_epoch'],
                        'speed_kmh' => (int) $newestBatchRec['speed_kmh'],
                        'iat_c' => (int) $newestBatchRec['iat_c'],
                        'map_kpa' => (int) $newestBatchRec['map_kpa'],
                        'load_pct' => (float) $newestBatchRec['load_pct'],
                        'tps_pct' => (float) $newestBatchRec['tps_pct'],
                        'ign_deg' => (float) $newestBatchRec['ign_deg'],
                        'maf_gs' => (float) $newestBatchRec['maf_gs'],
                        'run_time_s' => (int) $newestBatchRec['run_time_s'],
                        'fuel_pct' => (float) $newestBatchRec['fuel_pct'],
                        'fuel_rate_lh' => (float) $newestBatchRec['fuel_rate_lh'],
                        'o2_v' => (float) $newestBatchRec['o2_v'],
                        'stft_pct' => (float) $newestBatchRec['stft_pct'],
                        'mil_on' => $newestBatchRec['mil_on'] === 1,
                        'ecu_v' => (float) $newestBatchRec['ecu_v'],
                        'dist_clr_km' => (int) $newestBatchRec['dist_clr_km'],
                        'last_seen' => now(),
                    ];

                    Vehicle::withoutGlobalScopes()->where('unit_id', $headerNodeId)->update($vehUpdates);
                    $vehicle->refresh();

                    // Auto-VIN & non-destructive unit-swap guard
                    $incomingVin = (string) ($newestBatchRec['ecu_vin'] ?? '');
                    if ($incomingVin !== '') {
                        $this->vinDecoder->processIncomingEcuVin($vehicle, $incomingVin, $branchId);
                    }

                    // Sync DTC lifecycle (deduplicate active codes, snapshot freeze-frame, auto-clear on healthy CAN)
                    $this->dtcLifecycle->syncFromTelemetry($branchId, $headerNodeId, $newestBatchRec, now());

                    // Alert audit & auto-ticket (strictly separated: ce8871c behavior)
                    if ($isBatteryCrit || $hasActiveDtc || $hasSilentDtc) {
                        $issueParts = [];
                        if ($isBatteryCrit) {
                            $issueParts[] = sprintf('Tegangan kritis %.2fV (< %.2fV)', $vBat, $critV);
                        }
                        if ($hasActiveDtc) {
                            $issueParts[] = "Kode DTC {$dtcCode} aktif";
                        } elseif ($hasSilentDtc) {
                            $issueParts[] = "ECU melaporkan {$dtcCnt} kode DTC (Mode 03/07/0A kosong, cek UDS/MUT-III)";
                        }
                        $issueSummary = mb_substr(implode(' & ', $issueParts), 0, 128);
                        $evType = $isBatteryCrit ? 'CRITICAL_BATTERY' : 'DTC_ALERT';
                        $evSeverity = ($isBatteryCrit || $hasActiveDtc) ? 'CRITICAL' : 'WARNING';

                        $recentEvExists = SystemEvent::withoutGlobalScopes()
                            ->where('unit_id', $headerNodeId)
                            ->where('event_type', $evType)
                            ->where('created_at', '>=', now()->subMinutes(15))
                            ->exists();

                        if (! $recentEvExists) {
                            SystemEvent::withoutGlobalScopes()->create([
                                'branch_id' => $branchId,
                                'unit_id' => $headerNodeId,
                                'event_type' => $evType,
                                'severity' => $evSeverity,
                                'message' => $issueSummary,
                                'created_at' => now(),
                            ]);

                            $alertsToDispatch[] = [
                                'branchId' => $branchId,
                                'unitId' => $headerNodeId,
                                'eventType' => $evType,
                                'payload' => [
                                    'v_bat' => $vBat,
                                    'crit_v' => $critV,
                                    'dtc' => $dtcCode,
                                    'dtc_cnt' => $dtcCnt,
                                    'severity' => $evSeverity,
                                    'message' => $issueSummary,
                                ],
                                'dedupKey' => "{$evType}:{$headerNodeId}:{$newestBatchRec['boot']}:{$newestBatchRec['seq']}",
                            ];
                        }

                        if ($isBatteryCrit || $hasActiveDtc) {
                            $hasTicket = MaintenanceTicket::withoutGlobalScopes()
                                ->where('unit_id', $headerNodeId)
                                ->exists();
                            if (! $hasTicket) {
                                $code = 'TKT-'.str_pad((string) ($newestBatchRec['seq'] % 10000), 4, '0', STR_PAD_LEFT);
                                MaintenanceTicket::withoutGlobalScopes()->insertOrIgnore([
                                    'branch_id' => $branchId,
                                    'ticket_code' => $code,
                                    'unit_id' => $headerNodeId,
                                    'bay' => (string) $vehicle->bay,
                                    'issue_summary' => $issueSummary,
                                    'status' => 'OPEN',
                                    'assigned_to' => null,
                                    'handover_note' => null,
                                    'updated_at' => now(),
                                ]);
                            }
                        }
                    }
                }
            }

            // Piggyback ACK (reset pending_ack = 0 inside same transaction)
            $serverEpoch = time();
            if ($nodeConfig && $nodeConfig->pending_ack) {
                $nodeConfig->pending_ack = false;
                $nodeConfig->updated_at = now();
                $nodeConfig->save();

                return [
                    'status' => 'ok',
                    'saved' => $saved,
                    'pending_ack' => true,
                    'crit_v' => round((float) $nodeConfig->crit_v, 2),
                    'slope_m' => (float) $nodeConfig->cal_slope,
                    'offset_c' => (float) $nodeConfig->cal_offset,
                    'sleep_cfg' => (string) $nodeConfig->sleep_cfg,
                    'deep_sleep' => (bool) $nodeConfig->deep_sleep_enabled,
                    'fast_poll_s' => (int) $nodeConfig->fast_poll_s,
                    'debounce_cnt' => (int) $nodeConfig->debounce_cnt,
                    'server_epoch' => $serverEpoch,
                ];
            }

            return [
                'status' => 'ok',
                'saved' => $saved,
                'pending_ack' => false,
                'server_epoch' => $serverEpoch,
            ];
        });

        // Invalidate micro-cache for this branch and global view
        Cache::forget("orion:fleet_snapshot:branch:{$branchId}");
        Cache::forget('orion:fleet_snapshot:branch:all');

        // Dispatch alert events AFTER transaction commit (for Stage 4 listeners)
        foreach ($alertsToDispatch as $alert) {
            OrionTelemetryAlertRaised::dispatch(
                $alert['branchId'],
                $alert['unitId'],
                $alert['eventType'],
                $alert['payload'],
                $alert['dedupKey'],
            );
        }

        return [
            'response' => $ackPayload,
            'status' => Response::HTTP_OK,
        ];
    }

    /**
     * @param  array<string, mixed>  $rec
     * @param  array<int, array<string, mixed>>  $alertsToDispatch
     */
    private function evaluateMovementTransition(array $rec, int $branchId, array &$alertsToDispatch): void
    {
        $toZone = (string) ($rec['net_zone'] ?? 'UNKNOWN');
        if (! in_array($toZone, self::VALID_ZONES, true)) {
            return;
        }

        $unitId = (string) $rec['unit_id'];
        $boot = (int) $rec['boot'];
        $seq = (int) $rec['seq'];
        $tsEpoch = (int) $rec['ts_epoch'];

        $pred = $this->findPredecessor($unitId, $boot, $seq, $tsEpoch);
        if (! $pred) {
            return;
        }

        $fromZone = (string) $pred->net_zone;
        if (! in_array($fromZone, self::VALID_ZONES, true) || $fromZone === $toZone) {
            return;
        }

        $predBoot = (int) $pred->boot;
        $zoneExitEpoch = (int) ($rec['zone_exit_epoch'] ?? 0);

        if ($fromZone === 'YARD' && ($toZone === 'TECH_HOTSPOT' || $toZone === 'OFFLINE')) {
            // Suppress unconfirmed cold-boot OFFLINE transition across reboot without zone_exit_epoch
            if ($toZone === 'OFFLINE' && $boot !== $predBoot && $zoneExitEpoch === 0) {
                return;
            }

            $exitEpoch = ($zoneExitEpoch > 0 && $zoneExitEpoch <= $tsEpoch && ($tsEpoch - $zoneExitEpoch) <= 620)
                ? $zoneExitEpoch
                : $tsEpoch;

            $evId = sprintf('MV-%s-%d-%d-OUT', substr(md5($unitId), 0, 6), $boot, $seq);
            $inserted = DB::table('movement_events')->insertOrIgnore([
                'id' => $evId,
                'branch_id' => $branchId,
                'unit_id' => $unitId,
                'event_type' => 'EXIT_YARD',
                'from_zone' => 'YARD',
                'to_zone' => $toZone,
                'event_epoch' => max(0, $exitEpoch),
                'boot_id' => max(0, $boot),
                'seq_no' => max(0, $seq),
                'v_bat' => (float) ($rec['v_bat'] ?? 12.60),
                'rpm' => max(0, (int) ($rec['rpm'] ?? 0)),
                'speed_kmh' => (int) ($rec['speed_kmh'] ?? 0),
                'departed' => Carbon::createFromTimestamp(max(1, $exitEpoch))->format('Y-m-d H:i:s'),
                'returned' => null,
                'away_min' => null,
                'debounce_hits' => 3,
                'tag' => null,
                'created_at' => now(),
            ]);

            if ($inserted > 0) {
                $alertsToDispatch[] = [
                    'branchId' => $branchId,
                    'unitId' => $unitId,
                    'eventType' => 'EXIT_YARD',
                    'payload' => [
                        'event_id' => $evId,
                        'from_zone' => 'YARD',
                        'to_zone' => $toZone,
                        'event_epoch' => $exitEpoch,
                        'v_bat' => (float) ($rec['v_bat'] ?? 12.60),
                    ],
                    'dedupKey' => "EXIT_YARD:{$unitId}:{$boot}:{$seq}",
                ];
            }
        } elseif (($fromZone === 'TECH_HOTSPOT' || $fromZone === 'OFFLINE') && $toZone === 'YARD') {
            $prevMove = MovementEvent::withoutGlobalScopes()
                ->where('unit_id', $unitId)
                ->where(function ($q) use ($boot, $seq) {
                    $q->where('boot_id', '<', $boot)
                        ->orWhere(function ($q2) use ($boot, $seq) {
                            $q2->where('boot_id', $boot)->where('seq_no', '<', $seq);
                        });
                })
                ->orderByDesc('boot_id')
                ->orderByDesc('seq_no')
                ->orderByDesc('event_epoch')
                ->first();

            $hasOpenExit = $prevMove
                && $prevMove->event_type === 'EXIT_YARD'
                && $prevMove->returned === null;

            if (! $hasOpenExit) {
                return;
            }

            if ($tsEpoch >= (int) $prevMove->event_epoch && ($tsEpoch - (int) $prevMove->event_epoch) < 60) {
                DB::table('movement_events')->where('id', $prevMove->id)->delete();

                return;
            }

            $evId = sprintf('MV-%s-%d-%d-IN', substr(md5($unitId), 0, 6), $boot, $seq);
            $enterTime = Carbon::createFromTimestamp(max(1, $tsEpoch))->format('Y-m-d H:i:s');
            $inserted = DB::table('movement_events')->insertOrIgnore([
                'id' => $evId,
                'branch_id' => $branchId,
                'unit_id' => $unitId,
                'event_type' => 'ENTER_YARD',
                'from_zone' => $fromZone,
                'to_zone' => 'YARD',
                'event_epoch' => max(0, $tsEpoch),
                'boot_id' => max(0, $boot),
                'seq_no' => max(0, $seq),
                'v_bat' => (float) ($rec['v_bat'] ?? 12.60),
                'rpm' => max(0, (int) ($rec['rpm'] ?? 0)),
                'speed_kmh' => (int) ($rec['speed_kmh'] ?? 0),
                'departed' => $enterTime,
                'returned' => $enterTime,
                'away_min' => null,
                'debounce_hits' => 2,
                'tag' => null,
                'created_at' => now(),
            ]);

            if ($inserted > 0) {
                $alertsToDispatch[] = [
                    'branchId' => $branchId,
                    'unitId' => $unitId,
                    'eventType' => 'ENTER_YARD',
                    'payload' => [
                        'event_id' => $evId,
                        'from_zone' => $fromZone,
                        'to_zone' => 'YARD',
                        'event_epoch' => $tsEpoch,
                        'v_bat' => (float) ($rec['v_bat'] ?? 12.60),
                    ],
                    'dedupKey' => "ENTER_YARD:{$unitId}:{$boot}:{$seq}",
                ];
            }
        }
    }

    private function findPredecessor(string $unitId, int $boot, int $seq, int $tsEpoch): ?object
    {
        return DB::table('telemetry_logs')
            ->where('unit_id', $unitId)
            ->whereIn('net_zone', self::VALID_ZONES)
            ->where(function ($q) use ($boot, $seq, $tsEpoch) {
                $q->where('boot', '<', $boot)
                    ->orWhere(function ($q2) use ($boot, $seq) {
                        $q2->where('boot', $boot)->where('seq', '<', $seq);
                    })
                    ->orWhere(function ($q3) use ($boot, $seq, $tsEpoch) {
                        $q3->where('boot', $boot)->where('seq', $seq)->where('ts_epoch', '<', $tsEpoch);
                    });
            })
            ->orderByDesc('boot')
            ->orderByDesc('seq')
            ->orderByDesc('ts_epoch')
            ->first();
    }

    private function findSuccessor(string $unitId, int $boot, int $seq, int $tsEpoch): ?object
    {
        return DB::table('telemetry_logs')
            ->where('unit_id', $unitId)
            ->whereIn('net_zone', self::VALID_ZONES)
            ->where(function ($q) use ($boot, $seq, $tsEpoch) {
                $q->where('boot', '>', $boot)
                    ->orWhere(function ($q2) use ($boot, $seq) {
                        $q2->where('boot', $boot)->where('seq', '>', $seq);
                    })
                    ->orWhere(function ($q3) use ($boot, $seq, $tsEpoch) {
                        $q3->where('boot', $boot)->where('seq', $seq)->where('ts_epoch', '>', $tsEpoch);
                    });
            })
            ->orderBy('boot')
            ->orderBy('seq')
            ->orderBy('ts_epoch')
            ->first();
    }

    private function authenticateAndResolveBranch(Request $request, string $nodeId): int
    {
        $deviceToken = trim((string) $request->header('X-Device-Token', ''));

        if ($deviceToken !== '') {
            $tokenHash = hash('sha256', $deviceToken);
            $cred = DeviceCredential::withoutGlobalScopes()
                ->where('unit_id', $nodeId)
                ->where('token_hash', $tokenHash)
                ->first();

            if (! $cred || $cred->revoked_at !== null) {
                $this->abortJson([
                    'error' => 'INVALID_DEVICE_TOKEN',
                    'message' => 'Device token is invalid or revoked.',
                ], Response::HTTP_UNAUTHORIZED);
            }

            $cred->last_used_at = now();
            $cred->save();

            return (int) $cred->branch_id;
        }

        if (config('orion.require_device_token', false)) {
            $this->abortJson([
                'error' => 'DEVICE_TOKEN_REQUIRED',
                'message' => 'X-Device-Token header is required.',
            ], Response::HTTP_UNAUTHORIZED);
        }

        $sharedToken = (string) config('orion.node_auth_token', '');
        if ($sharedToken !== '') {
            $incomingShared = (string) $request->header('X-Node-Token', '');
            if ($incomingShared === '' || ! hash_equals($sharedToken, $incomingShared)) {
                $this->abortJson([
                    'error' => 'INVALID_NODE_TOKEN',
                    'message' => 'X-Node-Token is invalid or missing.',
                ], Response::HTTP_UNAUTHORIZED);
            }
        }

        $existingBranchId = Vehicle::withoutGlobalScopes()->where('unit_id', $nodeId)->value('branch_id');
        if ($existingBranchId !== null) {
            return (int) $existingBranchId;
        }

        $defaultBranchId = Branch::where('code', 'DIPO-SMR')->value('id')
            ?? Branch::orderBy('id')->value('id');

        if ($defaultBranchId === null) {
            $this->abortJson([
                'error' => 'NO_BRANCH_CONFIGURED',
                'message' => 'Default branch is not configured. Run OrionInitialSeeder.',
            ], Response::HTTP_INTERNAL_SERVER_ERROR);
        }

        return (int) $defaultBranchId;
    }

    /**
     * @param  array<mixed>  $payload
     * @return array<int, array<string, mixed>>
     */
    private function extractRecords(array $payload): array
    {
        if (array_is_list($payload)) {
            return array_values(array_filter($payload, 'is_array'));
        }
        if (isset($payload['records']) && is_array($payload['records'])) {
            return array_values(array_filter($payload['records'], 'is_array'));
        }

        return [$payload];
    }

    /**
     * @param  array<int, array<string, mixed>>  $rawRecords
     * @param  array<mixed>  $payload
     * @return array<int, array<string, mixed>>
     */
    private function normalizeAndValidateRecords(
        array $rawRecords,
        array $payload,
        string $headerNodeId,
        string $headerSyncSsid
    ): array {
        $normalized = [];
        $topBuf = isset($payload['buffer_used']) ? (int) $payload['buffer_used'] : 0;

        foreach ($rawRecords as $r) {
            $unitId = trim((string) ($r['unit_id'] ?? $headerNodeId));
            if ($unitId === '') {
                continue;
            }
            if (strcasecmp($unitId, $headerNodeId) !== 0) {
                $this->abortJson([
                    'error' => 'NODE_MISMATCH',
                    'message' => 'Payload unit_id does not match X-Orion-Node header.',
                ], Response::HTTP_FORBIDDEN);
            }

            $seq = isset($r['seq']) ? (int) $r['seq'] : (isset($r['boot']) ? (int) $r['boot'] : 1);
            $recSyncSsid = (isset($r['sync_ssid']) && is_string($r['sync_ssid']) && trim($r['sync_ssid']) !== '')
                ? $this->sanitizeSyncSsid($r['sync_ssid'])
                : $headerSyncSsid;

            $rawVin = '';
            if (isset($r['ecu_vin']) && is_string($r['ecu_vin'])) {
                $rawVin = $r['ecu_vin'];
            } elseif (isset($r['vin']) && is_string($r['vin'])) {
                $rawVin = $r['vin'];
            }

            $normalized[] = [
                'unit_id' => $headerNodeId,
                'seq' => $seq,
                'boot' => (int) ($r['boot'] ?? 1),
                'ts_epoch' => (int) ($r['ts_epoch'] ?? time()),
                'v_bat' => round((float) ($r['v_bat'] ?? 12.0), 2),
                'adc_raw_mv' => (int) ($r['adc_raw_mv'] ?? 2150),
                'rtc_temp_c' => round((float) ($r['rtc_temp_c'] ?? 30.0), 2),
                'shunt_sleep_ua' => (int) ($r['shunt_sleep_ua'] ?? 0),
                'can_ok' => (! isset($r['can_ok']) || ! empty($r['can_ok'])) ? 1 : 0,
                'net_zone' => $this->normalizeNetZone((string) ($r['net_zone'] ?? 'UNKNOWN')),
                'zone_exit_epoch' => isset($r['zone_exit_epoch']) ? max(0, (int) $r['zone_exit_epoch']) : 0,
                'sync_ssid' => $recSyncSsid,
                'engine_on' => ! empty($r['engine_on']) ? 1 : 0,
                'crit_alert' => ! empty($r['crit_alert']) ? 1 : 0,
                'rpm' => (int) ($r['rpm'] ?? 0),
                'temp_c' => (int) ($r['temp_c'] ?? 0),
                'dtc_cnt' => max(0, (int) ($r['dtc_cnt'] ?? 0)),
                'dtc' => mb_substr(strtoupper(trim((string) ($r['dtc'] ?? 'NONE'))), 0, 32) ?: 'NONE',
                'rssi' => (int) ($r['rssi'] ?? -60),
                'sleep_cfg' => $this->parseSleepCfgSeconds($r['sleep_cfg'] ?? 300),
                'buffer_used' => max(0, isset($r['buffer_used']) ? (int) $r['buffer_used'] : $topBuf),
                'active_ms' => (int) ($r['active_ms'] ?? 1500),
                'daily_mah' => round((float) ($r['daily_mah'] ?? 0.0), 2),
                'speed_kmh' => max(0, min(255, (int) ($r['speed_kmh'] ?? 0))),
                'iat_c' => max(-40, min(215, (int) ($r['iat_c'] ?? 0))),
                'map_kpa' => max(0, min(255, (int) ($r['map_kpa'] ?? 0))),
                'load_pct' => round((float) ($r['load_pct'] ?? 0.0), 1),
                'tps_pct' => round((float) ($r['tps_pct'] ?? 0.0), 1),
                'ign_deg' => round((float) ($r['ign_deg'] ?? 0.0), 1),
                'maf_gs' => round((float) ($r['maf_gs'] ?? 0.0), 2),
                'run_time_s' => max(0, (int) ($r['run_time_s'] ?? 0)),
                'fuel_pct' => round((float) ($r['fuel_pct'] ?? 0.0), 1),
                'fuel_rate_lh' => round((float) ($r['fuel_rate_lh'] ?? 0.0), 2),
                'o2_v' => round((float) ($r['o2_v'] ?? 0.0), 2),
                'stft_pct' => round((float) ($r['stft_pct'] ?? 0.0), 1),
                'mil_on' => ! empty($r['mil_on']) ? 1 : 0,
                'ecu_v' => round((float) ($r['ecu_v'] ?? 0.0), 2),
                'dist_clr_km' => max(0, (int) ($r['dist_clr_km'] ?? 0)),
                'ecu_vin' => strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $rawVin) ?? ''),
            ];
        }

        return $normalized;
    }

    private function normalizeNetZone(string $raw): string
    {
        $upper = strtoupper(trim($raw));
        if (in_array($upper, ['YARD', 'TECH_HOTSPOT', 'OFFLINE'], true)) {
            return $upper;
        }
        if ($upper === 'TECH' || $upper === 'HOTSPOT') {
            return 'TECH_HOTSPOT';
        }

        return 'UNKNOWN';
    }

    private function parseSleepCfgSeconds(mixed $raw): int
    {
        if (is_int($raw) || is_float($raw)) {
            return max(10, (int) round((float) $raw));
        }
        $s = trim((string) $raw);
        if ($s === '') {
            return 300;
        }
        if (preg_match('/(\d+(?:\.\d+)?)\s*(?:hour|hr|h|jam)/i', $s, $m)) {
            return max(60, (int) round(((float) $m[1]) * 3600));
        }
        if (preg_match('/(\d+(?:\.\d+)?)\s*(?:min|mnt|m)/i', $s, $m)) {
            return max(10, (int) round(((float) $m[1]) * 60));
        }
        if (preg_match('/(\d+(?:\.\d+)?)\s*(?:sec|s|detik)/i', $s, $m)) {
            return max(5, (int) round((float) $m[1]));
        }
        if (ctype_digit($s)) {
            return max(10, (int) $s);
        }

        return 300;
    }

    private function sanitizeSyncSsid(string $raw): string
    {
        $clean = preg_replace('/[^\x20-\x7E]/', '', $raw) ?? '';

        return substr(trim($clean), 0, 32);
    }

    /**
     * @param  array<string, mixed>  $body
     */
    private function abortJson(array $body, int $status): never
    {
        throw new HttpResponseException(
            response(json_encode($body, JSON_UNESCAPED_SLASHES), $status)
                ->header('Content-Type', 'application/json')
        );
    }
}
