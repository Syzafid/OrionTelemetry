<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\UserRole;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\SystemEvent;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;

class BranchController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        if ($user->resolvedRole() === UserRole::SUPER_ADMIN) {
            $branches = Branch::where('is_active', true)->orderBy('code')->get();
        } else {
            $branches = Branch::whereKey($user->branch_id)->get();
        }

        return response()->json([
            'branches' => $branches,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $request->merge([
            'code' => strtoupper(trim((string) $request->input('code', ''))),
        ]);

        $validated = $request->validate([
            'code' => ['required', 'string', 'max:32', 'regex:/^[A-Z0-9_-]+$/', Rule::unique('branches', 'code')],
            'name' => ['required', 'string', 'max:100'],
            'city' => ['required', 'string', 'max:64'],
            'yard_ssid' => ['nullable', 'string', 'max:64'],
            'timezone' => ['nullable', 'string', 'max:32'],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $branch = Branch::create([
            'code' => $validated['code'],
            'name' => $validated['name'],
            'city' => $validated['city'],
            'yard_ssid' => $validated['yard_ssid'] ?? null,
            'timezone' => $validated['timezone'] ?? 'Asia/Jakarta',
            'is_active' => $validated['is_active'] ?? true,
        ]);

        SystemEvent::withoutGlobalScopes()->create([
            'branch_id' => $branch->id,
            'unit_id' => 'SYSTEM',
            'event_type' => 'BRANCH_CREATED',
            'severity' => 'INFO',
            'message' => mb_substr("Cabang baru dibuat: {$branch->code} ({$branch->name}) oleh {$request->user()->email}", 0, 255),
            'created_at' => now(),
        ]);

        return response()->json([
            'branch' => $branch,
        ], Response::HTTP_CREATED);
    }
}
