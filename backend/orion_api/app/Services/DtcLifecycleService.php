<?php

namespace App\Services;

use App\Models\DtcEvent;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

class DtcLifecycleService
{
    public function __construct(
        private readonly DtcDecoderService $decoder,
    ) {}

    /**
     * Sinkronkan siklus hidup kode DTC dari satu rekaman ingest terbaru:
     * - Deduplikasi kode aktif/acknowledged (perbarui last_seen_at & naikkan occurrence_count).
     * - Buat baris baru jika belum ada kejadian terbuka untuk (unit_id, code).
     * - Tandai cleared + isi cleared_at ketika kode hilang pada pembacaan sehat (can_ok = true).
     *
     * @param  array<string, mixed>  $record
     */
    public function syncFromTelemetry(
        int $branchId,
        string $unitId,
        array $record,
        ?CarbonInterface $seenAt = null,
    ): void {
        $timestamp = $seenAt ?? now();
        $canOk = ! empty($record['can_ok']);
        $dtcCnt = max(0, (int) ($record['dtc_cnt'] ?? 0));
        $rawDtc = (string) ($record['dtc'] ?? 'NONE');

        $codes = $this->decoder->parseCodesFromPayload($rawDtc, $dtcCnt);

        $freezeFrame = [
            'v_bat' => round((float) ($record['v_bat'] ?? 0), 2),
            'ecu_v' => round((float) ($record['ecu_v'] ?? 0), 2),
            'temp_c' => (int) ($record['temp_c'] ?? 0),
            'rtc_temp_c' => round((float) ($record['rtc_temp_c'] ?? 0), 2),
            'rpm' => (int) ($record['rpm'] ?? 0),
            'speed_kmh' => (int) ($record['speed_kmh'] ?? 0),
            'engine_on' => ! empty($record['engine_on']),
            'mil_on' => ! empty($record['mil_on']),
            'rssi' => (int) ($record['rssi'] ?? -127),
            'can_ok' => $canOk,
            'dtc_cnt' => $dtcCnt,
            'net_zone' => (string) ($record['net_zone'] ?? 'UNKNOWN'),
            'boot' => (int) ($record['boot'] ?? 1),
            'seq' => (int) ($record['seq'] ?? 0),
            'captured_at' => Carbon::parse($timestamp)->setTimezone('Asia/Jakarta')->format('Y-m-d H:i:s'),
        ];

        $openEvents = DtcEvent::withoutGlobalScopes()
            ->where('unit_id', $unitId)
            ->whereIn('status', ['active', 'acknowledged'])
            ->get()
            ->keyBy(fn (DtcEvent $ev): string => strtoupper((string) $ev->code));

        // 1. Upsert/deduplikasi kode yang terbaca saat ini
        foreach ($codes as $code) {
            $upperCode = strtoupper($code);
            $decoded = $this->decoder->decode($upperCode);

            /** @var DtcEvent|null $existing */
            $existing = $openEvents->get($upperCode);
            if ($existing) {
                $updates = [
                    'branch_id' => $branchId,
                    'last_seen_at' => $timestamp,
                    'occurrence_count' => (int) $existing->occurrence_count + 1,
                ];
                if ($existing->freeze_frame === null) {
                    $updates['freeze_frame'] = $freezeFrame;
                }
                $existing->update($updates);
            } else {
                DtcEvent::withoutGlobalScopes()->create([
                    'branch_id' => $branchId,
                    'unit_id' => $unitId,
                    'code' => $upperCode,
                    'system' => $decoded['system'],
                    'severity' => $decoded['severity_default'],
                    'status' => 'active',
                    'first_seen_at' => $timestamp,
                    'last_seen_at' => $timestamp,
                    'cleared_at' => null,
                    'occurrence_count' => 1,
                    'freeze_frame' => $freezeFrame,
                ]);
            }
        }

        // 2. Tandai cleared untuk kode yang hilang hanya jika pembacaan CAN sehat
        if ($canOk) {
            $activeLookup = array_fill_keys(array_map('strtoupper', $codes), true);
            foreach ($openEvents as $openCode => $openEvent) {
                if (! isset($activeLookup[$openCode])) {
                    $openEvent->update([
                        'status' => 'cleared',
                        'cleared_at' => $timestamp,
                    ]);
                }
            }
        }
    }
}
