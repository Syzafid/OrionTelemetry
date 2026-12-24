<?php

namespace App\Services\Assistant;

use App\Models\DtcEvent;
use App\Models\MaintenanceTicket;
use App\Models\MovementEvent;
use App\Models\NodeConfig;
use App\Models\Vehicle;
use App\Services\DtcDecoderService;
use App\Services\Notifications\OrionAlertService;
use App\Support\BranchContext;
use Illuminate\Support\Carbon;

class OrionBranchDataTools
{
    public function __construct(
        private readonly BranchContext $branchContext,
        private readonly OrionAlertService $alertService,
        private readonly DtcDecoderService $dtcDecoder,
    ) {}

    /**
     * Gemini API function declarations for all 6 branch-scoped read-only tools.
     *
     * @return list<array<string, mixed>>
     */
    public function geminiDeclarations(): array
    {
        return [
            [
                'name' => 'get_branch_overview',
                'description' => 'Ambil ringkasan kondisi armada pada cabang aktif: total unit, online, di luar yard, aki kritis, unit dengan DTC, dan status Mass Disconnect Guard.',
                'parameters' => [
                    'type' => 'OBJECT',
                    'properties' => (object) [],
                ],
            ],
            [
                'name' => 'get_units_outside_yard',
                'description' => 'Ambil daftar unit kendaraan yang sedang berada di luar stock yard (in_yard = false) pada cabang aktif.',
                'parameters' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'limit' => [
                            'type' => 'INTEGER',
                            'description' => 'Jumlah maksimum unit yang dikembalikan (default 15, maks 30).',
                        ],
                    ],
                ],
            ],
            [
                'name' => 'get_low_battery_units',
                'description' => 'Ambil daftar unit dengan tegangan aki terendah pada cabang aktif beserta batas kritis dan status KRITIS/PERINGATAN/AMAN.',
                'parameters' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'limit' => [
                            'type' => 'INTEGER',
                            'description' => 'Jumlah maksimum unit (default 10, maks 30).',
                        ],
                    ],
                ],
            ],
            [
                'name' => 'get_unit_detail',
                'description' => 'Cari detail telemetri terakhir, tiket aktif, dan 3 riwayat pergerakan terbaru untuk 1 unit berdasarkan unit_id, nomor bay, atau sebagian VIN (hanya dalam cabang aktif).',
                'parameters' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'query' => [
                            'type' => 'STRING',
                            'description' => 'unit_id, bay (contoh A-01), atau potongan VIN kendaraan.',
                        ],
                    ],
                    'required' => ['query'],
                ],
            ],
            [
                'name' => 'get_recent_movements',
                'description' => 'Ambil ringkasan riwayat keluar-masuk stock yard terbaru pada cabang aktif.',
                'parameters' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'limit' => [
                            'type' => 'INTEGER',
                            'description' => 'Jumlah maksimum riwayat (default 10, maks 25).',
                        ],
                    ],
                ],
            ],
            [
                'name' => 'get_active_dtc_events',
                'description' => 'Ambil daftar kode DTC aktif terbaru dari log diagnostik (dtc_events) pada cabang aktif beserta arti kode, severity, jumlah kemunculan, dan snapshot freeze-frame (tegangan aki, suhu coolant, RPM).',
                'parameters' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'limit' => [
                            'type' => 'INTEGER',
                            'description' => 'Jumlah maksimum kejadian DTC aktif (default 10, maks 20).',
                        ],
                    ],
                ],
            ],
        ];
    }

    /**
     * Executes a named tool inside the active Eloquent BranchContext scope.
     *
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function execute(string $name, array $args = []): array
    {
        return match ($name) {
            'get_branch_overview' => $this->getBranchOverview(),
            'get_units_outside_yard' => $this->getUnitsOutsideYard((int) ($args['limit'] ?? 15)),
            'get_low_battery_units' => $this->getLowBatteryUnits((int) ($args['limit'] ?? 10)),
            'get_unit_detail' => $this->getUnitDetail((string) ($args['query'] ?? '')),
            'get_recent_movements' => $this->getRecentMovements((int) ($args['limit'] ?? 10)),
            'get_active_dtc_events' => $this->getActiveDtcEvents((int) ($args['limit'] ?? 10)),
            default => ['error' => 'UNKNOWN_TOOL', 'message' => "Tool '{$name}' tidak dikenali."],
        };
    }

    /**
     * @return array<string, mixed>
     */
    public function getBranchOverview(): array
    {
        $vehicles = Vehicle::query()->get();
        $configs = NodeConfig::query()->get()->keyBy('unit_id');
        $now = now()->getTimestamp();

        $online = 0;
        $outside = 0;
        $criticalBattery = 0;

        foreach ($vehicles as $v) {
            $lastSeenTs = $v->last_seen ? Carbon::parse($v->last_seen)->getTimestamp() : 0;
            if ($lastSeenTs > 0 && ($now - $lastSeenTs) <= 10 && ($v->in_yard || $v->net_zone === 'TECH_HOTSPOT')) {
                $online++;
            }
            if (! $v->in_yard) {
                $outside++;
            }
            $critV = (float) ($configs->get($v->unit_id)?->crit_v ?? 11.80);
            if ((float) $v->v_bat > 0 && (float) $v->v_bat < $critV) {
                $criticalBattery++;
            }
        }

        $branchId = $this->branchContext->branchId();
        $guardActive = $branchId !== null
            ? $this->alertService->isBranchInMassDisconnectGuard($branchId)
            : false;

        $activeDtcCount = DtcEvent::query()->where('status', 'active')->count();
        $criticalDtcCount = DtcEvent::query()
            ->where('status', 'active')
            ->where('severity', 'critical')
            ->count();
        $withDtc = DtcEvent::query()
            ->where('status', 'active')
            ->distinct('unit_id')
            ->count('unit_id');

        return [
            'branch_scope' => $branchId !== null ? "BRANCH_{$branchId}" : 'ALL_BRANCHES',
            'total_units' => $vehicles->count(),
            'online_units' => $online,
            'outside_yard_units' => $outside,
            'critical_battery_units' => $criticalBattery,
            'units_with_dtc' => $withDtc,
            'active_dtc_events_count' => $activeDtcCount,
            'critical_dtc_events_count' => $criticalDtcCount,
            'mass_disconnect_guard_active' => $guardActive,
            'checked_at_wib' => now('Asia/Jakarta')->format('d/m/Y H:i:s').' WIB',
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function getUnitsOutsideYard(int $limit = 15): array
    {
        $safeLimit = max(1, min(30, $limit));
        $units = Vehicle::query()
            ->where('in_yard', false)
            ->orderBy('bay')
            ->limit($safeLimit)
            ->get();

        $rows = [];
        foreach ($units as $v) {
            $lastMove = MovementEvent::query()
                ->where('unit_id', $v->unit_id)
                ->orderByDesc('departed')
                ->first();

            $departedAt = $lastMove?->departed
                ? Carbon::parse($lastMove->departed)->setTimezone('Asia/Jakarta')
                : ($v->last_seen ? Carbon::parse($v->last_seen)->setTimezone('Asia/Jakarta') : null);

            $durationMin = $departedAt ? max(0, (int) $departedAt->diffInMinutes(now('Asia/Jakarta'))) : null;

            $rows[] = [
                'unit_id' => (string) $v->unit_id,
                'bay' => (string) $v->bay,
                'model' => trim("{$v->model} {$v->trim}"),
                'vin' => (string) ($v->vin ?? ''),
                'v_bat' => round((float) $v->v_bat, 2),
                'departed_at_wib' => $departedAt?->format('d/m/Y H:i:s').($departedAt ? ' WIB' : ''),
                'duration_min' => $durationMin,
                'tag' => $lastMove?->tag,
            ];
        }

        return [
            'count' => count($rows),
            'units' => $rows,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function getLowBatteryUnits(int $limit = 10): array
    {
        $safeLimit = max(1, min(30, $limit));
        $configs = NodeConfig::query()->get()->keyBy('unit_id');
        $units = Vehicle::query()
            ->orderBy('v_bat')
            ->limit($safeLimit)
            ->get();

        $rows = [];
        foreach ($units as $v) {
            $critV = (float) ($configs->get($v->unit_id)?->crit_v ?? 11.80);
            $vBat = round((float) $v->v_bat, 2);
            $status = $vBat < $critV ? 'KRITIS' : ($vBat < 12.20 ? 'PERINGATAN' : 'AMAN');

            $rows[] = [
                'unit_id' => (string) $v->unit_id,
                'bay' => (string) $v->bay,
                'model' => trim("{$v->model} {$v->trim}"),
                'v_bat' => $vBat,
                'crit_v' => $critV,
                'status' => $status,
                'rtc_temp_c' => round((float) ($v->rtc_temp_c ?? 0), 1),
                'last_seen_wib' => $v->last_seen
                    ? Carbon::parse($v->last_seen)->setTimezone('Asia/Jakarta')->format('d/m/Y H:i:s').' WIB'
                    : null,
            ];
        }

        return [
            'count' => count($rows),
            'units' => $rows,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function getUnitDetail(string $query): array
    {
        $clean = strtoupper(trim($query));
        if ($clean === '') {
            return ['found' => false, 'message' => 'Kata kunci unit/bay/VIN kosong.'];
        }

        $vehicle = Vehicle::query()
            ->whereRaw('UPPER(unit_id) = ?', [$clean])
            ->orWhereRaw('UPPER(bay) = ?', [$clean])
            ->orWhereRaw('UPPER(vin) LIKE ?', ["%{$clean}%"])
            ->first();

        if (! $vehicle) {
            return ['found' => false, 'message' => "Unit '{$clean}' tidak ditemukan pada cabang aktif."];
        }

        $config = NodeConfig::query()->where('unit_id', $vehicle->unit_id)->first();
        $tickets = MaintenanceTicket::query()
            ->where('unit_id', $vehicle->unit_id)
            ->whereIn('status', ['OPEN', 'IN_PROGRESS'])
            ->orderByDesc('id')
            ->limit(5)
            ->get()
            ->map(fn (MaintenanceTicket $tk) => [
                'ticket_code' => $tk->ticket_code,
                'status' => $tk->status,
                'issue_summary' => $tk->issue_summary,
                'assigned_to' => $tk->assigned_to,
            ])->all();

        $movements = MovementEvent::query()
            ->where('unit_id', $vehicle->unit_id)
            ->orderByDesc('departed')
            ->limit(3)
            ->get()
            ->map(fn (MovementEvent $mv) => [
                'id' => $mv->id,
                'event_type' => $mv->event_type,
                'departed_wib' => $mv->departed
                    ? Carbon::parse($mv->departed)->setTimezone('Asia/Jakarta')->format('d/m/Y H:i:s').' WIB'
                    : null,
                'away_min' => $mv->away_min,
                'tag' => $mv->tag,
            ])->all();

        $activeDtcs = DtcEvent::query()
            ->where('unit_id', $vehicle->unit_id)
            ->where('status', 'active')
            ->orderByRaw("CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END")
            ->orderByDesc('last_seen_at')
            ->limit(10)
            ->get()
            ->map(function (DtcEvent $ev): array {
                $decoded = $this->dtcDecoder->decode((string) $ev->code);

                return [
                    'code' => (string) $ev->code,
                    'severity' => (string) $ev->severity,
                    'occurrence_count' => (int) $ev->occurrence_count,
                    'title_id' => $decoded['title_id'],
                ];
            })->all();

        $dtcCodes = array_map(static fn (array $row): string => $row['code'], $activeDtcs);

        return [
            'found' => true,
            'unit' => [
                'unit_id' => $vehicle->unit_id,
                'bay' => $vehicle->bay,
                'model' => trim("{$vehicle->model} {$vehicle->trim}"),
                'vin' => $vehicle->vin,
                'v_bat' => round((float) $vehicle->v_bat, 2),
                'ecu_v' => round((float) ($vehicle->ecu_v ?? 0), 2),
                'crit_v' => $config ? (float) $config->crit_v : 11.80,
                'rtc_temp_c' => round((float) ($vehicle->rtc_temp_c ?? 0), 1),
                'in_yard' => (bool) $vehicle->in_yard,
                'net_zone' => $vehicle->net_zone,
                'can_ok' => (bool) ($vehicle->can_ok ?? true),
                'dtc_cnt' => count($activeDtcs),
                'dtc' => $dtcCodes !== [] ? implode(',', $dtcCodes) : 'NONE',
                'last_seen_wib' => $vehicle->last_seen
                    ? Carbon::parse($vehicle->last_seen)->setTimezone('Asia/Jakarta')->format('d/m/Y H:i:s').' WIB'
                    : null,
            ],
            'active_dtc_events' => $activeDtcs,
            'active_tickets' => $tickets,
            'recent_movements' => $movements,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function getRecentMovements(int $limit = 10): array
    {
        $safeLimit = max(1, min(25, $limit));
        $events = MovementEvent::query()
            ->orderByDesc('departed')
            ->limit($safeLimit)
            ->get();

        return [
            'count' => $events->count(),
            'movements' => $events->map(fn (MovementEvent $mv) => [
                'id' => $mv->id,
                'unit_id' => $mv->unit_id,
                'event_type' => $mv->event_type,
                'from_zone' => $mv->from_zone,
                'to_zone' => $mv->to_zone,
                'departed_wib' => $mv->departed
                    ? Carbon::parse($mv->departed)->setTimezone('Asia/Jakarta')->format('d/m/Y H:i:s').' WIB'
                    : null,
                'away_min' => $mv->away_min,
                'tag' => $mv->tag,
            ])->all(),
        ];
    }

    /**
     * Ringkasan DTC aktif terbaru sesuai isolasi cabang (BelongsToBranch otomatis aktif).
     *
     * @return array<string, mixed>
     */
    public function getActiveDtcEvents(int $limit = 10): array
    {
        $safeLimit = max(1, min(20, $limit));
        $events = DtcEvent::query()
            ->where('status', 'active')
            ->orderByRaw("CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END")
            ->orderByDesc('last_seen_at')
            ->limit($safeLimit)
            ->get();

        $rows = [];
        foreach ($events as $ev) {
            $decoded = $this->dtcDecoder->decode((string) $ev->code);
            $ff = is_array($ev->freeze_frame) ? $ev->freeze_frame : [];

            $rows[] = [
                'unit_id' => (string) $ev->unit_id,
                'code' => (string) $ev->code,
                'system' => (string) $ev->system,
                'title_id' => $decoded['title_id'],
                'recommended_action' => $decoded['recommended_action'],
                'severity' => (string) $ev->severity,
                'occurrence_count' => (int) $ev->occurrence_count,
                'last_seen_wib' => $ev->last_seen_at
                    ? Carbon::parse($ev->last_seen_at)->setTimezone('Asia/Jakarta')->format('d/m/Y H:i:s').' WIB'
                    : null,
                'freeze_frame' => [
                    'v_bat' => isset($ff['v_bat']) ? round((float) $ff['v_bat'], 2) : null,
                    'temp_c' => isset($ff['temp_c']) ? (int) $ff['temp_c'] : null,
                    'rpm' => isset($ff['rpm']) ? (int) $ff['rpm'] : null,
                    'speed_kmh' => isset($ff['speed_kmh']) ? (int) $ff['speed_kmh'] : null,
                ],
            ];
        }

        return [
            'count' => count($rows),
            'events' => $rows,
        ];
    }
}
