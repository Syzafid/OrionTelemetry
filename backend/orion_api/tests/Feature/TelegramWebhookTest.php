<?php

namespace Tests\Feature;

use App\Contracts\TelegramTransportInterface;
use App\Models\Branch;
use App\Models\DtcEvent;
use App\Models\MovementEvent;
use App\Models\NotificationSubscription;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Log;
use Mockery;
use Tests\TestCase;

class TelegramWebhookTest extends TestCase
{
    use RefreshDatabase;

    private Branch $mdn;

    private Branch $jkt;

    private MovementEvent $mvMdn;

    private MovementEvent $mvJkt;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'orion.notifications.telegram.enabled' => true,
            'orion.notifications.telegram.bot_token' => 'test-token',
            'orion.notifications.telegram.bot_username' => 'orion_dipo_bot',
            'orion.notifications.telegram.webhook_secret' => 'valid-tg-secret',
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

        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-MDN-01',
            'branch_id' => $this->mdn->id,
            'bay' => 'A-01',
            'model' => 'MITSUBISHI XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000206',
            'color' => 'White',
            'v_bat' => 11.60,
            'in_yard' => false,
            'net_zone' => 'OFFLINE',
            'last_seen' => now()->subMinutes(10),
        ]);

        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-JKT-01',
            'branch_id' => $this->jkt->id,
            'bay' => 'B-01',
            'model' => 'MITSUBISHI PAJERO',
            'trim' => 'DAKAR',
            'vin' => 'MMBGXKS10JH000100',
            'color' => 'Black',
            'v_bat' => 12.60,
            'in_yard' => false,
            'net_zone' => 'OFFLINE',
            'last_seen' => now()->subMinutes(5),
        ]);

        $this->mvMdn = MovementEvent::withoutGlobalScopes()->create([
            'id' => 'MV-MDN-1',
            'branch_id' => $this->mdn->id,
            'unit_id' => 'MITSUBISHI-MDN-01',
            'event_type' => 'EXIT_YARD',
            'v_bat' => 12.40,
            'departed' => now()->subMinutes(10),
            'created_at' => now()->subMinutes(10),
        ]);

        $this->mvJkt = MovementEvent::withoutGlobalScopes()->create([
            'id' => 'MV-JKT-1',
            'branch_id' => $this->jkt->id,
            'unit_id' => 'MITSUBISHI-JKT-01',
            'event_type' => 'EXIT_YARD',
            'v_bat' => 12.50,
            'departed' => now()->subMinutes(5),
            'created_at' => now()->subMinutes(5),
        ]);

        NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'channel' => 'TELEGRAM',
            'target_address' => '-100111',
            'is_active' => true,
        ]);
    }

    public function test_webhook_rejects_missing_or_wrong_secret(): void
    {
        $this->postJson('/api/v1/webhooks/telegram', ['message' => ['chat' => ['id' => -100111], 'text' => '/id']])
            ->assertStatus(401);

        $this->withHeader('X-Telegram-Bot-Api-Secret-Token', 'wrong-secret')
            ->postJson('/api/v1/webhooks/telegram', ['message' => ['chat' => ['id' => -100111], 'text' => '/id']])
            ->assertStatus(401);
    }

    public function test_id_command_and_unregistered_chat_handling(): void
    {
        $sent = [];
        $tgMock = Mockery::mock(TelegramTransportInterface::class);
        $tgMock->shouldReceive('sendMessage')
            ->once()
            ->andReturnUsing(function (string $chatId, string $text) use (&$sent) {
                $sent[] = [$chatId, $text];

                return ['ok' => true, 'http_code' => 200, 'retryable' => false];
            });
        $this->app->instance(TelegramTransportInterface::class, $tgMock);

        // Unregistered chat asking `/id` receives Chat ID with zero fleet info leak
        $this->withHeader('X-Telegram-Bot-Api-Secret-Token', 'valid-tg-secret')
            ->postJson('/api/v1/webhooks/telegram', [
                'message' => ['chat' => ['id' => -999999, 'type' => 'group'], 'text' => '/id'],
            ])->assertOk();

        $this->assertCount(1, $sent);
        $this->assertStringContainsString('-999999', $sent[0][1]);
        $this->assertStringContainsString('belum terdaftar', $sent[0][1]);
        $this->assertStringNotContainsString('MITSUBISHI', $sent[0][1]);

        // Unregistered chat running `/keluar` is silently ignored
        $this->withHeader('X-Telegram-Bot-Api-Secret-Token', 'valid-tg-secret')
            ->postJson('/api/v1/webhooks/telegram', [
                'message' => ['chat' => ['id' => -999999, 'type' => 'group'], 'text' => '/keluar'],
            ])->assertOk();
    }

    public function test_commands_and_inline_callbacks_are_strictly_branch_isolated(): void
    {
        $messages = [];
        $callbacks = [];
        $tgMock = Mockery::mock(TelegramTransportInterface::class);
        $tgMock->shouldReceive('sendMessage')
            ->andReturnUsing(function (string $chatId, string $text) use (&$messages) {
                $messages[] = $text;

                return ['ok' => true, 'http_code' => 200, 'retryable' => false];
            });
        $tgMock->shouldReceive('answerCallbackQuery')
            ->andReturnUsing(function (string $id, string $text) use (&$callbacks) {
                $callbacks[] = $text;

                return ['ok' => true, 'http_code' => 200];
            });
        $tgMock->shouldReceive('editMessageReplyMarkup')
            ->andReturn(['ok' => true, 'http_code' => 200]);
        $this->app->instance(TelegramTransportInterface::class, $tgMock);

        // `/keluar` shows ONLY Medan unit
        $this->withHeader('X-Telegram-Bot-Api-Secret-Token', 'valid-tg-secret')
            ->postJson('/api/v1/webhooks/telegram', [
                'message' => ['chat' => ['id' => -100111, 'type' => 'group'], 'text' => '/keluar'],
            ])->assertOk();

        $this->assertStringContainsString('MITSUBISHI-MDN-01', $messages[0]);
        $this->assertStringNotContainsString('MITSUBISHI-JKT-01', $messages[0]);

        // `/aki` shows ONLY Medan unit with KRITIS label
        $this->withHeader('X-Telegram-Bot-Api-Secret-Token', 'valid-tg-secret')
            ->postJson('/api/v1/webhooks/telegram', [
                'message' => ['chat' => ['id' => -100111, 'type' => 'group'], 'text' => '/aki'],
            ])->assertOk();

        $this->assertStringContainsString('[KRITIS]', $messages[1]);
        $this->assertStringNotContainsString('MITSUBISHI-JKT-01', $messages[1]);

        // `/status MITSUBISHI-JKT-01` denied / not found inside Medan chat
        $this->withHeader('X-Telegram-Bot-Api-Secret-Token', 'valid-tg-secret')
            ->postJson('/api/v1/webhooks/telegram', [
                'message' => ['chat' => ['id' => -100111, 'type' => 'group'], 'text' => '/status MITSUBISHI-JKT-01'],
            ])->assertOk();

        $this->assertStringContainsString('tidak ditemukan di cabang ini', $messages[2]);

        // Inline callback for Medan movement updates tag
        $this->withHeader('X-Telegram-Bot-Api-Secret-Token', 'valid-tg-secret')
            ->postJson('/api/v1/webhooks/telegram', [
                'callback_query' => [
                    'id' => 'cb-1',
                    'data' => "tag:{$this->mvMdn->id}:TD",
                    'message' => ['chat' => ['id' => -100111], 'message_id' => 101],
                ],
            ])->assertOk();

        $this->assertSame('Test Drive', $this->mvMdn->fresh()->tag);

        // Inline callback attempting to tag Jakarta movement is blocked
        $this->withHeader('X-Telegram-Bot-Api-Secret-Token', 'valid-tg-secret')
            ->postJson('/api/v1/webhooks/telegram', [
                'callback_query' => [
                    'id' => 'cb-2',
                    'data' => "tag:{$this->mvJkt->id}:TD",
                    'message' => ['chat' => ['id' => -100111], 'message_id' => 102],
                ],
            ])->assertOk();

        $this->assertNull($this->mvJkt->fresh()->tag);
        $this->assertStringContainsString('tidak ditemukan di cabang ini', $callbacks[1]);
    }

    public function test_webhook_handles_malformed_payloads_safely_and_reads_active_dtc_events(): void
    {
        // Malformed scalar chat/message fields must return 200 ok without TypeError/500
        Log::spy();

        $this->withHeader('X-Telegram-Bot-Api-Secret-Token', 'valid-tg-secret')
            ->postJson('/api/v1/webhooks/telegram', [
                'message' => ['chat' => 'not-an-array', 'text' => '/status MITSUBISHI-MDN-01'],
            ])->assertOk()->assertJsonPath('ok', true);

        $this->withHeader('X-Telegram-Bot-Api-Secret-Token', 'valid-tg-secret')
            ->postJson('/api/v1/webhooks/telegram', [
                'callback_query' => ['id' => 'cb-bad', 'data' => 'tag:x:TD', 'message' => 'not-an-array'],
            ])->assertOk()->assertJsonPath('ok', true);

        Log::shouldHaveReceived('warning')
            ->with('Telegram webhook payload malformed or incomplete.', ['section' => 'message'])
            ->once();
        Log::shouldHaveReceived('warning')
            ->with('Telegram webhook payload malformed or incomplete.', ['section' => 'callback_query'])
            ->once();

        DtcEvent::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'unit_id' => 'MITSUBISHI-MDN-01',
            'code' => 'P0300',
            'system' => 'P',
            'severity' => 'critical',
            'status' => 'active',
            'first_seen_at' => now()->subMinutes(15),
            'last_seen_at' => now()->subMinutes(1),
            'occurrence_count' => 2,
        ]);

        $sent = [];
        $tgMock = Mockery::mock(TelegramTransportInterface::class);
        $tgMock->shouldReceive('sendMessage')
            ->once()
            ->andReturnUsing(function (string $chatId, string $text) use (&$sent) {
                $sent[] = $text;

                return ['ok' => true, 'http_code' => 200, 'retryable' => false];
            });
        $this->app->instance(TelegramTransportInterface::class, $tgMock);

        $this->withHeader('X-Telegram-Bot-Api-Secret-Token', 'valid-tg-secret')
            ->postJson('/api/v1/webhooks/telegram', [
                'message' => ['chat' => ['id' => -100111, 'type' => 'group'], 'text' => '/status MITSUBISHI-MDN-01'],
            ])->assertOk();

        $this->assertCount(1, $sent);
        $this->assertStringContainsString('DTC: P0300', $sent[0]);
    }
}
