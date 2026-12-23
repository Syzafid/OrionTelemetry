<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Jobs\DispatchNotificationJob;
use App\Models\Branch;
use App\Models\NotificationLog;
use App\Models\NotificationSubscription;
use App\Support\BranchContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Validator;
use Symfony\Component\HttpFoundation\Response;

class NotificationController extends Controller
{
    public function config(): JsonResponse
    {
        return response()->json([
            'alerts_enabled' => (bool) config('orion.notifications.enabled', false),
            'web_push_enabled' => (bool) config('orion.notifications.web_push.enabled', false),
            'telegram_enabled' => (bool) config('orion.notifications.telegram.enabled', false),
            'telegram_bot_username' => (string) config('orion.notifications.telegram.bot_username', ''),
            'vapid_public_key' => (string) config('orion.notifications.web_push.public_key', ''),
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $canManageAll = Gate::allows('node.config.manage');

        $query = NotificationSubscription::query()->orderByDesc('id');
        if (! $canManageAll) {
            $query->where('channel', 'WEB_PUSH')->where('user_id', $user->id);
        }

        return response()->json([
            'subscriptions' => $query->get(),
        ]);
    }

    public function store(Request $request, BranchContext $branchContext): JsonResponse
    {
        $user = $request->user();
        $canManageAll = Gate::allows('node.config.manage');

        $validator = Validator::make($request->all(), [
            'channel' => ['required', 'string', 'in:WEB_PUSH,TELEGRAM,WHATSAPP_META'],
            'target_address' => ['required', 'string', 'max:255'],
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'user_id' => ['nullable', 'integer', 'exists:users,id'],
            'metadata_json' => ['nullable', 'array'],
            'notify_movement' => ['nullable', 'boolean'],
            'notify_critical' => ['nullable', 'boolean'],
            'notify_dtc' => ['nullable', 'boolean'],
            'is_active' => ['nullable', 'boolean'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'message' => 'Data langganan notifikasi tidak valid.',
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $data = $validator->validated();
        $channel = strtoupper((string) $data['channel']);

        if (! $canManageAll) {
            if ($channel !== 'WEB_PUSH') {
                return response()->json([
                    'error' => 'FORBIDDEN',
                    'message' => 'Hanya Admin Cabang atau Super Admin yang dapat mendaftarkan kanal Telegram.',
                ], Response::HTTP_FORBIDDEN);
            }
            if (isset($data['user_id']) && (int) $data['user_id'] !== (int) $user->id) {
                return response()->json([
                    'error' => 'FORBIDDEN',
                    'message' => 'Anda hanya dapat mendaftarkan Web Push untuk akun sendiri.',
                ], Response::HTTP_FORBIDDEN);
            }
        }

        $targetUserId = $canManageAll
            ? (array_key_exists('user_id', $data) ? $data['user_id'] : ($channel === 'WEB_PUSH' ? $user->id : null))
            : $user->id;

        $branchId = $branchContext->branchId()
            ?? ($user->branch_id ? (int) $user->branch_id : null)
            ?? (isset($data['branch_id']) ? (int) $data['branch_id'] : null);

        if ($branchId === null || $branchId <= 0 || ! Branch::query()->whereKey($branchId)->exists()) {
            return response()->json([
                'error' => 'BRANCH_REQUIRED',
                'message' => 'Cabang wajib ditentukan untuk mendaftarkan langganan notifikasi.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $subscription = NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $branchId,
            'user_id' => $targetUserId,
            'channel' => $channel,
            'target_address' => trim((string) $data['target_address']),
            'metadata_json' => $data['metadata_json'] ?? null,
            'notify_movement' => (bool) ($data['notify_movement'] ?? true),
            'notify_critical' => (bool) ($data['notify_critical'] ?? true),
            'notify_dtc' => (bool) ($data['notify_dtc'] ?? true),
            'is_active' => (bool) ($data['is_active'] ?? true),
        ]);

        return response()->json([
            'subscription' => $subscription,
        ], Response::HTTP_CREATED);
    }

    public function update(Request $request, int $id, BranchContext $branchContext): JsonResponse
    {
        $sub = $this->resolveOwnedSubscription($request, $id, $branchContext);
        if ($sub instanceof JsonResponse) {
            return $sub;
        }

        $validator = Validator::make($request->all(), [
            'notify_movement' => ['nullable', 'boolean'],
            'notify_critical' => ['nullable', 'boolean'],
            'notify_dtc' => ['nullable', 'boolean'],
            'is_active' => ['nullable', 'boolean'],
            'metadata_json' => ['nullable', 'array'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $sub->fill($validator->validated());
        $sub->save();

        return response()->json(['subscription' => $sub]);
    }

    public function destroy(Request $request, int $id, BranchContext $branchContext): JsonResponse
    {
        $sub = $this->resolveOwnedSubscription($request, $id, $branchContext);
        if ($sub instanceof JsonResponse) {
            return $sub;
        }

        $sub->delete();

        return response()->json(['status' => 'deleted']);
    }

    public function testSend(Request $request, int $id, BranchContext $branchContext): JsonResponse
    {
        $sub = $this->resolveOwnedSubscription($request, $id, $branchContext);
        if ($sub instanceof JsonResponse) {
            return $sub;
        }

        $frontendUrl = rtrim((string) config('orion.notifications.frontend_url', 'https://www.oriontelemetry.tech'), '/');
        $text = 'Uji coba notifikasi ORION berhasil dikirim ke langganan ini pada '.now('Asia/Jakarta')->format('d/m/Y H:i:s').' WIB.';
        $dedupKey = 'test:sub:'.$sub->id.':'.uniqid();

        $log = NotificationLog::withoutGlobalScopes()->create([
            'branch_id' => (int) $sub->branch_id,
            'unit_id' => 'SYSTEM',
            'subscription_id' => $sub->id,
            'channel' => (string) $sub->channel,
            'event_type' => 'TEST_NOTIFICATION',
            'dedup_key' => substr($dedupKey, 0, 128),
            'payload_summary' => $text,
            'status' => 'PENDING',
            'created_at' => now(),
        ]);

        DispatchNotificationJob::dispatch(
            $log->id,
            'ORION: Uji Coba Notifikasi',
            $text,
            "{$frontendUrl}/gcui/dashboard",
            null,
        );

        return response()->json([
            'status' => 'queued',
            'log_id' => $log->id,
        ], Response::HTTP_ACCEPTED);
    }

    public function logs(Request $request): JsonResponse
    {
        $query = NotificationLog::query()->orderByDesc('id');

        if ($request->filled('channel')) {
            $query->where('channel', strtoupper(trim((string) $request->query('channel'))));
        }
        if ($request->filled('status')) {
            $query->where('status', strtoupper(trim((string) $request->query('status'))));
        }
        if ($request->filled('event_type')) {
            $query->where('event_type', strtoupper(trim((string) $request->query('event_type'))));
        }

        $perPage = max(10, min(100, (int) $request->query('per_page', 25)));

        return response()->json($query->paginate($perPage));
    }

    private function resolveOwnedSubscription(
        Request $request,
        int $id,
        BranchContext $branchContext,
    ): NotificationSubscription|JsonResponse {
        $sub = NotificationSubscription::withoutGlobalScopes()->find($id);
        if (! $sub) {
            return response()->json([
                'error' => 'NOT_FOUND',
                'message' => 'Langganan notifikasi tidak ditemukan.',
            ], Response::HTTP_NOT_FOUND);
        }

        if ($branchContext->branchId() !== null && (int) $sub->branch_id !== (int) $branchContext->branchId()) {
            return response()->json([
                'error' => 'BRANCH_ACCESS_DENIED',
                'message' => 'Anda tidak diizinkan mengakses langganan cabang lain.',
            ], Response::HTTP_FORBIDDEN);
        }

        $canManageAll = Gate::allows('node.config.manage');
        if (! $canManageAll) {
            if ($sub->channel !== 'WEB_PUSH' || (int) $sub->user_id !== (int) $request->user()->id) {
                return response()->json([
                    'error' => 'FORBIDDEN',
                    'message' => 'Anda hanya diizinkan mengelola langganan Web Push milik sendiri.',
                ], Response::HTTP_FORBIDDEN);
            }
        }

        return $sub;
    }
}
