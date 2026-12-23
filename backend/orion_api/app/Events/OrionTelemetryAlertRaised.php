<?php

namespace App\Events;

use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class OrionTelemetryAlertRaised
{
    use Dispatchable, InteractsWithSockets, SerializesModels;

    /**
     * @param  array<string, mixed>  $payload
     */
    public function __construct(
        public readonly int $branchId,
        public readonly string $unitId,
        public readonly string $eventType,
        public readonly array $payload,
        public readonly string $dedupKey,
    ) {}
}
