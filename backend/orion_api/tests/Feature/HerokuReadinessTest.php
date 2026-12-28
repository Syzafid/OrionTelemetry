<?php

namespace Tests\Feature;

use App\Contracts\TelegramTransportInterface;
use App\Contracts\WebPushTransportInterface;
use App\Contracts\WhatsAppTransportInterface;
use App\Jobs\DispatchNotificationJob;
use App\Models\Branch;
use App\Models\DeviceCredential;
use App\Models\DtcEvent;
use App\Models\NodeConfig;
use App\Models\NotificationLog;
use App\Models\NotificationSubscription;
use App\Models\SystemEvent;
use App\Models\TelemetryLog;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use Mockery;
use RuntimeException;
use Tests\TestCase;

class HerokuReadinessTest extends TestCase
{
    use RefreshDatabase;

    private Branch $branch;

    private Vehicle $vehicle;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'orion.notifications.enabled' => true,
            'orion.notifications.telegram.enabled' => true,
            'orion.notifications.web_push.enabled' => true,
            'orion.notifications.sync_timeout_sec' => 3,
        ]);

        $this->branch = Branch::create([
            'code' => 'DIPO-SMR',
            'name' => 'Mitsubishi DIPO SM Raja',
            'city' => 'Medan',
            'is_active' => true,
        ]);

        $this->vehicle = Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-STOCK-01',
            'branch_id' => $this->branch->id,
            'bay' => 'A-01',
            'model' => 'MITSUBISHI XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000206',
            'color' => 'White',
            'v_bat' => 12.40,
            'last_seq' => 10,
            'in_yard' => true,
            'last_seen' => now(),
        ]);
    }

    public function test_mysql_config_reads_jawsdb_url_and_defaults_jakarta_offset(): void
    {
        $dummyUrl = 'mysql://u:p@127.0.0.1:3306/orion_jaws';
        putenv("JAWSDB_URL={$dummyUrl}");
        $_ENV['JAWSDB_URL'] = $dummyUrl;

        try {
            $dbConfig = require base_path('config/database.php');
            $this->assertSame($dummyUrl, $dbConfig['connections']['mysql']['url']);
            $this->assertSame('+07:00', $dbConfig['connections']['mysql']['timezone']);
        } finally {
            putenv('JAWSDB_URL');
            unset($_ENV['JAWSDB_URL']);
        }
    }

    public function test_sync_queue_logs_failed_without_throwing_on_retryable_error(): void
    {
        config(['queue.default' => 'sync']);

        $tgSub = NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->branch->id,
            'channel' => 'TELEGRAM',
            'target_address' => '-100123456',
            'is_active' => true,
        ]);
        $tgLog = NotificationLog::withoutGlobalScopes()->create([
            'branch_id' => $this->branch->id,
            'unit_id' => $this->vehicle->unit_id,
            'subscription_id' => $tgSub->id,
            'channel' => 'TELEGRAM',
            'event_type' => 'CRITICAL_BATTERY',
            'dedup_key' => 'sync:tg:503',
            'payload_summary' => 'Test sync TG',
            'status' => 'PENDING',
            'created_at' => now(),
        ]);

        $tgMock = Mockery::mock(TelegramTransportInterface::class);
        $tgMock->shouldReceive('sendMessage')->once()->andReturn([
            'ok' => false,
            'http_code' => 503,
            'message_id' => null,
            'error' => 'Telegram upstream timeout',
            'retryable' => true,
        ]);

        $pushMock = Mockery::mock(WebPushTransportInterface::class);
        $pushMock->shouldReceive('send')->once()->andReturn([
            'ok' => false,
            'http_code' => 503,
            'expired' => false,
            'retryable' => true,
            'error' => 'Push endpoint unavailable',
        ]);

        $waMock = Mockery::mock(WhatsAppTransportInterface::class);

        // Tidak boleh melempar RuntimeException saat mode sync
        (new DispatchNotificationJob($tgLog->id, 'Alert', 'Sync TG', 'https://example.com'))
            ->handle($tgMock, $pushMock, $waMock);

        $this->assertSame('FAILED', $tgLog->fresh()->status);
        $this->assertSame(503, $tgLog->fresh()->http_code);

        $pushSub = NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->branch->id,
            'channel' => 'WEB_PUSH',
            'target_address' => 'https://push.example.com/sync-test',
            'metadata_json' => ['keys' => ['p256dh' => 'k', 'auth' => 'a']],
            'is_active' => true,
        ]);
        $pushLog = NotificationLog::withoutGlobalScopes()->create([
            'branch_id' => $this->branch->id,
            'unit_id' => $this->vehicle->unit_id,
            'subscription_id' => $pushSub->id,
            'channel' => 'WEB_PUSH',
            'event_type' => 'CRITICAL_BATTERY',
            'dedup_key' => 'sync:push:503',
            'payload_summary' => 'Test sync push',
            'status' => 'PENDING',
            'created_at' => now(),
        ]);

        (new DispatchNotificationJob($pushLog->id, 'Alert', 'Sync Push', 'https://example.com'))
            ->handle($tgMock, $pushMock, $waMock);

        $this->assertSame('FAILED', $pushLog->fresh()->status);
        $this->assertSame(503, $pushLog->fresh()->http_code);
    }

    public function test_database_queue_still_throws_on_retryable_error(): void
    {
        config(['queue.default' => 'database']);

        $tgSub = NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->branch->id,
            'channel' => 'TELEGRAM',
            'target_address' => '-100123456',
            'is_active' => true,
        ]);
        $tgLog = NotificationLog::withoutGlobalScopes()->create([
            'branch_id' => $this->branch->id,
            'unit_id' => $this->vehicle->unit_id,
            'subscription_id' => $tgSub->id,
            'channel' => 'TELEGRAM',
            'event_type' => 'CRITICAL_BATTERY',
            'dedup_key' => 'db:tg:503',
            'payload_summary' => 'Test DB retry',
            'status' => 'PENDING',
            'created_at' => now(),
        ]);

        $tgMock = Mockery::mock(TelegramTransportInterface::class);
        $tgMock->shouldReceive('sendMessage')->once()->andReturn([
            'ok' => false,
            'http_code' => 503,
            'message_id' => null,
            'error' => 'Temporary outage',
            'retryable' => true,
        ]);

        $this->expectException(RuntimeException::class);

        (new DispatchNotificationJob($tgLog->id, 'Alert', 'DB TG', 'https://example.com'))
            ->handle(
                $tgMock,
                Mockery::mock(WebPushTransportInterface::class),
                Mockery::mock(WhatsAppTransportInterface::class),
            );
    }

    public function test_orion_prune_dry_run_and_actual_pruning_with_row_cap(): void
    {
        config(['cache.default' => 'database']);

        // 2 telemetri lama (> 7 hari) + 5 telemetri baru
        for ($i = 1; $i <= 2; $i++) {
            TelemetryLog::withoutGlobalScopes()->create([
                'branch_id' => $this->branch->id,
                'unit_id' => $this->vehicle->unit_id,
                'seq' => $i,
                'boot' => 1,
                'ts_epoch' => now()->subDays(10)->getTimestamp() + $i,
                'v_bat' => 12.20,
                'adc_raw_mv' => 2550,
                'created_at' => now()->subDays(10),
            ]);
        }
        for ($i = 3; $i <= 7; $i++) {
            TelemetryLog::withoutGlobalScopes()->create([
                'branch_id' => $this->branch->id,
                'unit_id' => $this->vehicle->unit_id,
                'seq' => $i,
                'boot' => 1,
                'ts_epoch' => now()->subHours(10 - $i)->getTimestamp(),
                'v_bat' => 12.50,
                'adc_raw_mv' => 2600,
                'created_at' => now()->subHours(10 - $i),
            ]);
        }

        // notification_logs: 1 lama, 1 baru
        NotificationLog::withoutGlobalScopes()->create([
            'branch_id' => $this->branch->id,
            'unit_id' => $this->vehicle->unit_id,
            'channel' => 'TELEGRAM',
            'event_type' => 'CRITICAL_BATTERY',
            'dedup_key' => 'prune:notif:old',
            'payload_summary' => 'old',
            'status' => 'SENT',
            'created_at' => now()->subDays(20),
        ]);
        NotificationLog::withoutGlobalScopes()->create([
            'branch_id' => $this->branch->id,
            'unit_id' => $this->vehicle->unit_id,
            'channel' => 'TELEGRAM',
            'event_type' => 'CRITICAL_BATTERY',
            'dedup_key' => 'prune:notif:new',
            'payload_summary' => 'new',
            'status' => 'SENT',
            'created_at' => now()->subDay(),
        ]);

        // system_events: 1 lama, 1 baru
        SystemEvent::withoutGlobalScopes()->create([
            'branch_id' => $this->branch->id,
            'unit_id' => $this->vehicle->unit_id,
            'event_type' => 'CONFIG_UPDATE',
            'severity' => 'INFO',
            'message' => 'old event',
            'created_at' => now()->subDays(45),
        ]);
        SystemEvent::withoutGlobalScopes()->create([
            'branch_id' => $this->branch->id,
            'unit_id' => $this->vehicle->unit_id,
            'event_type' => 'CONFIG_UPDATE',
            'severity' => 'INFO',
            'message' => 'new event',
            'created_at' => now()->subDays(2),
        ]);

        // failed_jobs: 1 lama, 1 baru
        DB::table('failed_jobs')->insert([
            [
                'uuid' => (string) Str::uuid(),
                'connection' => 'database',
                'queue' => 'default',
                'payload' => '{}',
                'exception' => 'old error',
                'failed_at' => now()->subHours(200),
            ],
            [
                'uuid' => (string) Str::uuid(),
                'connection' => 'database',
                'queue' => 'default',
                'payload' => '{}',
                'exception' => 'new error',
                'failed_at' => now()->subHours(2),
            ],
        ]);

        // personal_access_tokens: 1 kedaluwarsa, 1 aktif
        $user = User::create([
            'name' => 'Test Prune',
            'email' => 'prune@orion.test',
            'password' => Hash::make('secret12345'),
            'role' => 'BRANCH_ADMIN',
            'branch_id' => $this->branch->id,
            'is_active' => true,
        ]);
        DB::table('personal_access_tokens')->insert([
            [
                'tokenable_type' => User::class,
                'tokenable_id' => $user->id,
                'name' => 'expired',
                'token' => hash('sha256', 'tok-expired'),
                'abilities' => '["*"]',
                'expires_at' => now()->subHour(),
                'created_at' => now()->subDay(),
                'updated_at' => now()->subDay(),
            ],
            [
                'tokenable_type' => User::class,
                'tokenable_id' => $user->id,
                'name' => 'active',
                'token' => hash('sha256', 'tok-active'),
                'abilities' => '["*"]',
                'expires_at' => now()->addDay(),
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // cache: 1 kedaluwarsa, 1 aktif
        DB::table('cache')->insert([
            ['key' => 'expired_key', 'value' => 'old', 'expiration' => now()->subMinutes(5)->getTimestamp()],
            ['key' => 'fresh_key', 'value' => 'new', 'expiration' => now()->addMinutes(10)->getTimestamp()],
        ]);

        // Kredensial perangkat aktif, konfigurasi node, dan histori DTC tidak boleh tersentuh
        DeviceCredential::withoutGlobalScopes()->create([
            'unit_id' => $this->vehicle->unit_id,
            'branch_id' => $this->branch->id,
            'token_hash' => hash('sha256', 'orion_dev_preserve_me'),
            'label' => 'Dongle Aktif',
        ]);
        NodeConfig::withoutGlobalScopes()->updateOrCreate(
            ['unit_id' => $this->vehicle->unit_id],
            [
                'branch_id' => $this->branch->id,
                'crit_v' => 11.80,
                'cal_slope' => 0.005412,
                'cal_offset' => 0.069,
                'sleep_cfg' => '6 Hours',
                'deep_sleep_enabled' => false,
                'pending_ack' => false,
            ],
        );
        DtcEvent::withoutGlobalScopes()->create([
            'branch_id' => $this->branch->id,
            'unit_id' => $this->vehicle->unit_id,
            'code' => 'P0300',
            'system' => 'P',
            'severity' => 'critical',
            'status' => 'active',
            'first_seen_at' => now()->subDays(40),
            'last_seen_at' => now()->subDays(40),
            'occurrence_count' => 1,
        ]);

        // 1) --dry-run tidak menghapus apa pun
        $this->artisan('orion:prune --telemetry-days=7 --max-telemetry-rows=3 --notif-days=14 --event-days=30 --failed-hours=168 --dry-run')
            ->assertExitCode(0)
            ->expectsOutputToContain('[DRY-RUN]')
            ->expectsOutputToContain('telemetry_logs (umur > 7 hari): 2 akan dihapus')
            ->expectsOutputToContain('telemetry_logs (rem batas 3 baris): 2 akan dihapus');

        $this->assertSame(7, TelemetryLog::withoutGlobalScopes()->count());
        $this->assertSame(2, NotificationLog::withoutGlobalScopes()->count());
        $this->assertSame(2, SystemEvent::withoutGlobalScopes()->count());
        $this->assertSame(2, DB::table('failed_jobs')->count());
        $this->assertSame(2, DB::table('personal_access_tokens')->count());
        $this->assertSame(2, DB::table('cache')->count());

        // 2) Eksekusi nyata memangkas umur + rem batas keras 3 baris terbaru (seq 5, 6, 7)
        $this->artisan('orion:prune --telemetry-days=7 --max-telemetry-rows=3 --notif-days=14 --event-days=30 --failed-hours=168')
            ->assertExitCode(0)
            ->expectsOutputToContain('dihapus');

        $keptSeqs = TelemetryLog::withoutGlobalScopes()->orderBy('seq')->pluck('seq')->all();
        $this->assertSame([5, 6, 7], $keptSeqs);
        $this->assertSame(1, NotificationLog::withoutGlobalScopes()->count());
        $this->assertSame(1, SystemEvent::withoutGlobalScopes()->count());
        $this->assertSame(1, DB::table('failed_jobs')->count());
        $this->assertSame(1, DB::table('personal_access_tokens')->count());
        $this->assertSame(1, DB::table('cache')->count());
        $this->assertSame(1, DeviceCredential::withoutGlobalScopes()->count());
        $this->assertSame(1, NodeConfig::withoutGlobalScopes()->where('unit_id', $this->vehicle->unit_id)->count());
        $this->assertSame(1, DtcEvent::withoutGlobalScopes()->count());
    }

    public function test_prune_command_preserves_old_notification_subscriptions(): void
    {
        $oldDate = now()->subDays(75);
        $webPushSub = NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->branch->id,
            'channel' => 'WEB_PUSH',
            'target_address' => 'https://fcm.googleapis.com/fcm/send/preserve-test',
            'is_active' => true,
            'created_at' => $oldDate,
            'updated_at' => $oldDate,
        ]);
        $telegramSub = NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->branch->id,
            'channel' => 'TELEGRAM',
            'target_address' => '-100999888777',
            'is_active' => true,
            'created_at' => $oldDate,
            'updated_at' => $oldDate,
        ]);
        DB::table('notification_subscriptions')
            ->whereIn('id', [$webPushSub->id, $telegramSub->id])
            ->update(['created_at' => $oldDate, 'updated_at' => $oldDate]);

        $this->artisan('orion:prune --telemetry-days=7 --max-telemetry-rows=10 --notif-days=14 --event-days=30 --failed-hours=168')
            ->assertExitCode(0);

        $this->assertDatabaseHas('notification_subscriptions', [
            'id' => $webPushSub->id,
            'channel' => 'WEB_PUSH',
            'is_active' => 1,
        ]);
        $this->assertDatabaseHas('notification_subscriptions', [
            'id' => $telegramSub->id,
            'channel' => 'TELEGRAM',
            'is_active' => 1,
        ]);
    }

    public function test_trust_proxies_reads_forwarded_https_and_client_ip(): void
    {
        Route::get('/api/v1/_proxy_probe', function () {
            $req = request();

            return response()->json([
                'secure' => $req->isSecure(),
                'scheme' => $req->getScheme(),
                'ip' => $req->ip(),
            ]);
        });

        $this->withHeaders([
            'X-Forwarded-Proto' => 'https',
            'X-Forwarded-For' => '203.0.113.42',
            'X-Forwarded-Port' => '443',
        ])->getJson('/api/v1/_proxy_probe')
            ->assertOk()
            ->assertJsonPath('secure', true)
            ->assertJsonPath('scheme', 'https')
            ->assertJsonPath('ip', '203.0.113.42');
    }
}
