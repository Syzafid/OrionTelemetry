<?php

namespace App\Support;

final class AiConfigHelper
{
    public const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

    public const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';

    /**
     * Bersihkan whitespace, baris baru, dan tanda kutip pembungkus pada API key AI.
     */
    public static function normalizeSecret(string $raw): string
    {
        $trimmed = trim($raw);

        while (strlen($trimmed) >= 2) {
            $first = $trimmed[0];
            $last = $trimmed[strlen($trimmed) - 1];
            if (($first === '"' && $last === '"') || ($first === "'" && $last === "'")) {
                $trimmed = trim(substr($trimmed, 1, -1));
            } else {
                break;
            }
        }

        return (string) preg_replace('/\s+/', '', $trimmed);
    }

    /**
     * Normalisasi nama model AI dan cegah karakter tidak valid masuk ke URL endpoint.
     */
    public static function normalizeModel(string $raw, string $default): string
    {
        $clean = self::normalizeSecret($raw);
        if ($clean === '' || preg_match('/^[A-Za-z0-9._\/:-]{2,80}$/', $clean) !== 1) {
            return $default;
        }

        return $clean;
    }

    /**
     * Batasi request timeout agar aman di bawah limit 30 detik router Heroku.
     */
    public static function clampTimeout(int $configured, int $default = 10, int $max = 18): int
    {
        $value = $configured > 0 ? $configured : $default;

        return max(3, min($max, $value));
    }

    /**
     * Batasi connect timeout maksimal 5 detik.
     */
    public static function clampConnectTimeout(int $configured, int $default = 5, int $max = 5): int
    {
        $value = $configured > 0 ? $configured : $default;

        return max(1, min($max, $value));
    }

    /**
     * Hapus API key literal, token Bearer, maupun query parameter ?key=... dari teks error/log.
     *
     * @param  list<string>  $secrets
     */
    public static function redactSecrets(string $text, array $secrets = []): string
    {
        $sanitized = $text;

        foreach ($secrets as $secret) {
            $clean = self::normalizeSecret($secret);
            if ($clean !== '' && strlen($clean) >= 6) {
                $sanitized = str_replace($clean, '[REDACTED]', $sanitized);
                $sanitized = str_replace(urlencode($clean), '[REDACTED]', $sanitized);
            }
        }

        $sanitized = (string) preg_replace('/([?&]key=)[^&\s"\']+/i', '$1[REDACTED]', $sanitized);
        $sanitized = (string) preg_replace('/(Bearer\s+)[A-Za-z0-9._-]+/i', '$1[REDACTED]', $sanitized);

        return mb_substr(trim(str_replace("\u{2014}", '-', $sanitized)), 0, 240);
    }
}
