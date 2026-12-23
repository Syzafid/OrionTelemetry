<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\AppSetting;
use App\Models\Branch;
use App\Models\SystemEvent;
use App\Support\BranchContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Symfony\Component\HttpFoundation\Response;

class UiSettingsController extends Controller
{
    private const SETTING_KEY = 'primary_dashboard_ui';

    private const ALLOWED_UI = ['gcui', 'classic'];

    public function show(): JsonResponse
    {
        $row = AppSetting::query()->where('setting_key', self::SETTING_KEY)->first();
        $rawVal = $row ? strtolower(trim((string) $row->setting_value)) : '';
        $isValid = in_array($rawVal, self::ALLOWED_UI, true);

        return response()->json([
            'status' => 'OK',
            'primary_dashboard_ui' => $isValid ? $rawVal : 'gcui',
            'updated_by' => $isValid ? ($row?->updated_by ?: 'ORION Console') : 'system_default',
            'updated_at' => $isValid ? $row?->updated_at?->format('Y-m-d H:i:s') : null,
            'source' => $isValid ? 'database' : 'default',
        ]);
    }

    public function update(Request $request, BranchContext $branchContext): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'primary_dashboard_ui' => ['required', 'string', 'in:gcui,classic'],
            'updated_by' => ['nullable', 'string', 'max:64'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'INVALID_UI',
                'message' => "Field primary_dashboard_ui must be 'gcui' or 'classic'.",
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $ui = strtolower(trim((string) $validator->validated()['primary_dashboard_ui']));
        $rawUpdatedBy = trim((string) ($validator->validated()['updated_by'] ?? ''));
        $updatedBy = $rawUpdatedBy !== ''
            ? substr($rawUpdatedBy, 0, 64)
            : substr((string) ($request->user()?->name ?: 'ORION Console'), 0, 64);

        $auditBranchId = $branchContext->branchId()
            ?? $request->user()?->branch_id
            ?? Branch::query()->orderBy('id')->value('id');

        DB::transaction(function () use ($ui, $updatedBy, $auditBranchId): void {
            AppSetting::query()->updateOrCreate(
                ['setting_key' => self::SETTING_KEY],
                [
                    'setting_value' => $ui,
                    'updated_by' => $updatedBy,
                    'updated_at' => now(),
                ]
            );

            if ($auditBranchId !== null) {
                SystemEvent::withoutGlobalScopes()->create([
                    'branch_id' => (int) $auditBranchId,
                    'unit_id' => 'SYSTEM',
                    'event_type' => 'UI_SETTING_UPDATED',
                    'severity' => 'INFO',
                    'message' => substr("Primary dashboard UI set to {$ui} by {$updatedBy}", 0, 255),
                    'created_at' => now(),
                ]);
            }
        });

        Cache::forget('orion:fleet_snapshot:branch:all');
        foreach (Branch::query()->pluck('id') as $bid) {
            Cache::forget('orion:fleet_snapshot:branch:'.$bid);
        }

        return response()->json([
            'status' => 'OK',
            'primary_dashboard_ui' => $ui,
            'updated_by' => $updatedBy,
            'updated_at' => now()->format('Y-m-d H:i:s'),
            'source' => 'database',
        ]);
    }
}
