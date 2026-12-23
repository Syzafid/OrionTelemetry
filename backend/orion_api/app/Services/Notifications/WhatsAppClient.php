<?php

namespace App\Services\Notifications;

use App\Contracts\WhatsAppTransportInterface;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;

class WhatsAppClient implements WhatsAppTransportInterface
{
    public function sendMessage(
        string $target,
        string $text,
        array $meta = [],
    ): array {
        $driver = strtolower(trim((string) config('orion.notifications.whatsapp.driver', 'fonnte')));
        $configuredTimeout = max(1, (int) config('orion.notifications.whatsapp.timeout_sec', 10));
        $timeout = strtolower((string) config('queue.default', 'database')) === 'sync'
            ? min($configuredTimeout, max(1, (int) config('orion.notifications.sync_timeout_sec', 3)))
            : max(2, $configuredTimeout);
        $cleanTarget = trim($target);

        if ($cleanTarget === '') {
            return $this->errorResult(0, false, 'Target WhatsApp kosong.');
        }

        return match ($driver) {
            'fonnte' => $this->sendViaFonnte($cleanTarget, $text, $timeout),
            'waha' => $this->sendViaWaha($cleanTarget, $text, $timeout),
            'meta_cloud' => $this->sendViaMetaCloud($cleanTarget, $text, $meta, $timeout),
            default => $this->errorResult(0, false, "Driver WhatsApp tidak dikenal: {$driver}"),
        };
    }

    /**
     * @return array{ok: bool, http_code: int, retryable: bool, error_message: string|null, provider_message_id: string|null}
     */
    private function sendViaFonnte(string $target, string $text, int $timeout): array
    {
        $apiUrl = trim((string) config('orion.notifications.whatsapp.fonnte.api_url', 'https://api.fonnte.com/send'));
        $token = trim((string) config('orion.notifications.whatsapp.fonnte.token', ''));

        if ($token === '') {
            return $this->errorResult(0, false, 'FONNTE_TOKEN belum dikonfigurasi.');
        }

        $normalizedTarget = $this->normalizeFonnteTarget($target);

        try {
            $res = Http::timeout($timeout)
                ->withHeaders(['Authorization' => $token])
                ->asForm()
                ->post($apiUrl, [
                    'target' => $normalizedTarget,
                    'message' => $text,
                ]);

            $status = $res->status();
            $json = $res->json();

            if ($res->successful()) {
                // Fonnte mengembalikan HTTP 200 dengan {"status": false, "reason": "..."} saat gagal.
                if (is_array($json) && array_key_exists('status', $json) && $json['status'] === false) {
                    $reason = isset($json['reason']) && is_string($json['reason']) && trim($json['reason']) !== ''
                        ? trim($json['reason'])
                        : 'Fonnte menolak pengiriman pesan.';

                    return $this->errorResult($status, false, $reason);
                }

                $messageId = null;
                if (is_array($json) && isset($json['id'])) {
                    if (is_array($json['id']) && isset($json['id'][0])) {
                        $messageId = (string) $json['id'][0];
                    } elseif (is_string($json['id']) || is_numeric($json['id'])) {
                        $messageId = (string) $json['id'];
                    }
                }

                return [
                    'ok' => true,
                    'http_code' => $status,
                    'retryable' => false,
                    'error_message' => null,
                    'provider_message_id' => $messageId,
                ];
            }

            $err = is_array($json) && isset($json['reason'])
                ? (string) $json['reason']
                : "HTTP {$status}";

            return $this->errorResult($status, $status === 429 || $status >= 500, $err);
        } catch (ConnectionException $e) {
            return $this->errorResult(0, true, $e->getMessage());
        }
    }

    /**
     * @return array{ok: bool, http_code: int, retryable: bool, error_message: string|null, provider_message_id: string|null}
     */
    private function sendViaWaha(string $target, string $text, int $timeout): array
    {
        $baseUrl = rtrim((string) config('orion.notifications.whatsapp.waha.base_url', 'http://waha:3000'), '/');
        $apiKey = trim((string) config('orion.notifications.whatsapp.waha.api_key', ''));
        $session = trim((string) config('orion.notifications.whatsapp.waha.session', 'default')) ?: 'default';

        if ($baseUrl === '') {
            return $this->errorResult(0, false, 'WAHA_BASE_URL belum dikonfigurasi.');
        }

        $chatId = $this->normalizeWahaChatId($target);

        try {
            $request = Http::timeout($timeout)->acceptJson();
            if ($apiKey !== '') {
                $request = $request->withHeaders(['X-Api-Key' => $apiKey]);
            }

            $res = $request->post("{$baseUrl}/api/sendText", [
                'session' => $session,
                'chatId' => $chatId,
                'text' => $text,
            ]);

            $status = $res->status();
            $json = $res->json();

            if ($res->successful()) {
                $messageId = null;
                if (is_array($json) && isset($json['id'])) {
                    if (is_string($json['id'])) {
                        $messageId = $json['id'];
                    } elseif (is_array($json['id']) && isset($json['id']['id'])) {
                        $messageId = (string) $json['id']['id'];
                    }
                }

                return [
                    'ok' => true,
                    'http_code' => $status,
                    'retryable' => false,
                    'error_message' => null,
                    'provider_message_id' => $messageId,
                ];
            }

            $err = is_array($json) && isset($json['message'])
                ? (string) (is_array($json['message']) ? implode(', ', $json['message']) : $json['message'])
                : "HTTP {$status}";

            return $this->errorResult($status, $status === 429 || $status >= 500, $err);
        } catch (ConnectionException $e) {
            return $this->errorResult(0, true, $e->getMessage());
        }
    }

    /**
     * @param  array<string, mixed>  $meta
     * @return array{ok: bool, http_code: int, retryable: bool, error_message: string|null, provider_message_id: string|null}
     */
    private function sendViaMetaCloud(string $target, string $text, array $meta, int $timeout): array
    {
        if (str_ends_with(strtolower($target), '@g.us')) {
            return $this->errorResult(0, false, 'Meta Cloud API hanya mendukung nomor individu, bukan grup @g.us.');
        }

        $version = trim((string) config('orion.notifications.whatsapp.meta_cloud.api_version', 'v21.0')) ?: 'v21.0';
        $phoneNumberId = trim((string) config('orion.notifications.whatsapp.meta_cloud.phone_number_id', ''));
        $accessToken = trim((string) config('orion.notifications.whatsapp.meta_cloud.access_token', ''));
        $templateName = trim((string) config('orion.notifications.whatsapp.meta_cloud.template_name', 'orion_telemetry_alert')) ?: 'orion_telemetry_alert';
        $templateLang = trim((string) config('orion.notifications.whatsapp.meta_cloud.template_lang', 'id')) ?: 'id';

        if ($phoneNumberId === '' || $accessToken === '') {
            return $this->errorResult(0, false, 'META_WA_PHONE_NUMBER_ID atau META_WA_ACCESS_TOKEN belum dikonfigurasi.');
        }

        $recipient = $this->normalizeInternationalDigits($target);
        if ($recipient === '') {
            return $this->errorResult(0, false, 'Nomor tujuan WhatsApp tidak valid.');
        }

        $rawParams = is_array($meta['template_params'] ?? null) ? $meta['template_params'] : [];
        $cabang = $this->sanitizeTemplateParam((string) ($rawParams['cabang'] ?? 'ORION'), 80);
        $unitId = $this->sanitizeTemplateParam((string) ($rawParams['unit_id'] ?? 'SYSTEM'), 64);
        $judul = $this->sanitizeTemplateParam((string) ($rawParams['judul'] ?? 'Notifikasi ORION'), 100);
        $ringkasan = $this->sanitizeTemplateParam((string) ($rawParams['ringkasan'] ?? $text), 240);
        $url = $this->sanitizeTemplateParam((string) ($rawParams['url'] ?? config('orion.notifications.frontend_url', 'https://www.oriontelemetry.tech')), 200);

        $endpoint = "https://graph.facebook.com/{$version}/{$phoneNumberId}/messages";

        try {
            $res = Http::timeout($timeout)
                ->withToken($accessToken)
                ->acceptJson()
                ->post($endpoint, [
                    'messaging_product' => 'whatsapp',
                    'recipient_type' => 'individual',
                    'to' => $recipient,
                    'type' => 'template',
                    'template' => [
                        'name' => $templateName,
                        'language' => ['code' => $templateLang],
                        'components' => [
                            [
                                'type' => 'body',
                                'parameters' => [
                                    ['type' => 'text', 'text' => $cabang],
                                    ['type' => 'text', 'text' => $unitId],
                                    ['type' => 'text', 'text' => $judul],
                                    ['type' => 'text', 'text' => $ringkasan],
                                    ['type' => 'text', 'text' => $url],
                                ],
                            ],
                        ],
                    ],
                ]);

            $status = $res->status();
            $json = $res->json();

            if ($res->successful()) {
                $messageId = is_array($json) && isset($json['messages'][0]['id'])
                    ? (string) $json['messages'][0]['id']
                    : null;

                return [
                    'ok' => true,
                    'http_code' => $status,
                    'retryable' => false,
                    'error_message' => null,
                    'provider_message_id' => $messageId,
                ];
            }

            $err = is_array($json) && isset($json['error']['message'])
                ? (string) $json['error']['message']
                : "HTTP {$status}";

            return $this->errorResult($status, $status === 429 || $status >= 500, $err);
        } catch (ConnectionException $e) {
            return $this->errorResult(0, true, $e->getMessage());
        }
    }

    private function normalizeFonnteTarget(string $target): string
    {
        if (str_ends_with(strtolower($target), '@g.us')) {
            return $target;
        }

        if (str_ends_with(strtolower($target), '@c.us')) {
            $stripped = substr($target, 0, -5);

            return $this->normalizeInternationalDigits($stripped);
        }

        return $this->normalizeInternationalDigits($target);
    }

    private function normalizeWahaChatId(string $target): string
    {
        $lower = strtolower($target);
        if (str_ends_with($lower, '@g.us') || str_ends_with($lower, '@c.us')) {
            return $target;
        }

        $digits = $this->normalizeInternationalDigits($target);

        return "{$digits}@c.us";
    }

    private function normalizeInternationalDigits(string $raw): string
    {
        $digits = preg_replace('/\D+/', '', $raw) ?? '';
        if ($digits === '') {
            return '';
        }

        if (str_starts_with($digits, '0')) {
            return '62'.substr($digits, 1);
        }

        return $digits;
    }

    private function sanitizeTemplateParam(string $value, int $maxLen): string
    {
        $collapsed = preg_replace('/\s+/', ' ', trim($value)) ?? '';
        $clean = str_replace("\u{2014}", '-', $collapsed);

        return $clean !== '' ? mb_substr($clean, 0, $maxLen) : '-';
    }

    /**
     * @return array{ok: false, http_code: int, retryable: bool, error_message: string, provider_message_id: null}
     */
    private function errorResult(int $httpCode, bool $retryable, string $message): array
    {
        return [
            'ok' => false,
            'http_code' => $httpCode,
            'retryable' => $retryable,
            'error_message' => mb_substr(trim($message) ?: 'WhatsApp send failed', 0, 250),
            'provider_message_id' => null,
        ];
    }
}
