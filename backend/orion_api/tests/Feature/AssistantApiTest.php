<?php

namespace Tests\Feature;

use App\Contracts\TelegramTransportInterface;
use App\Enums\UserRole;
use App\Models\Branch;
use App\Models\DtcEvent;
use App\Models\NotificationSubscription;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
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
            'orion.assistant.groq.model' => 'openai/gpt-oss-120b',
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

        DtcEvent::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'unit_id' => 'MITSUBISHI-MDN-OUT',
            'code' => 'P0300',
            'system' => 'P',
            'severity' => 'critical',
            'status' => 'active',
            'first_seen_at' => now()->subMinutes(30),
            'last_seen_at' => now()->subMinutes(2),
            'occurrence_count' => 4,
            'freeze_frame' => [
                'v_bat' => 11.65,
                'temp_c' => 92,
                'rpm' => 1450,
                'speed_kmh' => 0,
            ],
        ]);

        DtcEvent::withoutGlobalScopes()->create([
            'branch_id' => $this->jkt->id,
            'unit_id' => 'MITSUBISHI-JKT-SECRET',
            'code' => 'U0100',
            'system' => 'U',
            'severity' => 'critical',
            'status' => 'active',
            'first_seen_at' => now()->subMinutes(20),
            'last_seen_at' => now()->subMinutes(1),
            'occurrence_count' => 2,
            'freeze_frame' => [
                'v_bat' => 10.90,
                'temp_c' => 88,
                'rpm' => 0,
                'speed_kmh' => 0,
            ],
        ]);
    }

    public function test_status_endpoint_never_leaks_api_keys_and_normalizes_dirty_config(): void
    {
        config([
            'orion.assistant.gemini.api_key' => "  \"SECRET_GEMINI_KEY_ABC\r\n\"  ",
            'orion.assistant.gemini.model' => " 'gemini-2.5-flash-lite' \n",
            'orion.assistant.groq.api_key' => " 'SECRET_GROQ_KEY_XYZ' ",
            'orion.assistant.groq.model' => ' "openai/gpt-oss-120b" ',
        ]);

        Sanctum::actingAs($this->adminMdn);

        $res = $this->getJson('/api/v1/assistant/status');
        $res->assertOk()
            ->assertJsonPath('enabled', true)
            ->assertJsonPath('provider_configured', 'gemini')
            ->assertJsonPath('fallback_provider_configured', 'groq')
            ->assertJsonPath('model', 'gemini-2.5-flash-lite')
            ->assertJsonPath('fallback_model', 'openai/gpt-oss-120b')
            ->assertJsonPath('config_reason', null);

        $raw = (string) $res->getContent();
        $this->assertStringNotContainsString('SECRET_GEMINI_KEY_ABC', $raw);
        $this->assertStringNotContainsString('SECRET_GROQ_KEY_XYZ', $raw);
    }

    public function test_gemini_two_step_tool_calling_isolates_branch_and_dtc_data(): void
    {
        $capturedRequests = [];

        Http::fake(function ($request) use (&$capturedRequests) {
            $capturedRequests[] = [
                'url' => $request->url(),
                'header_key' => $request->header('x-goog-api-key'),
                'data' => $request->data(),
            ];

            if (count($capturedRequests) === 1) {
                return Http::response([
                    'candidates' => [[
                        'content' => [
                            'role' => 'model',
                            'parts' => [[
                                'functionCall' => [
                                    'name' => 'get_active_dtc_events',
                                    'args' => ['limit' => 10],
                                ],
                            ]],
                        ],
                    ]],
                ], 200);
            }

            return Http::response([
                'candidates' => [[
                    'content' => [
                        'role' => 'model',
                        'parts' => [[
                            'text' => 'DTC aktif cabang Medan: P0300 pada MITSUBISHI-MDN-OUT (4x, aki 11.65 V, coolant 92 C, 1450 RPM).',
                        ]],
                    ],
                ]],
            ], 200);
        });

        Sanctum::actingAs($this->adminMdn);
        $res = $this->postJson('/api/v1/assistant/chat', [
            'message' => 'Analisis DTC aktif dan data freeze-frame terbaru',
        ]);

        $res->assertOk()
            ->assertJsonPath('provider', 'gemini')
            ->assertJsonPath('model', 'gemini-2.5-flash-lite')
            ->assertJsonPath('mode', 'live')
            ->assertJsonPath('is_fallback', false)
            ->assertJsonPath('fallback_reason', null)
            ->assertJsonPath('tools_used.0', 'get_active_dtc_events')
            ->assertJsonPath('branch_scope', 'DIPO-MDN (Mitsubishi DIPO Medan)');

        $this->assertCount(2, $capturedRequests);
        // Key dikirim via header x-goog-api-key, bukan query string URL
        $this->assertStringNotContainsString('SECRET_GEMINI_KEY_ABC', $capturedRequests[0]['url']);
        $this->assertStringNotContainsString('?key=', $capturedRequests[0]['url']);
        $this->assertSame(['SECRET_GEMINI_KEY_ABC'], $capturedRequests[0]['header_key']);

        $round2PayloadJson = json_encode($capturedRequests[1]['data']) ?: '';
        $this->assertStringContainsString('P0300', $round2PayloadJson);
        $this->assertStringContainsString('MITSUBISHI-MDN-OUT', $round2PayloadJson);
        $this->assertStringContainsString('11.65', $round2PayloadJson);
        $this->assertStringContainsString('Misfire acak', $round2PayloadJson);
        $this->assertStringNotContainsString('U0100', $round2PayloadJson);
        $this->assertStringNotContainsString('MITSUBISHI-JKT-SECRET', $round2PayloadJson);
    }

    public function test_falls_back_to_groq_with_dtc_context_when_gemini_returns_429(): void
    {
        $groqBody = '';
        Http::fake([
            'https://generativelanguage.googleapis.com/*' => Http::response(['error' => 'rate limited'], 429),
            'https://api.groq.com/*' => function ($request) use (&$groqBody) {
                $groqBody = json_encode($request->data()) ?: '';

                return Http::response([
                    'choices' => [[
                        'message' => [
                            'content' => 'Ringkasan dari Groq: MITSUBISHI-MDN-OUT memiliki DTC aktif P0300.',
                        ],
                    ]],
                ], 200);
            },
        ]);

        Sanctum::actingAs($this->adminMdn);
        $res = $this->postJson('/api/v1/assistant/chat', [
            'message' => 'Cek DTC aktif dan unit luar yard sekarang',
        ]);

        $res->assertOk()
            ->assertJsonPath('provider', 'groq')
            ->assertJsonPath('model', 'openai/gpt-oss-120b')
            ->assertJsonPath('mode', 'live')
            ->assertJsonPath('is_fallback', true)
            ->assertJsonPath('answer', 'Ringkasan dari Groq: MITSUBISHI-MDN-OUT memiliki DTC aktif P0300.');

        $this->assertNotNull($res->json('fallback_reason'));
        $this->assertStringContainsString('429', (string) $res->json('fallback_reason'));
        $this->assertStringContainsString('MITSUBISHI-MDN-OUT', $groqBody);
        $this->assertStringContainsString('P0300', $groqBody);
        $this->assertStringNotContainsString('U0100', $groqBody);
        $this->assertStringNotContainsString('MITSUBISHI-JKT-SECRET', $groqBody);
    }

    public function test_falls_back_to_groq_on_timeout_and_never_leaks_keys_when_both_fail(): void
    {
        Http::fake([
            'https://generativelanguage.googleapis.com/*' => function () {
                throw new ConnectionException('cURL error 28 for https://example.com?key=SECRET_GEMINI_KEY_ABC');
            },
            'https://api.groq.com/*' => Http::response(['error' => 'bad auth SECRET_GROQ_KEY_XYZ'], 500),
        ]);

        Sanctum::actingAs($this->adminMdn);
        $res = $this->postJson('/api/v1/assistant/chat', [
            'message' => 'Ringkas kondisi armada cabang',
        ]);

        $res->assertOk()
            ->assertJsonPath('provider', 'fallback_error')
            ->assertJsonPath('mode', 'fallback')
            ->assertJsonPath('is_fallback', true);

        $raw = (string) $res->getContent();
        $this->assertStringNotContainsString('SECRET_GEMINI_KEY_ABC', $raw);
        $this->assertStringNotContainsString('SECRET_GROQ_KEY_XYZ', $raw);
        $this->assertStringNotContainsString('?key=', $raw);
        $this->assertStringContainsString('P0300', (string) $res->json('answer'));
        $this->assertStringNotContainsString('U0100', (string) $res->json('answer'));
    }

    public function test_branch_data_tools_use_dtc_events_as_single_source_of_truth(): void
    {
        $branchContext = app(\App\Support\BranchContext::class);
        $branchContext->setBranchId($this->mdn->id);

        try {
            $tools = app(\App\Services\Assistant\OrionBranchDataTools::class);
            $overview = $tools->getBranchOverview();
            $this->assertSame(1, $overview['units_with_dtc']);
            $this->assertSame(1, $overview['active_dtc_events_count']);
            $this->assertSame(1, $overview['critical_dtc_events_count']);

            $detail = $tools->getUnitDetail('MITSUBISHI-MDN-OUT');
            $this->assertTrue($detail['found']);
            $this->assertSame(1, $detail['unit']['dtc_cnt']);
            $this->assertSame('P0300', $detail['unit']['dtc']);
            $this->assertCount(1, $detail['active_dtc_events']);
            $this->assertSame('P0300', $detail['active_dtc_events'][0]['code']);
        } finally {
            $branchContext->reset();
        }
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
                ->assertOk()
                ->assertJsonPath('provider', 'disabled')
                ->assertJsonPath('mode', 'fallback')
                ->assertJsonPath('is_fallback', true);
        }
        $this->postJson('/api/v1/assistant/chat', ['message' => 'Status cabang?'])
            ->assertStatus(429);
    }

    public function test_enabled_flag_with_empty_keys_returns_structured_safe_fallback(): void
    {
        config([
            'orion.assistant.enabled' => true,
            'orion.assistant.gemini.api_key' => '',
            'orion.assistant.groq.api_key' => '',
        ]);

        Sanctum::actingAs($this->adminMdn);

        $this->getJson('/api/v1/assistant/status')
            ->assertOk()
            ->assertJsonPath('enabled', false)
            ->assertJsonPath('provider_configured', 'none')
            ->assertJsonPath('config_reason', 'API key Gemini atau Groq belum dikonfigurasi pada server.');

        $chat = $this->postJson('/api/v1/assistant/chat', ['message' => 'Ringkas status armada']);
        $chat->assertOk()
            ->assertJsonPath('provider', 'disabled')
            ->assertJsonPath('mode', 'fallback')
            ->assertJsonPath('is_fallback', true);
        $this->assertStringNotContainsString('trace', strtolower((string) $chat->getContent()));
    }
}
