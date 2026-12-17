<?php
/**
 * ORION Telemetry System - Live API Polling Endpoint (GET)
 * Endpoint: http://localhost/dipo_api/get_data.php
 * Polled every 3000ms by TelemetryContext.tsx in LIVE_API mode.
 *
 * Implements:
 * 1. Strict Typing matching src/lib/telemetry-sync.ts
 * 2. Timeout & Missed Check-in Detection (3x sleep_cfg debounce)
 * 3. Mass Disconnect Guard (>=66% simultaneous disconnect = Gateway/AP Outage, prevents false DEPARTED)
 * 4. Includes 'configs' (node_configs) and 'movement' (movement_events) for full two-way synchronization
 */

/** @var PDO $pdo */
$pdo = require __DIR__ . '/db.php';
require_once __DIR__ . '/vin_decoder.php';

// Single Named Constant ambang batas status online live (Task 2.1)
// Disetel 10 detik untuk mengakomodasi 5 detik siklus kirim nominal ESP32
// ditambah jitter scan WiFi background blocking (14 channel x 250ms = ~3.5 detik).
const ONLINE_THRESHOLD_SEC = 10;
const MIN_VALID_TRIP_SEC = 60;

function isValidObdLogRow(array $r): bool {
    return !empty($r['engine_on'])
        || ((int)($r['rpm'] ?? 0) > 0)
        || ((int)($r['temp_c'] ?? 0) > 0)
        || ((int)($r['map_kpa'] ?? 0) > 0)
        || ((float)($r['ecu_v'] ?? 0.0) > 0.0);
}

function formatObdSnapshot(array $r): array {
    $rawTemp = isset($r['temp_c']) ? (int)$r['temp_c'] : 0;
    return [
        'recorded_at'  => isset($r['created_at']) ? (string)$r['created_at'] : date('Y-m-d H:i:s'),
        'ts_epoch'     => isset($r['ts_epoch']) ? (int)$r['ts_epoch'] : 0,
        'rpm'          => max(0, (int)($r['rpm'] ?? 0)),
        'temp_c'       => $rawTemp > -40 ? max(0, $rawTemp) : 0,
        'speed_kmh'    => (int)($r['speed_kmh'] ?? 0),
        'iat_c'        => (int)($r['iat_c'] ?? 0),
        'map_kpa'      => (int)($r['map_kpa'] ?? 0),
        'load_pct'     => (float)($r['load_pct'] ?? 0.0),
        'tps_pct'      => (float)($r['tps_pct'] ?? 0.0),
        'ign_deg'      => (float)($r['ign_deg'] ?? 0.0),
        'maf_gs'       => (float)($r['maf_gs'] ?? 0.0),
        'run_time_s'   => (int)($r['run_time_s'] ?? 0),
        'fuel_pct'     => (float)($r['fuel_pct'] ?? 0.0),
        'fuel_rate_lh' => (float)($r['fuel_rate_lh'] ?? 0.0),
        'o2_v'         => (float)($r['o2_v'] ?? 0.0),
        'stft_pct'     => (float)($r['stft_pct'] ?? 0.0),
        'mil_on'       => !empty($r['mil_on']),
        'ecu_v'        => (float)($r['ecu_v'] ?? 0.0),
        'dist_clr_km'  => (int)($r['dist_clr_km'] ?? 0),
        'dtc_cnt'      => (int)($r['dtc_cnt'] ?? 0),
        'dtc'          => isset($r['dtc']) && (string)$r['dtc'] !== '' ? (string)$r['dtc'] : 'NONE',
    ];
}

/**
 * Downsample telemetry history rows in ascending time order so 15m/1h windows stay detailed
 * while 6h/24h horizons stay lightweight (max ~96 points instead of a tiny LIMIT 24 window).
 */
function downsampleTelemetryHistory(array $ascRows, int $now): array {
    $total = count($ascRows);
    if ($total <= 96) {
        return $ascRows;
    }

    $resolveTs = static function (array $r, int $idx) use ($total, $now): int {
        $rawTs = isset($r['ts_epoch']) ? (int)$r['ts_epoch'] : 0;
        if ($rawTs > 0) {
            return $rawTs;
        }
        $createdTs = isset($r['created_ts']) ? (int)$r['created_ts'] : 0;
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
        $bKey = $tier . ':' . (string)intdiv($ts, $step);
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
            $pick = (int)round($i * ($recentCount - 1) / ($maxRecent - 1));
            $entry = $recentRows[$pick];
            $kept[$entry['idx']] = $entry['row'];
        }
    }

    // Selalu sertakan titik terlama dan titik terbaru tanpa terpotong
    $kept[0] = $ascRows[0];
    $kept[$total - 1] = $ascRows[$total - 1];
    ksort($kept);
    return array_values($kept);
}

$reqMethod = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$isHead = ($reqMethod === 'HEAD');
if ($reqMethod !== 'GET' && !$isHead) {
    sendJson(['error' => 'METHOD_NOT_ALLOWED', 'message' => 'Use GET method.'], 405);
}

// Micro-cache 2.0s untuk melindungi kuota MySQL JawsDB (3.600 query/jam) dari spam polling frontend
$cacheFile = sys_get_temp_dir() . '/orion_get_data_cache.json';
$cacheTtl = 2.0;
$noCache = isset($_GET['nocache']) && $_GET['nocache'] === '1';
if (!$noCache && is_file($cacheFile) && (microtime(true) - @filemtime($cacheFile)) < $cacheTtl) {
    $cached = @file_get_contents($cacheFile);
    if (!empty($cached)) {
        http_response_code(200);
        header("Content-Type: application/json; charset=utf-8");
        header("Cache-Control: no-store, no-cache, must-revalidate, max-age=0");
        header("Pragma: no-cache");
        header("X-Orion-Cache: HIT");
        if (!$isHead) {
            echo $cached;
        }
        exit(0);
    }
}

try {
    // 1. Ambil seluruh unit kendaraan + selisih detik last_seen langsung via TIMESTAMPDIFF SQL
    $stmtVehicles = $pdo->query("
        SELECT *, TIMESTAMPDIFF(SECOND, `last_seen`, NOW()) AS `last_seen_sec`
        FROM `vehicles`
        ORDER BY `unit_id` ASC
    ");
    $vehicles = $stmtVehicles->fetchAll();

    if (empty($vehicles)) {
        sendJson(['units' => [], 'configs' => (object)[], 'movement' => [], 'movement_events' => []]);
    }

    $totalVehicles = count($vehicles);
    $timedOutUnits = [];
    $now = time();

    // 2. Ambil log terbaru penuh + riwayat multi-resolusi per unit via index idx_unit_created
    $latestLogs = [];
    $historyMap = [];
    foreach ($vehicles as $v) {
        $historyMap[$v['unit_id']] = [];
    }
    $rawHistoryByUnit = [];
    $stmtLatest = $pdo->prepare("
        SELECT *
        FROM `telemetry_logs`
        WHERE `unit_id` = :uid
        ORDER BY `created_at` DESC, `id` DESC
        LIMIT 1
    ");
    $stmtHist = $pdo->prepare("
        SELECT `id`, `v_bat`, `rpm`, `temp_c`, `rtc_temp_c`, `engine_on`, `ts_epoch`,
               DATE_FORMAT(`created_at`, '%H:%i:%s') AS `t`,
               UNIX_TIMESTAMP(`created_at`) AS `created_ts`
        FROM `telemetry_logs`
        WHERE `unit_id` = :uid
        ORDER BY `created_at` DESC, `id` DESC
        LIMIT 720
    ");
    foreach ($vehicles as $v) {
        $uid = $v['unit_id'];
        $stmtLatest->execute([':uid' => $uid]);
        $latestRow = $stmtLatest->fetch();
        if ($latestRow) {
            $latestLogs[$uid] = $latestRow;
        }
        $stmtHist->execute([':uid' => $uid]);
        $rows = $stmtHist->fetchAll();
        if (!empty($rows)) {
            $rawHistoryByUnit[$uid] = downsampleTelemetryHistory(array_reverse($rows), $now);
        } else {
            $rawHistoryByUnit[$uid] = [];
        }
    }
    foreach ($rawHistoryByUnit as $uid => $rows) {
        $count = count($rows);
        $lastTs = 0;
        $points = [];
        foreach ($rows as $idx => $r) {
            $rawTs = isset($r['ts_epoch']) ? (int)$r['ts_epoch'] : 0;
            $createdTs = isset($r['created_ts']) ? (int)$r['created_ts'] : 0;
            $ts = $rawTs > 0 ? $rawTs : ($createdTs > 0 ? $createdTs : ($now - ($count - $idx) * 300));
            if ($ts <= $lastTs) {
                $ts = $lastTs + 1;
            }
            $lastTs = $ts;
            $point = [
                't'         => (string)$r['t'],
                'v'         => (float)$r['v_bat'],
                'ts'        => $ts,
                'rpm'       => isset($r['rpm']) ? (int)$r['rpm'] : 0,
                'temp_c'    => isset($r['temp_c']) ? (int)$r['temp_c'] : 0,
                'engine_on' => !empty($r['engine_on']),
            ];
            if (isset($r['rtc_temp_c']) && $r['rtc_temp_c'] !== null && is_numeric($r['rtc_temp_c'])) {
                $point['rtc_temp_c'] = (float)$r['rtc_temp_c'];
            }
            $points[] = $point;
        }
        $historyMap[$uid] = $points;
    }

    // 3. Evaluasi kondisi timeout per unit untuk Mass Disconnect Guard
    $unitsData = [];
    foreach ($vehicles as $v) {
        $uid = $v['unit_id'];
        $log = $latestLogs[$uid] ?? null;

        // Ambil interval sleep (detik), default 300s, dengan batas minimum aman 900s (15 menit)
        $sleepCfg = $log ? max(300, (int)$log['sleep_cfg']) : 300;
        $timeoutThreshold = max(900, $sleepCfg * 3); // 3x missed check-in (min 15 menit)

        $lastSeenSec = ($v['last_seen'] !== null && $v['last_seen_sec'] !== null)
            ? max(0, (int)$v['last_seen_sec'])
            : 999999;

        // Hanya evaluasi timeout AP untuk node yang pernah check-in hardware aktif (seq >= 500)
        // agar 11 unit seed statis tidak memicu false-positive Mass Disconnect Guard
        $hasHardwareCheckin = (int)($v['last_seq'] ?? 0) >= 500;
        $isTimedOut = $hasHardwareCheckin && ($lastSeenSec > $timeoutThreshold);
        if ($isTimedOut) {
            $timedOutUnits[] = $uid;
        }

        $unitsData[] = [
            'vehicle' => $v,
            'log' => $log,
            'lastSeenSec' => $lastSeenSec,
            'isTimedOut' => $isTimedOut,
        ];
    }

    // 4. Logika Mass Disconnect Guard:
    // Jika >= 66% kendaraan timeout bersamaan, asumsikan Gateway/AP Gudang mati/restart.
    // Jangan tandai kendaraan sebagai DEPARTED (bukan keluar gudang).
    $timedOutRatio = $totalVehicles > 0 ? (count($timedOutUnits) / $totalVehicles) : 0;
    $isMassDisconnect = ($timedOutRatio >= 0.66 && count($timedOutUnits) >= 2);

    $stmtLastObd = $pdo->prepare("
        SELECT `rpm`, `temp_c`, `speed_kmh`, `iat_c`, `map_kpa`, `load_pct`, `tps_pct`,
               `ign_deg`, `maf_gs`, `run_time_s`, `fuel_pct`, `fuel_rate_lh`,
               `o2_v`, `stft_pct`, `mil_on`, `ecu_v`, `dist_clr_km`,
               `dtc_cnt`, `dtc`, `ts_epoch`, `created_at`
        FROM `telemetry_logs`
        WHERE `unit_id` = :uid
          AND (`engine_on` = 1 OR `rpm` > 0 OR `temp_c` > 0 OR `map_kpa` > 0 OR `ecu_v` > 0)
        ORDER BY `created_at` DESC, `id` DESC
        LIMIT 1
    ");

    $formattedUnits = [];

    foreach ($unitsData as $item) {
        $v = $item['vehicle'];
        $uid = (string)$v['unit_id'];
        $log = $item['log'];
        $isTimedOut = $item['isTimedOut'];

        // Tentukan state dan status label secara dinamis
        $state = $v['state'];
        $statusLabel = $v['status_label'];
        $inYard = (bool)$v['in_yard'];

        if ($isMassDisconnect) {
            // Guard aktif: pertahankan status unit di gudang, beri indikasi proteksi
            if ($isTimedOut) {
                $statusLabel = 'AP Link Down (Guard Active)';
                $inYard = true;
            }
        } elseif ($isTimedOut) {
            // Disconnect individual: kendaraan benar-benar keluar dari coverage AP gudang
            $state = 'DEPARTED';
            $statusLabel = 'Out of Yard (Test Drive)';
            $inYard = false;
        }

        // Susun objek telemetry dengan casting tipe data eksplisit (Numbers, Booleans, Strings)
        // Sesuai eksak dengan whitelist NUM_KEYS, BOOL_KEYS, STR_KEYS di telemetry-sync.ts
        $hasVehLiveSeq = isset($v['last_seq']) && (int)$v['last_seq'] > 0;
        $resolvedNetZone = (string)($v['net_zone'] ?? ($log['net_zone'] ?? 'UNKNOWN'));
        $resolvedSyncSsid = (string)($v['sync_ssid'] ?? ($log['sync_ssid'] ?? ''));

        if ($log) {
            $telemetry = [
                'unit_id'         => (string)$v['unit_id'],
                'seq'             => $hasVehLiveSeq ? (int)$v['last_seq'] : (int)$log['seq'],
                'boot'            => $hasVehLiveSeq && isset($v['last_boot']) ? (int)$v['last_boot'] : (int)$log['boot'],
                'ts_epoch'        => $hasVehLiveSeq && isset($v['last_ts_epoch']) ? (int)$v['last_ts_epoch'] : (int)$log['ts_epoch'],
                'v_bat'           => $hasVehLiveSeq && isset($v['v_bat']) ? (float)$v['v_bat'] : (float)$log['v_bat'],
                'engine_on'       => (bool)$log['engine_on'],
                'crit_alert'      => (bool)$log['crit_alert'],
                'can_ok'          => $hasVehLiveSeq && isset($v['can_ok']) ? (bool)$v['can_ok'] : (isset($log['can_ok']) ? (bool)$log['can_ok'] : true),
                'net_zone'        => (string)($log['net_zone'] ?? $resolvedNetZone),
                'zone_exit_epoch' => (int)($log['zone_exit_epoch'] ?? 0),
                'sync_ssid'       => (string)($log['sync_ssid'] ?? $resolvedSyncSsid),
                'rpm'             => (int)$log['rpm'],
                'temp_c'          => (int)$log['temp_c'],
                'dtc_cnt'         => (int)$log['dtc_cnt'],
                'dtc'             => (string)$log['dtc'],
                'rssi'            => ($inYard || $resolvedNetZone === 'TECH_HOTSPOT') ? ($hasVehLiveSeq && isset($v['rssi']) ? (int)$v['rssi'] : (int)$log['rssi']) : -127,
                'sleep_cfg'       => (int)$log['sleep_cfg'],
                'active_ms'       => (int)$log['active_ms'],
                'daily_mah'       => (float)$log['daily_mah'],
                'rtc_temp_c'      => $hasVehLiveSeq && isset($v['rtc_temp_c']) ? (float)$v['rtc_temp_c'] : (float)$log['rtc_temp_c'],
                'adc_raw_mv'      => $hasVehLiveSeq && isset($v['adc_raw_mv']) ? (int)$v['adc_raw_mv'] : (int)$log['adc_raw_mv'],
                'shunt_sleep_ua'  => (int)$log['shunt_sleep_ua'],
                // 15 Parameter OBD-II Read-Only (Mode 0x01 / Mode 0x03 / 0x07) - strictly from latest packet
                'speed_kmh'       => (int)($log['speed_kmh'] ?? 0),
                'iat_c'           => (int)($log['iat_c'] ?? 0),
                'map_kpa'         => (int)($log['map_kpa'] ?? 0),
                'load_pct'        => (float)($log['load_pct'] ?? 0.0),
                'tps_pct'         => (float)($log['tps_pct'] ?? 0.0),
                'ign_deg'         => (float)($log['ign_deg'] ?? 0.0),
                'maf_gs'          => (float)($log['maf_gs'] ?? 0.0),
                'run_time_s'      => (int)($log['run_time_s'] ?? 0),
                'fuel_pct'        => (float)($log['fuel_pct'] ?? 0.0),
                'fuel_rate_lh'    => (float)($log['fuel_rate_lh'] ?? 0.0),
                'o2_v'            => (float)($log['o2_v'] ?? 0.0),
                'stft_pct'        => (float)($log['stft_pct'] ?? 0.0),
                'mil_on'          => !empty($log['mil_on']),
                'ecu_v'           => (float)($log['ecu_v'] ?? 0.0),
                'dist_clr_km'     => (int)($log['dist_clr_km'] ?? 0),
            ];
        } else {
            // Fallback nominal jika belum ada log masuk
            $telemetry = [
                'unit_id'         => (string)$v['unit_id'],
                'seq'             => (int)($v['last_seq'] ?? 1),
                'boot'            => (int)($v['last_boot'] ?? 1),
                'ts_epoch'        => (int)($v['last_ts_epoch'] ?? 0),
                'v_bat'           => 12.60,
                'engine_on'       => false,
                'crit_alert'      => false,
                'can_ok'          => true,
                'net_zone'        => $resolvedNetZone,
                'zone_exit_epoch' => 0,
                'sync_ssid'       => $resolvedSyncSsid,
                'rpm'             => 0,
                'temp_c'          => 0,
                'dtc_cnt'         => 0,
                'dtc'             => 'NONE',
                'rssi'            => -50,
                'sleep_cfg'       => 300,
                'active_ms'       => 1500,
                'daily_mah'       => 5.0,
                'rtc_temp_c'      => 30.0,
                'adc_raw_mv'      => 2260,
                'shunt_sleep_ua'  => 410,
                // 15 Parameter OBD-II Read-Only Fallback
                'speed_kmh'       => 0,
                'iat_c'           => 0,
                'map_kpa'         => 0,
                'load_pct'        => 0.0,
                'tps_pct'         => 0.0,
                'ign_deg'         => 0.0,
                'maf_gs'          => 0.0,
                'run_time_s'      => 0,
                'fuel_pct'        => 0.0,
                'fuel_rate_lh'    => 0.0,
                'o2_v'            => 0.0,
                'stft_pct'        => 0.0,
                'mil_on'          => false,
                'ecu_v'           => 0.0,
                'dist_clr_km'     => 0,
            ];
        }

        $isLiveOnline = ($item['lastSeenSec'] <= ONLINE_THRESHOLD_SEC) && ($inYard || $resolvedNetZone === 'TECH_HOTSPOT');
        $onlineStatus = $isLiveOnline ? 'ONLINE' : 'OFFLINE';
        if ($isLiveOnline) {
            $connectionBadge = ($resolvedNetZone === 'TECH_HOTSPOT') ? 'LIVE / TECH HOTSPOT' : 'LIVE / ONLINE';
        } else {
            $connectionBadge = $inYard ? 'OFFLINE / DEEP SLEEP' : 'OFFLINE / OUT OF YARD';
        }

        $lastObdRow = null;
        $recentUnitRows = $rawHistoryByUnit[$uid] ?? [];
        for ($i = count($recentUnitRows) - 1; $i >= 0; $i--) {
            if (isValidObdLogRow($recentUnitRows[$i])) {
                $lastObdRow = $recentUnitRows[$i];
                break;
            }
        }
        if ($lastObdRow === null) {
            try {
                $stmtLastObd->execute([':uid' => $uid]);
                $fetchedObd = $stmtLastObd->fetch();
                if ($fetchedObd) {
                    $lastObdRow = $fetchedObd;
                }
            } catch (Exception $ignored) {
                // Non-blocking last OBD lookup
            }
        }

        $formattedUnits[] = [
            'unit_id'              => (string)$v['unit_id'],
            'bay'                  => (string)$v['bay'],
            'model'                => (string)$v['model'],
            'trim'                 => (string)$v['trim'],
            'vin'                  => (string)$v['vin'],
            'vin_decoded'          => decodeOrionVehicleVin((string)$v['vin']),
            'color'                => (string)$v['color'],
            'status_label'         => (string)$statusLabel,
            'state'                => (string)$state,
            'in_yard'              => (bool)$inYard,
            'net_zone'             => $resolvedNetZone,
            'sync_ssid'            => $resolvedSyncSsid,
            'online_status'        => $onlineStatus,
            'last_seen_sec'        => (int)$item['lastSeenSec'],
            'last_seen'            => $v['last_seen'] ? (string)$v['last_seen'] : null,
            'connection_badge'     => $connectionBadge,
            'online_threshold_sec' => ONLINE_THRESHOLD_SEC,
            'buffer_used'          => (int)$v['buffer_used'],
            'last_obd_snapshot'    => $lastObdRow ? formatObdSnapshot($lastObdRow) : null,
            'telemetry'            => $telemetry,
        ];
    }

    // 5. Query node_configs untuk sinkronisasi dua arah Modul 05
    $stmtConfigs = $pdo->query("SELECT * FROM `node_configs`");
    $configsMap = [];
    foreach ($stmtConfigs->fetchAll() as $c) {
        $configsMap[$c['unit_id']] = [
            'unit_id'      => (string)$c['unit_id'],
            'sleep_cfg'    => (int)$c['sleep_cfg'],
            'fast_poll_s'  => (int)$c['fast_poll_s'],
            'crit_v'       => (float)$c['crit_v'],
            'debounce_cnt' => (int)$c['debounce_cnt'],
            'cal_slope'    => (float)$c['cal_slope'],
            'cal_offset'   => (float)$c['cal_offset'],
            'pending_ack'  => !empty($c['pending_ack']),
        ];
    }

    // 6. Query movement_events untuk sinkronisasi dua arah Modul 05 (termasuk transisi 4-zona)
    // Task 1.2: Hitung durasi di luar dengan guard lonjakan jam RTC->NTP & honor kolom returned historis
    $pairedMoves = [];
    $movementPairs = [];
    $glitchMoveIds = [];
    $allMoves = [];
    $movesLoaded = false;
    $maxValidTripGapSec = 30 * 86400; // Lonjakan epoch > 30 hari menandakan jam RTC awal belum sinkron NTP

    $computeSafeElapsed = static function (
        int $startEpoch,
        int $endEpoch,
        ?string $startCreatedAt,
        ?string $endCreatedAt,
        int $fallbackEndTs
    ) use ($maxValidTripGapSec): array {
        $rawDelta = $endEpoch - $startEpoch;
        if ($startEpoch > 0 && $endEpoch >= $startEpoch && $rawDelta <= $maxValidTripGapSec) {
            return [$rawDelta, false];
        }
        $cStart = $startCreatedAt ? strtotime($startCreatedAt) : false;
        $cEnd   = $endCreatedAt ? strtotime($endCreatedAt) : $fallbackEndTs;
        if ($cStart !== false && $cEnd !== false && $cEnd >= $cStart) {
            return [max(0, (int)($cEnd - $cStart)), true];
        }
        return [0, true];
    };

    try {
        $stmtAllMoves = $pdo->query("
            SELECT * FROM (
                SELECT * FROM `movement_events`
                ORDER BY `event_epoch` DESC, `departed` DESC, `id` DESC
                LIMIT 500
            ) recent_mv
            ORDER BY `unit_id` ASC, `boot_id` ASC, `seq_no` ASC, `event_epoch` ASC, `id` ASC
        ");
        $allMoves = $stmtAllMoves->fetchAll();
        $movesLoaded = true;
        $pendingExitByUnit = [];

        foreach ($allMoves as $m) {
            $uid       = (string)$m['unit_id'];
            $type      = (string)($m['event_type'] ?? 'EXIT_YARD');
            $epoch     = isset($m['event_epoch']) ? (int)$m['event_epoch'] : 0;
            $id        = (string)$m['id'];
            $fromZone  = (string)($m['from_zone'] ?? 'YARD');
            $toZone    = (string)($m['to_zone'] ?? 'OFFLINE');
            $debHits   = isset($m['debounce_hits']) ? (int)$m['debounce_hits'] : 3;
            $tagVal    = !empty($m['tag']) ? (string)$m['tag'] : null;
            $createdAt = !empty($m['created_at']) ? (string)$m['created_at'] : null;

            if ($type === 'EXIT_YARD') {
                $hasExplicitReturned = !empty($m['returned']) && (string)$m['returned'] !== (string)$m['departed'];
                if ($hasExplicitReturned) {
                    $depTs = strtotime((string)$m['departed']);
                    $retTs = strtotime((string)$m['returned']);
                    $durasiSec = ($depTs !== false && $retTs !== false && $retTs >= $depTs)
                        ? (int)($retTs - $depTs)
                        : (isset($m['away_min']) && $m['away_min'] !== null ? max(0, (int)$m['away_min'] * 60) : 0);
                    if ($durasiSec < MIN_VALID_TRIP_SEC) {
                        $glitchMoveIds[$id] = true;
                        continue;
                    }
                    $movementPairs[] = [
                        'unit_id'            => $uid,
                        'exit_id'            => $id,
                        'exit_epoch'         => $epoch,
                        'exit_time'          => (string)$m['departed'],
                        'enter_id'           => $id,
                        'enter_epoch'        => ($retTs !== false ? (int)$retTs : ($epoch + $durasiSec)),
                        'enter_time'         => (string)$m['returned'],
                        'durasi_di_luar_sec' => $durasiSec,
                        'masih_di_luar'      => false,
                        'clock_adjusted'     => false,
                        'from_zone'          => $fromZone,
                        'to_zone'            => $toZone,
                        'return_from_zone'   => $toZone,
                        'debounce_hits'      => $debHits,
                        'tag'                => $tagVal,
                    ];
                    $pairedMoves[$id] = [
                        'durasi_di_luar_sec' => $durasiSec,
                        'masih_di_luar'      => false,
                        'clock_adjusted'     => false,
                        'paired_return_time' => (string)$m['returned'],
                    ];
                    continue;
                }

                if (isset($pendingExitByUnit[$uid])) {
                    $prevExit = $pendingExitByUnit[$uid];
                    [$durasiSec, $clkAdj] = $computeSafeElapsed(
                        $prevExit['epoch'],
                        $now,
                        $prevExit['created_at'],
                        null,
                        $now
                    );
                    $movementPairs[] = [
                        'unit_id'            => $uid,
                        'exit_id'            => $prevExit['id'],
                        'exit_epoch'         => $prevExit['epoch'],
                        'exit_time'          => $prevExit['departed'],
                        'enter_id'           => null,
                        'enter_epoch'        => null,
                        'enter_time'         => null,
                        'durasi_di_luar_sec' => $durasiSec,
                        'masih_di_luar'      => true,
                        'clock_adjusted'     => $clkAdj,
                        'from_zone'          => $prevExit['from_zone'],
                        'to_zone'            => $prevExit['to_zone'],
                        'return_from_zone'   => null,
                        'debounce_hits'      => $prevExit['debounce_hits'],
                        'tag'                => $prevExit['tag'],
                    ];
                    $pairedMoves[$prevExit['id']] = [
                        'durasi_di_luar_sec' => $durasiSec,
                        'masih_di_luar'      => true,
                        'clock_adjusted'     => $clkAdj,
                        'paired_return_time' => null,
                    ];
                }
                $pendingExitByUnit[$uid] = [
                    'id'            => $id,
                    'epoch'         => $epoch,
                    'departed'      => (string)$m['departed'],
                    'created_at'    => $createdAt,
                    'from_zone'     => $fromZone,
                    'to_zone'       => $toZone,
                    'debounce_hits' => $debHits,
                    'tag'           => $tagVal,
                ];
            } elseif ($type === 'ENTER_YARD') {
                if (isset($pendingExitByUnit[$uid])) {
                    $prevExit = $pendingExitByUnit[$uid];
                    [$durasiSec, $clkAdj] = $computeSafeElapsed(
                        $prevExit['epoch'],
                        $epoch,
                        $prevExit['created_at'],
                        $createdAt,
                        $now
                    );
                    $resolvedTag = $tagVal ?? $prevExit['tag'];
                    if ($durasiSec < MIN_VALID_TRIP_SEC) {
                        $glitchMoveIds[$prevExit['id']] = true;
                        $glitchMoveIds[$id] = true;
                        unset($pendingExitByUnit[$uid]);
                        continue;
                    }
                    $movementPairs[] = [
                        'unit_id'            => $uid,
                        'exit_id'            => $prevExit['id'],
                        'exit_epoch'         => $prevExit['epoch'],
                        'exit_time'          => $prevExit['departed'],
                        'enter_id'           => $id,
                        'enter_epoch'        => $epoch,
                        'enter_time'         => (string)$m['departed'],
                        'durasi_di_luar_sec' => $durasiSec,
                        'masih_di_luar'      => false,
                        'clock_adjusted'     => $clkAdj,
                        'from_zone'          => $prevExit['from_zone'],
                        'to_zone'            => $prevExit['to_zone'],
                        'return_from_zone'   => $fromZone,
                        'debounce_hits'      => $prevExit['debounce_hits'],
                        'tag'                => $resolvedTag,
                    ];
                    $pairedMoves[$prevExit['id']] = [
                        'durasi_di_luar_sec' => $durasiSec,
                        'masih_di_luar'      => false,
                        'clock_adjusted'     => $clkAdj,
                        'paired_return_time' => (string)$m['departed'],
                    ];
                    $pairedMoves[$id] = [
                        'durasi_di_luar_sec' => $durasiSec,
                        'masih_di_luar'      => false,
                        'clock_adjusted'     => $clkAdj,
                        'paired_return_time' => (string)$m['departed'],
                    ];
                    unset($pendingExitByUnit[$uid]);
                } else {
                    $glitchMoveIds[$id] = true;
                }
            }
        }

        foreach ($pendingExitByUnit as $uid => $prevExit) {
            [$durasiSec, $clkAdj] = $computeSafeElapsed(
                $prevExit['epoch'],
                $now,
                $prevExit['created_at'],
                null,
                $now
            );
            $movementPairs[] = [
                'unit_id'            => $uid,
                'exit_id'            => $prevExit['id'],
                'exit_epoch'         => $prevExit['epoch'],
                'exit_time'          => $prevExit['departed'],
                'enter_id'           => null,
                'enter_epoch'        => null,
                'enter_time'         => null,
                'durasi_di_luar_sec' => $durasiSec,
                'masih_di_luar'      => true,
                'clock_adjusted'     => $clkAdj,
                'from_zone'          => $prevExit['from_zone'],
                'to_zone'            => $prevExit['to_zone'],
                'return_from_zone'   => null,
                'debounce_hits'      => $prevExit['debounce_hits'],
                'tag'                => $prevExit['tag'],
            ];
            $pairedMoves[$prevExit['id']] = [
                'durasi_di_luar_sec' => $durasiSec,
                'masih_di_luar'      => true,
                'clock_adjusted'     => $clkAdj,
                'paired_return_time' => null,
            ];
        }

        usort($movementPairs, static function (array $a, array $b): int {
            $tA = (int)($a['enter_epoch'] ?? $a['exit_epoch'] ?? 0);
            $tB = (int)($b['enter_epoch'] ?? $b['exit_epoch'] ?? 0);
            if ($tB !== $tA) {
                return $tB <=> $tA;
            }
            return (int)($b['exit_epoch'] ?? 0) <=> (int)($a['exit_epoch'] ?? 0);
        });
    } catch (Exception $e) {
        $movementPairs = [];
        $pairedMoves = [];
    }

    if ($movesLoaded) {
        $recentMoves = $allMoves;
        usort($recentMoves, static function (array $a, array $b): int {
            $ep = ((int)($b['event_epoch'] ?? 0)) <=> ((int)($a['event_epoch'] ?? 0));
            if ($ep !== 0) {
                return $ep;
            }
            $dep = strcmp((string)($b['departed'] ?? ''), (string)($a['departed'] ?? ''));
            if ($dep !== 0) {
                return $dep;
            }
            return strcmp((string)($b['id'] ?? ''), (string)($a['id'] ?? ''));
        });
        $movementRows = array_slice($recentMoves, 0, 150);
    } else {
        try {
            $stmtMovements = $pdo->query("SELECT * FROM `movement_events` ORDER BY `event_epoch` DESC, `departed` DESC, `id` DESC LIMIT 150");
        } catch (Exception $e) {
            $stmtMovements = $pdo->query("SELECT * FROM `movement_events` ORDER BY `departed` DESC LIMIT 150");
        }
        $movementRows = $stmtMovements->fetchAll();
    }
    $movementsList = [];
    foreach ($movementRows as $m) {
        $id = (string)$m['id'];
        if (isset($glitchMoveIds[$id])) {
            continue;
        }
        $durSec = isset($pairedMoves[$id]['durasi_di_luar_sec']) ? $pairedMoves[$id]['durasi_di_luar_sec'] : null;
        $masihDiLuar = isset($pairedMoves[$id]['masih_di_luar']) ? $pairedMoves[$id]['masih_di_luar'] : false;
        $clkAdjusted = !empty($pairedMoves[$id]['clock_adjusted']);
        $pairedRetTime = $pairedMoves[$id]['paired_return_time'] ?? null;

        $movementsList[] = [
            'id'                 => $id,
            'unit_id'            => (string)$m['unit_id'],
            'event_type'         => (string)($m['event_type'] ?? 'EXIT_YARD'),
            'from_zone'          => (string)($m['from_zone'] ?? 'YARD'),
            'to_zone'            => (string)($m['to_zone'] ?? 'OFFLINE'),
            'event_epoch'        => isset($m['event_epoch']) ? (int)$m['event_epoch'] : 0,
            'boot_id'            => isset($m['boot_id']) ? (int)$m['boot_id'] : 1,
            'seq_no'             => isset($m['seq_no']) ? (int)$m['seq_no'] : 0,
            'v_bat'              => isset($m['v_bat']) ? (float)$m['v_bat'] : 12.60,
            'rpm'                => isset($m['rpm']) ? (int)$m['rpm'] : 0,
            'speed_kmh'          => isset($m['speed_kmh']) ? (int)$m['speed_kmh'] : 0,
            'departed'           => (string)$m['departed'],
            'returned'           => $m['returned'] ? (string)$m['returned'] : null,
            'paired_return_time' => $pairedRetTime,
            'away_min'           => $durSec !== null ? (int)round($durSec / 60) : ($m['away_min'] !== null ? (int)$m['away_min'] : null),
            'durasi_di_luar_sec' => $durSec,
            'masih_di_luar'      => $masihDiLuar,
            'clock_adjusted'     => $clkAdjusted,
            'debounce_hits'      => (int)$m['debounce_hits'],
            'tag'                => $m['tag'] ? (string)$m['tag'] : null,
            'created_at'         => isset($m['created_at']) ? (string)$m['created_at'] : null,
        ];
    }

    // 7. Query 250 baris terakhir system_events untuk Operational Audit Trail & Riwayat Pemanasan
    $auditLogsList = [];
    try {
        $stmtAudit = $pdo->query("SELECT * FROM `system_events` ORDER BY `id` DESC LIMIT 250");
        foreach ($stmtAudit->fetchAll() as $ev) {
            $auditLogsList[] = [
                'id'         => (int)$ev['id'],
                'unit_id'    => (string)$ev['unit_id'],
                'event_type' => (string)$ev['event_type'],
                'severity'   => (string)$ev['severity'],
                'message'    => (string)$ev['message'],
                'created_at' => (string)$ev['created_at'],
            ];
        }
    } catch (Exception $ignored) {
        // Fallback kosong jika tabel belum ter-migrasi
    }

    // 9. Query maintenance_tickets untuk Shift Handover Workflow
    $ticketsList = [];
    try {
        $stmtTickets = $pdo->query("SELECT * FROM `maintenance_tickets` ORDER BY `id` ASC");
        foreach ($stmtTickets->fetchAll() as $tk) {
            $ticketsList[] = [
                'id'            => (int)$tk['id'],
                'ticket_code'   => (string)$tk['ticket_code'],
                'unit_id'       => (string)$tk['unit_id'],
                'bay'           => (string)$tk['bay'],
                'issue_summary' => (string)$tk['issue_summary'],
                'status'        => (string)$tk['status'],
                'assigned_to'   => $tk['assigned_to'] ? (string)$tk['assigned_to'] : 'Unassigned',
                'handover_note' => $tk['handover_note'] ? (string)$tk['handover_note'] : '',
                'updated_at'    => (string)$tk['updated_at'],
            ];
        }
    } catch (Exception $ignored) {
        // Fallback kosong jika tabel belum ter-migrasi
    }

    $finalPayload = [
        'status'                => 'OK',
        'timestamp'             => date('c'),
        'online_threshold_sec'  => ONLINE_THRESHOLD_SEC,
        'mass_disconnect_guard' => $isMassDisconnect,
        'units'                 => $formattedUnits,
        'configs'               => $configsMap,
        'movement'              => $movementsList,
        'movement_events'       => $movementsList,
        'movement_pairs'        => $movementPairs,
        'history'               => $historyMap,
        'audit_logs'            => $auditLogsList,
        'tickets'               => $ticketsList,
    ];

    $encodedPayload = json_encode($finalPayload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if ($encodedPayload !== false) {
        $tmpCache = $cacheFile . '.tmp.' . getmypid();
        if (@file_put_contents($tmpCache, $encodedPayload, LOCK_EX) !== false) {
            @rename($tmpCache, $cacheFile);
        }
    }
    http_response_code(200);
    header("Content-Type: application/json; charset=utf-8");
    header("Cache-Control: no-store, no-cache, must-revalidate, max-age=0");
    header("Pragma: no-cache");
    header("X-Orion-Cache: MISS");
    if (!$isHead) {
        echo $encodedPayload !== false
            ? $encodedPayload
            : json_encode($finalPayload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }
    exit(0);

} catch (Exception $e) {
    sendJson([
        'error' => 'SERVER_QUERY_ERROR',
        'message' => $e->getMessage(),
    ], 500);
}
