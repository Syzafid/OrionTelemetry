<?php

namespace App\Contracts;

interface WebPushTransportInterface
{
    /**
     * @param  array{endpoint: string, keys?: array{p256dh?: string, auth?: string}}  $subscriptionData
     * @param  array<string, mixed>  $payload
     * @return array{ok: bool, http_code: int, expired: bool, retryable: bool, error?: string|null}
     */
    public function send(array $subscriptionData, array $payload): array;
}
