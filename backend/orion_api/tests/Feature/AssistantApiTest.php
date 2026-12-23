<?php

namespace Tests\Feature;

use App\Contracts\TelegramTransportInterface;
use App\Enums\UserRole;
use App\Models\Branch;
use App\Models\NotificationSubscription;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Mockery;
use Tests\TestCase;

class AssistantApiTest extends TestCase
{
    use RefreshDatabase;

    private Branch $mdn;

    private Branch $jkt;

    private User $adminMdn;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'orion.assistant.enabled' => true,
            'orion.assistant.gemini.api_key' => 'SECRET_GEMINI_KEY_ABC',
            'orion.assistant.gemini.model' => 'gemini-2.5-flash-lite',
            'orion.assistant.groq.api_key' => 'SECRET_GROQ_KEY_XYZ',
            'orion.assistant.groq.model' => 'llama-3.3-70b-versatile',
            'orion.notifications.telegram.enabled' => true,
            'orion.notifications.telegram.bot_token' => 'tg-token',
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

        $this->adminMdn = User::create([
            'name' => 'Admin Medan',
            'email' => 'admin.mdn@orion.test',
            'password' => Hash::make('secret12345'),
            'role' => UserRole::BRANCH_ADMIN->value,
            'branch_id' => $this->mdn->id,
            'is_active' => true,
        ]);

        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-MDN-OUT',
            'branch_id' => $this->mdn->id,
            'bay' => 'A-01',
            'model' => 'MITSUBISHI XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000206',
            'color' => 'White',
            'v_bat' => 12.20,
            'in_yard' => false,
            'last_seen' => now()->subMinutes(12),
        ]);

        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-JKT-SECRET',
            'branch_id' => $this->jkt->id,
            'bay' => 'B-99',
            'model' => 'MITSUBISHI PAJERO',
            'trim' => 'DAKAR',
            'vin' => 'MMBGXKS10JH999999',
            'color' => 'Black',
            'v_bat' => 11.40,
            'in_yard' => false,
            'last_seen' => now()->subMinutes(5),
        ]);
    }

    public function test_status_endpoint_never_leaks_api_keys(): void
    {
        Sanctum::actingAs($this->adminMdn);

        $res = $this->getJson('/api/v1/assistant/status');
        $res->assertOk()
            ->assertJsonPath('enabled', true)
            ->assertJsonPath('provider_configured', 'gemini')
            ->assertJsonPath('model', 'gemini-2.5-flash-lite');

        $raw = (string) $res->getContent();
        $this->assertStringNotContainsString('SECRET_GEMINI_KEY_ABC', $raw);
        $this->assertStringNotContainsString('SECRET_GROQ_KEY_XYZ', $raw);
    }

    public function test_gemini_two_step_tool_calling_isolates_branch_data(): void
    {
        $capturedRequests = [];

        Http::fake(function ($request) use (&$capturedRequests) {
            $capturedRequests[] = $request->data();

            // Round 1: Gemini asks for `get_units_outside_yard`
            if (count($capturedRequests) === 1) {
                return Http::response([
                    'candidates' => [[
                        'content' => [
                            'role' => 'model',
                            'parts' => [[
                                'functionCall' => [
                                    'name' => 'get_units_outside_yard',
                                    'args' => ['limit' => 10],
                                ],
                            ]],
                        ],
                    ]],
                ], 200);
            }

            // Round 2: Gemini returns final text answer
            return Http::response([
                'candidates' => [[
                    'content' => [
                        'role' => 'model',
                        'parts' => [[
                            'text' => 'Saat ini 1 unit berada di luar yard: MITSUBISHI-MDN-OUT (Bay A-01).',
                        ]],
                    ],
                ]],
            ], 200);
        });

        Sanctum::actingAs($this->adminMdn);
        $res = $this->postJson('/api/v1/assistant/chat', [
            'message' => 'Mobil mana saja yang sedang di luar yard?',
        ]);

        $res->assertOk()
            ->assertJsonPath('provider', 'gemini')
            ->assertJsonPath('tools_used.0', 'get_units_outside_yard')
            ->assertJsonPath('branch_scope', 'DIPO-MDN (Mitsubishi DIPO Medan)');

        $this->assertCount(2, $capturedRequests);
        $round2PayloadJson = json_encode($capturedRequests[1]) ?: '';
        $this->assertStringContainsString('MITSUBISHI-MDN-OUT', $round2PayloadJson);
        $this->assertStringNotContainsString('MITSUBISHI-JKT-SECRET', $round2PayloadJson);
    }

    public function test_falls_back_to_groq_when_gemini_returns_429(): void
    {
        $groqBody = '';
        Http::fake([
            'https://generativelanguage.googleapis.com/*' => Http::response(['error' => 'rate limited'], 429),
            'https://api.groq.com/*' => function ($request) use (&$groqBody) {
                $groqBody = json_encode($request->data()) ?: '';

                return Http::response([
                    'choices' => [[
                        'message' => [
                            'content' => 'Ringkasan dari Groq: MITSUBISHI-MDN-OUT sedang di luar yard.',
                        ],
                    ]],
                ], 200);
            },
        ]);

        Sanctum::actingAs($this->adminMdn);
        $res = $this->postJson('/api/v1/assistant/chat', [
            'message' => 'Cek unit di luar yard sekarang',
        ]);

        $res->assertOk()
            ->assertJsonPath('provider', 'groq')
            ->assertJsonPath('answer', 'Ringkasan dari Groq: MITSUBISHI-MDN-OUT sedang di luar yard.');

        $this->assertStringContainsString('MITSUBISHI-MDN-OUT', $groqBody);
        $this->assertStringNotContainsString('MITSUBISHI-JKT-SECRET', $groqBody);
    }

    public function test_telegram_webhook_routes_natural_language_to_branch_scoped_ai(): void
    {
        NotificationSubscription::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'channel' => 'TELEGRAM',
            'target_address' => '555000111',
            'is_active' => true,
        ]);

        $geminiRequestJson = '';
        Http::fake([
            'https://generativelanguage.googleapis.com/*' => function ($request) use (&$geminiRequestJson) {
                if ($geminiRequestJson === '') {
                    $geminiRequestJson = json_encode($request->data()) ?: '';

                    return Http::response([
                        'candidates' => [[
                            'content' => [
                                'role' => 'model',
                                'parts' => [[
                                    'functionCall' => ['name' => 'get_low_battery_units', 'args' => []],
                                ]],
                            ],
                        ]],
                    ], 200);
                }
                $geminiRequestJson .= json_encode($request->data()) ?: '';

                return Http::response([
                    'candidates' => [[
                        'content' => [
                            'role' => 'model',
                            'parts' => [['text' => 'Aki terendah di cabang Medan adalah MITSUBISHI-MDN-OUT (12.20 V).']],
                        ],
                    ]],
                ], 200);
            },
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
                'message' => [
                    'chat' => ['id' => 555000111, 'type' => 'private'],
                    'text' => 'Unit mana yang akinya paling rendah?',
                ],
            ])->assertOk();

        $this->assertCount(1, $sent);
        $this->assertStringContainsString('MITSUBISHI-MDN-OUT', $sent[0]);
        $this->assertStringNotContainsString('MITSUBISHI-JKT-SECRET', $geminiRequestJson);
    }

    public function test_validates_message_length_and_rate_limits(): void
    {
        Sanctum::actingAs($this->adminMdn);

        $this->postJson('/api/v1/assistant/chat', [
            'message' => str_repeat('a', 601),
        ])->assertStatus(422);

        \Illuminate\Support\Facades\Cache::flush();
        config(['orion.assistant.enabled' => false]);
        for ($i = 0; $i < 20; $i++) {
            $this->postJson('/api/v1/assistant/chat', ['message' => 'Status cabang?'])
                ->assertOk();
        }
        $this->postJson('/api/v1/assistant/chat', ['message' => 'Status cabang?'])
            ->assertStatus(429);
    }
}
