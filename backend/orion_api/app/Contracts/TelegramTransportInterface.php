<?php

namespace App\Contracts;

interface TelegramTransportInterface
{
    /**
     * @param  array<string, mixed>|null  $replyMarkup
     * @return array{ok: bool, http_code: int, message_id?: int|null, error?: string|null, retryable: bool}
     */
    public function sendMessage(
        string $chatId,
        string $text,
        ?array $replyMarkup = null,
        ?string $parseMode = null,
    ): array;

    /**
     * @return array{ok: bool, http_code: int, error?: string|null}
     */
    public function answerCallbackQuery(string $callbackQueryId, string $text): array;

    /**
     * @param  array<string, mixed>|null  $replyMarkup
     * @return array{ok: bool, http_code: int, error?: string|null}
     */
    public function editMessageReplyMarkup(
        string $chatId,
        int $messageId,
        ?array $replyMarkup = null,
    ): array;
}
