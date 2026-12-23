<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\FleetSnapshotService;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

class FleetSnapshotController extends Controller
{
    public function __invoke(Request $request, FleetSnapshotService $service): Response
    {
        $noCache = $request->query('nocache') === '1';
        $result = $service->build($noCache);
        $isHead = $request->isMethod('HEAD');

        $encoded = $isHead
            ? ''
            : (string) json_encode($result['payload'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

        return response($encoded, 200)
            ->header('Content-Type', 'application/json; charset=utf-8')
            ->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
            ->header('Pragma', 'no-cache')
            ->header('X-Orion-Cache', $result['cache_status']);
    }
}
