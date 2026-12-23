<?php

namespace App\Contracts;

interface WhatsAppTransportInterface
{
    /**
     * Kirim pesan WhatsApp melalui driver aktif (fonnte, waha, atau meta_cloud).
     *
     * @param  array<string, mixed>  $meta  Metadata opsional seperti template_params untuk meta_cloud.
     * @return array{
     *     ok: bool,
     *     http_code: int,
     *     retryable: bool,
     *     error_message: string|null,
     *     provider_message_id: string|null
     * }
     */
    public function sendMessage(
        string $target,
        string $text,
        array $meta = [],
    ): array;
}
