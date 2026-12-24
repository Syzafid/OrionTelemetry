<?php

namespace Tests\Feature;

use App\Contracts\WebPushTransportInterface;
use App\Contracts\WhatsAppTransportInterface;
use App\Enums\UserRole;
use App\Events\OrionTelemetryAlertRaised;
use App\Jobs\DispatchNotificationJob;
use App\Models\Branch;
use App\Models\NodeConfig;
use App\Models\NotificationLog;
use App\Models\NotificationSubscription;
use App\Models\User;
use App\Models\Vehicle;
use App\Services\Notifications\TelegramBotClient;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;
use Mockery;
use Tests\TestCase;

class NotificationEngineTest extends TestCase
{
    use RefreshDatabase;

    private Branch $mdn;

    private Branch $jkt;

    private User $adminMdn;

    private User $techMdn;

    private string $validVapidPublic;

    private string $validVapidPrivate;

    protected function setUp(): void
    {
        parent::setUp();

        // Kunci dummy 65-byte uncompressed P-256 (awalan 0x04) deterministik tanpa butuh OPENSSL_CONF
        $rawPub = "\x04".str_repeat("\x1a", 32).str_repeat("\x2b", 32);
        $this->validVapidPublic = rtrim(strtr(base64_encode($rawPub), '+/', '-_'), '=');
        $this->validVapidPrivate = 'VAPID_PRIVATE_TEST';

        config([
            'orion.notifications.enabled' => true,
            'orion.notifications.max_age_min' => 30,
            'orion.notifications.telegram.enabled' => true,
            'orion.notifications.telegram.bot_token' => 'test-bot-token',
            'orion.notifications.telegram.bot_username' => 'orion_test_bot',
            'orion.notifications.telegram.webhook_secret' => 'super-secret-tg-key',
            'orion.notifications.web_push.enabled' => true,
            'orion.notifications.web_push.public_key' => $this->validVapidPublic,
            'orion.notifications.web_push.private_key' => $this->validVapidPrivate,
            'orion.notifications.whatsapp.enabled' => true,
            'orion.notifications.whatsapp.driver' => 'fonnte',
            'orion.notifications.whatsapp.fonnte.token' => 'secret-fonnte-token',
        ]);

        $this->mdn = Branch::create([
            'code' => 'DIPO-MDN',
            'name' => 'Mitsubishi DIPO Medan',
            'city' => 'Medan',
            'is_active' => true,
        ]);

        $this->jkt = Branch::create([
            'code' => 'DIPO-JKT',
            'name' => 'Mitsubishi DIPO Jakarta',
            'city' => 'Jakarta',
            'is_active' => true,
        ]);

        $this->adminMdn = User::create([
            'name' => 'Admin Medan',
            'email' => 'admin.mdn@orion.test',
            'password' => Hash::make('secret12345'),
            'role' => UserRole::BRANCH_ADMIN->value,
            'branch_id' => $this->mdn->id,
            'is_active' => true,
        ]);

        $this->techMdn = User::create([
            'name' => 'Tech Medan',
            'email' => 'tech.mdn@orion.test',
            'password' => Hash::make('secret12345'),
            'role' => UserRole::SERVICE_TECH->value,
            'branch_id' => $this->mdn->id,
            'is_active' => true,
        ]);

        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-MDN-01',
            'branch_id' => $this->mdn->id,
            'bay' => 'A-01',
            'model' => 'MITSUBISHI XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000206',
            'color' => 'White',
            'v_bat' => 11.40,
            'last_seq' => 600,
            'in_yard' => true,
            'last_seen' => now(),
        ]);
    }

    public function test_event_queues_matching_subscriptions_and_deduplicates(): void
    {
        Queue::fake();

        $tgSub = NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'channel' => 'TELEGRAM',
            'target_address' => '-100111222',
            'notify_movement' => true,
            'notify_critical' => true,
            'notify_dtc' => true,
            'is_active' => true,
        ]);

        $pushSub = NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'user_id' => $this->techMdn->id,
            'channel' => 'WEB_PUSH',
            'target_address' => 'https://push.example.com/sub/1',
            'notify_movement' => false,
            'notify_critical' => true,
            'notify_dtc' => false,
            'is_active' => true,
        ]);

        // Different branch subscriber must NOT receive alert
        NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->jkt->id,
            'channel' => 'TELEGRAM',
            'target_address' => '-100999888',
            'notify_movement' => true,
            'notify_critical' => true,
            'notify_dtc' => true,
            'is_active' => true,
        ]);

        OrionTelemetryAlertRaised::dispatch(
            $this->mdn->id,
            'MITSUBISHI-MDN-01',
            'EXIT_YARD',
            [
                'event_id' => 'MV-01',
                'event_epoch' => now()->getTimestamp(),
                'to_zone' => 'OFFLINE',
                'v_bat' => 12.40,
            ],
            'exit:MV-01',
        );

        // Only TELEGRAM subscriber has notify_movement = true in MDN
        Queue::assertPushed(DispatchNotificationJob::class, 1);
        $this->assertDatabaseHas('notification_logs', [
            'dedup_key' => "exit:MV-01:sub:{$tgSub->id}",
            'status' => 'PENDING',
        ]);

        // Re-dispatch identical dedup key -> no duplicate job/log
        OrionTelemetryAlertRaised::dispatch(
            $this->mdn->id,
            'MITSUBISHI-MDN-01',
            'EXIT_YARD',
            [
                'event_id' => 'MV-01',
                'event_epoch' => now()->getTimestamp(),
                'to_zone' => 'OFFLINE',
                'v_bat' => 12.40,
            ],
            'exit:MV-01',
        );
        Queue::assertPushed(DispatchNotificationJob::class, 1);

        // CRITICAL_BATTERY targets both TELEGRAM and WEB_PUSH in MDN
        OrionTelemetryAlertRaised::dispatch(
            $this->mdn->id,
            'MITSUBISHI-MDN-01',
            'CRITICAL_BATTERY',
            [
                'event_epoch' => now()->getTimestamp(),
                'v_bat' => 11.40,
                'crit_v' => 11.80,
            ],
            'crit:MDN-01:1',
        );
        Queue::assertPushed(DispatchNotificationJob::class, 3);
        $this->assertDatabaseHas('notification_logs', [
            'dedup_key' => "crit:MDN-01:1:sub:{$pushSub->id}",
        ]);
    }

    public function test_stale_event_guard_and_mass_disconnect_guard_skip_alerts(): void
    {
        Queue::fake();

        NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'channel' => 'TELEGRAM',
            'target_address' => '-100111222',
            'notify_movement' => true,
            'notify_critical' => true,
            'notify_dtc' => true,
            'is_active' => true,
        ]);

        // Stale event (> 30 minutes old) must NOT queue
        OrionTelemetryAlertRaised::dispatch(
            $this->mdn->id,
            'MITSUBISHI-MDN-01',
            'CRITICAL_BATTERY',
            [
                'event_epoch' => now()->subMinutes(45)->getTimestamp(),
                'v_bat' => 11.30,
                'crit_v' => 11.80,
            ],
            'stale:1',
        );
        Queue::assertNothingPushed();

        // Trigger Mass Disconnect Guard for MDN (2 active units both timed out)
        Vehicle::withoutGlobalScopes()->where('unit_id', 'MITSUBISHI-MDN-01')
            ->update(['last_seen' => now()->subMinutes(40), 'last_seq' => 600]);
        NodeConfig::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-MDN-01',
            'branch_id' => $this->mdn->id,
            'sleep_cfg' => 300,
            'updated_at' => now(),
        ]);

        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-MDN-02',
            'branch_id' => $this->mdn->id,
            'bay' => 'A-02',
            'model' => 'MITSUBISHI XFORCE',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000207',
            'color' => 'Gray',
            'v_bat' => 12.20,
            'last_seq' => 600,
            'in_yard' => true,
            'last_seen' => now()->subMinutes(40),
        ]);
        NodeConfig::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-MDN-02',
            'branch_id' => $this->mdn->id,
            'sleep_cfg' => 300,
            'updated_at' => now(),
        ]);

        OrionTelemetryAlertRaised::dispatch(
            $this->mdn->id,
            'MITSUBISHI-MDN-01',
            'EXIT_YARD',
            [
                'event_id' => 'MV-GUARD-01',
                'event_epoch' => now()->getTimestamp(),
                'to_zone' => 'OFFLINE',
                'v_bat' => 12.10,
            ],
            'guard:MV-01',
        );

        Queue::assertNothingPushed();
        $this->assertDatabaseHas('notification_logs', [
            'dedup_key' => 'guard:MV-01:guard',
            'status' => 'SKIPPED',
            'error_msg' => 'Mass disconnect guard active for branch',
        ]);
    }

    public function test_job_disables_subscription_on_telegram_403_and_web_push_410(): void
    {
        Http::fake([
            'https://api.telegram.org/*' => Http::response(['ok' => false, 'description' => 'Forbidden: bot was kicked'], 403),
        ]);

        $tgSub = NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'channel' => 'TELEGRAM',
            'target_address' => '-100111222',
            'is_active' => true,
        ]);
        $tgLog = NotificationLog::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'unit_id' => 'MITSUBISHI-MDN-01',
            'subscription_id' => $tgSub->id,
            'channel' => 'TELEGRAM',
            'event_type' => 'CRITICAL_BATTERY',
            'dedup_key' => 'job:tg:403',
            'payload_summary' => 'Test',
            'status' => 'PENDING',
            'created_at' => now(),
        ]);

        $pushMock = Mockery::mock(WebPushTransportInterface::class);
        $pushMock->shouldReceive('send')
            ->once()
            ->andReturn([
                'ok' => false,
                'http_code' => 410,
                'expired' => true,
                'retryable' => false,
                'error' => '410 Gone',
            ]);

        (new DispatchNotificationJob($tgLog->id, 'Alert', 'Test text', 'https://example.com'))
            ->handle(app(TelegramBotClient::class), $pushMock, app(WhatsAppTransportInterface::class));

        $this->assertFalse($tgSub->fresh()->is_active);
        $this->assertSame('FAILED', $tgLog->fresh()->status);
        $this->assertSame(403, $tgLog->fresh()->http_code);

        $pushSub = NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'user_id' => $this->techMdn->id,
            'channel' => 'WEB_PUSH',
            'target_address' => 'https://push.example.com/expired',
            'metadata_json' => ['keys' => ['p256dh' => 'abc', 'auth' => 'def']],
            'is_active' => true,
        ]);
        $pushLog = NotificationLog::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'unit_id' => 'MITSUBISHI-MDN-01',
            'subscription_id' => $pushSub->id,
            'channel' => 'WEB_PUSH',
            'event_type' => 'CRITICAL_BATTERY',
            'dedup_key' => 'job:push:410',
            'payload_summary' => 'Test push',
            'status' => 'PENDING',
            'created_at' => now(),
        ]);

        (new DispatchNotificationJob($pushLog->id, 'Alert', 'Push text', 'https://example.com'))
            ->handle(app(TelegramBotClient::class), $pushMock, app(WhatsAppTransportInterface::class));

        $this->assertFalse($pushSub->fresh()->is_active);
        $this->assertSame('FAILED', $pushLog->fresh()->status);
        $this->assertSame(410, $pushLog->fresh()->http_code);
    }

    public function test_notification_controller_hides_secrets_and_enforces_rbac(): void
    {
        Sanctum::actingAs($this->techMdn);

        // GET /config never leaks secrets
        $cfgRes = $this->getJson('/api/v1/notifications/config');
        $cfgRes->assertOk()
            ->assertJsonPath('alerts_enabled', true)
            ->assertJsonPath('web_push_enabled', true)
            ->assertJsonPath('vapid_public_key', $this->validVapidPublic)
            ->assertJsonPath('web_push_config_error', null)
            ->assertJsonMissingPath('bot_token')
            ->assertJsonMissingPath('webhook_secret')
            ->assertJsonMissingPath('vapid_private_key');
        $this->assertStringNotContainsString('test-bot-token', (string) $cfgRes->getContent());
        $this->assertStringNotContainsString('super-secret-tg-key', (string) $cfgRes->getContent());
        $this->assertStringNotContainsString($this->validVapidPrivate, (string) $cfgRes->getContent());
        $this->assertStringNotContainsString('secret-fonnte-token', (string) $cfgRes->getContent());
        $cfgRes->assertJsonPath('whatsapp.enabled', true)
            ->assertJsonPath('whatsapp.driver', 'fonnte')
            ->assertJsonPath('whatsapp.configured', true);

        // SERVICE_TECH can register own WEB_PUSH
        $this->postJson('/api/v1/notifications/subscriptions', [
            'channel' => 'WEB_PUSH',
            'target_address' => 'https://push.example.com/tech1',
            'metadata_json' => ['keys' => ['p256dh' => 'p', 'auth' => 'a']],
        ])->assertStatus(201);

        // SERVICE_TECH denied TELEGRAM registration and /logs
        $this->postJson('/api/v1/notifications/subscriptions', [
            'channel' => 'TELEGRAM',
            'target_address' => '-100555666',
        ])->assertStatus(403);

        $this->getJson('/api/v1/notifications/logs')->assertStatus(403);

        // BRANCH_ADMIN allowed TELEGRAM registration and /logs
        Sanctum::actingAs($this->adminMdn);
        $this->postJson('/api/v1/notifications/subscriptions', [
            'channel' => 'TELEGRAM',
            'target_address' => '-100555666',
        ])->assertStatus(201);

        $this->getJson('/api/v1/notifications/logs')->assertOk();
    }

    public function test_alert_message_formatter_builds_metric_deep_links(): void
    {
        config(['orion.notifications.frontend_url' => 'https://www.oriontelemetry.tech']);
        $formatter = app(\App\Services\Notifications\AlertMessageFormatter::class);

        $crit = $formatter->format($this->mdn->id, 'MITSUBISHI-MDN-01', 'CRITICAL_BATTERY', [
            'v_bat' => 11.40,
            'crit_v' => 11.80,
        ]);
        $this->assertSame(
            'https://www.oriontelemetry.tech/gcui/dashboard?module=diagnostics&unit=MITSUBISHI-MDN-01&metric=v_bat&compare=ecu_v',
            $crit['url']
        );

        $dtc = $formatter->format($this->mdn->id, 'MITSUBISHI-MDN-01', 'DTC_ALERT', [
            'dtc_cnt' => 1,
            'dtc' => 'P0133',
            'v_bat' => 14.10,
        ]);
        $this->assertSame(
            'https://www.oriontelemetry.tech/gcui/dashboard?module=diagnostics&unit=MITSUBISHI-MDN-01&metric=rpm',
            $dtc['url']
        );

        $exit = $formatter->format($this->mdn->id, 'MITSUBISHI-MDN-01', 'EXIT_YARD', [
            'event_id' => 'MV-99',
            'to_zone' => 'OFFLINE',
            'v_bat' => 12.50,
        ]);
        $this->assertSame(
            'https://www.oriontelemetry.tech/gcui/dashboard?unit=MITSUBISHI-MDN-01',
            $exit['url']
        );
    }

    public function test_whatsapp_subscription_delivery_test_endpoint_and_branch_isolation(): void
    {
        Queue::fake();

        // SERVICE_TECH cannot register WHATSAPP
        Sanctum::actingAs($this->techMdn);
        $this->postJson('/api/v1/notifications/subscriptions', [
            'channel' => 'WHATSAPP',
            'target_address' => '081234567890',
        ])->assertStatus(403);

        // BRANCH_ADMIN rejects invalid WhatsApp target format
        Sanctum::actingAs($this->adminMdn);
        $this->postJson('/api/v1/notifications/subscriptions', [
            'channel' => 'WHATSAPP',
            'target_address' => 'invalid-wa-target',
        ])->assertStatus(422);

        // Register valid WHATSAPP subscriber in MDN
        $createRes = $this->postJson('/api/v1/notifications/subscriptions', [
            'channel' => 'WHATSAPP',
            'target_address' => '081234567890',
            'metadata_json' => ['label' => 'PIC PDI Medan'],
            'notify_movement' => true,
            'notify_critical' => true,
            'notify_dtc' => true,
        ])->assertStatus(201);

        $waSubId = (int) $createRes->json('subscription.id');

        // Subscriber in another branch must NOT receive MDN events
        NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->jkt->id,
            'channel' => 'WHATSAPP',
            'target_address' => '628999999999',
            'notify_movement' => true,
            'notify_critical' => true,
            'notify_dtc' => true,
            'is_active' => true,
        ]);

        OrionTelemetryAlertRaised::dispatch(
            $this->mdn->id,
            'MITSUBISHI-MDN-01',
            'CRITICAL_BATTERY',
            [
                'event_epoch' => now()->getTimestamp(),
                'v_bat' => 11.40,
                'crit_v' => 11.80,
            ],
            'wa:crit:1',
        );

        Queue::assertPushed(DispatchNotificationJob::class, 1);
        $this->assertDatabaseHas('notification_logs', [
            'branch_id' => $this->mdn->id,
            'subscription_id' => $waSubId,
            'channel' => 'WHATSAPP',
            'dedup_key' => "wa:crit:1:sub:{$waSubId}",
            'status' => 'PENDING',
        ]);

        // Run job end-to-end against faked Fonnte transport
        Http::fake([
            'https://api.fonnte.com/send' => Http::response(['status' => true, 'id' => ['fn-99']], 200),
        ]);

        $waLog = NotificationLog::withoutGlobalScopes()
            ->where('dedup_key', "wa:crit:1:sub:{$waSubId}")
            ->firstOrFail();

        (new DispatchNotificationJob(
            $waLog->id,
            'ORION: Aki Kritis',
            "*ORION: Aki Kritis*\nUnit: MITSUBISHI-MDN-01",
            'https://www.oriontelemetry.tech/gcui/dashboard?unit=MITSUBISHI-MDN-01',
        ))->handle(
            app(TelegramBotClient::class),
            Mockery::mock(WebPushTransportInterface::class),
            app(WhatsAppTransportInterface::class),
        );

        $this->assertSame('SENT', $waLog->fresh()->status);
        $this->assertSame(200, $waLog->fresh()->http_code);

        // POST /api/v1/notifications/test queues WHATSAPP test only for MDN branch
        $this->postJson('/api/v1/notifications/test', ['channel' => 'WHATSAPP'])
            ->assertStatus(202)
            ->assertJsonPath('status', 'queued')
            ->assertJsonPath('queued', 1);

        // Filter logs by channel=WHATSAPP returns only WHATSAPP records in MDN
        $logsRes = $this->getJson('/api/v1/notifications/logs?channel=WHATSAPP')->assertOk();
        $this->assertSame(2, $logsRes->json('total'));
    }

    public function test_web_push_store_deduplicates_endpoint_stores_device_label_and_broadcasts_own_devices(): void
    {
        Queue::fake();

        Sanctum::actingAs($this->techMdn);

        $desktopEndpoint = 'https://fcm.googleapis.com/fcm/send/device-desktop-001';
        $mobileEndpoint = 'https://web.push.apple.com/device-mobile-002';

        // Register Desktop twice -> deduplicated into 1 row, updated label preserved
        $firstRes = $this->withHeader('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/131.0')
            ->postJson('/api/v1/notifications/subscriptions', [
                'channel' => 'WEB_PUSH',
                'target_address' => $desktopEndpoint,
                'metadata_json' => ['keys' => ['p256dh' => 'p1', 'auth' => 'a1']],
            ])
            ->assertStatus(201);

        $firstId = (int) $firstRes->json('subscription.id');
        $this->assertSame('Edge Windows', $firstRes->json('subscription.metadata_json.device_label'));

        $secondRes = $this->postJson('/api/v1/notifications/subscriptions', [
            'channel' => 'WEB_PUSH',
            'target_address' => $desktopEndpoint,
            'metadata_json' => [
                'keys' => ['p256dh' => 'p1', 'auth' => 'a1'],
                'device_label' => 'Edge Windows Kerja',
            ],
        ])->assertOk()->assertJsonPath('deduplicated', true);

        $this->assertSame($firstId, (int) $secondRes->json('subscription.id'));
        $this->assertSame('Edge Windows Kerja', $secondRes->json('subscription.metadata_json.device_label'));

        // Register Mobile device for same user -> separate row (multi-device intact)
        $this->postJson('/api/v1/notifications/subscriptions', [
            'channel' => 'WEB_PUSH',
            'target_address' => $mobileEndpoint,
            'metadata_json' => [
                'keys' => ['p256dh' => 'p2', 'auth' => 'a2'],
                'device_label' => 'Safari iOS PWA',
            ],
        ])->assertStatus(201);

        // Register another user's device in same branch (must NOT be hit by techMdn's self test)
        NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'user_id' => $this->adminMdn->id,
            'channel' => 'WEB_PUSH',
            'target_address' => 'https://fcm.googleapis.com/fcm/send/admin-device-003',
            'metadata_json' => ['device_label' => 'Chrome Desktop Admin'],
            'is_active' => true,
        ]);

        // SERVICE_TECH cannot test TELEGRAM/WHATSAPP/ALL
        $this->postJson('/api/v1/notifications/test', ['channel' => 'TELEGRAM'])->assertStatus(403);
        $this->postJson('/api/v1/notifications/test', ['channel' => 'ALL'])->assertStatus(403);

        // SERVICE_TECH CAN broadcast WEB_PUSH test to ALL of their own devices (2 devices)
        $this->postJson('/api/v1/notifications/test', ['channel' => 'WEB_PUSH'])
            ->assertStatus(202)
            ->assertJsonPath('queued', 2);

        $this->assertSame(
            2,
            NotificationSubscription::withoutGlobalScopes()
                ->where('channel', 'WEB_PUSH')
                ->where('user_id', $this->techMdn->id)
                ->count()
        );
    }

    public function test_notification_config_normalizes_and_rejects_invalid_vapid_public_key(): void
    {
        Sanctum::actingAs($this->adminMdn);

        // Wrapped quotes + whitespace/newlines are cleaned to canonical Base64URL
        $half = intdiv(strlen($this->validVapidPublic), 2);
        $dirtyValid = '  "'.substr($this->validVapidPublic, 0, $half)."\r\n ".substr($this->validVapidPublic, $half)."\"  \n";
        config(['orion.notifications.web_push.public_key' => $dirtyValid]);

        $this->getJson('/api/v1/notifications/config')
            ->assertOk()
            ->assertJsonPath('web_push_enabled', true)
            ->assertJsonPath('vapid_public_key', $this->validVapidPublic)
            ->assertJsonPath('web_push_config_error', null);

        // Empty key disables Web Push cleanly with actionable message
        config(['orion.notifications.web_push.public_key' => '   ']);
        $this->getJson('/api/v1/notifications/config')
            ->assertOk()
            ->assertJsonPath('web_push_enabled', false)
            ->assertJsonPath('vapid_public_key', '')
            ->assertJsonPath('web_push_config_error', 'Kunci publik Web Push (VAPID) belum dikonfigurasi pada server.');

        // PEM or corrupted string never gets sent to browser atob()
        config(['orion.notifications.web_push.public_key' => "-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE\n-----END PUBLIC KEY-----"]);
        $this->getJson('/api/v1/notifications/config')
            ->assertOk()
            ->assertJsonPath('web_push_enabled', false)
            ->assertJsonPath('vapid_public_key', '')
            ->assertJsonPath('web_push_config_error', 'Format kunci publik Web Push (VAPID) pada server tidak valid.');

        // Valid Base64URL but wrong raw byte length (not 65-byte P-256)
        config(['orion.notifications.web_push.public_key' => 'SGVsbG8']);
        $this->getJson('/api/v1/notifications/config')
            ->assertOk()
            ->assertJsonPath('web_push_enabled', false)
            ->assertJsonPath('vapid_public_key', '')
            ->assertJsonPath('web_push_config_error', 'Format kunci publik Web Push (VAPID) pada server tidak valid.');
    }
}
