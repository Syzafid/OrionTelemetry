<?php

namespace App\Support;

final class VapidKeyHelper
{
    /**
     * Bersihkan whitespace, baris baru, dan tanda kutip pembungkus pada nilai kunci VAPID.
     */
    public static function normalizeKey(string $raw): string
    {
        $trimmed = trim($raw);

        // Kupas tanda kutip pembungkus bila nilai env di-paste dengan "..." atau '...'
        while (strlen($trimmed) >= 2) {
            $first = $trimmed[0];
            $last = $trimmed[strlen($trimmed) - 1];
            if (($first === '"' && $last === '"') || ($first === "'" && $last === "'")) {
                $trimmed = trim(substr($trimmed, 1, -1));
            } else {
                break;
            }
        }

        // Hapus seluruh karakter whitespace yang tersisa (spasi, tab, \r, \n)
        return (string) preg_replace('/\s+/', '', $trimmed);
    }

    /**
     * Validasi kunci publik VAPID uncompressed P-256 (Base64URL, tepat 65 byte, awalan 0x04).
     *
     * @return array{valid: bool, key: string, reason: 'MISSING'|'INVALID_FORMAT'|null}
     */
    public static function validatePublicKey(string $raw): array
    {
        $clean = self::normalizeKey($raw);
        if ($clean === '') {
            return [
                'valid' => false,
                'key' => '',
                'reason' => 'MISSING',
            ];
        }

        if (str_contains($clean, 'BEGIN') || preg_match('/^[A-Za-z0-9+\/_-]+={0,2}$/', $clean) !== 1) {
            return [
                'valid' => false,
                'key' => '',
                'reason' => 'INVALID_FORMAT',
            ];
        }

        $unpadded = rtrim(strtr($clean, '-_', '+/'), '=');
        if ($unpadded === '' || (strlen($unpadded) % 4) === 1) {
            return [
                'valid' => false,
                'key' => '',
                'reason' => 'INVALID_FORMAT',
            ];
        }

        $padded = $unpadded.str_repeat('=', (4 - (strlen($unpadded) % 4)) % 4);
        $decoded = base64_decode($padded, true);
        if ($decoded === false || strlen($decoded) !== 65 || ord($decoded[0]) !== 0x04) {
            return [
                'valid' => false,
                'key' => '',
                'reason' => 'INVALID_FORMAT',
            ];
        }

        $canonical = rtrim(strtr(base64_encode($decoded), '+/', '-_'), '=');

        return [
            'valid' => true,
            'key' => $canonical,
            'reason' => null,
        ];
    }
}
