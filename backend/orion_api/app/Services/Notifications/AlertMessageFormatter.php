<?php

namespace App\Services\Notifications;

use App\Models\Branch;
use App\Models\Vehicle;
use Illuminate\Support\Carbon;

class AlertMessageFormatter
{
    /** @var array<string, string> */
    public const TAG_CODE_MAP = [
        'TD' => 'Test Drive',
        'PW' => 'PDI Workshop',
        'DT' => 'Detailing',
        'CD' => 'Customer Delivery',
    ];

    /**
     * @param  array<string, mixed>  $payload
     * @return array{title: string, text: string, url: string, reply_markup: array<string, mixed>|null}
     */
    public function format(
        int $branchId,
        string $unitId,
        string $eventType,
        array $payload,
    ): array {
        $branch = Branch::query()->find($branchId);
        $vehicle = Vehicle::withoutGlobalScopes()->where('unit_id', $unitId)->first();

        $branchName = $branch ? "{$branch->code} ({$branch->name})" : "Cabang #{$branchId}";
        $bay = $vehicle?->bay ?: '-';
        $model = trim(($vehicle?->model ?? 'Unit').' '.($vehicle?->trim ?? ''));
        $vin = $vehicle?->vin ? " | VIN {$vehicle->vin}" : '';

        $eventEpoch = (int) ($payload['event_epoch'] ?? $payload['ts_epoch'] ?? 0);
        $timeWib = $eventEpoch > 0
            ? Carbon::createFromTimestamp($eventEpoch, 'Asia/Jakarta')->format('d/m/Y H:i:s').' WIB'
            : now('Asia/Jakarta')->format('d/m/Y H:i:s').' WIB';

        $frontendUrl = rtrim((string) config('orion.notifications.frontend_url', 'https://www.oriontelemetry.tech'), '/');
        $encodedUnit = rawurlencode($unitId);
        $deepLink = match ($eventType) {
            'CRITICAL_BATTERY' => "{$frontendUrl}/gcui/dashboard?module=diagnostics&unit={$encodedUnit}&metric=v_bat&compare=ecu_v",
            'DTC_ALERT' => "{$frontendUrl}/gcui/dashboard?module=diagnostics&unit={$encodedUnit}&metric=rpm",
            default => "{$frontendUrl}/gcui/dashboard?unit={$encodedUnit}",
        };

        $vBat = isset($payload['v_bat']) ? number_format((float) $payload['v_bat'], 2).' V' : '-';
        $critV = isset($payload['crit_v']) ? number_format((float) $payload['crit_v'], 2).' V' : '-';
        $eventId = trim((string) ($payload['event_id'] ?? ''));

        $title = match ($eventType) {
            'EXIT_YARD' => "ORION: Unit Keluar Yard ({$bay})",
            'ENTER_YARD' => "ORION: Unit Kembali ke Yard ({$bay})",
            'CRITICAL_BATTERY' => "ORION: Aki Kritis ({$bay})",
            'DTC_ALERT' => "ORION: Kode DTC Terdeteksi ({$bay})",
            default => "ORION: Notifikasi {$eventType} ({$bay})",
        };

        $lines = [
            $title,
            "Cabang: {$branchName}",
            "Unit: {$unitId} | Bay {$bay} | {$model}{$vin}",
            "Waktu: {$timeWib}",
        ];

        if ($eventType === 'EXIT_YARD') {
            $toZone = (string) ($payload['to_zone'] ?? 'OFFLINE');
            $lines[] = "Transisi: YARD -> {$toZone}";
            $lines[] = "Tegangan Aki: {$vBat}";
        } elseif ($eventType === 'ENTER_YARD') {
            $fromZone = (string) ($payload['from_zone'] ?? 'OFFLINE');
            $lines[] = "Transisi: {$fromZone} -> YARD";
            if (isset($payload['away_min']) && $payload['away_min'] !== null) {
                $dur = (int) $payload['away_min'];
                $adjNote = ! empty($payload['clock_adjusted']) ? ' (jam RTC dikoreksi server)' : '';
                $lines[] = "Durasi Keluar: {$dur} menit{$adjNote}";
            }
            $lines[] = "Tegangan Aki: {$vBat}";
        } elseif ($eventType === 'CRITICAL_BATTERY') {
            $lines[] = "Tegangan Aki: {$vBat} (Batas kritis: {$critV})";
            if (! empty($payload['message'])) {
                $lines[] = 'Detail: '.(string) $payload['message'];
            }
        } elseif ($eventType === 'DTC_ALERT') {
            $dtcCnt = (int) ($payload['dtc_cnt'] ?? 0);
            $dtcCode = trim((string) ($payload['dtc'] ?? ''));
            $dtcText = $dtcCode !== '' && $dtcCode !== 'NONE' ? $dtcCode : 'Check Pending (Mode 0x07)';
            $lines[] = "Kode DTC: {$dtcText} ({$dtcCnt} temuan)";
            $lines[] = "Tegangan Aki: {$vBat}";
        } elseif (! empty($payload['message'])) {
            $lines[] = 'Detail: '.(string) $payload['message'];
        }

        $lines[] = "Detail Unit: {$deepLink}";

        $replyMarkup = null;
        if (in_array($eventType, ['EXIT_YARD', 'ENTER_YARD'], true) && $eventId !== '') {
            $replyMarkup = $this->buildMovementTagKeyboard($eventId);
        }

        return [
            'title' => $title,
            'text' => implode("\n", $lines),
            'url' => $deepLink,
            'reply_markup' => $replyMarkup,
        ];
    }

    /**
     * Format pesan khusus WhatsApp (markdown *tebal* dan _miring_, tanpa HTML/em dash)
     * beserta parameter terstruktur untuk template Meta Cloud API.
     *
     * @param  array<string, mixed>  $payload
     * @return array{
     *     title: string,
     *     text: string,
     *     url: string,
     *     template_params: array{cabang: string, unit_id: string, judul: string, ringkasan: string, url: string}
     * }
     */
    public function formatWhatsApp(
        int $branchId,
        string $unitId,
        string $eventType,
        array $payload,
    ): array {
        $branch = Branch::query()->find($branchId);
        $vehicle = Vehicle::withoutGlobalScopes()->where('unit_id', $unitId)->first();

        $branchName = $branch ? "{$branch->code} ({$branch->name})" : "Cabang #{$branchId}";
        $bay = $vehicle?->bay ?: '-';
        $model = trim(($vehicle?->model ?? 'Unit').' '.($vehicle?->trim ?? ''));
        $vin = $vehicle?->vin ? " | VIN {$vehicle->vin}" : '';

        $eventEpoch = (int) ($payload['event_epoch'] ?? $payload['ts_epoch'] ?? 0);
        $timeWib = $eventEpoch > 0
            ? Carbon::createFromTimestamp($eventEpoch, 'Asia/Jakarta')->format('d/m/Y H:i:s').' WIB'
            : now('Asia/Jakarta')->format('d/m/Y H:i:s').' WIB';

        $frontendUrl = rtrim((string) config('orion.notifications.frontend_url', 'https://www.oriontelemetry.tech'), '/');
        $encodedUnit = rawurlencode($unitId);
        $deepLink = match ($eventType) {
            'CRITICAL_BATTERY' => "{$frontendUrl}/gcui/dashboard?module=diagnostics&unit={$encodedUnit}&metric=v_bat&compare=ecu_v",
            'DTC_ALERT' => "{$frontendUrl}/gcui/dashboard?module=diagnostics&unit={$encodedUnit}&metric=rpm",
            default => "{$frontendUrl}/gcui/dashboard?unit={$encodedUnit}",
        };

        $vBat = isset($payload['v_bat']) ? number_format((float) $payload['v_bat'], 2).' V' : '-';
        $critV = isset($payload['crit_v']) ? number_format((float) $payload['crit_v'], 2).' V' : '-';

        $title = match ($eventType) {
            'EXIT_YARD' => "ORION: Unit Keluar Yard ({$bay})",
            'ENTER_YARD' => "ORION: Unit Kembali ke Yard ({$bay})",
            'CRITICAL_BATTERY' => "ORION: Aki Kritis ({$bay})",
            'DTC_ALERT' => "ORION: Kode DTC Terdeteksi ({$bay})",
            default => "ORION: Notifikasi {$eventType} ({$bay})",
        };

        $summaryParts = [];
        $lines = [
            "*{$title}*",
            "Cabang: {$branchName}",
            "Unit: *{$unitId}* | Bay {$bay} | {$model}{$vin}",
            "Waktu: {$timeWib}",
        ];

        if ($eventType === 'EXIT_YARD') {
            $toZone = (string) ($payload['to_zone'] ?? 'OFFLINE');
            $lines[] = "Transisi: YARD -> {$toZone}";
            $lines[] = "Tegangan Aki: {$vBat}";
            $summaryParts[] = "YARD -> {$toZone}, aki {$vBat}";
        } elseif ($eventType === 'ENTER_YARD') {
            $fromZone = (string) ($payload['from_zone'] ?? 'OFFLINE');
            $lines[] = "Transisi: {$fromZone} -> YARD";
            $detail = "{$fromZone} -> YARD";
            if (isset($payload['away_min']) && $payload['away_min'] !== null) {
                $dur = (int) $payload['away_min'];
                $adjNote = ! empty($payload['clock_adjusted']) ? ' (jam RTC dikoreksi server)' : '';
                $lines[] = "Durasi Keluar: {$dur} menit{$adjNote}";
                $detail .= ", keluar {$dur} menit";
            }
            $lines[] = "Tegangan Aki: {$vBat}";
            $summaryParts[] = "{$detail}, aki {$vBat}";
        } elseif ($eventType === 'CRITICAL_BATTERY') {
            $lines[] = "Tegangan Aki: *{$vBat}* (Batas kritis: {$critV})";
            $summaryParts[] = "Aki {$vBat} (batas {$critV})";
            if (! empty($payload['message'])) {
                $msg = (string) $payload['message'];
                $lines[] = "Detail: {$msg}";
                $summaryParts[] = $msg;
            }
        } elseif ($eventType === 'DTC_ALERT') {
            $dtcCnt = (int) ($payload['dtc_cnt'] ?? 0);
            $dtcCode = trim((string) ($payload['dtc'] ?? ''));
            $dtcText = $dtcCode !== '' && $dtcCode !== 'NONE' ? $dtcCode : 'Check Pending (Mode 0x07)';
            $lines[] = "Kode DTC: *{$dtcText}* ({$dtcCnt} temuan)";
            $lines[] = "Tegangan Aki: {$vBat}";
            $summaryParts[] = "DTC {$dtcText} ({$dtcCnt}), aki {$vBat}";
        } elseif (! empty($payload['message'])) {
            $msg = (string) $payload['message'];
            $lines[] = "Detail: {$msg}";
            $summaryParts[] = $msg;
        }

        $lines[] = "_Pantau detail:_ {$deepLink}";

        $ringkasan = implode(' | ', $summaryParts);
        if ($ringkasan === '') {
            $ringkasan = "Bay {$bay}, waktu {$timeWib}";
        }

        return [
            'title' => $title,
            'text' => implode("\n", $lines),
            'url' => $deepLink,
            'template_params' => [
                'cabang' => $branchName,
                'unit_id' => $unitId,
                'judul' => $title,
                'ringkasan' => $ringkasan,
                'url' => $deepLink,
            ],
        ];
    }

    /**
     * @return array{inline_keyboard: list<list<array{text: string, callback_data: string}>>}|null
     */
    public function buildMovementTagKeyboard(string $movementId): ?array
    {
        $cleanId = trim($movementId);
        if ($cleanId === '') {
            return null;
        }

        // Telegram enforces callback_data <= 64 bytes
        if (strlen("tag:{$cleanId}:TD") > 64) {
            return null;
        }

        return [
            'inline_keyboard' => [
                [
                    ['text' => 'Test Drive', 'callback_data' => "tag:{$cleanId}:TD"],
                    ['text' => 'PDI Workshop', 'callback_data' => "tag:{$cleanId}:PW"],
                ],
                [
                    ['text' => 'Detailing', 'callback_data' => "tag:{$cleanId}:DT"],
                    ['text' => 'Customer Delivery', 'callback_data' => "tag:{$cleanId}:CD"],
                ],
            ],
        ];
    }
}
