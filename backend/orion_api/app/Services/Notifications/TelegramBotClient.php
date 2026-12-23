<?php

namespace App\Services\Notifications;

use App\Contracts\TelegramTransportInterface;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;

class TelegramBotClient implements TelegramTransportInterface
{
    public function sendMessage(
        string $chatId,
        string $text,
        ?array $replyMarkup = null,
        ?string $parseMode = null,
    ): array {
        $token = (string) config('orion.notifications.telegram.bot_token', '');
        $timeout = $this->resolveTimeoutSec();
        if ($token === '') {
            return [
                'ok' => false,
                'http_code' => 0,
                'message_id' => null,
                'error' => 'TELEGRAM_BOT_TOKEN not configured',
                'retryable' => false,
            ];
        }

        $body = [
            'chat_id' => $chatId,
            'text' => $text,
            'disable_web_page_preview' => true,
        ];
        if ($replyMarkup !== null) {
            $body['reply_markup'] = $replyMarkup;
        }
        if ($parseMode !== null && $parseMode !== '') {
            $body['parse_mode'] = $parseMode;
        }

        try {
            $res = Http::timeout($timeout)->post("https://api.telegram.org/bot{$token}/sendMessage", $body);
            $status = $res->status();
            $json = $res->json();

            if ($res->successful() && ($json['ok'] ?? false) === true) {
                return [
                    'ok' => true,
                    'http_code' => $status,
                    'message_id' => isset($json['result']['message_id']) ? (int) $json['result']['message_id'] : null,
                    'error' => null,
                    'retryable' => false,
                ];
            }

            $desc = is_array($json) && isset($json['description'])
                ? (string) $json['description']
                : "HTTP {$status}";

            return [
                'ok' => false,
                'http_code' => $status,
                'message_id' => null,
                'error' => $desc,
                'retryable' => $status === 429 || $status >= 500,
            ];
        } catch (ConnectionException $e) {
            return [
                'ok' => false,
                'http_code' => 0,
                'message_id' => null,
                'error' => $e->getMessage(),
                'retryable' => true,
            ];
        }
    }

    public function answerCallbackQuery(string $callbackQueryId, string $text): array
    {
        $token = (string) config('orion.notifications.telegram.bot_token', '');
        $timeout = $this->resolveTimeoutSec();
        if ($token === '') {
            return ['ok' => false, 'http_code' => 0, 'error' => 'TELEGRAM_BOT_TOKEN not configured'];
        }

        try {
            $res = Http::timeout($timeout)->post("https://api.telegram.org/bot{$token}/answerCallbackQuery", [
                'callback_query_id' => $callbackQueryId,
                'text' => mb_substr($text, 0, 180),
            ]);

            return [
                'ok' => $res->successful(),
                'http_code' => $res->status(),
                'error' => $res->successful() ? null : (string) ($res->json('description') ?? "HTTP {$res->status()}"),
            ];
        } catch (ConnectionException $e) {
            return ['ok' => false, 'http_code' => 0, 'error' => $e->getMessage()];
        }
    }

    public function editMessageReplyMarkup(
        string $chatId,
        int $messageId,
        ?array $replyMarkup = null,
    ): array {
        $token = (string) config('orion.notifications.telegram.bot_token', '');
        $timeout = $this->resolveTimeoutSec();
        if ($token === '') {
            return ['ok' => false, 'http_code' => 0, 'error' => 'TELEGRAM_BOT_TOKEN not configured'];
        }

        try {
            $res = Http::timeout($timeout)->post("https://api.telegram.org/bot{$token}/editMessageReplyMarkup", [
                'chat_id' => $chatId,
                'message_id' => $messageId,
                'reply_markup' => $replyMarkup ?? ['inline_keyboard' => []],
            ]);

            return [
                'ok' => $res->successful(),
                'http_code' => $res->status(),
                'error' => $res->successful() ? null : (string) ($res->json('description') ?? "HTTP {$res->status()}"),
            ];
        } catch (ConnectionException $e) {
            return ['ok' => false, 'http_code' => 0, 'error' => $e->getMessage()];
        }
    }

    private function resolveTimeoutSec(): int
    {
        $configured = max(1, (int) config('orion.notifications.telegram.timeout_sec', 5));
        if (strtolower((string) config('queue.default', 'database')) === 'sync') {
            $syncCap = max(1, (int) config('orion.notifications.sync_timeout_sec', 3));

            return min($configured, $syncCap);
        }

        return $configured;
    }
}
