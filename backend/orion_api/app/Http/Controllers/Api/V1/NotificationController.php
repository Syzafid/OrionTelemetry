<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Jobs\DispatchNotificationJob;
use App\Models\Branch;
use App\Models\NotificationLog;
use App\Models\NotificationSubscription;
use App\Support\BranchContext;
use App\Support\VapidKeyHelper;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Validator;
use Symfony\Component\HttpFoundation\Response;

class NotificationController extends Controller
{
    public function config(): JsonResponse
    {
        $waDriver = strtolower(trim((string) config('orion.notifications.whatsapp.driver', 'fonnte')));
        $rawWebPushEnabled = (bool) config('orion.notifications.web_push.enabled', false);
        $vapid = VapidKeyHelper::validatePublicKey((string) config('orion.notifications.web_push.public_key', ''));

        $webPushConfigError = null;
        if ($vapid['reason'] === 'INVALID_FORMAT') {
            $webPushConfigError = 'Format kunci publik Web Push (VAPID) pada server tidak valid.';
        } elseif ($rawWebPushEnabled && $vapid['reason'] === 'MISSING') {
            $webPushConfigError = 'Kunci publik Web Push (VAPID) belum dikonfigurasi pada server.';
        }

        return response()->json([
            'alerts_enabled' => (bool) config('orion.notifications.enabled', false),
            'web_push_enabled' => $rawWebPushEnabled && $vapid['valid'],
            'telegram_enabled' => (bool) config('orion.notifications.telegram.enabled', false),
            'telegram_bot_username' => (string) config('orion.notifications.telegram.bot_username', ''),
            'vapid_public_key' => $vapid['valid'] ? $vapid['key'] : '',
            'web_push_config_error' => $webPushConfigError,
            'whatsapp' => [
                'enabled' => (bool) config('orion.notifications.whatsapp.enabled', false),
                'driver' => $waDriver,
                'configured' => $this->isWhatsAppDriverConfigured($waDriver),
            ],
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
            'channel' => ['required', 'string', 'in:WEB_PUSH,TELEGRAM,WHATSAPP,WHATSAPP_META'],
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
        $targetAddress = trim((string) $data['target_address']);

        if ($channel === 'WHATSAPP' && ! $this->isValidWhatsAppTarget($targetAddress)) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'message' => 'Format nomor WhatsApp atau ID grup tidak valid. Gunakan 08..., 628..., +628..., atau ID grup @g.us/@c.us.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        if (! $canManageAll) {
            if ($channel !== 'WEB_PUSH') {
                return response()->json([
                    'error' => 'FORBIDDEN',
                    'message' => 'Hanya Admin Cabang atau Super Admin yang dapat mendaftarkan kanal Telegram atau WhatsApp.',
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

        $metadata = is_array($data['metadata_json'] ?? null) ? $data['metadata_json'] : [];
        if ($channel === 'WEB_PUSH') {
            $rawLabel = trim((string) ($metadata['device_label'] ?? ''));
            $safeLabel = $rawLabel !== ''
                ? mb_substr(str_replace("\u{2014}", '-', $rawLabel), 0, 60)
                : $this->resolveDeviceLabel($request->userAgent());
            $metadata['device_label'] = $safeLabel;

            $existingPush = NotificationSubscription::withoutGlobalScopes()
                ->where('channel', 'WEB_PUSH')
                ->where('target_address', $targetAddress)
                ->first();

            if ($existingPush) {
                $mergedMeta = is_array($existingPush->metadata_json) ? $existingPush->metadata_json : [];
                $mergedMeta = array_merge($mergedMeta, $metadata);
                $existingPush->update([
                    'branch_id' => $branchId,
                    'user_id' => $targetUserId,
                    'metadata_json' => $mergedMeta,
                    'notify_movement' => (bool) ($data['notify_movement'] ?? true),
                    'notify_critical' => (bool) ($data['notify_critical'] ?? true),
                    'notify_dtc' => (bool) ($data['notify_dtc'] ?? true),
                    'is_active' => (bool) ($data['is_active'] ?? true),
                ]);

                return response()->json([
                    'subscription' => $existingPush->fresh(),
                    'deduplicated' => true,
                ], Response::HTTP_OK);
            }
        }

        $existingSub = $channel !== 'WEB_PUSH'
            ? NotificationSubscription::withoutGlobalScopes()
                ->where('branch_id', $branchId)
                ->where('channel', $channel)
                ->where('target_address', $targetAddress)
                ->first()
            : null;

        if ($existingSub) {
            $mergedMeta = is_array($existingSub->metadata_json) ? $existingSub->metadata_json : [];
            $mergedMeta = array_merge($mergedMeta, $metadata);
            $existingSub->update([
                'user_id' => $targetUserId,
                'metadata_json' => $mergedMeta,
                'notify_movement' => (bool) ($data['notify_movement'] ?? true),
                'notify_critical' => (bool) ($data['notify_critical'] ?? true),
                'notify_dtc' => (bool) ($data['notify_dtc'] ?? true),
                'is_active' => (bool) ($data['is_active'] ?? true),
            ]);

            return response()->json([
                'subscription' => $existingSub->fresh(),
                'deduplicated' => true,
            ], Response::HTTP_OK);
        }

        $subscription = NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $branchId,
            'user_id' => $targetUserId,
            'channel' => $channel,
            'target_address' => $targetAddress,
            'metadata_json' => $metadata !== [] ? $metadata : null,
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

        $log = $this->queueTestForSubscription($sub);

        return response()->json([
            'status' => 'queued',
            'log_id' => $log->id,
        ], Response::HTTP_ACCEPTED);
    }

    public function testChannel(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'channel' => ['nullable', 'string', 'in:WHATSAPP,TELEGRAM,WEB_PUSH,ALL'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error' => 'VALIDATION_ERROR',
                'message' => 'Kanal uji tidak valid.',
                'errors' => $validator->errors(),
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $channel = strtoupper((string) ($validator->validated()['channel'] ?? 'ALL'));
        $canManageAll = Gate::allows('node.config.manage');

        if (! $canManageAll && $channel !== 'WEB_PUSH') {
            return response()->json([
                'error' => 'FORBIDDEN',
                'message' => 'Hanya Admin Cabang atau Super Admin yang dapat menguji kanal Telegram, WhatsApp, atau semua kanal.',
            ], Response::HTTP_FORBIDDEN);
        }

        $query = NotificationSubscription::query()->where('is_active', true);
        if ($channel !== 'ALL') {
            $query->where('channel', $channel);
        }
        if (! $canManageAll) {
            $query->where('user_id', $request->user()->id);
        }

        $subs = $query->get();
        if ($subs->isEmpty()) {
            return response()->json([
                'error' => 'NO_SUBSCRIPTIONS',
                'message' => 'Belum ada penerima aktif untuk kanal yang dipilih pada cabang ini.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $logIds = [];
        foreach ($subs as $sub) {
            $logIds[] = $this->queueTestForSubscription($sub)->id;
        }

        return response()->json([
            'status' => 'queued',
            'queued' => count($logIds),
            'log_ids' => $logIds,
        ], Response::HTTP_ACCEPTED);
    }

    private function resolveDeviceLabel(?string $userAgent): string
    {
        $ua = (string) $userAgent;
        $isIos = preg_match('/iPhone|iPad|iPod/i', $ua) === 1;
        $isAndroid = preg_match('/Android/i', $ua) === 1;
        $isWindows = preg_match('/Windows/i', $ua) === 1;
        $isMac = preg_match('/Macintosh|Mac OS X/i', $ua) === 1;
        $isEdge = preg_match('/Edg\//i', $ua) === 1;
        $isFirefox = preg_match('/Firefox|FxiOS/i', $ua) === 1;
        $isChrome = preg_match('/Chrome|CriOS/i', $ua) === 1 && ! $isEdge;
        $isSafari = preg_match('/Safari/i', $ua) === 1 && ! $isChrome && ! $isEdge;

        if ($isIos) {
            return $isSafari ? 'Safari iOS' : ($isChrome ? 'Chrome iOS' : 'Perangkat iOS');
        }
        if ($isAndroid) {
            return $isFirefox ? 'Firefox Android' : ($isChrome ? 'Chrome Android' : 'Browser Android');
        }
        if ($isEdge) {
            return $isWindows ? 'Edge Windows' : 'Edge Desktop';
        }
        if ($isChrome) {
            return $isWindows ? 'Chrome Windows' : ($isMac ? 'Chrome macOS' : 'Chrome Desktop');
        }
        if ($isFirefox) {
            return 'Firefox Desktop';
        }
        if ($isSafari) {
            return 'Safari macOS';
        }

        return 'Browser PWA';
    }

    private function queueTestForSubscription(NotificationSubscription $sub): NotificationLog
    {
        $frontendUrl = rtrim((string) config('orion.notifications.frontend_url', 'https://www.oriontelemetry.tech'), '/');
        $timeWib = now('Asia/Jakarta')->format('d/m/Y H:i:s').' WIB';
        $isWhatsApp = strtoupper((string) $sub->channel) === 'WHATSAPP';
        $text = $isWhatsApp
            ? "*ORION: Uji Coba Notifikasi*\nPesan uji WhatsApp berhasil dikirim ke langganan ini pada {$timeWib}.\n_Pantau detail:_ {$frontendUrl}/gcui/dashboard"
            : "Uji coba notifikasi ORION berhasil dikirim ke langganan ini pada {$timeWib}.";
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

        $meta = [];
        if ($isWhatsApp) {
            $branch = Branch::query()->find((int) $sub->branch_id);
            $meta = [
                'template_params' => [
                    'cabang' => $branch ? "{$branch->code} ({$branch->name})" : "Cabang #{$sub->branch_id}",
                    'unit_id' => 'SYSTEM',
                    'judul' => 'ORION: Uji Coba Notifikasi',
                    'ringkasan' => "Uji coba WhatsApp pada {$timeWib}",
                    'url' => "{$frontendUrl}/gcui/dashboard",
                ],
            ];
        }

        DispatchNotificationJob::dispatch(
            $log->id,
            'ORION: Uji Coba Notifikasi',
            $text,
            "{$frontendUrl}/gcui/dashboard",
            null,
            $meta,
        );

        return $log;
    }

    private function isWhatsAppDriverConfigured(string $driver): bool
    {
        return match ($driver) {
            'fonnte' => trim((string) config('orion.notifications.whatsapp.fonnte.token', '')) !== '',
            'waha' => trim((string) config('orion.notifications.whatsapp.waha.base_url', '')) !== '',
            'meta_cloud' => trim((string) config('orion.notifications.whatsapp.meta_cloud.phone_number_id', '')) !== ''
                && trim((string) config('orion.notifications.whatsapp.meta_cloud.access_token', '')) !== '',
            default => false,
        };
    }

    private function isValidWhatsAppTarget(string $target): bool
    {
        if (preg_match('/^\+?[0-9]{9,15}$/', $target) === 1) {
            return true;
        }

        if (preg_match('/^[0-9A-Za-z._-]{6,64}@(g\.us|c\.us)$/', $target) === 1) {
            return true;
        }

        return false;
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
