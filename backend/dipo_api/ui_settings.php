<?php
/**
 * ORION Telemetry System - Global Dashboard UI Preference Endpoint
 * Endpoint: GET / POST /dipo_api/ui_settings.php
 *
 * Stores and retrieves `primary_dashboard_ui` ('gcui' | 'classic') in MySQL `app_settings`
 * so changing the primary UI from any console applies across all control-room & warehouse devices.
 */

/** @var PDO $pdo */
$pdo = require __DIR__ . '/db.php';

/**
 * Ensures the lightweight `app_settings` key-value table exists in MySQL.
 */
function ensureAppSettingsTable(PDO $pdo): void
{
    $pdo->exec("
        CREATE TABLE IF NOT EXISTS `app_settings` (
          `setting_key` VARCHAR(64) NOT NULL,
          `setting_value` VARCHAR(255) NOT NULL,
          `updated_by` VARCHAR(64) NULL,
          `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (`setting_key`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");
}

/**
 * Records a non-blocking UI preference change into `system_events`.
 */
function recordUiPreferenceEvent(PDO $pdo, string $ui, string $updatedBy): void
{
    try {
        $stmt = $pdo->prepare("
            INSERT INTO `system_events` (`unit_id`, `event_type`, `severity`, `message`)
            VALUES ('SYSTEM', 'UI_PREFERENCE', 'INFO', :msg)
        ");
        $stmt->execute([
            ':msg' => substr("Primary dashboard UI set to {$ui} by {$updatedBy}", 0, 255),
        ]);
    } catch (Exception $ignored) {
        // Non-blocking audit log
    }
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    try {
        ensureAppSettingsTable($pdo);
        $stmt = $pdo->prepare("
            SELECT `setting_value`, `updated_by`, `updated_at`
            FROM `app_settings`
            WHERE `setting_key` = 'primary_dashboard_ui'
            LIMIT 1
        ");
        $stmt->execute();
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        $rawVal = $row ? strtolower(trim((string) ($row['setting_value'] ?? ''))) : '';
        $isValid = in_array($rawVal, ['gcui', 'classic'], true);

        $ui = $isValid ? $rawVal : 'gcui';
        $source = $isValid ? 'database' : 'default';

        sendJson([
            'status' => 'OK',
            'primary_dashboard_ui' => $ui,
            'updated_by' => $isValid ? ($row['updated_by'] ?? null) : 'system_default',
            'updated_at' => $isValid ? ($row['updated_at'] ?? null) : null,
            'source' => $source,
        ]);
    } catch (Exception $e) {
        sendJson([
            'status' => 'OK',
            'primary_dashboard_ui' => 'gcui',
            'updated_by' => 'system_default',
            'updated_at' => null,
            'source' => 'default',
            'warning' => 'FALLBACK_DEFAULT',
        ]);
    }
}

if ($method === 'POST') {
    $expectedAdminToken = orionEnv('ADMIN_AUTH_TOKEN');
    if ($expectedAdminToken) {
        $incomingAdminToken = $_SERVER['HTTP_X_ADMIN_TOKEN'] ?? '';
        if (!hash_equals($expectedAdminToken, $incomingAdminToken)) {
            sendJson(['error' => 'UNAUTHORIZED', 'message' => 'Invalid or missing X-Admin-Token header.'], 401);
        }
    }

    $payload = readJsonBody();
    $ui = strtolower(trim((string) ($payload['primary_dashboard_ui'] ?? '')));
    if (!in_array($ui, ['gcui', 'classic'], true)) {
        sendJson([
            'error' => 'INVALID_UI',
            'message' => "Field primary_dashboard_ui must be 'gcui' or 'classic'.",
        ], 400);
    }

    $rawUpdatedBy = trim((string) ($payload['updated_by'] ?? 'ORION Console'));
    $updatedBy = $rawUpdatedBy !== '' ? substr($rawUpdatedBy, 0, 64) : 'ORION Console';

    try {
        ensureAppSettingsTable($pdo);
        $stmt = $pdo->prepare("
            INSERT INTO `app_settings` (`setting_key`, `setting_value`, `updated_by`)
            VALUES ('primary_dashboard_ui', :val, :by)
            ON DUPLICATE KEY UPDATE
                `setting_value` = VALUES(`setting_value`),
                `updated_by`    = VALUES(`updated_by`),
                `updated_at`    = NOW()
        ");
        $stmt->execute([
            ':val' => $ui,
            ':by'  => $updatedBy,
        ]);

        recordUiPreferenceEvent($pdo, $ui, $updatedBy);
        @unlink(sys_get_temp_dir() . '/orion_get_data_cache.json');

        sendJson([
            'status' => 'OK',
            'primary_dashboard_ui' => $ui,
            'updated_by' => $updatedBy,
            'updated_at' => date('Y-m-d H:i:s'),
            'source' => 'database',
        ]);
    } catch (Exception $e) {
        sendJson([
            'error' => 'SAVE_FAILED',
            'message' => $e->getMessage(),
        ], 500);
    }
}

sendJson([
    'error' => 'METHOD_NOT_ALLOWED',
    'message' => 'Use GET or POST for ui_settings.php.',
], 405);
