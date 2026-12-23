<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\DiagnosticMetricService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Validator;

class DiagnosticMetricController extends Controller
{
    public function overview(
        Request $request,
        string $unit_id,
        DiagnosticMetricService $service,
    ): JsonResponse {
        $validator = Validator::make($request->query(), [
            'preset' => ['nullable', 'string', 'in:TODAY,7D,30D,CUSTOM,ALL,today,7d,30d,custom,all'],
            'from' => ['nullable', 'string', 'max:40'],
            'to' => ['nullable', 'string', 'max:40'],
            'phase' => ['nullable', 'string', 'in:ALL,ENGINE_ON,STANDBY,DTC_ONLY,all,engine_on,standby,dtc_only'],
            'session_id' => ['nullable', 'string', 'max:32'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'message' => 'Parameter filter ringkasan diagnostik tidak valid.',
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        return response()->json($service->getOverview($unit_id, $validator->validated()));
    }

    public function show(
        Request $request,
        string $unit_id,
        string $metric,
        DiagnosticMetricService $service,
    ): JsonResponse {
        $validator = Validator::make($request->query(), [
            'preset' => ['nullable', 'string', 'in:TODAY,7D,30D,CUSTOM,ALL,today,7d,30d,custom,all'],
            'from' => ['nullable', 'string', 'max:40'],
            'to' => ['nullable', 'string', 'max:40'],
            'phase' => ['nullable', 'string', 'in:ALL,ENGINE_ON,STANDBY,DTC_ONLY,all,engine_on,standby,dtc_only'],
            'session_id' => ['nullable', 'string', 'max:32'],
            'boot' => ['nullable', 'integer', 'min:0'],
            'min_val' => ['nullable', 'numeric'],
            'max_val' => ['nullable', 'numeric'],
            'anomaly_only' => ['nullable', 'in:true,false,1,0,TRUE,FALSE'],
            'compare' => ['nullable', 'string', 'max:40'],
            'search' => ['nullable', 'string', 'max:64'],
            'sort' => ['nullable', 'string', 'in:asc,desc,ASC,DESC'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'in:25,50,100'],
            'max_points' => ['nullable', 'integer', 'min:60', 'max:600'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'message' => 'Parameter filter detail metrik tidak valid.',
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        return response()->json($service->getMetricDetail($unit_id, $metric, $validator->validated()));
    }

    public function exportCsv(
        Request $request,
        string $unit_id,
        string $metric,
        DiagnosticMetricService $service,
    ): Response {
        $validator = Validator::make($request->query(), [
            'preset' => ['nullable', 'string', 'in:TODAY,7D,30D,CUSTOM,ALL,today,7d,30d,custom,all'],
            'from' => ['nullable', 'string', 'max:40'],
            'to' => ['nullable', 'string', 'max:40'],
            'phase' => ['nullable', 'string', 'in:ALL,ENGINE_ON,STANDBY,DTC_ONLY,all,engine_on,standby,dtc_only'],
            'session_id' => ['nullable', 'string', 'max:32'],
            'boot' => ['nullable', 'integer', 'min:0'],
            'min_val' => ['nullable', 'numeric'],
            'max_val' => ['nullable', 'numeric'],
            'anomaly_only' => ['nullable', 'in:true,false,1,0,TRUE,FALSE'],
            'compare' => ['nullable', 'string', 'max:40'],
            'search' => ['nullable', 'string', 'max:64'],
            'sort' => ['nullable', 'string', 'in:asc,desc,ASC,DESC'],
        ]);

        if ($validator->fails()) {
            return response(
                json_encode([
                    'error' => 'VALIDATION_ERROR',
                    'message' => 'Parameter filter ekspor CSV metrik tidak valid.',
                    'errors' => $validator->errors(),
                ], JSON_UNESCAPED_UNICODE) ?: '{}',
                Response::HTTP_UNPROCESSABLE_ENTITY,
                ['Content-Type' => 'application/json']
            );
        }

        $result = $service->buildMetricCsv($unit_id, $metric, $validator->validated());

        return response($result['csv'], Response::HTTP_OK, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="'.$result['filename'].'"',
            'Cache-Control' => 'no-store, no-cache, must-revalidate, max-age=0',
            'Pragma' => 'no-cache',
        ]);
    }
}
