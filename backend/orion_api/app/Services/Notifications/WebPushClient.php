<?php

namespace App\Services\Notifications;

use App\Contracts\WebPushTransportInterface;
use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\WebPush;
use Throwable;

class WebPushClient implements WebPushTransportInterface
{
    public function send(array $subscriptionData, array $payload): array
    {
        $publicKey = (string) config('orion.notifications.web_push.public_key', '');
        $privateKey = (string) config('orion.notifications.web_push.private_key', '');
        $subject = (string) config('orion.notifications.web_push.subject', 'mailto:admin@oriontelemetry.tech');
        $timeout = (int) config('orion.notifications.web_push.timeout_sec', 5);

        if ($publicKey === '' || $privateKey === '') {
            return [
                'ok' => false,
                'http_code' => 0,
                'expired' => false,
                'retryable' => false,
                'error' => 'VAPID keys not configured',
            ];
        }

        try {
            $webPush = new WebPush([
                'VAPID' => [
                    'subject' => $subject,
                    'publicKey' => $publicKey,
                    'privateKey' => $privateKey,
                ],
            ], [], $timeout);

            $subscription = Subscription::create($subscriptionData);
            $encodedPayload = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) ?: '{}';

            $report = $webPush->sendOneNotification($subscription, $encodedPayload);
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
}
