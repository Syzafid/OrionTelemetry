<?php

namespace App\Jobs;

use App\Contracts\TelegramTransportInterface;
use App\Contracts\WebPushTransportInterface;
use App\Contracts\WhatsAppTransportInterface;
use App\Models\NotificationLog;
use App\Models\NotificationSubscription;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use RuntimeException;

class DispatchNotificationJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    /** @var list<int> */
    public array $backoff = [10, 30, 60];

    public int $timeout = 15;

    /**
     * @param  array<string, mixed>|null  $replyMarkup
     * @param  array<string, mixed>  $meta
     */
    public function __construct(
        public readonly int $notificationLogId,
        public readonly string $title,
        public readonly string $text,
        public readonly string $url,
        public readonly ?array $replyMarkup = null,
        public readonly array $meta = [],
    ) {}

    public function handle(
        TelegramTransportInterface $telegram,
        WebPushTransportInterface $webPush,
        WhatsAppTransportInterface $whatsapp,
    ): void {
        $log = NotificationLog::withoutGlobalScopes()->find($this->notificationLogId);
        if (! $log) {
            return;
        }

        $sub = $log->subscription_id
            ? NotificationSubscription::withoutGlobalScopes()->find($log->subscription_id)
            : null;

        if (! $sub || ! $sub->is_active) {
            $log->update([
                'status' => 'SKIPPED',
                'error_msg' => 'Subscription inactive or deleted',
            ]);

            return;
        }

        $channel = strtoupper((string) $sub->channel);
        $isSyncMode = $this->isRunningOnSyncQueue();

        if ($channel === 'WHATSAPP') {
            if (! (bool) config('orion.notifications.whatsapp.enabled', false)) {
                $log->update([
                    'status' => 'SKIPPED',
                    'error_msg' => 'WhatsApp channel disabled',
                ]);

                return;
            }

            $result = $whatsapp->sendMessage(
                (string) $sub->target_address,
                $this->text,
                $this->meta,
            );

            if ($result['ok']) {
                $log->update([
                    'status' => 'SENT',
                    'http_code' => $result['http_code'] ?: 200,
                    'error_msg' => null,
                    'sent_at' => now(),
                ]);

                return;
            }

            $err = substr((string) ($result['error_message'] ?? 'WhatsApp send failed'), 0, 250);
            $log->update([
                'status' => 'FAILED',
                'http_code' => $result['http_code'] ?: null,
                'error_msg' => $err,
            ]);

            if ($result['retryable'] && ! $isSyncMode) {
                throw new RuntimeException($err);
            }

            return;
        }

        if ($channel === 'WHATSAPP_META') {
            $log->update([
                'status' => 'SKIPPED',
                'error_msg' => 'Channel not configured',
            ]);

            return;
        }

        if ($channel === 'TELEGRAM') {
            if (! (bool) config('orion.notifications.telegram.enabled', false)) {
                $log->update([
                    'status' => 'SKIPPED',
                    'error_msg' => 'Telegram channel disabled',
                ]);

                return;
            }

            $result = $telegram->sendMessage(
                (string) $sub->target_address,
                $this->text,
                $this->replyMarkup,
            );

            if ($result['ok']) {
                $log->update([
                    'status' => 'SENT',
                    'http_code' => $result['http_code'],
                    'error_msg' => null,
                    'sent_at' => now(),
                ]);

                return;
            }

            if ($result['http_code'] === 403) {
                $sub->update(['is_active' => false]);
                $log->update([
                    'status' => 'FAILED',
                    'http_code' => 403,
                    'error_msg' => 'Telegram bot blocked or removed (403); subscription disabled',
                ]);

                return;
            }

            $err = substr((string) ($result['error'] ?? 'Telegram send failed'), 0, 250);
            $log->update([
                'status' => 'FAILED',
                'http_code' => $result['http_code'] ?: null,
                'error_msg' => $err,
            ]);

            if ($result['retryable'] && ! $isSyncMode) {
                throw new RuntimeException($err);
            }

            return;
        }

        if ($channel === 'WEB_PUSH') {
            if (! (bool) config('orion.notifications.web_push.enabled', false)) {
                $log->update([
                    'status' => 'SKIPPED',
                    'error_msg' => 'Web Push channel disabled',
                ]);

                return;
            }

            $meta = is_array($sub->metadata_json) ? $sub->metadata_json : [];
            $subData = [
                'endpoint' => (string) $sub->target_address,
                'keys' => is_array($meta['keys'] ?? null) ? $meta['keys'] : [],
            ];

            $payload = [
                'title' => $this->title,
                'body' => $this->text,
                'url' => $this->url,
                'event_type' => (string) $log->event_type,
                'unit_id' => (string) ($log->unit_id ?? ''),
            ];

            $result = $webPush->send($subData, $payload);

            if ($result['ok']) {
                $log->update([
                    'status' => 'SENT',
                    'http_code' => $result['http_code'],
                    'error_msg' => null,
                    'sent_at' => now(),
                ]);

                return;
            }

            if ($result['expired']) {
                $sub->update(['is_active' => false]);
                $log->update([
                    'status' => 'FAILED',
                    'http_code' => $result['http_code'] ?: 410,
                    'error_msg' => 'Web Push endpoint expired (404/410); subscription disabled',
                ]);

                return;
            }

            $err = substr((string) ($result['error'] ?? 'Web Push send failed'), 0, 250);
            $log->update([
                'status' => 'FAILED',
                'http_code' => $result['http_code'] ?: null,
                'error_msg' => $err,
            ]);

            if ($result['retryable'] && ! $isSyncMode) {
                throw new RuntimeException($err);
            }
        }
    }

    private function isRunningOnSyncQueue(): bool
    {
        if (strtolower((string) $this->connection) === 'sync') {
            return true;
        }

        if ($this->job && method_exists($this->job, 'getConnectionName')) {
            if (strtolower((string) $this->job->getConnectionName()) === 'sync') {
                return true;
            }
        }

        return strtolower((string) config('queue.default', 'database')) === 'sync';
    }
}
