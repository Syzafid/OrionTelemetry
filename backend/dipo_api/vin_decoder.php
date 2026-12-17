<?php
/**
 * ORION Telemetry System - Offline ISO 3779 Auto VIN Decoder & Swap Guard
 *
 * Pure server-side metadata decoder for OBD-II Mode 0x09 PID 0x02 VIN strings.
 * Zero external API calls, zero MySQL DDL changes, and zero vehicle bus side effects.
 */

if (
    PHP_SAPI !== 'cli'
    && isset($_SERVER['SCRIPT_FILENAME'])
    && realpath((string)$_SERVER['SCRIPT_FILENAME']) === __FILE__
) {
    http_response_code(403);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode([
        'status'  => 'FORBIDDEN',
        'message' => 'Direct access to internal helper is not allowed.',
    ]);
    exit;
}

if (!function_exists('isValidOrionVin')) {
    /**
     * Validates an ISO 3779 17-character VIN (excludes I, O, Q).
     */
    function isValidOrionVin(string $vin): bool
    {
        $normalized = strtoupper(trim($vin));
        return (bool)preg_match('/^[A-HJ-NPR-Z0-9]{17}$/', $normalized);
    }
}

if (!function_exists('isPlaceholderOrionVin')) {
    /**
     * Returns true when the stored VIN is missing, invalid, or a known test placeholder.
     */
    function isPlaceholderOrionVin(string $vin): bool
    {
        $normalized = strtoupper(trim($vin));
        if ($normalized === '' || !isValidOrionVin($normalized)) {
            return true;
        }
        return in_array($normalized, [
            'UNREGISTERED',
            'PENDING',
            'UNKNOWN',
            'MMBXNA03AFH001201',
        ], true);
    }
}

if (!function_exists('isPlaceholderOrionModel')) {
    /**
     * Returns true only for generic auto-provisioned or empty model names so manual names are preserved.
     */
    function isPlaceholderOrionModel(string $model, string $trim = ''): bool
    {
        $normalized = strtoupper(trim($model));
        if ($normalized === '') {
            return true;
        }
        return in_array($normalized, [
            'MITSUBISHI NODE',
            'MITSUBISHI NEW',
            'NEW MODEL',
            'UNASSIGNED',
            'UNKNOWN',
            'AUTO-DISCOVERED',
        ], true);
    }
}

if (!function_exists('isPlaceholderOrionTrim')) {
    /**
     * Returns true when trim is empty or an auto-provisioned placeholder.
     */
    function isPlaceholderOrionTrim(string $trim): bool
    {
        $normalized = strtoupper(trim($trim));
        if ($normalized === '') {
            return true;
        }
        return in_array($normalized, [
            'AUTO-DISCOVERED',
            'NEW ARRIVAL',
            'UNASSIGNED',
            'UNKNOWN',
            '-',
        ], true);
    }
}

if (!function_exists('decodeOrionVehicleVin')) {
    /**
     * Decodes a 17-character ISO 3779 VIN into WMI manufacturer, Mitsubishi VDS chassis/model, and model year.
     *
     * @return array<string, mixed>|null
     */
    function decodeOrionVehicleVin(string $vin): ?array
    {
        $normalized = strtoupper(trim($vin));
        if (!isValidOrionVin($normalized)) {
            return null;
        }

        $wmi = substr($normalized, 0, 3);
        $vds = substr($normalized, 3, 6);
        $yearCode = substr($normalized, 9, 1);

        $wmiTable = [
            'MMB' => ['brand' => 'Mitsubishi', 'manufacturer' => 'Mitsubishi Motors Thailand (MMTh)', 'country' => 'Thailand'],
            'MMT' => ['brand' => 'Mitsubishi', 'manufacturer' => 'Mitsubishi Motors Thailand (MMTh)', 'country' => 'Thailand'],
            'ML3' => ['brand' => 'Mitsubishi', 'manufacturer' => 'Mitsubishi Motors Thailand (MMTh Export)', 'country' => 'Thailand'],
            'MK2' => ['brand' => 'Mitsubishi', 'manufacturer' => 'Mitsubishi Motors Krama Yudha Indonesia (MMKI)', 'country' => 'Indonesia'],
            'JMB' => ['brand' => 'Mitsubishi', 'manufacturer' => 'Mitsubishi Motors Corporation (RHD)', 'country' => 'Japan'],
            'JA3' => ['brand' => 'Mitsubishi', 'manufacturer' => 'Mitsubishi Motors Corporation (Passenger)', 'country' => 'Japan'],
            'JA4' => ['brand' => 'Mitsubishi', 'manufacturer' => 'Mitsubishi Motors Corporation (MPV/SUV)', 'country' => 'Japan'],
            'MHF' => ['brand' => 'Toyota', 'manufacturer' => 'Toyota Motor Manufacturing Indonesia (TMMIN)', 'country' => 'Indonesia'],
            'MR0' => ['brand' => 'Toyota', 'manufacturer' => 'Toyota Motor Thailand (TMT)', 'country' => 'Thailand'],
            'JTD' => ['brand' => 'Toyota', 'manufacturer' => 'Toyota Motor Corporation', 'country' => 'Japan'],
            'JTE' => ['brand' => 'Toyota', 'manufacturer' => 'Toyota Motor Corporation', 'country' => 'Japan'],
            'JTJ' => ['brand' => 'Toyota', 'manufacturer' => 'Toyota Motor Corporation', 'country' => 'Japan'],
            'MHR' => ['brand' => 'Honda', 'manufacturer' => 'Honda Prospect Motor (HPM)', 'country' => 'Indonesia'],
            'JHM' => ['brand' => 'Honda', 'manufacturer' => 'Honda Motor Co.', 'country' => 'Japan'],
            'MHY' => ['brand' => 'Suzuki', 'manufacturer' => 'Suzuki Indomobil Motor', 'country' => 'Indonesia'],
            'JS2' => ['brand' => 'Suzuki', 'manufacturer' => 'Suzuki Motor Corporation', 'country' => 'Japan'],
            'JSA' => ['brand' => 'Suzuki', 'manufacturer' => 'Suzuki Motor Corporation', 'country' => 'Japan'],
            'MHK' => ['brand' => 'Daihatsu', 'manufacturer' => 'Astra Daihatsu Motor (ADM)', 'country' => 'Indonesia'],
            'MNT' => ['brand' => 'Nissan', 'manufacturer' => 'Nissan Motor Thailand', 'country' => 'Thailand'],
            'JN1' => ['brand' => 'Nissan', 'manufacturer' => 'Nissan Motor Co.', 'country' => 'Japan'],
            'MHL' => ['brand' => 'Hyundai', 'manufacturer' => 'Hyundai Motor Manufacturing Indonesia (HMMI)', 'country' => 'Indonesia'],
            'KMH' => ['brand' => 'Hyundai', 'manufacturer' => 'Hyundai Motor Company', 'country' => 'South Korea'],
            'MHE' => ['brand' => 'Wuling', 'manufacturer' => 'SGMW Motor Indonesia', 'country' => 'Indonesia'],
            'LZW' => ['brand' => 'Wuling', 'manufacturer' => 'SAIC-GM-Wuling', 'country' => 'China'],
            'MP1' => ['brand' => 'Isuzu', 'manufacturer' => 'Isuzu Motors Thailand', 'country' => 'Thailand'],
        ];

        $wmiInfo = $wmiTable[$wmi] ?? null;
        $brand = $wmiInfo !== null ? $wmiInfo['brand'] : null;
        $manufacturer = $wmiInfo !== null ? $wmiInfo['manufacturer'] : null;
        $country = $wmiInfo !== null ? $wmiInfo['country'] : null;

        $chassisCode = null;
        $model = null;
        $bodyType = null;
        $engineFamily = null;

        if ($brand === 'Mitsubishi') {
            $mitsubishiVdsMap = [
                'A03A' => ['model' => 'MITSUBISHI MIRAGE', 'body_type' => 'Hatchback', 'engine_family' => '1.2L 3A92 MIVEC'],
                'A05A' => ['model' => 'MITSUBISHI MIRAGE', 'body_type' => 'Hatchback', 'engine_family' => '1.0L 3A90 MIVEC'],
                'A13A' => ['model' => 'MITSUBISHI ATTRAGE', 'body_type' => 'Sedan', 'engine_family' => '1.2L 3A92 MIVEC'],
                'NC2W' => ['model' => 'MITSUBISHI XPANDER CROSS', 'body_type' => 'Crossover MPV', 'engine_family' => '1.5L 4A91 MIVEC'],
                'NCXP' => ['model' => 'MITSUBISHI XPANDER CROSS', 'body_type' => 'Crossover MPV', 'engine_family' => '1.5L 4A91 MIVEC'],
                'NC1W' => ['model' => 'MITSUBISHI XPANDER', 'body_type' => 'MPV', 'engine_family' => '1.5L 4A91 MIVEC'],
                'NCWP' => ['model' => 'MITSUBISHI XPANDER', 'body_type' => 'MPV', 'engine_family' => '1.5L 4A91 MIVEC'],
                'NCW'  => ['model' => 'MITSUBISHI XPANDER', 'body_type' => 'MPV', 'engine_family' => '1.5L 4A91 MIVEC'],
                'G05W' => ['model' => 'MITSUBISHI XFORCE', 'body_type' => 'Compact SUV', 'engine_family' => '1.5L 4A91 MIVEC'],
                'ND1W' => ['model' => 'MITSUBISHI XFORCE', 'body_type' => 'Compact SUV', 'engine_family' => '1.5L 4A91 MIVEC'],
                'KS1W' => ['model' => 'MITSUBISHI PAJERO SPORT', 'body_type' => 'SUV', 'engine_family' => '2.4L 4N15 / 2.5L 4D56 Diesel'],
                'KR1W' => ['model' => 'MITSUBISHI PAJERO SPORT', 'body_type' => 'SUV', 'engine_family' => '2.4L 4N15 / 2.5L 4D56 Diesel'],
                'KS3W' => ['model' => 'MITSUBISHI PAJERO SPORT', 'body_type' => 'SUV', 'engine_family' => '2.4L 4N15 / 2.5L 4D56 Diesel'],
                'QX1W' => ['model' => 'MITSUBISHI PAJERO SPORT', 'body_type' => 'SUV', 'engine_family' => '2.4L 4N15 / 2.5L 4D56 Diesel'],
                'LC2T' => ['model' => 'MITSUBISHI TRITON', 'body_type' => 'Pickup', 'engine_family' => '2.4L 4N15 / 4N16 Diesel'],
                'KL1T' => ['model' => 'MITSUBISHI TRITON', 'body_type' => 'Pickup', 'engine_family' => '2.4L 4N15 / 4N16 Diesel'],
                'KK1T' => ['model' => 'MITSUBISHI TRITON', 'body_type' => 'Pickup', 'engine_family' => '2.4L 4N15 / 4N16 Diesel'],
                'KL3T' => ['model' => 'MITSUBISHI TRITON', 'body_type' => 'Pickup', 'engine_family' => '2.4L 4N15 / 4N16 Diesel'],
                'KJ3T' => ['model' => 'MITSUBISHI TRITON', 'body_type' => 'Pickup', 'engine_family' => '2.4L 4N15 / 4N16 Diesel'],
                'GA2W' => ['model' => 'MITSUBISHI OUTLANDER SPORT', 'body_type' => 'Compact SUV', 'engine_family' => '2.0L 4B11 MIVEC'],
                'GA6W' => ['model' => 'MITSUBISHI OUTLANDER SPORT', 'body_type' => 'Compact SUV', 'engine_family' => '2.0L 4B11 MIVEC'],
                'GF2W' => ['model' => 'MITSUBISHI OUTLANDER', 'body_type' => 'SUV', 'engine_family' => '2.0L / 2.4L MIVEC'],
                'GF3W' => ['model' => 'MITSUBISHI OUTLANDER', 'body_type' => 'SUV', 'engine_family' => '2.0L / 2.4L MIVEC'],
                'CW5W' => ['model' => 'MITSUBISHI OUTLANDER', 'body_type' => 'SUV', 'engine_family' => '2.0L / 2.4L MIVEC'],
                'GK1W' => ['model' => 'MITSUBISHI ECLIPSE CROSS', 'body_type' => 'Compact SUV', 'engine_family' => '1.5L 4B40 Turbo'],
                'L039' => ['model' => 'MITSUBISHI L300', 'body_type' => 'Light Commercial', 'engine_family' => '2.2L 4N14 / 2.5L 4D56 Diesel'],
                'L300' => ['model' => 'MITSUBISHI L300', 'body_type' => 'Light Commercial', 'engine_family' => '2.2L 4N14 / 2.5L 4D56 Diesel'],
            ];

            foreach ($mitsubishiVdsMap as $code => $meta) {
                if (strpos($vds, $code) !== false) {
                    $chassisCode = $code;
                    $model = $meta['model'];
                    $bodyType = $meta['body_type'];
                    $engineFamily = $meta['engine_family'];
                    break;
                }
            }
        }

        $yearMap = [
            'A' => 2010, 'B' => 2011, 'C' => 2012, 'D' => 2013, 'E' => 2014,
            'F' => 2015, 'G' => 2016, 'H' => 2017, 'J' => 2018, 'K' => 2019,
            'L' => 2020, 'M' => 2021, 'N' => 2022, 'P' => 2023, 'R' => 2024,
            'S' => 2025, 'T' => 2026, 'V' => 2027, 'W' => 2028, 'X' => 2029,
            'Y' => 2030, '1' => 2031, '2' => 2032, '3' => 2033, '4' => 2034,
            '5' => 2035, '6' => 2036, '7' => 2037, '8' => 2038, '9' => 2039,
        ];
        $year = $yearMap[$yearCode] ?? null;

        if ($brand !== null && $model !== null) {
            $confidence = 'high';
        } elseif ($brand !== null) {
            $confidence = 'medium';
        } else {
            $confidence = 'low';
        }

        $isPlaceholder = ($normalized === 'MMBXNA03AFH001201');
        $label = $model ?? $brand ?? 'VIN Valid';
        $detailParts = [];
        if ($year !== null) {
            $detailParts[] = (string)$year;
        }
        if ($country !== null) {
            $detailParts[] = $country;
        }
        $summary = !empty($detailParts) ? $label . ' (' . implode(', ', $detailParts) . ')' : $label;

        return [
            'vin'            => $normalized,
            'wmi'            => $wmi,
            'brand'          => $brand,
            'manufacturer'   => $manufacturer,
            'country'        => $country,
            'vds'            => $vds,
            'chassis_code'   => $chassisCode,
            'model'          => $model,
            'body_type'      => $bodyType,
            'engine_family'  => $engineFamily,
            'year'           => $year,
            'confidence'     => $confidence,
            'is_placeholder' => $isPlaceholder,
            'summary'        => $summary,
        ];
    }
}

if (!function_exists('evaluateOrionVinAction')) {
    /**
     * Pure non-destructive policy evaluator for an incoming ECU Mode 0x09 VIN.
     * Auto-fills only placeholder records and warns without overwriting when a real VIN changes.
     *
     * @param array<string, mixed> $vehRow
     * @return array<string, mixed>
     */
    function evaluateOrionVinAction(array $vehRow, string $incomingEcuVin): array
    {
        $incoming = strtoupper(trim($incomingEcuVin));
        if (!isValidOrionVin($incoming)) {
            return ['action' => 'NONE'];
        }

        $curVin = strtoupper(trim((string)($vehRow['vin'] ?? '')));
        if ($curVin === $incoming) {
            return ['action' => 'NONE'];
        }

        $decoded = decodeOrionVehicleVin($incoming);
        $summary = is_array($decoded) && isset($decoded['summary']) ? (string)$decoded['summary'] : 'VIN Valid';

        if (isPlaceholderOrionVin($curVin)) {
            $updateModel = null;
            $updateTrim = null;
            $curModel = (string)($vehRow['model'] ?? '');
            $curTrim = (string)($vehRow['trim'] ?? '');

            if (isPlaceholderOrionModel($curModel, $curTrim) && is_array($decoded) && !empty($decoded['model'])) {
                $updateModel = substr((string)$decoded['model'], 0, 64);

                if (isPlaceholderOrionTrim($curTrim)) {
                    $engineFamily = !empty($decoded['engine_family']) ? (string)$decoded['engine_family'] : '';
                    $year = isset($decoded['year']) && $decoded['year'] !== null ? (string)$decoded['year'] : '';
                    if ($engineFamily !== '' && $year !== '') {
                        $updateTrim = substr("{$engineFamily} ({$year})", 0, 64);
                    } elseif ($engineFamily !== '') {
                        $updateTrim = substr($engineFamily, 0, 64);
                    } elseif ($year !== '') {
                        $updateTrim = substr("MY {$year}", 0, 64);
                    }
                }
            }

            return [
                'action'       => 'AUTO_FILL',
                'vin'          => $incoming,
                'update_model' => $updateModel,
                'update_trim'  => $updateTrim,
                'decoded'      => $decoded,
                'message'      => substr("ECU Mode 0x09 VIN terdeteksi otomatis: {$incoming} ({$summary})", 0, 240),
            ];
        }

        return [
            'action'       => 'WARN_SWAP',
            'vin'          => $incoming,
            'previous_vin' => $curVin,
            'update_model' => null,
            'update_trim'  => null,
            'decoded'      => $decoded,
            'message'      => substr(
                "Perangkat terdeteksi pindah unit: VIN ECU {$incoming} ({$summary}) berbeda dari VIN terdaftar {$curVin}. Data unit tidak ditimpa otomatis.",
                0,
                240
            ),
        ];
    }
}

if (!function_exists('processOrionIncomingEcuVin')) {
    /**
     * Applies non-destructive VIN auto-fill or deduplicated VIN_CHANGED audit logging against MySQL.
     *
     * @param array<string, mixed> $vehRow
     * @return array<string, mixed>
     */
    function processOrionIncomingEcuVin(PDO $pdo, string $unitId, array $vehRow, string $incomingEcuVin): array
    {
        $decision = evaluateOrionVinAction($vehRow, $incomingEcuVin);
        $action = (string)($decision['action'] ?? 'NONE');

        if ($action === 'AUTO_FILL') {
            $setClauses = ['`vin` = :vin'];
            $params = [
                ':vin' => (string)$decision['vin'],
                ':uid' => $unitId,
            ];

            if (!empty($decision['update_model'])) {
                $setClauses[] = '`model` = :model';
                $params[':model'] = (string)$decision['update_model'];
            }
            if (!empty($decision['update_trim'])) {
                $setClauses[] = '`trim` = :trim';
                $params[':trim'] = (string)$decision['update_trim'];
            }

            $sql = 'UPDATE `vehicles` SET ' . implode(', ', $setClauses) . ' WHERE `unit_id` = :uid';
            $stmtVin = $pdo->prepare($sql);
            $stmtVin->execute($params);

            try {
                $stmtVinEv = $pdo->prepare("
                    INSERT INTO `system_events` (`unit_id`, `event_type`, `severity`, `message`, `created_at`)
                    VALUES (:uid, 'VIN_AUTO_DETECTED', 'INFO', :msg, NOW())
                ");
                $stmtVinEv->execute([
                    ':uid' => $unitId,
                    ':msg' => (string)$decision['message'],
                ]);
            } catch (Exception $ignored) {
                // Non-blocking audit logging
            }
        } elseif ($action === 'WARN_SWAP') {
            try {
                $stmtRecentSwap = $pdo->prepare("
                    SELECT 1 FROM `system_events`
                    WHERE `unit_id` = :uid
                      AND `event_type` = 'VIN_CHANGED'
                      AND `created_at` >= DATE_SUB(NOW(), INTERVAL 6 HOUR)
                      AND `message` LIKE :vin_like
                    LIMIT 1
                ");
                $stmtRecentSwap->execute([
                    ':uid'      => $unitId,
                    ':vin_like' => '%' . (string)$decision['vin'] . '%',
                ]);
                if (!$stmtRecentSwap->fetch()) {
                    $stmtSwapEv = $pdo->prepare("
                        INSERT INTO `system_events` (`unit_id`, `event_type`, `severity`, `message`, `created_at`)
                        VALUES (:uid, 'VIN_CHANGED', 'WARN', :msg, NOW())
                    ");
                    $stmtSwapEv->execute([
                        ':uid' => $unitId,
                        ':msg' => (string)$decision['message'],
                    ]);
                }
            } catch (Exception $ignored) {
                // Non-blocking audit logging
            }
        }

        return $decision;
    }
}
