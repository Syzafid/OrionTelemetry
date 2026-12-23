<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\MaintenanceTicket;
use App\Models\MovementEvent;
use App\Models\NodeConfig;
use App\Models\SystemEvent;
use App\Models\Vehicle;
use App\Support\BranchContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Validator;
use Symfony\Component\HttpFoundation\Response;

class NodeMutationController extends Controller
{
    private const VALID_TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED'];

    private const VALID_MOVEMENT_TAGS = [
        'Test Drive',
        'PDI Workshop',
        'Detailing',
        'Customer Delivery',
    ];

    public function __invoke(Request $request, BranchContext $branchContext): JsonResponse
    {
        $action = strtoupper(trim((string) $request->input('action', '')));
        if ($action === '') {
            return response()->json([
                'error' => 'MISSING_ACTION',
                'message' => 'Field action is required.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        return match ($action) {
            'UPDATE_TICKET' => $this->handleUpdateTicket($request, $branchContext),
            'TAG_MOVEMENT' => $this->handleTagMovement($request, $branchContext),
            'DISPATCH_WARMUP' => $this->handleDispatchWarmup($request, $branchContext),
            'UPDATE_CONFIG' => $this->handleUpdateConfig($request, $branchContext),
            'REGISTER_UNIT', 'PAIR_UNIT' => $this->handleRegisterOrPairUnit($request, $branchContext, $action),
            'UNPAIR_UNIT' => $this->handleUnpairUnit($request, $branchContext),
            'FLUSH_BUFFER' => $this->handleFlushBuffer($request, $branchContext),
            default => response()->json([
                'error' => 'UNKNOWN_ACTION',
                'message' => "Action '{$action}' is not supported.",
            ], Response::HTTP_UNPROCESSABLE_ENTITY),
        };
    }

    private function handleUpdateTicket(Request $request, BranchContext $branchContext): JsonResponse
    {
        if (! Gate::allows('ops.ticket.manage')) {
            return $this->forbidden('ops.ticket.manage');
        }

        $validator = Validator::make($request->all(), [
            'unit_id' => ['nullable', 'string', 'max:64'],
            'ticket_code' => ['nullable', 'string', 'max:64'],
            'status' => ['required', 'string', 'in:'.implode(',', self::VALID_TICKET_STATUSES)],
            'assigned_to' => ['nullable', 'string', 'max:100'],
            'handover_note' => ['nullable', 'string', 'max:500'],
            'issue_summary' => ['nullable', 'string', 'max:255'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'message' => 'Data pembaruan tiket tidak valid.',
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $data = $validator->validated();
        $unitId = strtoupper(trim((string) ($data['unit_id'] ?? '')));
        $ticketCode = trim((string) ($data['ticket_code'] ?? ''));

        if ($unitId === '' && $ticketCode === '') {
            return response()->json([
                'error' => 'MISSING_IDENTIFIER',
                'message' => 'unit_id atau ticket_code wajib diisi untuk UPDATE_TICKET.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $ticket = null;
        if ($ticketCode !== '') {
            $ticket = MaintenanceTicket::withoutGlobalScopes()
                ->where('ticket_code', $ticketCode)
                ->first();
        }
        if (! $ticket && $unitId !== '') {
            $ticket = MaintenanceTicket::withoutGlobalScopes()
                ->where('unit_id', $unitId)
                ->orderByDesc('id')
                ->first();
        }

        if ($ticket) {
            if ($branchContext->branchId() !== null && (int) $ticket->branch_id !== (int) $branchContext->branchId()) {
                return $this->crossBranchDenied();
            }
            $branchId = (int) $ticket->branch_id;
            $resolvedUnitId = (string) $ticket->unit_id;
        } else {
            if ($unitId === '') {
                return response()->json([
                    'error' => 'TICKET_NOT_FOUND',
                    'message' => 'Tiket tidak ditemukan.',
                ], Response::HTTP_NOT_FOUND);
            }
            $vehicleOrError = $this->resolveOwnedVehicle($unitId, $branchContext);
            if ($vehicleOrError instanceof JsonResponse) {
                return $vehicleOrError;
            }
            $branchId = (int) $vehicleOrError->branch_id;
            $resolvedUnitId = (string) $vehicleOrError->unit_id;
        }

        $savedTicket = DB::transaction(function () use ($ticket, $data, $branchId, $resolvedUnitId, $ticketCode, $request) {
            $actorName = $request->user()?->name ?? 'ORION Operator';
            $assignedTo = array_key_exists('assigned_to', $data) && $data['assigned_to'] !== null
                ? trim((string) $data['assigned_to'])
                : ($ticket?->assigned_to ?? '');
            $handoverNote = array_key_exists('handover_note', $data) && $data['handover_note'] !== null
                ? trim((string) $data['handover_note'])
                : ($ticket?->handover_note ?? '');

            if ($ticket) {
                $ticket->status = $data['status'];
                $ticket->assigned_to = $assignedTo !== '' ? $assignedTo : null;
                $ticket->handover_note = $handoverNote !== '' ? $handoverNote : null;
                if (! empty($data['issue_summary'])) {
                    $ticket->issue_summary = trim((string) $data['issue_summary']);
                }
                $ticket->updated_at = now();
                $ticket->save();
                $target = $ticket;
            } else {
                $vehicle = Vehicle::withoutGlobalScopes()->where('unit_id', $resolvedUnitId)->first();
                $code = $ticketCode !== '' ? $ticketCode : ('TKT-'.strtoupper(substr(md5($resolvedUnitId.microtime(true)), 0, 6)));
                $target = MaintenanceTicket::withoutGlobalScopes()->create([
                    'branch_id' => $branchId,
                    'ticket_code' => $code,
                    'unit_id' => $resolvedUnitId,
                    'bay' => (string) ($vehicle?->bay ?? 'A-01'),
                    'issue_summary' => ! empty($data['issue_summary']) ? trim((string) $data['issue_summary']) : 'Tindak lanjut pemeliharaan',
                    'status' => $data['status'],
                    'assigned_to' => $assignedTo !== '' ? $assignedTo : null,
                    'handover_note' => $handoverNote !== '' ? $handoverNote : null,
                    'updated_at' => now(),
                ]);
            }

            $msg = "Ticket {$target->ticket_code} -> {$target->status} oleh {$actorName}";
            if ($target->assigned_to) {
                $msg .= " (Teknisi: {$target->assigned_to})";
            }
            $this->recordAudit($branchId, $resolvedUnitId, 'TICKET_HANDOVER', 'INFO', $msg);

            return $target;
        });

        $this->invalidateCache($branchId);

        return response()->json([
            'status' => 'OK',
            'action' => 'UPDATE_TICKET',
            'ticket' => [
                'ticket_code' => $savedTicket->ticket_code,
                'unit_id' => $savedTicket->unit_id,
                'bay' => $savedTicket->bay,
                'status' => $savedTicket->status,
                'assigned_to' => $savedTicket->assigned_to,
                'handover_note' => $savedTicket->handover_note,
                'updated_at' => $savedTicket->updated_at?->format('Y-m-d H:i:s'),
            ],
        ]);
    }

    private function handleTagMovement(Request $request, BranchContext $branchContext): JsonResponse
    {
        if (! Gate::allows('ops.movement.tag')) {
            return $this->forbidden('ops.movement.tag');
        }

        $validator = Validator::make($request->all(), [
            'event_id' => ['nullable', 'string', 'max:64'],
            'id' => ['nullable', 'string', 'max:64'],
            'paired_id' => ['nullable', 'string', 'max:64'],
            'tag' => ['required', 'string', 'in:'.implode(',', self::VALID_MOVEMENT_TAGS)],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'message' => 'Tag pergerakan tidak valid.',
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $data = $validator->validated();
        $eventId = trim((string) ($data['event_id'] ?? $data['id'] ?? ''));
        if ($eventId === '') {
            return response()->json([
                'error' => 'MISSING_EVENT_ID',
                'message' => 'event_id atau id wajib diisi untuk TAG_MOVEMENT.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $event = MovementEvent::withoutGlobalScopes()->where('id', $eventId)->first();
        if (! $event) {
            return response()->json([
                'error' => 'EVENT_NOT_FOUND',
                'message' => 'Rekaman pergerakan tidak ditemukan.',
            ], Response::HTTP_NOT_FOUND);
        }

        if ($branchContext->branchId() !== null && (int) $event->branch_id !== (int) $branchContext->branchId()) {
            return $this->crossBranchDenied();
        }

        $pairedId = trim((string) ($data['paired_id'] ?? ''));
        $pairedEvent = null;
        if ($pairedId !== '') {
            $pairedEvent = MovementEvent::withoutGlobalScopes()->where('id', $pairedId)->first();
            if ($pairedEvent && $branchContext->branchId() !== null && (int) $pairedEvent->branch_id !== (int) $branchContext->branchId()) {
                return $this->crossBranchDenied();
            }
        }

        $branchId = (int) $event->branch_id;
        $tag = (string) $data['tag'];

        DB::transaction(function () use ($event, $pairedEvent, $tag, $branchId): void {
            $event->tag = $tag;
            $event->save();

            if ($pairedEvent) {
                $pairedEvent->tag = $tag;
                $pairedEvent->save();
            }

            $this->recordAudit(
                $branchId,
                (string) $event->unit_id,
                'MOVEMENT_TAGGED',
                'INFO',
                "Event {$event->id} ditandai sebagai {$tag}"
            );
        });

        $this->invalidateCache($branchId);

        return response()->json([
            'status' => 'OK',
            'action' => 'TAG_MOVEMENT',
            'event_id' => $event->id,
            'paired_id' => $pairedEvent?->id,
            'tag' => $tag,
        ]);
    }

    private function handleDispatchWarmup(Request $request, BranchContext $branchContext): JsonResponse
    {
        if (! Gate::allows('ops.warmup.manage')) {
            return $this->forbidden('ops.warmup.manage');
        }

        $unitId = strtoupper(trim((string) $request->input('unit_id', '')));
        if ($unitId === '') {
            return response()->json([
                'error' => 'MISSING_UNIT_ID',
                'message' => 'unit_id wajib diisi untuk DISPATCH_WARMUP.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $vehicleOrError = $this->resolveOwnedVehicle($unitId, $branchContext);
        if ($vehicleOrError instanceof JsonResponse) {
            return $vehicleOrError;
        }

        $vehicle = $vehicleOrError;
        $branchId = (int) $vehicle->branch_id;
        $actorName = $request->user()?->name ?? 'ORION Operator';

        DB::transaction(function () use ($vehicle, $branchId, $unitId, $actorName): void {
            $vehicle->status_label = 'Warm-Up Dispatched';
            $vehicle->updated_at = now();
            $vehicle->save();

            $this->recordAudit(
                $branchId,
                $unitId,
                'WARMUP_DISPATCH',
                'WARN',
                "Warm-up dispatched untuk {$unitId} ({$vehicle->bay}) oleh {$actorName}"
            );
        });

        $this->invalidateCache($branchId);

        return response()->json([
            'status' => 'OK',
            'action' => 'DISPATCH_WARMUP',
            'unit_id' => $unitId,
            'status_label' => 'Warm-Up Dispatched',
        ]);
    }

    private function handleUpdateConfig(Request $request, BranchContext $branchContext): JsonResponse
    {
        if (! Gate::allows('node.config.manage')) {
            return $this->forbidden('node.config.manage');
        }

        $unitId = strtoupper(trim((string) $request->input('unit_id', '')));
        if ($unitId === '') {
            return response()->json([
                'error' => 'MISSING_UNIT_ID',
                'message' => 'unit_id is required for UPDATE_CONFIG.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $vehicleOrError = $this->resolveOwnedVehicle($unitId, $branchContext);
        if ($vehicleOrError instanceof JsonResponse) {
            return $vehicleOrError;
        }
        $vehicle = $vehicleOrError;
        $branchId = (int) $vehicle->branch_id;

        $input = $request->all();
        if (array_key_exists('slope_m', $input) && ! array_key_exists('cal_slope', $input)) {
            $input['cal_slope'] = $input['slope_m'];
        }
        if (array_key_exists('offset_c', $input) && ! array_key_exists('cal_offset', $input)) {
            $input['cal_offset'] = $input['offset_c'];
        }
        if (array_key_exists('sleep_cfg', $input)) {
            $parsedSleep = $this->parseSleepCfgSeconds($input['sleep_cfg']);
            if ($parsedSleep === null) {
                return response()->json([
                    'error' => 'INVALID_SLEEP_CFG',
                    'message' => 'sleep_cfg harus bernilai 300..21600 detik atau string durasi valid.',
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
            $input['sleep_cfg'] = $parsedSleep;
        }

        $validator = Validator::make($input, [
            'crit_v' => ['nullable', 'numeric', 'min:5.1', 'max:15.9'],
            'sleep_cfg' => ['nullable', 'integer', 'min:300', 'max:21600'],
            'deep_sleep_enabled' => ['nullable', 'boolean'],
            'fast_poll_s' => ['nullable', 'integer', 'min:5', 'max:300'],
            'debounce_cnt' => ['nullable', 'integer', 'min:1', 'max:10'],
            'cal_slope' => ['nullable', 'numeric', 'gt:0.001', 'lt:0.02'],
            'cal_offset' => ['nullable', 'numeric', 'gt:-2.0', 'lt:2.0'],
            'r_squared' => ['nullable', 'numeric', 'min:0.9900', 'max:1.0'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'message' => 'Parameter konfigurasi atau kalibrasi OLS berada di luar batas aman.',
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $validated = $validator->validated();
        $isCalibrationUpdate = array_key_exists('cal_slope', $validated) || array_key_exists('cal_offset', $validated);

        $savedConfig = DB::transaction(function () use ($unitId, $branchId, $validated, $isCalibrationUpdate): NodeConfig {
            $existing = NodeConfig::withoutGlobalScopes()->where('unit_id', $unitId)->first();

            $sleepCfg = (int) ($validated['sleep_cfg'] ?? $existing?->sleep_cfg ?? 300);
            $deepSleepEnabled = array_key_exists('deep_sleep_enabled', $validated)
                ? (bool) $validated['deep_sleep_enabled']
                : (bool) ($existing?->deep_sleep_enabled ?? false);
            $fastPollS = (int) ($validated['fast_poll_s'] ?? $existing?->fast_poll_s ?? 10);
            $critV = (float) ($validated['crit_v'] ?? $existing?->crit_v ?? 11.80);
            $debounceCnt = (int) ($validated['debounce_cnt'] ?? $existing?->debounce_cnt ?? 3);
            $calSlope = (float) ($validated['cal_slope'] ?? $existing?->cal_slope ?? 0.0054120);
            $calOffset = (float) ($validated['cal_offset'] ?? $existing?->cal_offset ?? 0.0690);

            if ($existing) {
                $existing->branch_id = $branchId;
                $existing->sleep_cfg = $sleepCfg;
                $existing->deep_sleep_enabled = $deepSleepEnabled;
                $existing->fast_poll_s = $fastPollS;
                $existing->crit_v = $critV;
                $existing->debounce_cnt = $debounceCnt;
                $existing->cal_slope = $calSlope;
                $existing->cal_offset = $calOffset;
                $existing->pending_ack = true;
                $existing->updated_at = now();
                $existing->save();
                $cfg = $existing;
            } else {
                $cfg = NodeConfig::withoutGlobalScopes()->create([
                    'unit_id' => $unitId,
                    'branch_id' => $branchId,
                    'sleep_cfg' => $sleepCfg,
                    'deep_sleep_enabled' => $deepSleepEnabled,
                    'fast_poll_s' => $fastPollS,
                    'crit_v' => $critV,
                    'debounce_cnt' => $debounceCnt,
                    'cal_slope' => $calSlope,
                    'cal_offset' => $calOffset,
                    'pending_ack' => true,
                    'updated_at' => now(),
                ]);
            }

            $deepSleepLabel = $deepSleepEnabled ? 'ON' : 'OFF';
            if ($isCalibrationUpdate) {
                $msg = sprintf('ADC OLS calibration staged (slope=%.7f, offset=%.4f, deep_sleep=%s, pending_ack=1)', $calSlope, $calOffset, $deepSleepLabel);
                $this->recordAudit($branchId, $unitId, 'ADC_CALIBRATION', 'INFO', $msg);
            } else {
                $msg = sprintf('Node config staged for next wake (sleep=%ds, deep_sleep=%s, crit_v=%.2fV, debounce=%dx, pending_ack=1)', $sleepCfg, $deepSleepLabel, $critV, $debounceCnt);
                $this->recordAudit($branchId, $unitId, 'CONFIG_UPDATE', 'INFO', $msg);
            }

            return $cfg;
        });

        $this->invalidateCache($branchId);

        return response()->json([
            'status' => 'OK',
            'action' => 'UPDATE_CONFIG',
            'unit_id' => $unitId,
            'config' => [
                'unit_id' => $savedConfig->unit_id,
                'sleep_cfg' => (int) $savedConfig->sleep_cfg,
                'deep_sleep_enabled' => (bool) $savedConfig->deep_sleep_enabled,
                'fast_poll_s' => (int) $savedConfig->fast_poll_s,
                'crit_v' => (float) $savedConfig->crit_v,
                'debounce_cnt' => (int) $savedConfig->debounce_cnt,
                'cal_slope' => (float) $savedConfig->cal_slope,
                'cal_offset' => (float) $savedConfig->cal_offset,
                'pending_ack' => true,
            ],
        ]);
    }

    private function handleRegisterOrPairUnit(Request $request, BranchContext $branchContext, string $action): JsonResponse
    {
        if (! Gate::allows('node.config.manage')) {
            return $this->forbidden('node.config.manage');
        }

        $rawUnitId = strtoupper(trim((string) ($request->input('unit_id') ?? $request->input('oldId') ?? '')));
        $rawVin = strtoupper(trim((string) $request->input('vin', '')));

        $input = $request->all();
        $input['unit_id'] = $rawUnitId;
        $input['vin'] = $rawVin !== '' ? $rawVin : null;

        if (array_key_exists('sleep_cfg', $input)) {
            $parsedSleep = $this->parseSleepCfgSeconds($input['sleep_cfg']);
            if ($parsedSleep === null) {
                return response()->json([
                    'error' => 'INVALID_SLEEP_CFG',
                    'message' => 'sleep_cfg harus bernilai 300..21600 detik.',
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
            $input['sleep_cfg'] = $parsedSleep;
        }

        $validator = Validator::make($input, [
            'unit_id' => ['required', 'string', 'regex:/^(MITSUBISHI|ORION)-[A-Za-z0-9_-]{2,48}$/'],
            'vin' => ['nullable', 'string', 'regex:/^[A-HJ-NPR-Z0-9]{17}$/'],
            'model' => ['nullable', 'string', 'max:64'],
            'trim' => ['nullable', 'string', 'max:64'],
            'color' => ['nullable', 'string', 'max:48'],
            'bay' => ['nullable', 'string', 'max:16'],
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'pcb_version' => ['nullable', 'in:1,2'],
            'crit_v' => ['nullable', 'numeric', 'min:5.1', 'max:15.9'],
            'sleep_cfg' => ['nullable', 'integer', 'min:300', 'max:21600'],
            'deep_sleep_enabled' => ['nullable', 'boolean'],
            'cal_slope' => ['nullable', 'numeric', 'gt:0.001', 'lt:0.02'],
            'cal_offset' => ['nullable', 'numeric', 'gt:-2.0', 'lt:2.0'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'message' => 'Data registrasi/pairing unit tidak valid.',
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $data = $validator->validated();
        $unitId = $data['unit_id'];

        $existing = Vehicle::withoutGlobalScopes()->where('unit_id', $unitId)->first();
        if ($existing && $branchContext->branchId() !== null && (int) $existing->branch_id !== (int) $branchContext->branchId()) {
            return $this->crossBranchDenied();
        }

        $branchId = $branchContext->branchId()
            ?? ($existing ? (int) $existing->branch_id : null)
            ?? (isset($data['branch_id']) ? (int) $data['branch_id'] : null)
            ?? (int) Branch::query()->orderBy('id')->value('id');

        if ($branchId <= 0) {
            return response()->json([
                'error' => 'BRANCH_NOT_FOUND',
                'message' => 'Cabang target belum tersedia.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $vin = $data['vin'] ?? '';
        $modelRaw = strtoupper(trim((string) ($data['model'] ?? 'MITSUBISHI NEW')));
        $trimExplicit = strtoupper(trim((string) ($data['trim'] ?? '')));
        if ($trimExplicit !== '') {
            $model = $modelRaw !== '' ? $modelRaw : 'NEW MODEL';
            $trim = $trimExplicit;
        } else {
            $parts = preg_split('/\s+/', $modelRaw) ?: [];
            $model = count($parts) >= 2 ? implode(' ', array_slice($parts, 0, 2)) : ($modelRaw !== '' ? $modelRaw : 'NEW MODEL');
            $trim = count($parts) > 2 ? implode(' ', array_slice($parts, 2)) : 'NEW ARRIVAL';
        }

        $color = trim((string) ($data['color'] ?? 'White Diamond'));
        $bay = strtoupper(trim((string) ($data['bay'] ?? 'A-01')));
        $pcbVersion = (string) ($data['pcb_version'] ?? '1');
        $defaultSlope = $pcbVersion === '2' ? 0.0047037 : 0.0054118;
        $defaultOffset = $pcbVersion === '2' ? 0.1600 : 0.0690;

        $critV = (float) ($data['crit_v'] ?? 11.80);
        $sleepCfg = (int) ($data['sleep_cfg'] ?? 300);
        $deepSleepEnabled = array_key_exists('deep_sleep_enabled', $data)
            ? (bool) $data['deep_sleep_enabled']
            : false;
        $calSlope = (float) ($data['cal_slope'] ?? $defaultSlope);
        $calOffset = (float) ($data['cal_offset'] ?? $defaultOffset);

        DB::transaction(function () use (
            $existing,
            $branchId,
            $unitId,
            $bay,
            $model,
            $trim,
            $vin,
            $color,
            $critV,
            $sleepCfg,
            $deepSleepEnabled,
            $calSlope,
            $calOffset,
            $pcbVersion
        ): void {
            if ($existing) {
                $existing->bay = $bay;
                $existing->model = $model;
                $existing->trim = $trim;
                $existing->vin = $vin;
                $existing->color = $color;
                $existing->updated_at = now();
                $existing->save();
            } else {
                Vehicle::withoutGlobalScopes()->create([
                    'unit_id' => $unitId,
                    'branch_id' => $branchId,
                    'bay' => $bay,
                    'model' => $model,
                    'trim' => $trim,
                    'vin' => $vin,
                    'color' => $color,
                    'v_bat' => 0.00,
                    'status_label' => 'Terdaftar (Menunggu Paket Pertama)',
                    'state' => 'STANDBY',
                    'in_yard' => true,
                    'online_status' => 'OFFLINE',
                    'last_seen' => null,
                    'buffer_used' => 0,
                    'updated_at' => now(),
                ]);
            }

            $cfg = NodeConfig::withoutGlobalScopes()->where('unit_id', $unitId)->first();
            if ($cfg) {
                $cfg->branch_id = $branchId;
                $cfg->crit_v = $critV;
                $cfg->sleep_cfg = $sleepCfg;
                $cfg->deep_sleep_enabled = $deepSleepEnabled;
                $cfg->cal_slope = $calSlope;
                $cfg->cal_offset = $calOffset;
                $cfg->pending_ack = true;
                $cfg->updated_at = now();
                $cfg->save();
            } else {
                NodeConfig::withoutGlobalScopes()->create([
                    'unit_id' => $unitId,
                    'branch_id' => $branchId,
                    'crit_v' => $critV,
                    'sleep_cfg' => $sleepCfg,
                    'deep_sleep_enabled' => $deepSleepEnabled,
                    'fast_poll_s' => 10,
                    'debounce_cnt' => 3,
                    'cal_slope' => $calSlope,
                    'cal_offset' => $calOffset,
                    'pending_ack' => true,
                    'updated_at' => now(),
                ]);
            }

            $this->recordAudit(
                $branchId,
                $unitId,
                'NODE_REGISTERED',
                'INFO',
                "Node {$unitId} registered & paired to {$model} {$trim} (VIN: {$vin}, Bay: {$bay}, PCB v{$pcbVersion})"
            );
        });

        $this->invalidateCache($branchId);

        return response()->json([
            'status' => 'OK',
            'action' => $action,
            'unit_id' => $unitId,
            'branch_id' => $branchId,
            'vehicle' => [
                'vin' => $vin,
                'model' => $model,
                'trim' => $trim,
                'color' => $color,
                'bay' => $bay,
            ],
            'config' => [
                'unit_id' => $unitId,
                'crit_v' => $critV,
                'sleep_cfg' => $sleepCfg,
                'deep_sleep_enabled' => $deepSleepEnabled,
                'cal_slope' => $calSlope,
                'cal_offset' => $calOffset,
                'pending_ack' => true,
            ],
            'message' => "Node {$unitId} berhasil didaftarkan.",
        ]);
    }

    private function handleUnpairUnit(Request $request, BranchContext $branchContext): JsonResponse
    {
        if (! Gate::allows('node.config.manage')) {
            return $this->forbidden('node.config.manage');
        }

        $unitId = strtoupper(trim((string) $request->input('unit_id', '')));
        if ($unitId === '') {
            return response()->json([
                'error' => 'MISSING_UNIT_ID',
                'message' => 'unit_id is required for UNPAIR_UNIT.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $vehicleOrError = $this->resolveOwnedVehicle($unitId, $branchContext);
        if ($vehicleOrError instanceof JsonResponse) {
            return $vehicleOrError;
        }

        $vehicle = $vehicleOrError;
        $branchId = (int) $vehicle->branch_id;

        DB::transaction(function () use ($vehicle, $branchId, $unitId): void {
            $vehicle->status_label = 'Node Terlepas (Menunggu Re-Pair)';
            $vehicle->updated_at = now();
            $vehicle->save();

            $this->recordAudit(
                $branchId,
                $unitId,
                'NODE_UNPAIRED',
                'WARN',
                'Vehicle sold / detached from OBD-II telemetry node'
            );
        });

        $this->invalidateCache($branchId);

        return response()->json([
            'status' => 'OK',
            'action' => 'UNPAIR_UNIT',
            'unit_id' => $unitId,
            'status_label' => 'Node Terlepas (Menunggu Re-Pair)',
        ]);
    }

    private function handleFlushBuffer(Request $request, BranchContext $branchContext): JsonResponse
    {
        if (! Gate::allows('node.config.manage')) {
            return $this->forbidden('node.config.manage');
        }

        $unitId = strtoupper(trim((string) $request->input('unit_id', '')));
        if ($unitId === '') {
            return response()->json([
                'error' => 'MISSING_UNIT_ID',
                'message' => 'unit_id is required for FLUSH_BUFFER.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $vehicleOrError = $this->resolveOwnedVehicle($unitId, $branchContext);
        if ($vehicleOrError instanceof JsonResponse) {
            return $vehicleOrError;
        }

        $vehicle = $vehicleOrError;
        $branchId = (int) $vehicle->branch_id;
        $previousUsed = (int) ($vehicle->buffer_used ?? 0);

        DB::transaction(function () use ($vehicle, $branchId, $unitId, $previousUsed): void {
            $vehicle->buffer_used = 0;
            $vehicle->updated_at = now();
            $vehicle->save();

            $this->recordAudit(
                $branchId,
                $unitId,
                'BUFFER_FLUSH',
                'INFO',
                "Antrean buffer offline {$unitId} dikosongkan (sebelumnya {$previousUsed} paket)."
            );
        });

        $this->invalidateCache($branchId);

        return response()->json([
            'status' => 'OK',
            'action' => 'FLUSH_BUFFER',
            'unit_id' => $unitId,
            'buffer_used' => 0,
        ]);
    }

    private function resolveOwnedVehicle(string $unitId, BranchContext $branchContext): Vehicle|JsonResponse
    {
        $vehicle = Vehicle::withoutGlobalScopes()->where('unit_id', $unitId)->first();
        if (! $vehicle) {
            return response()->json([
                'error' => 'UNIT_NOT_FOUND',
                'message' => "Unit {$unitId} tidak ditemukan.",
            ], Response::HTTP_NOT_FOUND);
        }

        if ($branchContext->branchId() !== null && (int) $vehicle->branch_id !== (int) $branchContext->branchId()) {
            return $this->crossBranchDenied();
        }

        return $vehicle;
    }

    private function parseSleepCfgSeconds(mixed $value): ?int
    {
        if (is_int($value) || (is_string($value) && ctype_digit(trim($value)))) {
            return (int) $value;
        }
        if (is_numeric($value)) {
            return (int) round((float) $value);
        }
        if (is_string($value)) {
            $s = strtolower(trim($value));
            if (preg_match('/^(\d+)\s*(s|sec|secs|second|seconds|detik)$/', $s, $m)) {
                return (int) $m[1];
            }
            if (preg_match('/^(\d+)\s*(m|min|mins|minute|minutes|menit)$/', $s, $m)) {
                return (int) $m[1] * 60;
            }
            if (preg_match('/^(\d+)\s*(h|hr|hrs|hour|hours|jam)$/', $s, $m)) {
                return (int) $m[1] * 3600;
            }
        }

        return null;
    }

    private function recordAudit(int $branchId, string $unitId, string $eventType, string $severity, string $message): void
    {
        SystemEvent::withoutGlobalScopes()->create([
            'branch_id' => $branchId,
            'unit_id' => substr($unitId, 0, 64),
            'event_type' => substr($eventType, 0, 32),
            'severity' => in_array($severity, ['INFO', 'WARN', 'WARNING', 'CRITICAL'], true) ? $severity : 'INFO',
            'message' => substr($message, 0, 255),
            'created_at' => now(),
        ]);
    }

    private function invalidateCache(int $branchId): void
    {
        Cache::forget('orion:fleet_snapshot:branch:'.$branchId);
        Cache::forget('orion:fleet_snapshot:branch:all');
    }

    private function forbidden(string $permission): JsonResponse
    {
        return response()->json([
            'error' => 'FORBIDDEN',
            'message' => "Role Anda tidak memiliki izin '{$permission}'.",
        ], Response::HTTP_FORBIDDEN);
    }

    private function crossBranchDenied(): JsonResponse
    {
        return response()->json([
            'error' => 'BRANCH_ACCESS_DENIED',
            'message' => 'Anda tidak diizinkan memodifikasi data milik cabang lain.',
        ], Response::HTTP_FORBIDDEN);
    }
}
