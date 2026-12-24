<?php

namespace App\Services\Notifications;

use App\Contracts\WebPushTransportInterface;
use App\Support\VapidKeyHelper;
use GuzzleHttp\Client;
use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\WebPush;
use Psr\Http\Client\ClientInterface;
use Throwable;

class WebPushClient implements WebPushTransportInterface
{
    public function __construct(
        private readonly ?ClientInterface $httpClient = null,
    ) {}

    public function send(array $subscriptionData, array $payload): array
    {
        $vapidPublic = VapidKeyHelper::validatePublicKey((string) config('orion.notifications.web_push.public_key', ''));
        $privateKey = VapidKeyHelper::normalizeKey((string) config('orion.notifications.web_push.private_key', ''));
        $subject = trim((string) config('orion.notifications.web_push.subject', 'mailto:admin@oriontelemetry.tech'));
        $timeout = $this->resolveTimeoutSec();

        if ($vapidPublic['reason'] === 'MISSING' || $privateKey === '') {
            return [
                'ok' => false,
                'http_code' => 0,
                'expired' => false,
                'retryable' => false,
                'error' => 'VAPID keys not configured',
            ];
        }

        if (! $vapidPublic['valid']) {
            return [
                'ok' => false,
                'http_code' => 0,
                'expired' => false,
                'retryable' => false,
                'error' => 'VAPID public key format is invalid',
            ];
        }

        $publicKey = $vapidPublic['key'];

        try {
            $client = $this->httpClient ?? new Client([
                'timeout' => $timeout,
                'connect_timeout' => $timeout,
            ]);

            $webPush = new WebPush([
                'VAPID' => [
                    'subject' => $subject,
                    'publicKey' => $publicKey,
                    'privateKey' => $privateKey,
                ],
            ], [], $client);

            $subscription = Subscription::create($subscriptionData);
            $encodedPayload = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) ?: '{}';
            $eventType = strtoupper((string) ($payload['event_type'] ?? ''));
            $severity = strtolower((string) ($payload['severity'] ?? ''));
            $isCritical = $severity === 'critical' || in_array($eventType, ['CRITICAL_BATTERY', 'DTC_ALERT'], true);
            $ttl = max(3600, min(86400, (int) config('orion.notifications.web_push.ttl_sec', 86400)));
            $options = [
                'TTL' => $ttl,
                'urgency' => $isCritical ? 'high' : 'normal',
            ];

            $report = $webPush->sendOneNotification($subscription, $encodedPayload, $options);
            $response = $report->getResponse();
            $status = $response ? $response->getStatusCode() : 0;

            if ($report->isSuccess()) {
                return [
                    'ok' => true,
                    'http_code' => $status ?: 201,
                    'expired' => false,
                    'retryable' => false,
                    'error' => null,
                ];
            }

            $expired = $report->isSubscriptionExpired() || in_array($status, [404, 410], true);
            $retryable = ! $expired && ($status === 0 || $status === 429 || $status >= 500);

            return [
                'ok' => false,
                'http_code' => $status,
                'expired' => $expired,
                'retryable' => $retryable,
                'error' => $report->getReason(),
            ];
        } catch (Throwable $e) {
            return [
                'ok' => false,
                'http_code' => 0,
                'expired' => false,
                'retryable' => true,
                'error' => $e->getMessage(),
            ];
        }
    }

    private function resolveTimeoutSec(): int
    {
        $configured = max(1, (int) config('orion.notifications.web_push.timeout_sec', 5));
        if (strtolower((string) config('queue.default', 'database')) === 'sync') {
            $syncCap = max(1, (int) config('orion.notifications.sync_timeout_sec', 3));

            return min($configured, $syncCap);
        }

        return $configured;
    }
}
