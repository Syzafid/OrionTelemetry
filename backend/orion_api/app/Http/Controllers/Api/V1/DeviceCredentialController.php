<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\DeviceCredential;
use App\Models\SystemEvent;
use App\Models\Vehicle;
use App\Support\BranchContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Symfony\Component\HttpFoundation\Response;

class DeviceCredentialController extends Controller
{
    public function index(): JsonResponse
    {
        $credentials = DeviceCredential::query()
            ->with(['vehicle:unit_id,bay,model,trim,branch_id', 'branch:id,code,name'])
            ->orderByDesc('id')
            ->get()
            ->map(fn (DeviceCredential $cred): array => $this->formatCredential($cred));

        return response()->json([
            'credentials' => $credentials,
        ]);
    }

    public function issue(Request $request, BranchContext $branchContext): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'unit_id' => ['required', 'string', 'max:64'],
            'label' => ['nullable', 'string', 'max:64'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'message' => 'Data penerbitan token perangkat tidak valid.',
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $unitId = strtoupper(trim((string) $validator->validated()['unit_id']));
        $label = trim((string) ($validator->validated()['label'] ?? ''));

        $vehicle = Vehicle::withoutGlobalScopes()->where('unit_id', $unitId)->first();
        if (! $vehicle) {
            return response()->json([
                'error' => 'UNIT_NOT_FOUND',
                'message' => "Unit {$unitId} tidak ditemukan.",
            ], Response::HTTP_NOT_FOUND);
        }

        if ($branchContext->branchId() !== null && (int) $vehicle->branch_id !== (int) $branchContext->branchId()) {
            return response()->json([
                'error' => 'BRANCH_ACCESS_DENIED',
                'message' => 'Anda tidak diizinkan menerbitkan token untuk unit cabang lain.',
            ], Response::HTTP_FORBIDDEN);
        }

        $branchId = (int) $vehicle->branch_id;
        $plainToken = 'orion_dev_'.bin2hex(random_bytes(24));
        $tokenHash = hash('sha256', $plainToken);

        $credential = DB::transaction(function () use ($unitId, $branchId, $label, $tokenHash): DeviceCredential {
            $existing = DeviceCredential::withoutGlobalScopes()->where('unit_id', $unitId)->first();
            $isRotation = $existing !== null;

            if ($existing) {
                $existing->branch_id = $branchId;
                $existing->token_hash = $tokenHash;
                $existing->label = $label !== '' ? $label : $existing->label;
                $existing->last_used_at = null;
                $existing->revoked_at = null;
                $existing->save();
                $target = $existing;
            } else {
                $target = DeviceCredential::withoutGlobalScopes()->create([
                    'unit_id' => $unitId,
                    'branch_id' => $branchId,
                    'token_hash' => $tokenHash,
                    'label' => $label !== '' ? $label : "Node {$unitId}",
                    'last_used_at' => null,
                    'revoked_at' => null,
                ]);
            }

            $fingerprint = substr($tokenHash, 0, 8);
            SystemEvent::withoutGlobalScopes()->create([
                'branch_id' => $branchId,
                'unit_id' => $unitId,
                'event_type' => 'DEVICE_TOKEN_ISSUED',
                'severity' => 'INFO',
                'message' => $isRotation
                    ? "Token perangkat {$unitId} dirotasi (fingerprint {$fingerprint})"
                    : "Token perangkat {$unitId} diterbitkan (fingerprint {$fingerprint})",
                'created_at' => now(),
            ]);

            return $target->load(['vehicle:unit_id,bay,model,trim,branch_id', 'branch:id,code,name']);
        });

        return response()->json([
            'credential' => $this->formatCredential($credential),
            'plain_token' => $plainToken,
            'shown_once' => true,
        ], Response::HTTP_CREATED);
    }

    public function revoke(int $id, BranchContext $branchContext): JsonResponse
    {
        $credential = DeviceCredential::withoutGlobalScopes()->find($id);
        if (! $credential) {
            return response()->json([
                'error' => 'NOT_FOUND',
                'message' => 'Kredensial perangkat tidak ditemukan.',
            ], Response::HTTP_NOT_FOUND);
        }

        if ($branchContext->branchId() !== null && (int) $credential->branch_id !== (int) $branchContext->branchId()) {
            return response()->json([
                'error' => 'BRANCH_ACCESS_DENIED',
                'message' => 'Anda tidak diizinkan mencabut token milik cabang lain.',
            ], Response::HTTP_FORBIDDEN);
        }

        DB::transaction(function () use ($credential): void {
            $credential->revoked_at = now();
            $credential->save();

            $fingerprint = substr((string) $credential->token_hash, 0, 8);
            SystemEvent::withoutGlobalScopes()->create([
                'branch_id' => (int) $credential->branch_id,
                'unit_id' => (string) $credential->unit_id,
                'event_type' => 'DEVICE_TOKEN_REVOKED',
                'severity' => 'WARN',
                'message' => "Token perangkat {$credential->unit_id} dicabut (fingerprint {$fingerprint})",
                'created_at' => now(),
            ]);
        });

        $credential->load(['vehicle:unit_id,bay,model,trim,branch_id', 'branch:id,code,name']);

        return response()->json([
            'credential' => $this->formatCredential($credential),
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function formatCredential(DeviceCredential $cred): array
    {
        return [
            'id' => (int) $cred->id,
            'unit_id' => (string) $cred->unit_id,
            'branch_id' => (int) $cred->branch_id,
            'label' => $cred->label,
            'is_active' => $cred->revoked_at === null,
            'token_fingerprint' => substr((string) $cred->token_hash, 0, 8),
            'last_used_at' => $cred->last_used_at?->format('Y-m-d H:i:s'),
            'revoked_at' => $cred->revoked_at?->format('Y-m-d H:i:s'),
            'created_at' => $cred->created_at?->format('Y-m-d H:i:s'),
            'vehicle' => $cred->vehicle ? [
                'unit_id' => $cred->vehicle->unit_id,
                'bay' => $cred->vehicle->bay,
                'model' => $cred->vehicle->model,
                'trim' => $cred->vehicle->trim,
            ] : null,
            'branch' => $cred->branch ? [
                'id' => $cred->branch->id,
                'code' => $cred->branch->code,
                'name' => $cred->branch->name,
            ] : null,
        ];
    }
}
