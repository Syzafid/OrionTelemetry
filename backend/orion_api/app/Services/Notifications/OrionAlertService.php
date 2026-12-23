<?php

namespace App\Services\Notifications;

use App\Events\OrionTelemetryAlertRaised;
use App\Jobs\DispatchNotificationJob;
use App\Models\NodeConfig;
use App\Models\NotificationLog;
use App\Models\NotificationSubscription;
use App\Models\Vehicle;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;

class OrionAlertService
{
    public function __construct(
        private readonly AlertMessageFormatter $formatter,
    ) {}

    public function handleAlertEvent(OrionTelemetryAlertRaised $event): int
    {
        if (! (bool) config('orion.notifications.enabled', false)) {
            return 0;
        }

        $maxAgeMin = max(1, (int) config('orion.notifications.max_age_min', 30));
        $eventEpoch = (int) ($event->payload['event_epoch'] ?? $event->payload['ts_epoch'] ?? 0);

        // Stale Event Guard: ignore old historical records flushed by Burst Sync
        if ($eventEpoch > 0 && (now()->getTimestamp() - $eventEpoch) > ($maxAgeMin * 60)) {
            return 0;
        }

        // Per-Branch Mass Disconnect Guard for EXIT_YARD
        if ($event->eventType === 'EXIT_YARD' && $this->isBranchInMassDisconnectGuard($event->branchId)) {
            $skipKey = substr("{$event->dedupKey}:guard", 0, 128);
            try {
                NotificationLog::withoutGlobalScopes()->firstOrCreate(
                    ['dedup_key' => $skipKey],
                    [
                        'branch_id' => $event->branchId,
                        'unit_id' => $event->unitId,
                        'subscription_id' => null,
                        'channel' => 'SYSTEM',
                        'event_type' => $event->eventType,
                        'payload_summary' => "EXIT_YARD ditunda untuk {$event->unitId}",
                        'status' => 'SKIPPED',
                        'error_msg' => 'Mass disconnect guard active for branch',
                        'created_at' => now(),
                    ]
                );
            } catch (UniqueConstraintViolationException) {
                // Already logged
            }

            return 0;
        }

        $prefColumn = match ($event->eventType) {
            'EXIT_YARD', 'ENTER_YARD' => 'notify_movement',
            'CRITICAL_BATTERY' => 'notify_critical',
            'DTC_ALERT' => 'notify_dtc',
            default => null,
        };

        $query = NotificationSubscription::withoutGlobalScopes()
            ->where('branch_id', $event->branchId)
            ->where('is_active', true);

        if ($prefColumn !== null) {
            $query->where($prefColumn, true);
        }

        $subscriptions = $query->get();
        if ($subscriptions->isEmpty()) {
            return 0;
        }

        $formatted = $this->formatter->format(
            $event->branchId,
            $event->unitId,
            $event->eventType,
            $event->payload,
        );
        $hasWhatsApp = $subscriptions->contains(fn ($sub) => strtoupper((string) $sub->channel) === 'WHATSAPP');
        $waFormatted = $hasWhatsApp
            ? $this->formatter->formatWhatsApp(
                $event->branchId,
                $event->unitId,
                $event->eventType,
                $event->payload,
            )
            : null;

        $dispatched = 0;

        foreach ($subscriptions as $sub) {
            $dedupKey = substr("{$event->dedupKey}:sub:{$sub->id}", 0, 128);

            if (NotificationLog::withoutGlobalScopes()->where('dedup_key', $dedupKey)->exists()) {
                continue;
            }

            $isWhatsApp = strtoupper((string) $sub->channel) === 'WHATSAPP' && $waFormatted !== null;
            $messageText = $isWhatsApp ? $waFormatted['text'] : $formatted['text'];
            $meta = $isWhatsApp ? ['template_params' => $waFormatted['template_params']] : [];

            try {
                $log = NotificationLog::withoutGlobalScopes()->create([
                    'branch_id' => $event->branchId,
                    'unit_id' => $event->unitId,
                    'subscription_id' => $sub->id,
                    'channel' => (string) $sub->channel,
                    'event_type' => $event->eventType,
                    'dedup_key' => $dedupKey,
                    'payload_summary' => substr($messageText, 0, 1000),
                    'status' => 'PENDING',
                    'created_at' => now(),
                ]);
            } catch (UniqueConstraintViolationException) {
                continue;
            }

            DispatchNotificationJob::dispatch(
                $log->id,
                $isWhatsApp ? $waFormatted['title'] : $formatted['title'],
                $messageText,
                $isWhatsApp ? $waFormatted['url'] : $formatted['url'],
                $isWhatsApp ? null : $formatted['reply_markup'],
                $meta,
            );
            $dispatched++;
        }

        return $dispatched;
    }

    public function isBranchInMassDisconnectGuard(int $branchId): bool
    {
        $ratioThreshold = (float) config('orion.mass_disconnect_ratio', 0.66);
        $minUnits = (int) config('orion.mass_disconnect_min_units', 2);

        $vehicles = Vehicle::withoutGlobalScopes()
            ->where('branch_id', $branchId)
            ->get();

        if ($vehicles->count() < $minUnits) {
            return false;
        }

        $configs = NodeConfig::withoutGlobalScopes()
            ->where('branch_id', $branchId)
            ->get()
            ->keyBy('unit_id');

        $now = now()->getTimestamp();
        $activeCount = 0;
        $timedOutCount = 0;

        foreach ($vehicles as $v) {
            if ((int) ($v->last_seq ?? 0) < 500) {
                continue;
            }
            $activeCount++;

            $cfg = $configs->get($v->unit_id);
            $sleepCfg = max(300, (int) ($cfg?->sleep_cfg ?? 300));
            $timeoutSec = max(900, 3 * $sleepCfg);

            $lastSeenTs = $v->last_seen ? Carbon::parse($v->last_seen)->getTimestamp() : 0;
            if ($lastSeenTs === 0 || ($now - $lastSeenTs) > $timeoutSec) {
                $timedOutCount++;
            }
        }

        if ($activeCount < $minUnits || $timedOutCount < $minUnits) {
            return false;
        }

        return ($timedOutCount / $activeCount) >= $ratioThreshold;
    }
}
