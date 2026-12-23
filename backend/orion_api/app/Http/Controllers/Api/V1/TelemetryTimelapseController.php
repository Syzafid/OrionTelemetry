<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\TelemetryTimelapseService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Validator;

class TelemetryTimelapseController extends Controller
{
    public function show(
        Request $request,
        string $unit_id,
        TelemetryTimelapseService $service,
    ): JsonResponse {
        $validator = Validator::make($request->query(), [
            'from' => ['nullable', 'string', 'max:40'],
            'to' => ['nullable', 'string', 'max:40'],
            'phase' => ['nullable', 'string', 'in:ALL,ENGINE_ON,STANDBY,DTC_ONLY,all,engine_on,standby,dtc_only'],
            'boot' => ['nullable', 'integer', 'min:0'],
            'session_id' => ['nullable', 'string', 'max:32'],
            'max_points' => ['nullable', 'integer', 'min:60', 'max:1000'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'message' => 'Parameter filter time-lapse tidak valid.',
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        return response()->json($service->build($unit_id, $validator->validated()));
    }

    public function csv(
        Request $request,
        string $unit_id,
        TelemetryTimelapseService $service,
    ): Response {
        $validator = Validator::make($request->query(), [
            'from' => ['nullable', 'string', 'max:40'],
            'to' => ['nullable', 'string', 'max:40'],
            'phase' => ['nullable', 'string', 'in:ALL,ENGINE_ON,STANDBY,DTC_ONLY,all,engine_on,standby,dtc_only'],
            'boot' => ['nullable', 'integer', 'min:0'],
            'session_id' => ['nullable', 'string', 'max:32'],
        ]);

        if ($validator->fails()) {
            return response(
                json_encode([
                    'error' => 'VALIDATION_ERROR',
                    'message' => 'Parameter filter ekspor CSV tidak valid.',
                    'errors' => $validator->errors(),
                ], JSON_UNESCAPED_UNICODE) ?: '{}',
                Response::HTTP_UNPROCESSABLE_ENTITY,
                ['Content-Type' => 'application/json']
            );
        }

        $result = $service->buildCsv($unit_id, $validator->validated());

        return response($result['csv'], Response::HTTP_OK, [
            'Content-Type' => 'text/csv; charset=utf-8',
            'Content-Disposition' => 'attachment; filename="'.$result['filename'].'"',
            'Cache-Control' => 'no-store, no-cache, must-revalidate, max-age=0',
            'Pragma' => 'no-cache',
        ]);
    }
}
