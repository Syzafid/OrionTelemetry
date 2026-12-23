<?php

namespace App\Support;

class ObdMetricRegistry
{
    public const DEFAULT_CRIT_V = 11.80;

    /**
     * Whitelist mutlak 22 metrik diagnostik (19 parameter OBD-II/aki + 3 metrik sistem).
     *
     * @var array<string, array<string, mixed>>
     */
    private const METRICS = [
        // powertrain (5)
        'rpm' => [
            'key' => 'rpm',
            'category' => 'powertrain',
            'category_label' => 'Powertrain',
            'pid' => '0x0C',
            'label' => 'Putaran Mesin',
            'unit' => 'RPM',
            'decimals' => 0,
            'normal_min' => 600.0,
            'normal_max' => 3500.0,
            'warn_low' => null,
            'warn_high' => 4500.0,
            'crit_low' => null,
            'crit_high' => 5500.0,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => 'lt_zero_to_zero',
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['tps_pct', 'load_pct', 'fuel_rate_lh'],
        ],
        'speed_kmh' => [
            'key' => 'speed_kmh',
            'category' => 'powertrain',
            'category_label' => 'Powertrain',
            'pid' => '0x0D',
            'label' => 'Kecepatan Kendaraan',
            'unit' => 'km/h',
            'decimals' => 0,
            'normal_min' => 0.0,
            'normal_max' => 120.0,
            'warn_low' => null,
            'warn_high' => 120.0,
            'crit_low' => null,
            'crit_high' => null,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => null,
            'zero_kind' => 'STATIONARY',
            'zero_hint' => 'Nilai 0 wajar saat pengujian stasioner atau transmisi di posisi Netral/Park.',
            'suggested_compares' => ['rpm', 'tps_pct'],
        ],
        'load_pct' => [
            'key' => 'load_pct',
            'category' => 'powertrain',
            'category_label' => 'Powertrain',
            'pid' => '0x04',
            'label' => 'Beban Mesin',
            'unit' => '%',
            'decimals' => 1,
            'normal_min' => 10.0,
            'normal_max' => 85.0,
            'warn_low' => null,
            'warn_high' => 85.0,
            'crit_low' => null,
            'crit_high' => 95.0,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['rpm', 'map_kpa', 'tps_pct'],
        ],
        'tps_pct' => [
            'key' => 'tps_pct',
            'category' => 'powertrain',
            'category_label' => 'Powertrain',
            'pid' => '0x11',
            'label' => 'Posisi Throttle (TPS)',
            'unit' => '%',
            'decimals' => 1,
            'normal_min' => 5.0,
            'normal_max' => 90.0,
            'warn_low' => null,
            'warn_high' => null,
            'crit_low' => null,
            'crit_high' => null,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['rpm', 'load_pct', 'fuel_rate_lh'],
        ],
        'run_time_s' => [
            'key' => 'run_time_s',
            'category' => 'powertrain',
            'category_label' => 'Powertrain',
            'pid' => '0x1F',
            'label' => 'Durasi Mesin Hidup',
            'unit' => 'dtk',
            'decimals' => 0,
            'normal_min' => 0.0,
            'normal_max' => 86400.0,
            'warn_low' => null,
            'warn_high' => null,
            'crit_low' => null,
            'crit_high' => null,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['temp_c', 'v_bat'],
        ],

        // thermal_air (5)
        'temp_c' => [
            'key' => 'temp_c',
            'category' => 'thermal_air',
            'category_label' => 'Termal & Udara',
            'pid' => '0x05',
            'label' => 'Suhu Coolant',
            'unit' => 'C',
            'decimals' => 0,
            'normal_min' => 60.0,
            'normal_max' => 98.0,
            'warn_low' => null,
            'warn_high' => 100.0,
            'crit_low' => null,
            'crit_high' => 105.0,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => 'lte_neg40_to_zero',
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['iat_c', 'rpm', 'run_time_s'],
        ],
        'iat_c' => [
            'key' => 'iat_c',
            'category' => 'thermal_air',
            'category_label' => 'Termal & Udara',
            'pid' => '0x0F',
            'label' => 'Suhu Udara Masuk (IAT)',
            'unit' => 'C',
            'decimals' => 0,
            'normal_min' => 20.0,
            'normal_max' => 60.0,
            'warn_low' => null,
            'warn_high' => 65.0,
            'crit_low' => null,
            'crit_high' => 75.0,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['temp_c', 'map_kpa'],
        ],
        'map_kpa' => [
            'key' => 'map_kpa',
            'category' => 'thermal_air',
            'category_label' => 'Termal & Udara',
            'pid' => '0x0B',
            'label' => 'Tekanan Manifold (MAP)',
            'unit' => 'kPa',
            'decimals' => 0,
            'normal_min' => 20.0,
            'normal_max' => 105.0,
            'warn_low' => null,
            'warn_high' => 105.0,
            'crit_low' => null,
            'crit_high' => null,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['fuel_rate_lh', 'rpm', 'load_pct'],
        ],
        'maf_gs' => [
            'key' => 'maf_gs',
            'category' => 'thermal_air',
            'category_label' => 'Termal & Udara',
            'pid' => '0x10',
            'label' => 'Aliran Udara (MAF)',
            'unit' => 'g/s',
            'decimals' => 2,
            'normal_min' => 0.0,
            'normal_max' => 150.0,
            'warn_low' => null,
            'warn_high' => null,
            'crit_low' => null,
            'crit_high' => null,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => null,
            'zero_kind' => 'UNSUPPORTED',
            'zero_hint' => 'Nilai 0 wajar pada ECU non-MAF (seperti Mitsubishi Xpander) yang memakai sensor MAP / Speed-Density.',
            'suggested_compares' => ['map_kpa', 'fuel_rate_lh'],
        ],
        'rtc_temp_c' => [
            'key' => 'rtc_temp_c',
            'category' => 'thermal_air',
            'category_label' => 'Termal & Udara',
            'pid' => 'RTC',
            'label' => 'Suhu Kabin / Modul RTC',
            'unit' => 'C',
            'decimals' => 2,
            'normal_min' => 15.0,
            'normal_max' => 55.0,
            'warn_low' => null,
            'warn_high' => 55.0,
            'crit_low' => null,
            'crit_high' => 65.0,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => false,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['v_bat', 'temp_c'],
        ],

        // fuel_ignition (6)
        'fuel_rate_lh' => [
            'key' => 'fuel_rate_lh',
            'category' => 'fuel_ignition',
            'category_label' => 'BBM & Pengapian',
            'pid' => 'SD',
            'label' => 'Laju Konsumsi BBM',
            'unit' => 'L/h',
            'decimals' => 2,
            'normal_min' => 0.3,
            'normal_max' => 15.0,
            'warn_low' => null,
            'warn_high' => 15.0,
            'crit_low' => null,
            'crit_high' => null,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['rpm', 'map_kpa', 'tps_pct'],
        ],
        'ign_deg' => [
            'key' => 'ign_deg',
            'category' => 'fuel_ignition',
            'category_label' => 'BBM & Pengapian',
            'pid' => '0x0E',
            'label' => 'Sudut Pengapian',
            'unit' => 'deg',
            'decimals' => 1,
            'normal_min' => -5.0,
            'normal_max' => 45.0,
            'warn_low' => -10.0,
            'warn_high' => 45.0,
            'crit_low' => null,
            'crit_high' => null,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['rpm', 'load_pct'],
        ],
        'o2_v' => [
            'key' => 'o2_v',
            'category' => 'fuel_ignition',
            'category_label' => 'BBM & Pengapian',
            'pid' => '0x14',
            'label' => 'Sensor Oksigen (O2)',
            'unit' => 'V',
            'decimals' => 2,
            'normal_min' => 0.05,
            'normal_max' => 0.95,
            'warn_low' => null,
            'warn_high' => null,
            'crit_low' => null,
            'crit_high' => null,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['stft_pct', 'fuel_rate_lh'],
        ],
        'stft_pct' => [
            'key' => 'stft_pct',
            'category' => 'fuel_ignition',
            'category_label' => 'BBM & Pengapian',
            'pid' => '0x06',
            'label' => 'Koreksi BBM (STFT)',
            'unit' => '%',
            'decimals' => 1,
            'normal_min' => -10.0,
            'normal_max' => 10.0,
            'warn_low' => -15.0,
            'warn_high' => 15.0,
            'crit_low' => -25.0,
            'crit_high' => 25.0,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['o2_v', 'fuel_rate_lh'],
        ],
        'fuel_pct' => [
            'key' => 'fuel_pct',
            'category' => 'fuel_ignition',
            'category_label' => 'BBM & Pengapian',
            'pid' => '0x2F',
            'label' => 'Level Bahan Bakar',
            'unit' => '%',
            'decimals' => 1,
            'normal_min' => 15.0,
            'normal_max' => 100.0,
            'warn_low' => 15.0,
            'warn_high' => null,
            'crit_low' => null,
            'crit_high' => null,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => null,
            'zero_kind' => 'UNSUPPORTED',
            'zero_hint' => 'Nilai 0 menandakan PID 0x2F tidak didukung atau tidak dikirim oleh ECU kendaraan ini.',
            'suggested_compares' => ['fuel_rate_lh', 'run_time_s'],
        ],
        'dist_clr_km' => [
            'key' => 'dist_clr_km',
            'category' => 'fuel_ignition',
            'category_label' => 'BBM & Pengapian',
            'pid' => '0x31',
            'label' => 'Jarak Sejak Reset DTC',
            'unit' => 'km',
            'decimals' => 0,
            'normal_min' => 0.0,
            'normal_max' => 100000.0,
            'warn_low' => null,
            'warn_high' => null,
            'crit_low' => null,
            'crit_high' => null,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => null,
            'zero_kind' => 'UNSUPPORTED',
            'zero_hint' => 'Nilai 0 menandakan unit belum berpindah sejak reset DTC atau PID 0x31 tidak didukung ECU.',
            'suggested_compares' => ['run_time_s', 'speed_kmh'],
        ],

        // electrical_system (6)
        'v_bat' => [
            'key' => 'v_bat',
            'category' => 'electrical_system',
            'category_label' => 'Kelistrikan & Sistem',
            'pid' => 'ADC',
            'label' => 'Tegangan Aki (Sensor ORION)',
            'unit' => 'V',
            'decimals' => 2,
            'normal_min' => 12.2,
            'normal_max' => 14.8,
            'warn_low' => 12.2,
            'warn_high' => 14.8,
            'crit_low' => null,
            'crit_high' => 15.2,
            'dynamic_crit_low_from_config' => true,
            'engine_only_anomaly' => false,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['ecu_v', 'rtc_temp_c', 'rpm'],
        ],
        'ecu_v' => [
            'key' => 'ecu_v',
            'category' => 'electrical_system',
            'category_label' => 'Kelistrikan & Sistem',
            'pid' => '0x42',
            'label' => 'Tegangan Modul ECU',
            'unit' => 'V',
            'decimals' => 2,
            'normal_min' => 12.0,
            'normal_max' => 14.6,
            'warn_low' => 12.0,
            'warn_high' => 14.8,
            'crit_low' => null,
            'crit_high' => 15.2,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => true,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['v_bat', 'rpm'],
        ],
        'adc_raw_mv' => [
            'key' => 'adc_raw_mv',
            'category' => 'electrical_system',
            'category_label' => 'Kelistrikan & Sistem',
            'pid' => 'RAW',
            'label' => 'Tegangan Mentah ADC',
            'unit' => 'mV',
            'decimals' => 0,
            'normal_min' => 2000.0,
            'normal_max' => 3200.0,
            'warn_low' => null,
            'warn_high' => 3250.0,
            'crit_low' => null,
            'crit_high' => null,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => false,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['v_bat', 'ecu_v'],
        ],
        'rssi' => [
            'key' => 'rssi',
            'category' => 'electrical_system',
            'category_label' => 'Kelistrikan & Sistem',
            'pid' => 'NET',
            'label' => 'Kekuatan Sinyal Wi-Fi',
            'unit' => 'dBm',
            'decimals' => 0,
            'normal_min' => -80.0,
            'normal_max' => -10.0,
            'warn_low' => -85.0,
            'warn_high' => null,
            'crit_low' => -92.0,
            'crit_high' => null,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => false,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['buffer_used', 'active_ms'],
        ],
        'active_ms' => [
            'key' => 'active_ms',
            'category' => 'electrical_system',
            'category_label' => 'Kelistrikan & Sistem',
            'pid' => 'SYS',
            'label' => 'Durasi Siklus Aktif Node',
            'unit' => 'ms',
            'decimals' => 0,
            'normal_min' => 100.0,
            'normal_max' => 2500.0,
            'warn_low' => null,
            'warn_high' => 3000.0,
            'crit_low' => null,
            'crit_high' => 5000.0,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => false,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['rssi', 'buffer_used'],
        ],
        'buffer_used' => [
            'key' => 'buffer_used',
            'category' => 'electrical_system',
            'category_label' => 'Kelistrikan & Sistem',
            'pid' => 'BUF',
            'label' => 'Antrean Buffer Offline',
            'unit' => 'rec',
            'decimals' => 0,
            'normal_min' => 0.0,
            'normal_max' => 20.0,
            'warn_low' => null,
            'warn_high' => 1.0,
            'crit_low' => null,
            'crit_high' => 20.0,
            'dynamic_crit_low_from_config' => false,
            'engine_only_anomaly' => false,
            'sentinel_rule' => null,
            'zero_kind' => null,
            'zero_hint' => null,
            'suggested_compares' => ['rssi', 'active_ms'],
        ],
    ];

    /**
     * @return array<string, array<string, mixed>>
     */
    public static function all(): array
    {
        return self::METRICS;
    }

    /**
     * @return array<string, mixed>|null
     */
    public static function find(string $key): ?array
    {
        $normalized = strtolower(trim($key));

        return self::METRICS[$normalized] ?? null;
    }

    public static function exists(string $key): bool
    {
        return self::find($key) !== null;
    }

    public static function normalizeValue(string $key, mixed $raw): float
    {
        $meta = self::find($key);
        $num = is_numeric($raw) ? (float) $raw : 0.0;
        if ($meta === null) {
            return $num;
        }

        $sentinelRule = $meta['sentinel_rule'] ?? null;
        if ($sentinelRule === 'lt_zero_to_zero' && $num < 0.0) {
            $num = 0.0;
        } elseif ($sentinelRule === 'lte_neg40_to_zero' && $num <= -40.0) {
            $num = 0.0;
        }

        $decimals = (int) ($meta['decimals'] ?? 2);

        return round($num, $decimals);
    }

    /**
     * @return array{normal_min: float|null, normal_max: float|null, warn_low: float|null, warn_high: float|null, crit_low: float|null, crit_high: float|null}
     */
    public static function resolveThresholds(string $key, ?float $unitCritV = null): array
    {
        $meta = self::find($key);
        if ($meta === null) {
            return [
                'normal_min' => null,
                'normal_max' => null,
                'warn_low' => null,
                'warn_high' => null,
                'crit_low' => null,
                'crit_high' => null,
            ];
        }

        $critLow = $meta['crit_low'];
        if (! empty($meta['dynamic_crit_low_from_config'])) {
            $critLow = $unitCritV !== null ? round($unitCritV, 2) : self::DEFAULT_CRIT_V;
        }

        return [
            'normal_min' => $meta['normal_min'],
            'normal_max' => $meta['normal_max'],
            'warn_low' => $meta['warn_low'],
            'warn_high' => $meta['warn_high'],
            'crit_low' => $critLow,
            'crit_high' => $meta['crit_high'],
        ];
    }

    public static function isAnomaly(string $key, float $value, bool $engineOn, ?float $unitCritV = null): bool
    {
        $meta = self::find($key);
        if ($meta === null) {
            return false;
        }

        // PID mesin wajar bernilai 0 saat mesin mati; jangan dianggap anomali.
        if (! empty($meta['engine_only_anomaly']) && ! $engineOn) {
            return false;
        }

        // PID bertipe UNSUPPORTED atau STATIONARY bernilai 0 tidak dianggap anomali ambang bawah.
        if (($meta['zero_kind'] ?? null) !== null && abs($value) < 1e-6) {
            return false;
        }

        $th = self::resolveThresholds($key, $unitCritV);

        $lowBound = $th['crit_low'] ?? $th['warn_low'];
        if ($lowBound !== null && $value < (float) $lowBound) {
            return true;
        }

        $highBound = $th['crit_high'] ?? $th['warn_high'];
        if ($highBound !== null && $value > (float) $highBound) {
            return true;
        }

        return false;
    }
}
