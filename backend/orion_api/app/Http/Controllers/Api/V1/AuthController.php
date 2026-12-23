<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\SystemEvent;
use App\Models\User;
use App\Support\BranchContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Symfony\Component\HttpFoundation\Response;

class AuthController extends Controller
{
    public function login(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'email'],
            'password' => ['required', 'string'],
            'device_name' => ['nullable', 'string', 'max:64'],
        ]);

        $email = strtolower(trim($validated['email']));
        $user = User::with('branch')->whereRaw('LOWER(email) = ?', [$email])->first();
        $fallbackBranchId = $user?->branch_id ?? Branch::orderBy('id')->value('id');

        if (! $user || ! Hash::check($validated['password'], $user->password)) {
            $this->writeSecurityAudit(
                $fallbackBranchId,
                'AUTH_LOGIN_FAILED',
                'WARN',
                "Login gagal untuk {$email} dari IP {$request->ip()}"
            );

            return response()->json([
                'message' => 'Email atau password tidak sesuai.',
            ], Response::HTTP_UNAUTHORIZED);
        }

        if (! $user->is_active) {
            $this->writeSecurityAudit(
                $fallbackBranchId,
                'AUTH_LOGIN_BLOCKED',
                'WARN',
                "Akun nonaktif mencoba login: {$user->email} dari IP {$request->ip()}"
            );

            return response()->json([
                'message' => 'Akun dinonaktifkan. Hubungi administrator.',
            ], Response::HTTP_FORBIDDEN);
        }

        $deviceName = trim((string) ($validated['device_name'] ?? 'orion-hmi-web'));
        if ($deviceName === '') {
            $deviceName = 'orion-hmi-web';
        }

        $token = $user->createToken($deviceName)->plainTextToken;

        $this->writeSecurityAudit(
            $fallbackBranchId,
            'AUTH_LOGIN',
            'INFO',
            "Login berhasil: {$user->email} ({$user->resolvedRole()->value}) dari IP {$request->ip()}"
        );

        return response()->json([
            'token' => $token,
            'user' => $this->formatUser($user),
            'permissions' => $user->permissions(),
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $user->currentAccessToken()?->delete();

        $branchId = $user->branch_id ?? Branch::orderBy('id')->value('id');
        $this->writeSecurityAudit(
            $branchId,
            'AUTH_LOGOUT',
            'INFO',
            "Logout: {$user->email} dari IP {$request->ip()}"
        );

        return response()->json([
            'status' => 'ok',
            'message' => 'Logout berhasil.',
        ]);
    }

    public function me(Request $request, BranchContext $branchContext): JsonResponse
    {
        /** @var User $user */
        $user = $request->user()->load('branch');

        return response()->json([
            'user' => $this->formatUser($user),
            'active_branch_id' => $branchContext->branchId(),
            'permissions' => $user->permissions(),
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function formatUser(User $user): array
    {
        return [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'role' => $user->resolvedRole()->value,
            'branch_id' => $user->branch_id,
            'phone_e164' => $user->phone_e164,
            'is_active' => $user->is_active,
            'branch' => $user->branch ? [
                'id' => $user->branch->id,
                'code' => $user->branch->code,
                'name' => $user->branch->name,
                'city' => $user->branch->city,
                'yard_ssid' => $user->branch->yard_ssid,
                'timezone' => $user->branch->timezone,
            ] : null,
        ];
    }

    private function writeSecurityAudit(?int $branchId, string $eventType, string $severity, string $message): void
    {
        SystemEvent::withoutGlobalScopes()->create([
            'branch_id' => $branchId,
            'unit_id' => 'SYSTEM',
            'event_type' => $eventType,
            'severity' => $severity,
            'message' => mb_substr($message, 0, 255),
            'created_at' => now(),
        ]);
    }
}
