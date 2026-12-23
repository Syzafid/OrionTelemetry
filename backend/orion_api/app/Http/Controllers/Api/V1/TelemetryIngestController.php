<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\TelemetryIngestService;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

class TelemetryIngestController extends Controller
{
    public function __invoke(Request $request, TelemetryIngestService $service): Response
    {
        $result = $service->handle($request);

        return response(
            (string) json_encode($result['response'], JSON_UNESCAPED_SLASHES),
            $result['status']
        )->header('Content-Type', 'application/json; charset=utf-8');
    }
}
