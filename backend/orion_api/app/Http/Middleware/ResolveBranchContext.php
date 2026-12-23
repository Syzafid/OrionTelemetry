<?php

namespace App\Http\Middleware;

use App\Enums\UserRole;
use App\Models\Branch;
use App\Support\BranchContext;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class ResolveBranchContext
{
    public function handle(Request $request, Closure $next): Response
    {
        /** @var BranchContext $context */
        $context = app(BranchContext::class);
        $context->reset();

        $user = $request->user();
        if (! $user) {
            return $next($request);
        }

        $roleValue = $user->role instanceof UserRole ? $user->role->value : (string) $user->role;

        if ($roleValue !== UserRole::SUPER_ADMIN->value) {
            if ($user->branch_id === null) {
                return response()->json([
                    'message' => 'Akun belum terikat ke cabang manapun.',
                ], Response::HTTP_FORBIDDEN);
            }

            // Strictly lock non-SUPER_ADMIN to own branch; ignore X-Branch-Id and ?branch_id
            $context->setBranchId((int) $user->branch_id);

            return $next($request);
        }

        // SUPER_ADMIN may scope via X-Branch-Id header or ?branch_id query parameter
        $rawBranch = $request->header('X-Branch-Id');
        if ($rawBranch === null || trim($rawBranch) === '') {
            $rawBranch = $request->query('branch_id');
        }

        if ($rawBranch === null || trim((string) $rawBranch) === '' || strtoupper(trim((string) $rawBranch)) === 'ALL') {
            $context->setBranchId(null);

            return $next($request);
        }

        $trimmed = trim((string) $rawBranch);
        if (! ctype_digit($trimmed) || (int) $trimmed <= 0) {
            return response()->json([
                'message' => 'Parameter X-Branch-Id tidak valid.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $branchId = (int) $trimmed;
        if (! Branch::whereKey($branchId)->exists()) {
            return response()->json([
                'message' => "Cabang dengan ID {$branchId} tidak ditemukan.",
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $context->setBranchId($branchId);

        return $next($request);
    }
}
