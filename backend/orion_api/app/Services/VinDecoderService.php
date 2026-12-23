<?php

namespace App\Services;

use App\Models\SystemEvent;
use App\Models\Vehicle;

class VinDecoderService
{
    /**
     * @var array<string, array{brand: string, manufacturer: string, country: string}>
     */
    private const WMI_TABLE = [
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

    /**
     * @var array<string, array{model: string, body_type: string, engine_family: string}>
     */
    private const MITSUBISHI_VDS_MAP = [
        'A03A' => ['model' => 'MITSUBISHI MIRAGE', 'body_type' => 'Hatchback', 'engine_family' => '1.2L 3A92 MIVEC'],
        'A05A' => ['model' => 'MITSUBISHI MIRAGE', 'body_type' => 'Hatchback', 'engine_family' => '1.0L 3A90 MIVEC'],
        'A13A' => ['model' => 'MITSUBISHI ATTRAGE', 'body_type' => 'Sedan', 'engine_family' => '1.2L 3A92 MIVEC'],
        'NC2W' => ['model' => 'MITSUBISHI XPANDER CROSS', 'body_type' => 'Crossover MPV', 'engine_family' => '1.5L 4A91 MIVEC'],
        'NCXP' => ['model' => 'MITSUBISHI XPANDER CROSS', 'body_type' => 'Crossover MPV', 'engine_family' => '1.5L 4A91 MIVEC'],
        'NC1W' => ['model' => 'MITSUBISHI XPANDER', 'body_type' => 'MPV', 'engine_family' => '1.5L 4A91 MIVEC'],
        'NCWP' => ['model' => 'MITSUBISHI XPANDER', 'body_type' => 'MPV', 'engine_family' => '1.5L 4A91 MIVEC'],
        'NCW' => ['model' => 'MITSUBISHI XPANDER', 'body_type' => 'MPV', 'engine_family' => '1.5L 4A91 MIVEC'],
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

    /**
     * @var array<string, int>
     */
    private const YEAR_MAP = [
        'A' => 2010, 'B' => 2011, 'C' => 2012, 'D' => 2013, 'E' => 2014,
        'F' => 2015, 'G' => 2016, 'H' => 2017, 'J' => 2018, 'K' => 2019,
        'L' => 2020, 'M' => 2021, 'N' => 2022, 'P' => 2023, 'R' => 2024,
        'S' => 2025, 'T' => 2026, 'V' => 2027, 'W' => 2028, 'X' => 2029,
        'Y' => 2030, '1' => 2031, '2' => 2032, '3' => 2033, '4' => 2034,
        '5' => 2035, '6' => 2036, '7' => 2037, '8' => 2038, '9' => 2039,
    ];

    public function isValid(string $vin): bool
    {
        return (bool) preg_match('/^[A-HJ-NPR-Z0-9]{17}$/', strtoupper(trim($vin)));
    }

    public function isPlaceholderVin(string $vin): bool
    {
        $normalized = strtoupper(trim($vin));
        if ($normalized === '' || ! $this->isValid($normalized)) {
            return true;
        }

        return in_array($normalized, [
            'UNREGISTERED',
            'PENDING',
            'UNKNOWN',
            'MMBXNA03AFH001201',
        ], true);
    }

    public function isPlaceholderModel(string $model): bool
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

    public function isPlaceholderTrim(string $trim): bool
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

    /**
     * @return array<string, mixed>|null
     */
    public function decode(string $vin): ?array
    {
        $normalized = strtoupper(trim($vin));
        if (! $this->isValid($normalized)) {
            return null;
        }

        $wmi = substr($normalized, 0, 3);
        $vds = substr($normalized, 3, 6);
        $yearCode = substr($normalized, 9, 1);

        $wmiInfo = self::WMI_TABLE[$wmi] ?? null;
        $brand = $wmiInfo['brand'] ?? null;
        $manufacturer = $wmiInfo['manufacturer'] ?? null;
        $country = $wmiInfo['country'] ?? null;

        $chassisCode = null;
        $model = null;
        $bodyType = null;
        $engineFamily = null;

        if ($brand === 'Mitsubishi') {
            foreach (self::MITSUBISHI_VDS_MAP as $code => $meta) {
                if (str_contains($vds, $code)) {
                    $chassisCode = $code;
                    $model = $meta['model'];
                    $bodyType = $meta['body_type'];
                    $engineFamily = $meta['engine_family'];
                    break;
                }
            }
        }

        $year = self::YEAR_MAP[$yearCode] ?? null;
        $confidence = ($brand !== null && $model !== null)
            ? 'high'
            : ($brand !== null ? 'medium' : 'low');

        $isPlaceholder = ($normalized === 'MMBXNA03AFH001201');
        $label = $model ?? $brand ?? 'VIN Valid';
        $detailParts = [];
        if ($year !== null) {
            $detailParts[] = (string) $year;
        }
        if ($country !== null) {
            $detailParts[] = $country;
        }
        $summary = $detailParts !== [] ? $label.' ('.implode(', ', $detailParts).')' : $label;

        return [
            'vin' => $normalized,
            'wmi' => $wmi,
            'brand' => $brand,
            'manufacturer' => $manufacturer,
            'country' => $country,
            'vds' => $vds,
            'chassis_code' => $chassisCode,
            'model' => $model,
            'body_type' => $bodyType,
            'engine_family' => $engineFamily,
            'year' => $year,
            'confidence' => $confidence,
            'is_placeholder' => $isPlaceholder,
            'summary' => $summary,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function evaluateAction(Vehicle $vehicle, string $incomingEcuVin): array
    {
        $incoming = strtoupper(trim($incomingEcuVin));
        if (! $this->isValid($incoming)) {
            return ['action' => 'NONE'];
        }

        $curVin = strtoupper(trim((string) $vehicle->vin));
        if ($curVin === $incoming) {
            return ['action' => 'NONE'];
        }

        $decoded = $this->decode($incoming);
        $summary = is_array($decoded) && isset($decoded['summary']) ? (string) $decoded['summary'] : 'VIN Valid';

        if ($this->isPlaceholderVin($curVin)) {
            $updateModel = null;
            $updateTrim = null;

            if ($this->isPlaceholderModel((string) $vehicle->model) && is_array($decoded) && ! empty($decoded['model'])) {
                $updateModel = substr((string) $decoded['model'], 0, 64);

                if ($this->isPlaceholderTrim((string) $vehicle->trim)) {
                    $engineFamily = ! empty($decoded['engine_family']) ? (string) $decoded['engine_family'] : '';
                    $year = isset($decoded['year']) && $decoded['year'] !== null ? (string) $decoded['year'] : '';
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
                'action' => 'AUTO_FILL',
                'vin' => $incoming,
                'update_model' => $updateModel,
                'update_trim' => $updateTrim,
                'decoded' => $decoded,
                'message' => substr("ECU Mode 0x09 VIN terdeteksi otomatis: {$incoming} ({$summary})", 0, 240),
            ];
        }

        return [
            'action' => 'WARN_SWAP',
            'vin' => $incoming,
            'previous_vin' => $curVin,
            'update_model' => null,
            'update_trim' => null,
            'decoded' => $decoded,
            'message' => substr(
                "Perangkat terdeteksi pindah unit: VIN ECU {$incoming} ({$summary}) berbeda dari VIN terdaftar {$curVin}. Data unit tidak ditimpa otomatis.",
                0,
                240
            ),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function processIncomingEcuVin(Vehicle $vehicle, string $incomingEcuVin, int $branchId): array
    {
        $decision = $this->evaluateAction($vehicle, $incomingEcuVin);
        $action = (string) ($decision['action'] ?? 'NONE');

        if ($action === 'AUTO_FILL') {
            $updates = ['vin' => (string) $decision['vin']];
            if (! empty($decision['update_model'])) {
                $updates['model'] = (string) $decision['update_model'];
            }
            if (! empty($decision['update_trim'])) {
                $updates['trim'] = (string) $decision['update_trim'];
            }

            Vehicle::withoutGlobalScopes()->where('unit_id', $vehicle->unit_id)->update($updates);

            SystemEvent::withoutGlobalScopes()->create([
                'branch_id' => $branchId,
                'unit_id' => $vehicle->unit_id,
                'event_type' => 'VIN_AUTO_DETECTED',
                'severity' => 'INFO',
                'message' => (string) $decision['message'],
                'created_at' => now(),
            ]);
        } elseif ($action === 'WARN_SWAP') {
            $recentSwap = SystemEvent::withoutGlobalScopes()
                ->where('unit_id', $vehicle->unit_id)
                ->where('event_type', 'VIN_CHANGED')
                ->where('created_at', '>=', now()->subHours(6))
                ->where('message', 'like', '%'.((string) $decision['vin']).'%')
                ->exists();

            if (! $recentSwap) {
                SystemEvent::withoutGlobalScopes()->create([
                    'branch_id' => $branchId,
                    'unit_id' => $vehicle->unit_id,
                    'event_type' => 'VIN_CHANGED',
                    'severity' => 'WARN',
                    'message' => (string) $decision['message'],
                    'created_at' => now(),
                ]);
            }
        }

        return $decision;
    }
}
