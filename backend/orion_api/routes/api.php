<?php

use App\Http\Controllers\Api\V1\AssistantController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\BranchController;
use App\Http\Controllers\Api\V1\DeviceCredentialController;
use App\Http\Controllers\Api\V1\DiagnosticMetricController;
use App\Http\Controllers\Api\V1\DtcController;
use App\Http\Controllers\Api\V1\ExportController;
use App\Http\Controllers\Api\V1\FleetSnapshotController;
use App\Http\Controllers\Api\V1\NodeMutationController;
use App\Http\Controllers\Api\V1\NotificationController;
use App\Http\Controllers\Api\V1\TelemetryIngestController;
use App\Http\Controllers\Api\V1\TelemetryTimelapseController;
use App\Http\Controllers\Api\V1\TelegramWebhookController;
use App\Http\Controllers\Api\V1\UiSettingsController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function () {
    Route::get('/health', function () {
        return response()->json([
            'status' => 'ok',
            'service' => 'orion-laravel-api',
            'timezone' => config('app.timezone', 'Asia/Jakarta'),
        ]);
    });

    // ESP32 Telemetry Ingest + Legacy Alias
    Route::post('/ingest', TelemetryIngestController::class)
        ->middleware('throttle:esp32-ingest');
    Route::post('/dipo_api/simpan_data.php', TelemetryIngestController::class)
        ->middleware('throttle:esp32-ingest');

    Route::post('/auth/login', [AuthController::class, 'login'])
        ->middleware('throttle:auth-login');

    // Public Telegram Webhook (protected by X-Telegram-Bot-Api-Secret-Token)
    Route::post('/webhooks/telegram', TelegramWebhookController::class)
        ->middleware('throttle:telegram-webhook');

    Route::middleware(['auth:sanctum'])->group(function () {
        Route::post('/auth/logout', [AuthController::class, 'logout']);

        Route::middleware(['branch.context', 'throttle:hmi-api'])->group(function () {
            Route::get('/auth/me', [AuthController::class, 'me']);
            Route::get('/branches', [BranchController::class, 'index']);
            Route::post('/branches', [BranchController::class, 'store'])
                ->middleware('can:branch.manage');

            // Fleet Live Polling + Legacy Alias (supports GET & HEAD)
            Route::match(['GET', 'HEAD'], '/fleet/live', FleetSnapshotController::class)
                ->middleware('can:fleet.view');
            Route::match(['GET', 'HEAD'], '/dipo_api/get_data.php', FleetSnapshotController::class)
                ->middleware('can:fleet.view');

            // Operational & Config Mutations + Legacy Alias
            Route::post('/mutations', NodeMutationController::class);
            Route::post('/dipo_api/update_config.php', NodeMutationController::class);

            // Global UI Settings + Legacy Alias
            Route::get('/ui-settings', [UiSettingsController::class, 'show']);
            Route::get('/dipo_api/ui_settings.php', [UiSettingsController::class, 'show']);
            Route::post('/ui-settings', [UiSettingsController::class, 'update'])
                ->middleware('can:ui.global.manage');
            Route::post('/dipo_api/ui_settings.php', [UiSettingsController::class, 'update'])
                ->middleware('can:ui.global.manage');

            // Multi-Resolution CSV & 3-Sheet Excel Exports + Legacy Aliases
            Route::get('/exports/csv', [ExportController::class, 'csv'])
                ->middleware('can:fleet.view');
            Route::get('/dipo_api/export_csv.php', [ExportController::class, 'csv'])
                ->middleware('can:fleet.view');
            Route::get('/exports/excel', [ExportController::class, 'excel'])
                ->middleware('can:fleet.view');
            Route::get('/dipo_api/export_excel.php', [ExportController::class, 'excel'])
                ->middleware('can:fleet.view');

            // OBD-II Time-Lapse Diagnostics & CSV Export (dipertahankan untuk transisi Batch 2-3)
            Route::get('/units/{unit_id}/telemetry/timelapse', [TelemetryTimelapseController::class, 'show'])
                ->middleware('can:diagnostics.view');
            Route::get('/units/{unit_id}/telemetry/timelapse/csv', [TelemetryTimelapseController::class, 'csv'])
                ->middleware('can:diagnostics.view');

            // OBD-II Drill-Down Per Parameter + 1 Pembanding Opsional
            Route::get('/units/{unit_id}/diagnostics/overview', [DiagnosticMetricController::class, 'overview'])
                ->middleware('can:diagnostics.view');
            Route::get('/units/{unit_id}/diagnostics/metrics/{metric}', [DiagnosticMetricController::class, 'show'])
                ->middleware('can:diagnostics.view');
            Route::get('/units/{unit_id}/diagnostics/metrics/{metric}/csv', [DiagnosticMetricController::class, 'exportCsv'])
                ->middleware('can:diagnostics.view');

            // DTC Diagnostics & Historical Logs
            Route::get('/dtc/summary', [DtcController::class, 'summary'])
                ->middleware('can:diagnostics.view');
            Route::get('/dtc/active', [DtcController::class, 'active'])
                ->middleware('can:diagnostics.view');
            Route::get('/dtc/logs', [DtcController::class, 'logs'])
                ->middleware('can:diagnostics.view');
            Route::get('/dtc/logs/export', [DtcController::class, 'exportCsv'])
                ->middleware('can:diagnostics.view');
            Route::get('/dtc/{id}', [DtcController::class, 'show'])
                ->whereNumber('id')
                ->middleware('can:diagnostics.view');
            Route::patch('/dtc/{id}/acknowledge', [DtcController::class, 'acknowledge'])
                ->whereNumber('id')
                ->middleware('can:ops.ticket.manage');
            Route::post('/dtc/{id}/ticket', [DtcController::class, 'createTicket'])
                ->whereNumber('id')
                ->middleware('can:ops.ticket.manage');

            // Notification Config, Subscriptions & Logs
            Route::get('/notifications/config', [NotificationController::class, 'config']);
            Route::get('/notifications/subscriptions', [NotificationController::class, 'index']);
            Route::post('/notifications/subscriptions', [NotificationController::class, 'store']);
            Route::patch('/notifications/subscriptions/{id}', [NotificationController::class, 'update']);
            Route::delete('/notifications/subscriptions/{id}', [NotificationController::class, 'destroy']);
            Route::post('/notifications/subscriptions/{id}/test', [NotificationController::class, 'testSend'])
                ->middleware('throttle:notif-test');
            Route::post('/notifications/test', [NotificationController::class, 'testChannel'])
                ->middleware(['can:node.config.manage', 'throttle:notif-test']);
            Route::get('/notifications/logs', [NotificationController::class, 'logs'])
                ->middleware('can:node.config.manage');

            // In-App AI Assistant (Branch-Scoped Tool Calling)
            Route::get('/assistant/status', [AssistantController::class, 'status'])
                ->middleware('can:fleet.view');
            Route::post('/assistant/chat', [AssistantController::class, 'chat'])
                ->middleware(['can:fleet.view', 'throttle:ai-assistant']);

            // Per-Device Credentials Management (ESP32 X-Device-Token)
            Route::get('/devices/credentials', [DeviceCredentialController::class, 'index'])
                ->middleware('can:node.config.manage');
            Route::post('/devices/credentials/issue', [DeviceCredentialController::class, 'issue'])
                ->middleware('can:node.config.manage');
            Route::post('/devices/credentials/{id}/revoke', [DeviceCredentialController::class, 'revoke'])
                ->middleware('can:node.config.manage');
        });
    });
});
