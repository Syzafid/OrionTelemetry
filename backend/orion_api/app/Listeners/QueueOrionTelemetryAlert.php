<?php

namespace App\Listeners;

use App\Events\OrionTelemetryAlertRaised;
use App\Services\Notifications\OrionAlertService;

class QueueOrionTelemetryAlert
{
    public function __construct(
        private readonly OrionAlertService $alertService,
    ) {}

    public function handle(OrionTelemetryAlertRaised $event): void
    {
        $this->alertService->handleAlertEvent($event);
    }
}
