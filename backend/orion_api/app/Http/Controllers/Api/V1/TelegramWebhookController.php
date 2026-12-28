<?php

namespace App\Http\Controllers\Api\V1;

use App\Contracts\OrionAssistantInterface;
use App\Contracts\TelegramTransportInterface;
use App\Http\Controllers\Controller;
use App\Models\DtcEvent;
use App\Models\MovementEvent;
use App\Models\NodeConfig;
use App\Models\NotificationSubscription;
use App\Models\SystemEvent;
use App\Models\Vehicle;
use App\Services\Notifications\AlertMessageFormatter;
use App\Support\BranchContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;

class TelegramWebhookController extends Controller
{
    public function __invoke(
        Request $request,
        TelegramTransportInterface $telegram,
        BranchContext $branchContext,
    ): JsonResponse {
        $expectedSecret = trim((string) config('orion.notifications.telegram.webhook_secret', ''), " \t\n\r\0\x0B\"'");
        $incomingSecret = trim((string) $request->header('X-Telegram-Bot-Api-Secret-Token', ''));

        if ($expectedSecret === '' || ! hash_equals($expectedSecret, $incomingSecret)) {
            return response()->json([
                'error' => 'UNAUTHORIZED',
                'message' => 'Invalid or missing Telegram webhook secret.',
            ], Response::HTTP_UNAUTHORIZED);
        }

        $update = $request->json()->all();

        // 1. Inline button callback_query (`tag:{movement_id}:{code}`)
        if (isset($update['callback_query']) && is_array($update['callback_query'])) {
            $this->handleCallbackQuery($update['callback_query'], $telegram, $branchContext);

            return response()->json(['ok' => true]);
        }

        // 2. Text message commands
        $message = $update['message'] ?? null;
        if (! is_array($message)) {
            if (array_key_exists('message', $update)) {
                Log::warning('Telegram webhook payload malformed or incomplete.', ['section' => 'message']);
            }

            return response()->json(['ok' => true]);
        }

        $chat = $message['chat'] ?? null;
        if (! is_array($chat) || ! isset($chat['id']) || ! is_scalar($chat['id'])) {
            Log::warning('Telegram webhook payload malformed or incomplete.', ['section' => 'message']);

            return response()->json(['ok' => true]);
        }

        $chatId = (string) $chat['id'];
        $chatType = is_scalar($chat['type'] ?? null) ? (string) $chat['type'] : 'private';
        $text = is_scalar($message['text'] ?? null) ? trim((string) $message['text']) : '';

        if ($chatId === '' || $text === '') {
            return response()->json(['ok' => true]);
        }

        // `/id` helper works before registration without leaking any branch/fleet data
        if (preg_match('/^\/id(?:@\w+)?(?:\s|$)/i', $text)) {
            $registered = NotificationSubscription::withoutGlobalScopes()
                ->where('channel', 'TELEGRAM')
                ->where('target_address', $chatId)
                ->where('is_active', true)
                ->exists();

            $statusText = $registered
                ? 'Status: sudah terdaftar aktif di sistem ORION.'
                : 'Status: belum terdaftar. Berikan Chat ID ini kepada Admin Cabang.';

            $telegram->sendMessage($chatId, "Chat ID: {$chatId}\n{$statusText}");

            return response()->json(['ok' => true]);
        }

        $subscription = NotificationSubscription::withoutGlobalScopes()
            ->where('channel', 'TELEGRAM')
            ->where('target_address', $chatId)
            ->where('is_active', true)
            ->first();

        if (! $subscription) {
            return response()->json(['ok' => true]);
        }

        $previousBranchId = $branchContext->branchId();
        $branchContext->setBranchId((int) $subscription->branch_id);

        try {
            $reply = $this->handleAuthorizedCommand($subscription, $text, $chatType);
            if ($reply !== null) {
                $telegram->sendMessage($chatId, $reply);
            }
        } finally {
            $branchContext->setBranchId($previousBranchId);
        }

        return response()->json(['ok' => true]);
    }

    /**
     * @param  array<string, mixed>  $callback
     */
    private function handleCallbackQuery(
        array $callback,
        TelegramTransportInterface $telegram,
        BranchContext $branchContext,
    ): void {
        $callbackId = is_scalar($callback['id'] ?? null) ? (string) $callback['id'] : '';
        $data = is_scalar($callback['data'] ?? null) ? trim((string) $callback['data']) : '';
        $cbMessage = $callback['message'] ?? null;
        $cbChat = is_array($cbMessage) ? ($cbMessage['chat'] ?? null) : null;
        $chatId = (is_array($cbChat) && isset($cbChat['id']) && is_scalar($cbChat['id'])) ? (string) $cbChat['id'] : '';
        $messageId = (is_array($cbMessage) && isset($cbMessage['message_id']) && is_numeric($cbMessage['message_id'])) ? (int) $cbMessage['message_id'] : 0;

        if ($callbackId === '' || $chatId === '') {
            Log::warning('Telegram webhook payload malformed or incomplete.', ['section' => 'callback_query']);

            return;
        }

        $subscription = NotificationSubscription::withoutGlobalScopes()
            ->where('channel', 'TELEGRAM')
            ->where('target_address', $chatId)
            ->where('is_active', true)
            ->first();

        if (! $subscription) {
            return;
        }

        if (! preg_match('/^tag:([^:]+):(TD|PW|DT|CD)$/', $data, $m)) {
            $telegram->answerCallbackQuery($callbackId, 'Aksi tombol tidak dikenali.');

            return;
        }

        $movementId = $m[1];
        $tagCode = $m[2];
        $tagLabel = AlertMessageFormatter::TAG_CODE_MAP[$tagCode] ?? null;

        if ($tagLabel === null) {
            $telegram->answerCallbackQuery($callbackId, 'Kode tag tidak valid.');

            return;
        }

        $previousBranchId = $branchContext->branchId();
        $branchContext->setBranchId((int) $subscription->branch_id);

        try {
            $event = MovementEvent::withoutGlobalScopes()->where('id', $movementId)->first();
            if (! $event || (int) $event->branch_id !== (int) $subscription->branch_id) {
                $telegram->answerCallbackQuery($callbackId, 'Data pergerakan tidak ditemukan di cabang ini.');

                return;
            }

            $event->tag = $tagLabel;
            $event->save();

            SystemEvent::withoutGlobalScopes()->create([
                'branch_id' => (int) $subscription->branch_id,
                'unit_id' => (string) $event->unit_id,
                'event_type' => 'MOVEMENT_TAGGED_TELEGRAM',
                'severity' => 'INFO',
                'message' => substr("Event {$event->id} ditandai '{$tagLabel}' via Telegram inline", 0, 255),
                'created_at' => now(),
            ]);

            $this->invalidateBranchCache((int) $subscription->branch_id);

            $telegram->answerCallbackQuery($callbackId, "Berhasil ditandai: {$tagLabel}");
            if ($messageId > 0) {
                $telegram->editMessageReplyMarkup($chatId, $messageId, [
                    'inline_keyboard' => [
                        [['text' => "Ditandai: {$tagLabel}", 'callback_data' => 'noop']],
                    ],
                ]);
            }
        } finally {
            $branchContext->setBranchId($previousBranchId);
        }
    }

    private function handleAuthorizedCommand(
        NotificationSubscription $subscription,
        string $text,
        string $chatType,
    ): ?string {
        $branchId = (int) $subscription->branch_id;

        if (preg_match('/^\/(?:start|bantuan)(?:@\w+)?(?:\s|$)/i', $text)) {
            return implode("\n", [
                'Perintah ORION Bot:',
                '/id - Cek Chat ID grup/chat ini',
                '/keluar - Daftar unit di luar yard & 3 riwayat terbaru',
                '/aki - Daftar kesehatan aki dari tegangan terendah',
                '/status <BAY/UNIT> - Detail telemetri 1 unit',
                'TAG <BAY/UNIT> <Test Drive|PDI Workshop|Detailing|Customer Delivery>',
                '/bantuan - Tampilkan daftar perintah',
            ]);
        }

        if (preg_match('/^\/keluar(?:@\w+)?(?:\s|$)/i', $text)) {
            $outside = Vehicle::query()
                ->where('in_yard', false)
                ->orderBy('bay')
                ->get();

            $lines = ['Unit di luar yard cabang ini:'];
            if ($outside->isEmpty()) {
                $lines[] = 'Semua unit berada di dalam yard.';
            } else {
                foreach ($outside as $v) {
                    $mins = $v->last_seen
                        ? max(0, (int) Carbon::parse($v->last_seen)->diffInMinutes(now()))
                        : 0;
                    $lines[] = "- Bay {$v->bay} ({$v->model}) | {$v->unit_id} | {$mins} mnt";
                }
            }

            $recent = MovementEvent::query()
                ->orderByDesc('departed')
                ->limit(3)
                ->get();
            if ($recent->isNotEmpty()) {
                $lines[] = '';
                $lines[] = '3 riwayat terbaru:';
                foreach ($recent as $mv) {
                    $ts = $mv->departed
                        ? Carbon::parse($mv->departed)->setTimezone('Asia/Jakarta')->format('d/m H:i')
                        : '-';
                    $tag = $mv->tag ? " [{$mv->tag}]" : '';
                    $lines[] = "- {$mv->unit_id} {$mv->event_type} ({$ts}){$tag}";
                }
            }

            return implode("\n", $lines);
        }

        if (preg_match('/^\/aki(?:@\w+)?(?:\s|$)/i', $text)) {
            $vehicles = Vehicle::query()->orderBy('v_bat')->get();
            if ($vehicles->isEmpty()) {
                return 'Belum ada unit terdaftar pada cabang ini.';
            }

            $configs = NodeConfig::query()->get()->keyBy('unit_id');
            $lines = ['Urutan tegangan aki cabang (terendah ke tertinggi):'];
            foreach ($vehicles as $v) {
                $critV = (float) ($configs->get($v->unit_id)?->crit_v ?? 11.80);
                $vBat = (float) ($v->v_bat ?? 0);
                $label = $vBat < $critV ? 'KRITIS' : ($vBat < 12.20 ? 'PERINGATAN' : 'AMAN');
                $seen = $v->last_seen
                    ? Carbon::parse($v->last_seen)->setTimezone('Asia/Jakarta')->format('d/m H:i')
                    : '-';
                $lines[] = sprintf('- [%s] Bay %s %s: %.2f V (%s)', $label, $v->bay, $v->unit_id, $vBat, $seen);
            }

            return implode("\n", $lines);
        }

        if (preg_match('/^\/status(?:@\w+)?\s+([A-Za-z0-9_-]+)/i', $text, $m)) {
            $target = strtoupper(trim($m[1]));
            $vehicle = Vehicle::query()
                ->whereRaw('UPPER(unit_id) = ?', [$target])
                ->orWhereRaw('UPPER(bay) = ?', [$target])
                ->first();

            if (! $vehicle) {
                return "Unit '{$target}' tidak ditemukan di cabang ini.";
            }

            $seen = $vehicle->last_seen
                ? Carbon::parse($vehicle->last_seen)->setTimezone('Asia/Jakarta')->format('d/m/Y H:i:s').' WIB'
                : 'Belum sinkron';
            $zone = $vehicle->in_yard ? 'Di Yard' : 'Di Luar Yard';
            $activeDtcCodes = DtcEvent::query()
                ->where('unit_id', $vehicle->unit_id)
                ->where('status', 'active')
                ->orderByDesc('last_seen_at')
                ->pluck('code')
                ->all();
            $dtcText = count($activeDtcCodes) > 0 ? implode(', ', $activeDtcCodes) : 'NONE';
            $canText = ($vehicle->can_ok ?? true) ? 'OK' : 'FAULT';

            return implode("\n", [
                "Status {$vehicle->unit_id} (Bay {$vehicle->bay})",
                "Model: {$vehicle->model} {$vehicle->trim}",
                'V_bat: '.number_format((float) $vehicle->v_bat, 2).' V | ECU_v: '.number_format((float) ($vehicle->ecu_v ?? 0), 2).' V',
                "Lokasi: {$zone} ({$vehicle->net_zone})",
                'Suhu RTC: '.number_format((float) ($vehicle->rtc_temp_c ?? 0), 1)." C | CAN: {$canText}",
                "DTC: {$dtcText} | Terakhir: {$seen}",
            ]);
        }

        if (preg_match('/^TAG\s+([A-Za-z0-9_-]+)\s+(Test Drive|PDI Workshop|Detailing|Customer Delivery)\s*$/i', $text, $m)) {
            $target = strtoupper(trim($m[1]));
            $tagInput = strtolower(trim($m[2]));
            $tagMap = [
                'test drive' => 'Test Drive',
                'pdi workshop' => 'PDI Workshop',
                'detailing' => 'Detailing',
                'customer delivery' => 'Customer Delivery',
            ];
            $tagLabel = $tagMap[$tagInput] ?? $m[2];

            $vehicle = Vehicle::query()
                ->whereRaw('UPPER(unit_id) = ?', [$target])
                ->orWhereRaw('UPPER(bay) = ?', [$target])
                ->first();

            if (! $vehicle) {
                return "Unit '{$target}' tidak ditemukan di cabang ini.";
            }

            $event = MovementEvent::query()
                ->where('unit_id', $vehicle->unit_id)
                ->orderByDesc('departed')
                ->first();

            if (! $event) {
                return "Belum ada riwayat pergerakan untuk {$vehicle->unit_id}.";
            }

            $event->tag = $tagLabel;
            $event->save();

            SystemEvent::withoutGlobalScopes()->create([
                'branch_id' => $branchId,
                'unit_id' => (string) $vehicle->unit_id,
                'event_type' => 'MOVEMENT_TAGGED_TELEGRAM',
                'severity' => 'INFO',
                'message' => substr("Event {$event->id} ditandai '{$tagLabel}' via perintah TAG", 0, 255),
                'created_at' => now(),
            ]);

            $this->invalidateBranchCache($branchId);

            return "Pergerakan terakhir {$vehicle->unit_id} (Bay {$vehicle->bay}) ditandai sebagai {$tagLabel}.";
        }

        // Hook for T4.3 natural-language AI assistant
        $botUsername = strtolower((string) config('orion.notifications.telegram.bot_username', ''));
        $isPrivate = $chatType === 'private';
        $mentionsBot = $botUsername !== '' && str_contains(strtolower($text), "@{$botUsername}");

        if ($isPrivate || $mentionsBot) {
            if (app()->bound(OrionAssistantInterface::class)) {
                /** @var OrionAssistantInterface $assistant */
                $assistant = app(OrionAssistantInterface::class);

                return $assistant->reply($subscription, $text);
            }

            return 'Pertanyaan bahasa alami belum diaktifkan. Ketik /bantuan untuk daftar perintah.';
        }

        return null;
    }

    private function invalidateBranchCache(int $branchId): void
    {
        Cache::forget("orion:fleet_snapshot:branch:{$branchId}");
        Cache::forget('orion:fleet_snapshot:branch:all');
    }
}
