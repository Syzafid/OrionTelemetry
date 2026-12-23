<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\DtcEvent;
use App\Models\MaintenanceTicket;
use App\Models\SystemEvent;
use App\Services\DtcDecoderService;
use App\Support\BranchContext;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

class DtcController extends Controller
{
    public function __construct(
        private readonly DtcDecoderService $decoder,
    ) {}

    public function summary(Request $request, BranchContext $branchContext): JsonResponse
    {
        $query = $this->applyBranchFilter(DtcEvent::query(), $request, $branchContext);

        $activeCount = (clone $query)->where('status', 'active')->count();
        $acknowledgedCount = (clone $query)->where('status', 'acknowledged')->count();
        $criticalCount = (clone $query)
            ->whereIn('status', ['active', 'acknowledged'])
            ->where('severity', 'critical')
            ->count();
        $warningCount = (clone $query)
            ->whereIn('status', ['active', 'acknowledged'])
            ->where('severity', 'warning')
            ->count();
        $recurringCount = (clone $query)
            ->whereIn('status', ['active', 'acknowledged'])
            ->where('occurrence_count', '>=', 2)
            ->count();
        $cleared7dCount = (clone $query)
            ->where('status', 'cleared')
            ->where('cleared_at', '>=', now()->subDays(7))
            ->count();

        $topRows = (clone $query)
            ->select('code', DB::raw('COUNT(*) as event_count'), DB::raw('SUM(occurrence_count) as total_occurrences'))
            ->groupBy('code')
            ->orderByDesc('total_occurrences')
            ->limit(5)
            ->get();

        $topCodes = $topRows->map(function ($row): array {
            $decoded = $this->decoder->decode((string) $row->code);

            return [
                'code' => $decoded['code'],
                'system' => $decoded['system'],
                'title_id' => $decoded['title_id'],
                'severity_default' => $decoded['severity_default'],
                'event_count' => (int) $row->event_count,
                'total_occurrences' => (int) $row->total_occurrences,
            ];
        })->values()->all();

        return response()->json([
            'active_count' => $activeCount,
            'acknowledged_count' => $acknowledgedCount,
            'open_count' => $activeCount + $acknowledgedCount,
            'critical_count' => $criticalCount,
            'warning_count' => $warningCount,
            'recurring_count' => $recurringCount,
            'cleared_7d_count' => $cleared7dCount,
            'top_codes' => $topCodes,
            'generated_at_wib' => now('Asia/Jakarta')->format('Y-m-d H:i:s').' WIB',
        ]);
    }

    public function active(Request $request, BranchContext $branchContext): JsonResponse
    {
        $query = DtcEvent::query()->with(['vehicle', 'branch', 'acknowledgedByUser', 'ticket']);
        $query = $this->applyBranchFilter($query, $request, $branchContext);

        $statusParam = strtolower(trim((string) $request->query('status', 'open')));
        if ($statusParam === 'open' || $statusParam === '') {
            $query->whereIn('status', ['active', 'acknowledged']);
        } elseif (in_array($statusParam, ['active', 'acknowledged', 'cleared'], true)) {
            $query->where('status', $statusParam);
        }

        $this->applyCommonFilters($query, $request);

        $perPage = max(10, min(100, (int) $request->query('per_page', 25)));
        $paginator = $query
            ->orderByRaw("CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END")
            ->orderByDesc('last_seen_at')
            ->paginate($perPage);

        $items = collect($paginator->items())
            ->map(fn (DtcEvent $ev): array => $this->serializeEvent($ev))
            ->values()
            ->all();

        return response()->json([
            'data' => $items,
            'current_page' => $paginator->currentPage(),
            'last_page' => $paginator->lastPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
        ]);
    }

    public function logs(Request $request, BranchContext $branchContext): JsonResponse
    {
        $query = DtcEvent::query()->with(['vehicle', 'branch', 'acknowledgedByUser', 'ticket']);
        $query = $this->applyBranchFilter($query, $request, $branchContext);

        $statusParam = strtolower(trim((string) $request->query('status', '')));
        if (in_array($statusParam, ['active', 'acknowledged', 'cleared'], true)) {
            $query->where('status', $statusParam);
        }

        $this->applyCommonFilters($query, $request);
        $this->applyDateRangeFilter($query, $request);

        $perPage = max(10, min(100, (int) $request->query('per_page', 25)));
        $paginator = $query
            ->orderByDesc('last_seen_at')
            ->orderByDesc('id')
            ->paginate($perPage);

        $items = collect($paginator->items())
            ->map(fn (DtcEvent $ev): array => $this->serializeEvent($ev))
            ->values()
            ->all();

        return response()->json([
            'data' => $items,
            'current_page' => $paginator->currentPage(),
            'last_page' => $paginator->lastPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
        ]);
    }

    public function exportCsv(Request $request, BranchContext $branchContext): StreamedResponse
    {
        $query = DtcEvent::query()->with(['vehicle', 'branch', 'acknowledgedByUser', 'ticket']);
        $query = $this->applyBranchFilter($query, $request, $branchContext);

        $statusParam = strtolower(trim((string) $request->query('status', '')));
        if (in_array($statusParam, ['active', 'acknowledged', 'cleared'], true)) {
            $query->where('status', $statusParam);
        }

        $this->applyCommonFilters($query, $request);
        $this->applyDateRangeFilter($query, $request);

        $rows = $query->orderByDesc('last_seen_at')->limit(5000)->get();
        $filename = 'orion_dtc_logs_'.now('Asia/Jakarta')->format('Ymd_His').'.csv';

        return response()->streamDownload(function () use ($rows): void {
            $out = fopen('php://output', 'wb');
            if ($out === false) {
                return;
            }

            fputcsv($out, [
                'id',
                'branch_code',
                'unit_id',
                'bay',
                'model',
                'code',
                'system',
                'title_id',
                'severity',
                'status',
                'occurrence_count',
                'first_seen_wib',
                'last_seen_wib',
                'cleared_wib',
                'duration_minutes',
                'v_bat',
                'temp_c',
                'rpm',
                'speed_kmh',
                'rssi',
                'acknowledged_by',
                'acknowledged_wib',
                'resolution_note',
                'ticket_code',
            ]);

            foreach ($rows as $ev) {
                $item = $this->serializeEvent($ev);
                $ff = is_array($item['freeze_frame']) ? $item['freeze_frame'] : [];
                fputcsv($out, [
                    $item['id'],
                    $this->csvSafe((string) ($item['branch_code'] ?? '')),
                    $this->csvSafe((string) $item['unit_id']),
                    $this->csvSafe((string) ($item['bay'] ?? '')),
                    $this->csvSafe((string) ($item['model'] ?? '')),
                    $this->csvSafe((string) $item['code']),
                    $this->csvSafe((string) $item['system']),
                    $this->csvSafe((string) ($item['decoded']['title_id'] ?? '')),
                    $this->csvSafe((string) $item['severity']),
                    $this->csvSafe((string) $item['status']),
                    $item['occurrence_count'],
                    $this->csvSafe((string) ($item['first_seen_wib'] ?? '')),
                    $this->csvSafe((string) ($item['last_seen_wib'] ?? '')),
                    $this->csvSafe((string) ($item['cleared_wib'] ?? '')),
                    $item['duration_minutes'],
                    $ff['v_bat'] ?? '',
                    $ff['temp_c'] ?? '',
                    $ff['rpm'] ?? '',
                    $ff['speed_kmh'] ?? '',
                    $ff['rssi'] ?? '',
                    $this->csvSafe((string) ($item['acknowledged_by_name'] ?? '')),
                    $this->csvSafe((string) ($item['acknowledged_wib'] ?? '')),
                    $this->csvSafe((string) ($item['resolution_note'] ?? '')),
                    $this->csvSafe((string) ($item['ticket_code'] ?? '')),
                ]);
            }

            fclose($out);
        }, $filename, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Cache-Control' => 'no-store, no-cache',
        ]);
    }

    public function show(int $id, BranchContext $branchContext): JsonResponse
    {
        $event = $this->resolveOwnedEvent($id, $branchContext);
        if ($event instanceof JsonResponse) {
            return $event;
        }

        $unitHistory = DtcEvent::query()
            ->with(['vehicle', 'branch', 'acknowledgedByUser', 'ticket'])
            ->where('unit_id', $event->unit_id)
            ->orderByDesc('last_seen_at')
            ->limit(15)
            ->get()
            ->map(fn (DtcEvent $ev): array => $this->serializeEvent($ev))
            ->values()
            ->all();

        return response()->json([
            'event' => $this->serializeEvent($event),
            'unit_history' => $unitHistory,
        ]);
    }

    public function acknowledge(Request $request, int $id, BranchContext $branchContext): JsonResponse
    {
        $event = $this->resolveOwnedEvent($id, $branchContext);
        if ($event instanceof JsonResponse) {
            return $event;
        }

        $validator = Validator::make($request->all(), [
            'resolution_note' => ['nullable', 'string', 'max:500'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'message' => 'Catatan penanganan tidak valid.',
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $note = trim((string) ($validator->validated()['resolution_note'] ?? ''));
        $user = $request->user();
        $now = now();

        $event->update([
            'status' => $event->status === 'cleared' ? 'cleared' : 'acknowledged',
            'acknowledged_by' => $user?->id,
            'acknowledged_at' => $now,
            'resolution_note' => $note !== '' ? $note : $event->resolution_note,
        ]);

        SystemEvent::withoutGlobalScopes()->create([
            'branch_id' => $event->branch_id,
            'unit_id' => (string) $event->unit_id,
            'event_type' => 'DTC_ACKNOWLEDGED',
            'severity' => 'INFO',
            'message' => mb_substr(
                "DTC {$event->code} ditangani oleh ".($user?->name ?? 'Operator').($note !== '' ? ": {$note}" : ''),
                0,
                255
            ),
            'created_at' => $now,
        ]);

        $event->refresh()->load(['vehicle', 'branch', 'acknowledgedByUser', 'ticket']);

        return response()->json([
            'status' => 'acknowledged',
            'event' => $this->serializeEvent($event),
        ]);
    }

    public function createTicket(Request $request, int $id, BranchContext $branchContext): JsonResponse
    {
        $event = $this->resolveOwnedEvent($id, $branchContext);
        if ($event instanceof JsonResponse) {
            return $event;
        }

        $validator = Validator::make($request->all(), [
            'assigned_to' => ['nullable', 'string', 'max:64'],
            'handover_note' => ['nullable', 'string', 'max:255'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'message' => 'Data pembuatan tiket tidak valid.',
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $data = $validator->validated();
        $decoded = $this->decoder->decode((string) $event->code);
        $bay = (string) ($event->vehicle?->bay ?? '-');
        $issueSummary = mb_substr("DTC {$event->code}: {$decoded['title_id']}", 0, 128);
        $assignedTo = trim((string) ($data['assigned_to'] ?? ''));
        $note = trim((string) ($data['handover_note'] ?? ($event->resolution_note ?? '')));

        $ticket = DB::transaction(function () use ($event, $bay, $issueSummary, $assignedTo, $note, $request): MaintenanceTicket {
            $existing = MaintenanceTicket::withoutGlobalScopes()
                ->where('unit_id', $event->unit_id)
                ->first();

            if ($existing) {
                $existing->issue_summary = $issueSummary;
                if ($existing->status === 'RESOLVED') {
                    $existing->status = 'OPEN';
                }
                if ($assignedTo !== '') {
                    $existing->assigned_to = $assignedTo;
                }
                if ($note !== '') {
                    $existing->handover_note = $note;
                }
                $existing->updated_at = now();
                $existing->save();
                $target = $existing;
            } else {
                $code = 'TKT-DTC-'.str_pad((string) ($event->id % 10000), 4, '0', STR_PAD_LEFT);
                $target = MaintenanceTicket::withoutGlobalScopes()->create([
                    'branch_id' => $event->branch_id,
                    'ticket_code' => $code,
                    'unit_id' => (string) $event->unit_id,
                    'bay' => $bay,
                    'issue_summary' => $issueSummary,
                    'status' => 'OPEN',
                    'assigned_to' => $assignedTo !== '' ? $assignedTo : null,
                    'handover_note' => $note !== '' ? $note : null,
                    'updated_at' => now(),
                ]);
            }

            $event->ticket_id = $target->id;
            $event->save();

            SystemEvent::withoutGlobalScopes()->create([
                'branch_id' => $event->branch_id,
                'unit_id' => (string) $event->unit_id,
                'event_type' => 'DTC_TICKET_CREATED',
                'severity' => 'INFO',
                'message' => mb_substr(
                    "Tiket {$target->ticket_code} ditautkan ke DTC {$event->code} oleh ".($request->user()?->name ?? 'Operator'),
                    0,
                    255
                ),
                'created_at' => now(),
            ]);

            return $target;
        });

        Cache::forget("orion:fleet_snapshot:branch:{$event->branch_id}");
        Cache::forget('orion:fleet_snapshot:branch:all');

        $event->refresh()->load(['vehicle', 'branch', 'acknowledgedByUser', 'ticket']);

        return response()->json([
            'status' => 'linked',
            'ticket' => [
                'id' => $ticket->id,
                'ticket_code' => $ticket->ticket_code,
                'unit_id' => $ticket->unit_id,
                'bay' => $ticket->bay,
                'status' => $ticket->status,
                'issue_summary' => $ticket->issue_summary,
                'assigned_to' => $ticket->assigned_to,
                'handover_note' => $ticket->handover_note,
            ],
            'event' => $this->serializeEvent($event),
        ], Response::HTTP_CREATED);
    }

    /**
     * @param  Builder<DtcEvent>  $query
     * @return Builder<DtcEvent>
     */
    private function applyBranchFilter(
        Builder $query,
        Request $request,
        BranchContext $branchContext,
    ): Builder {
        // Global Scope BelongsToBranch sudah mengunci BRANCH_ADMIN/TECH/YARD.
        // Hanya SUPER_ADMIN (branchContext->branchId() === null) yang bisa memfilter lewat query ?branch_id.
        if ($branchContext->branchId() === null && $request->filled('branch_id')) {
            $rawBranch = trim((string) $request->query('branch_id'));
            if (strtoupper($rawBranch) !== 'ALL' && ctype_digit($rawBranch)) {
                $query->where('branch_id', (int) $rawBranch);
            }
        }

        return $query;
    }

    /**
     * @param  Builder<DtcEvent>  $query
     */
    private function applyCommonFilters(Builder $query, Request $request): void
    {
        if ($request->filled('vehicle_id')) {
            $query->where('unit_id', strtoupper(trim((string) $request->query('vehicle_id'))));
        } elseif ($request->filled('unit_id')) {
            $query->where('unit_id', strtoupper(trim((string) $request->query('unit_id'))));
        }

        if ($request->filled('code')) {
            $codeTerm = strtoupper(trim((string) $request->query('code')));
            $query->where('code', 'like', "%{$codeTerm}%");
        }

        if ($request->filled('system')) {
            $sys = strtoupper(trim((string) $request->query('system')));
            if (in_array($sys, ['P', 'C', 'B', 'U'], true)) {
                $query->where('system', $sys);
            }
        }

        if ($request->filled('severity')) {
            $sev = strtolower(trim((string) $request->query('severity')));
            if (in_array($sev, ['critical', 'warning', 'info'], true)) {
                $query->where('severity', $sev);
            }
        }

        if ($request->filled('search')) {
            $term = strtoupper(trim((string) $request->query('search')));
            $query->where(function (Builder $sub) use ($term): void {
                $sub->whereRaw('UPPER(unit_id) LIKE ?', ["%{$term}%"])
                    ->orWhereRaw('UPPER(code) LIKE ?', ["%{$term}%"])
                    ->orWhereHas('vehicle', function (Builder $vq) use ($term): void {
                        $vq->whereRaw('UPPER(bay) LIKE ?', ["%{$term}%"])
                            ->orWhereRaw('UPPER(model) LIKE ?', ["%{$term}%"]);
                    });
            });
        }
    }

    /**
     * @param  Builder<DtcEvent>  $query
     */
    private function applyDateRangeFilter(Builder $query, Request $request): void
    {
        if ($request->filled('from')) {
            $from = trim((string) $request->query('from'));
            try {
                $fromDt = preg_match('/^\d{4}-\d{2}-\d{2}$/', $from)
                    ? Carbon::createFromFormat('Y-m-d', $from, 'Asia/Jakarta')->startOfDay()
                    : Carbon::parse($from, 'Asia/Jakarta');
                $query->where('last_seen_at', '>=', $fromDt);
            } catch (\Throwable) {
                // Abaikan format tanggal tidak valid
            }
        }

        if ($request->filled('to')) {
            $to = trim((string) $request->query('to'));
            try {
                $toDt = preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)
                    ? Carbon::createFromFormat('Y-m-d', $to, 'Asia/Jakarta')->endOfDay()
                    : Carbon::parse($to, 'Asia/Jakarta');
                $query->where('first_seen_at', '<=', $toDt);
            } catch (\Throwable) {
                // Abaikan format tanggal tidak valid
            }
        }
    }

    private function resolveOwnedEvent(int $id, BranchContext $branchContext): DtcEvent|JsonResponse
    {
        $event = DtcEvent::withoutGlobalScopes()
            ->with(['vehicle', 'branch', 'acknowledgedByUser', 'ticket'])
            ->find($id);

        if (! $event) {
            return response()->json([
                'error' => 'NOT_FOUND',
                'message' => 'Kejadian DTC tidak ditemukan.',
            ], Response::HTTP_NOT_FOUND);
        }

        if ($branchContext->branchId() !== null && (int) $event->branch_id !== (int) $branchContext->branchId()) {
            return response()->json([
                'error' => 'BRANCH_ACCESS_DENIED',
                'message' => 'Anda tidak diizinkan mengakses data DTC cabang lain.',
            ], Response::HTTP_FORBIDDEN);
        }

        return $event;
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeEvent(DtcEvent $ev): array
    {
        $firstWib = $ev->first_seen_at
            ? Carbon::parse($ev->first_seen_at)->setTimezone('Asia/Jakarta')
            : null;
        $lastWib = $ev->last_seen_at
            ? Carbon::parse($ev->last_seen_at)->setTimezone('Asia/Jakarta')
            : null;
        $clearedWib = $ev->cleared_at
            ? Carbon::parse($ev->cleared_at)->setTimezone('Asia/Jakarta')
            : null;
        $ackWib = $ev->acknowledged_at
            ? Carbon::parse($ev->acknowledged_at)->setTimezone('Asia/Jakarta')
            : null;

        $endRef = $clearedWib ?? $lastWib ?? now('Asia/Jakarta');
        $durationMin = $firstWib ? max(0, (int) $firstWib->diffInMinutes($endRef)) : 0;

        return [
            'id' => (int) $ev->id,
            'branch_id' => $ev->branch_id ? (int) $ev->branch_id : null,
            'branch_code' => $ev->branch?->code,
            'branch_name' => $ev->branch?->name,
            'vehicle_id' => (string) $ev->unit_id,
            'unit_id' => (string) $ev->unit_id,
            'bay' => $ev->vehicle?->bay,
            'model' => $ev->vehicle?->model,
            'code' => (string) $ev->code,
            'system' => (string) $ev->system,
            'severity' => (string) $ev->severity,
            'status' => (string) $ev->status,
            'first_seen_at' => $firstWib?->toIso8601String(),
            'last_seen_at' => $lastWib?->toIso8601String(),
            'cleared_at' => $clearedWib?->toIso8601String(),
            'first_seen_wib' => $firstWib ? $firstWib->format('d/m/Y H:i:s').' WIB' : null,
            'last_seen_wib' => $lastWib ? $lastWib->format('d/m/Y H:i:s').' WIB' : null,
            'cleared_wib' => $clearedWib ? $clearedWib->format('d/m/Y H:i:s').' WIB' : null,
            'duration_minutes' => $durationMin,
            'occurrence_count' => (int) $ev->occurrence_count,
            'freeze_frame' => is_array($ev->freeze_frame) ? $ev->freeze_frame : null,
            'acknowledged_by' => $ev->acknowledged_by ? (int) $ev->acknowledged_by : null,
            'acknowledged_by_name' => $ev->acknowledgedByUser?->name,
            'acknowledged_at' => $ackWib?->toIso8601String(),
            'acknowledged_wib' => $ackWib ? $ackWib->format('d/m/Y H:i:s').' WIB' : null,
            'resolution_note' => $ev->resolution_note,
            'ticket_id' => $ev->ticket_id ? (int) $ev->ticket_id : null,
            'ticket_code' => $ev->ticket?->ticket_code,
            'ticket_status' => $ev->ticket?->status,
            'decoded' => $this->decoder->decode((string) $ev->code),
        ];
    }

    private function csvSafe(string $value): string
    {
        if ($value !== '' && in_array($value[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
            return "'".$value;
        }

        return $value;
    }
}
