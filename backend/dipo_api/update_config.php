<?php
/**
 * ORION Telemetry System - Two-Way Persistence Endpoint (POST)
 * Endpoint: http://localhost/dipo_api/update_config.php
 *
 * Handles mutations from TelemetryContext.tsx when dataSource === "LIVE_API":
 * 1. ACTION: UPDATE_CONFIG   -> Updates node_configs table + logs to system_events
 * 2. ACTION: REGISTER_UNIT   -> Registers / updates unit & NVS calibration + logs to system_events
 * 3. ACTION: PAIR_UNIT       -> Links OBD-II node to vehicle metadata + logs to system_events
 * 4. ACTION: UNPAIR_UNIT     -> Detaches node from sold/reassigned unit + logs to system_events
 */

/** @var PDO $pdo */
$pdo = require __DIR__ . '/db.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    sendJson(['error' => 'METHOD_NOT_ALLOWED', 'message' => 'Use POST method for mutations.'], 405);
}

$expectedAdminToken = orionEnv('ADMIN_AUTH_TOKEN');
if ($expectedAdminToken) {
    $incomingAdminToken = $_SERVER['HTTP_X_ADMIN_TOKEN'] ?? '';
    if (!hash_equals($expectedAdminToken, $incomingAdminToken)) {
        sendJson(['error' => 'UNAUTHORIZED', 'message' => 'Invalid or missing X-Admin-Token header.'], 401);
    }
}

$payload = readJsonBody();

$action = $payload['action'] ?? null;
if (!$action) {
    sendJson(['error' => 'MISSING_ACTION', 'message' => 'Field action is required.'], 400);
}

/**
 * Helper to invalidate get_data.php 1.5s micro-cache immediately after mutations.
 */
function invalidateOrionDataCache(): void {
    @unlink(sys_get_temp_dir() . '/orion_get_data_cache.json');
}

/**
 * Helper to insert an immutable operational audit trail row into system_events.
 */
function recordSystemEvent(PDO $pdo, string $unitId, string $eventType, string $severity, string $message): void {
    try {
        if (!isOrionSchemaReady()) {
            $pdo->exec("
                CREATE TABLE IF NOT EXISTS `system_events` (
                  `id` INT AUTO_INCREMENT PRIMARY KEY,
                  `unit_id` VARCHAR(64) NOT NULL,
                  `event_type` VARCHAR(32) NOT NULL,
                  `severity` ENUM('INFO', 'WARN', 'CRITICAL') NOT NULL DEFAULT 'INFO',
                  `message` VARCHAR(255) NOT NULL,
                  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                  KEY `idx_event_unit_created` (`unit_id`, `created_at`)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            ");
        }
        $stmt = $pdo->prepare("
            INSERT INTO `system_events` (`unit_id`, `event_type`, `severity`, `message`)
            VALUES (:uid, :etype, :sev, :msg)
        ");
        $stmt->execute([
            ':uid'   => substr($unitId, 0, 64),
            ':etype' => substr($eventType, 0, 32),
            ':sev'   => in_array($severity, ['INFO', 'WARN', 'CRITICAL'], true) ? $severity : 'INFO',
            ':msg'   => substr($message, 0, 255),
        ]);
    } catch (Exception $ignored) {
        // Non-blocking audit logging
    }
}

try {
    switch ($action) {
        // ----------------------------------------------------------------------
        // ACTION 1: UPDATE_CONFIG (Modul 05 / Calibrator SOP C.1)
        // ----------------------------------------------------------------------
        case 'UPDATE_CONFIG':
            $unitId = $payload['unit_id'] ?? null;
            if (!$unitId) {
                sendJson(['error' => 'MISSING_UNIT_ID', 'message' => 'unit_id is required for UPDATE_CONFIG.'], 400);
            }

            // Auto-ensure kolom pending_ack & presisi cal_slope/cal_offset di node_configs (dilewati jika skema sudah terverifikasi)
            try {
                if (!isOrionSchemaReady()) {
                    $stmtAckCol = $pdo->query("SHOW COLUMNS FROM `node_configs` LIKE 'pending_ack'");
                    if (!$stmtAckCol->fetch()) {
                        $pdo->exec("ALTER TABLE `node_configs` ADD COLUMN `pending_ack` TINYINT(1) NOT NULL DEFAULT 0 AFTER `cal_offset`");
                    }
                    $pdo->exec("ALTER TABLE `node_configs` MODIFY COLUMN `cal_slope` DECIMAL(10,7) NOT NULL DEFAULT 0.0054120, MODIFY COLUMN `cal_offset` DECIMAL(6,4) NOT NULL DEFAULT 0.0690");
                }
            } catch (Exception $ignored) {
                // Non-blocking schema check
            }

            $stmtCur = $pdo->prepare("SELECT * FROM `node_configs` WHERE `unit_id` = :uid");
            $stmtCur->execute([':uid' => $unitId]);
            $cur = $stmtCur->fetch();

            $defaultSleep = $cur ? (int)$cur['sleep_cfg'] : 300;
            $sleepCfg = isset($payload['sleep_cfg'])
                ? parseSleepCfgSeconds($payload['sleep_cfg'], $defaultSleep)
                : $defaultSleep;

            $fastPollRaw = isset($payload['fast_poll_s']) ? (int)$payload['fast_poll_s'] : ($cur ? (int)$cur['fast_poll_s'] : 10);
            $fastPollS   = max(5, min(300, $fastPollRaw));
            $critV       = isset($payload['crit_v']) ? (float)$payload['crit_v'] : ($cur ? (float)$cur['crit_v'] : 11.80);
            $debounceRaw = isset($payload['debounce_cnt']) ? (int)$payload['debounce_cnt'] : ($cur ? (int)$cur['debounce_cnt'] : 3);
            $debounceCnt = max(1, min(10, $debounceRaw));
            $calSlope    = isset($payload['cal_slope'])
                ? (float)$payload['cal_slope']
                : (isset($payload['slope_m']) ? (float)$payload['slope_m'] : ($cur ? (float)$cur['cal_slope'] : 0.005412));
            $calOffset   = isset($payload['cal_offset'])
                ? (float)$payload['cal_offset']
                : (isset($payload['offset_c']) ? (float)$payload['offset_c'] : ($cur ? (float)$cur['cal_offset'] : 0.069));

            if (!is_finite($critV) || $critV <= 5.0 || $critV >= 16.0) {
                sendJson(['error' => 'INVALID_CRIT_V', 'message' => 'crit_v must be between 5.0V and 16.0V.'], 400);
            }
            if (!is_finite($calSlope) || $calSlope <= 0.001 || $calSlope >= 0.02) {
                sendJson(['error' => 'INVALID_CAL_SLOPE', 'message' => 'cal_slope must be between 0.001 and 0.02.'], 400);
            }
            if (!is_finite($calOffset) || $calOffset <= -2.0 || $calOffset >= 2.0) {
                sendJson(['error' => 'INVALID_CAL_OFFSET', 'message' => 'cal_offset must be between -2.0V and 2.0V.'], 400);
            }

            $sqlUpsert = "
                INSERT INTO `node_configs` (`unit_id`, `sleep_cfg`, `fast_poll_s`, `crit_v`, `debounce_cnt`, `cal_slope`, `cal_offset`, `pending_ack`)
                VALUES (:uid, :sleep_cfg, :fast_poll_s, :crit_v, :debounce_cnt, :cal_slope, :cal_offset, 1)
                ON DUPLICATE KEY UPDATE
                    `sleep_cfg`    = VALUES(`sleep_cfg`),
                    `fast_poll_s`  = VALUES(`fast_poll_s`),
                    `crit_v`       = VALUES(`crit_v`),
                    `debounce_cnt` = VALUES(`debounce_cnt`),
                    `cal_slope`    = VALUES(`cal_slope`),
                    `cal_offset`   = VALUES(`cal_offset`),
                    `pending_ack`  = 1,
                    `updated_at`   = NOW()
            ";
            $stmtUpsert = $pdo->prepare($sqlUpsert);
            $stmtUpsert->execute([
                ':uid'          => $unitId,
                ':sleep_cfg'    => $sleepCfg,
                ':fast_poll_s'  => $fastPollS,
                ':crit_v'       => $critV,
                ':debounce_cnt' => $debounceCnt,
                ':cal_slope'    => $calSlope,
                ':cal_offset'   => $calOffset,
            ]);

            if (isset($payload['cal_slope']) || isset($payload['cal_offset']) || isset($payload['slope_m']) || isset($payload['offset_c'])) {
                $auditMsg = sprintf('ADC OLS calibration staged (slope=%.7f, offset=%.4f, pending_ack=1)', $calSlope, $calOffset);
                recordSystemEvent($pdo, (string)$unitId, 'ADC_CALIBRATION', 'INFO', $auditMsg);
            } else {
                $auditMsg = sprintf('Node config staged for next wake (sleep=%ds, crit_v=%.2fV, debounce=%dx, pending_ack=1)', $sleepCfg, $critV, $debounceCnt);
                recordSystemEvent($pdo, (string)$unitId, 'CONFIG_UPDATE', 'INFO', $auditMsg);
            }

            invalidateOrionDataCache();
            sendJson([
                'status'  => 'OK',
                'action'  => 'UPDATE_CONFIG',
                'unit_id' => $unitId,
                'config'  => [
                    'unit_id'      => $unitId,
                    'sleep_cfg'    => $sleepCfg,
                    'fast_poll_s'  => $fastPollS,
                    'crit_v'       => $critV,
                    'debounce_cnt' => $debounceCnt,
                    'cal_slope'    => $calSlope,
                    'cal_offset'   => $calOffset,
                    'pending_ack'  => true,
                ],
            ]);
            break;

        // ----------------------------------------------------------------------
        // ACTION 2: REGISTER_UNIT / PAIR_UNIT (IoT Node Onboarding & ECU Linking)
        // ----------------------------------------------------------------------
        case 'REGISTER_UNIT':
        case 'PAIR_UNIT':
            $unitId = strtoupper(trim($payload['unit_id'] ?? ($payload['oldId'] ?? '')));
            if (!$unitId) {
                sendJson(['error' => 'MISSING_UNIT_ID', 'message' => 'unit_id is required.'], 400);
            }

            $vin = strtoupper(trim($payload['vin'] ?? ''));
            $modelRaw = strtoupper(trim($payload['model'] ?? 'MITSUBISHI NEW'));
            $trimExplicit = strtoupper(trim((string)($payload['trim'] ?? '')));
            $color = trim($payload['color'] ?? 'White Diamond');
            $bay = strtoupper(trim($payload['bay'] ?? 'A-01'));
            $critVRaw = isset($payload['crit_v']) ? (float)$payload['crit_v'] : 11.80;
            $critV = (is_finite($critVRaw) && $critVRaw > 5.0 && $critVRaw < 16.0) ? $critVRaw : 11.80;
            $sleepCfg = isset($payload['sleep_cfg'])
                ? parseSleepCfgSeconds($payload['sleep_cfg'], 300)
                : 300;

            $pcbVersion = (string)($payload['pcb_version'] ?? '1');
            $defaultSlope  = ($pcbVersion === '2') ? 0.0047037 : 0.0054118;
            $defaultOffset = ($pcbVersion === '2') ? 0.1600    : 0.0690;

            $calSlope = isset($payload['cal_slope']) ? (float)$payload['cal_slope'] : $defaultSlope;
            if (!is_finite($calSlope) || $calSlope <= 0.001 || $calSlope >= 0.02) {
                $calSlope = $defaultSlope;
            }
            $calOffset = isset($payload['cal_offset']) ? (float)$payload['cal_offset'] : $defaultOffset;
            if (!is_finite($calOffset) || $calOffset <= -2.0 || $calOffset >= 2.0) {
                $calOffset = $defaultOffset;
            }

            if ($trimExplicit !== '') {
                $model = $modelRaw !== '' ? $modelRaw : 'NEW MODEL';
                $trim  = $trimExplicit;
            } else {
                $parts = explode(' ', $modelRaw);
                $model = count($parts) >= 2 ? implode(' ', array_slice($parts, 0, 2)) : ($modelRaw ?: 'NEW MODEL');
                $trim  = count($parts) > 2 ? implode(' ', array_slice($parts, 2)) : 'NEW ARRIVAL';
            }

            // 1. Insert or update vehicles record (never fabricate ONLINE / 12.60V before first ESP32 packet)
            $stmtVeh = $pdo->prepare("
                INSERT INTO `vehicles` (
                    `unit_id`, `bay`, `model`, `trim`, `vin`, `color`,
                    `v_bat`, `status_label`, `state`, `in_yard`, `online_status`, `last_seen`
                ) VALUES (
                    :uid, :bay, :model, :trim, :vin, :color,
                    0.00, 'Terdaftar (Menunggu Paket Pertama)', 'STANDBY', 1, 'OFFLINE', NULL
                )
                ON DUPLICATE KEY UPDATE
                    `bay` = VALUES(`bay`),
                    `model` = VALUES(`model`),
                    `trim` = VALUES(`trim`),
                    `vin` = VALUES(`vin`),
                    `color` = VALUES(`color`),
                    `updated_at` = NOW()
            ");
            $stmtVeh->execute([
                ':uid'   => $unitId,
                ':bay'   => $bay,
                ':model' => $model,
                ':trim'  => $trim,
                ':vin'   => $vin,
                ':color' => $color,
            ]);

            // 2. Insert or update node_configs record with resolved PCB calibration & pending_ack = 1
            $stmtCfg = $pdo->prepare("
                INSERT INTO `node_configs` (
                    `unit_id`, `crit_v`, `sleep_cfg`, `cal_slope`, `cal_offset`, `pending_ack`
                ) VALUES (
                    :uid, :crit_v, :sleep_cfg, :cal_slope, :cal_offset, 1
                )
                ON DUPLICATE KEY UPDATE
                    `crit_v`      = VALUES(`crit_v`),
                    `sleep_cfg`   = VALUES(`sleep_cfg`),
                    `cal_slope`   = VALUES(`cal_slope`),
                    `cal_offset`  = VALUES(`cal_offset`),
                    `pending_ack` = 1,
                    `updated_at`  = NOW()
            ");
            $stmtCfg->execute([
                ':uid'        => $unitId,
                ':crit_v'     => $critV,
                ':sleep_cfg'  => $sleepCfg,
                ':cal_slope'  => $calSlope,
                ':cal_offset' => $calOffset,
            ]);

            recordSystemEvent($pdo, (string)$unitId, 'NODE_REGISTERED', 'INFO', "Node {$unitId} registered & paired to {$model} {$trim} (VIN: {$vin}, Bay: {$bay}, PCB v{$pcbVersion})");

            invalidateOrionDataCache();
            sendJson([
                'status'  => 'OK',
                'action'  => $action,
                'unit_id' => $unitId,
                'vehicle' => [
                    'vin'   => $vin,
                    'model' => $model,
                    'trim'  => $trim,
                    'color' => $color,
                    'bay'   => $bay,
                ],
                'config'  => [
                    'unit_id'     => $unitId,
                    'crit_v'      => $critV,
                    'sleep_cfg'   => $sleepCfg,
                    'cal_slope'   => $calSlope,
                    'cal_offset'  => $calOffset,
                    'pending_ack' => true,
                ],
                'message' => "Node {$unitId} successfully onboarded and registered."
            ]);
            break;

        // ----------------------------------------------------------------------
        // ACTION 3b: UNPAIR_UNIT (Modul 06 - Detach Vehicle from OBD-II Node)
        // ----------------------------------------------------------------------
        case 'UNPAIR_UNIT':
            $unitId = strtoupper(trim((string)($payload['unit_id'] ?? '')));
            if (!$unitId) {
                sendJson(['error' => 'MISSING_UNIT_ID', 'message' => 'unit_id is required for UNPAIR_UNIT.'], 400);
            }

            $stmtUnpair = $pdo->prepare("UPDATE `vehicles` SET `status_label` = 'Node Terlepas (Menunggu Re-Pair)', `updated_at` = NOW() WHERE `unit_id` = :uid");
            $stmtUnpair->execute([':uid' => $unitId]);

            recordSystemEvent($pdo, (string)$unitId, 'NODE_UNPAIRED', 'WARN', 'Vehicle sold / detached from OBD-II telemetry node');

            invalidateOrionDataCache();
            sendJson([
                'status'       => 'OK',
                'action'       => 'UNPAIR_UNIT',
                'unit_id'      => $unitId,
                'status_label' => 'Node Terlepas (Menunggu Re-Pair)',
            ]);
            break;

        // ----------------------------------------------------------------------
        // DEPRECATED MANUAL OVERRIDES (HTTP 410 - Replaced by 100% Automatic Telemetry)
        // ----------------------------------------------------------------------
        case 'DISPATCH_WARMUP':
        case 'TAG_MOVEMENT':
        case 'UPDATE_TICKET':
        case 'FLUSH_BUFFER':
            sendJson([
                'error'   => 'FEATURE_REMOVED',
                'action'  => $action,
                'message' => "Aksi '{$action}' telah dinonaktifkan karena ORION mendeteksi pemanasan, pergerakan, dan sinkronisasi antrean secara otomatis dari telemetri ESP32.",
            ], 410);
            break;

        default:
            sendJson(['error' => 'UNKNOWN_ACTION', 'message' => "Action '{$action}' is not supported."], 400);
            break;
    }

} catch (Exception $e) {
    sendJson([
        'error'   => 'MUTATION_FAILED',
        'action'  => $action,
        'message' => $e->getMessage(),
    ], 500);
}
