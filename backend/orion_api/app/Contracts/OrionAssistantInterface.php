<?php

namespace App\Contracts;

use App\Models\NotificationSubscription;

interface OrionAssistantInterface
{
    /**
     * Handles natural-language operator questions scoped to the subscription's branch.
     */
    public function reply(NotificationSubscription $subscription, string $question): string;
}
