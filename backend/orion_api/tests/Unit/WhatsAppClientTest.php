<?php

namespace Tests\Unit;

use App\Services\Notifications\WhatsAppClient;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class WhatsAppClientTest extends TestCase
{
    public function test_fonnte_sends_form_payload_and_parses_success(): void
    {
        config([
            'orion.notifications.whatsapp.driver' => 'fonnte',
            'orion.notifications.whatsapp.timeout_sec' => 5,
            'orion.notifications.whatsapp.fonnte.api_url' => 'https://api.fonnte.com/send',
            'orion.notifications.whatsapp.fonnte.token' => 'fonnte-secret-token',
        ]);

        Http::fake([
            'https://api.fonnte.com/send' => Http::response([
                'status' => true,
                'id' => ['fn-msg-001'],
            ], 200),
        ]);

        $res = app(WhatsAppClient::class)->sendMessage('0812-3456-7890', 'Uji Fonnte');

        $this->assertTrue($res['ok']);
        $this->assertSame(200, $res['http_code']);
        $this->assertFalse($res['retryable']);
        $this->assertNull($res['error_message']);
        $this->assertSame('fn-msg-001', $res['provider_message_id']);

        Http::assertSent(function (Request $req) {
            return $req->url() === 'https://api.fonnte.com/send'
                && $req->hasHeader('Authorization', 'fonnte-secret-token')
                && ($req['target'] ?? null) === '6281234567890'
                && ($req['message'] ?? null) === 'Uji Fonnte';
        });
    }

    public function test_fonnte_treats_http_200_with_status_false_as_failure(): void
    {
        config([
            'orion.notifications.whatsapp.driver' => 'fonnte',
            'orion.notifications.whatsapp.fonnte.api_url' => 'https://api.fonnte.com/send',
            'orion.notifications.whatsapp.fonnte.token' => 'fonnte-secret-token',
        ]);

        Http::fake([
            'https://api.fonnte.com/send' => Http::response([
                'status' => false,
                'reason' => 'invalid token',
            ], 200),
        ]);

        $res = app(WhatsAppClient::class)->sendMessage('1203630123456@g.us', 'Uji Grup');

        $this->assertFalse($res['ok']);
        $this->assertSame(200, $res['http_code']);
        $this->assertFalse($res['retryable']);
        $this->assertSame('invalid token', $res['error_message']);

        Http::assertSent(fn (Request $req) => ($req['target'] ?? null) === '1203630123456@g.us');
    }

    public function test_fonnte_marks_connection_exception_as_retryable(): void
    {
        config([
            'orion.notifications.whatsapp.driver' => 'fonnte',
            'orion.notifications.whatsapp.fonnte.api_url' => 'https://api.fonnte.com/send',
            'orion.notifications.whatsapp.fonnte.token' => 'fonnte-secret-token',
        ]);

        Http::fake([
            'https://api.fonnte.com/send' => fn () => throw new ConnectionException('Connection timed out'),
        ]);

        $res = app(WhatsAppClient::class)->sendMessage('6281234567890', 'Timeout test');

        $this->assertFalse($res['ok']);
        $this->assertTrue($res['retryable']);
        $this->assertSame(0, $res['http_code']);
    }

    public function test_waha_normalizes_phone_preserves_group_and_sends_api_key(): void
    {
        config([
            'orion.notifications.whatsapp.driver' => 'waha',
            'orion.notifications.whatsapp.waha.base_url' => 'http://waha.local:3000/',
            'orion.notifications.whatsapp.waha.api_key' => 'waha-key-123',
            'orion.notifications.whatsapp.waha.session' => 'dipo',
        ]);

        Http::fake([
            'http://waha.local:3000/api/sendText' => Http::response(['id' => 'waha-msg-99'], 201),
        ]);

        $client = app(WhatsAppClient::class);
        $resPhone = $client->sendMessage('081234567890', 'Halo WAHA');
        $resGroup = $client->sendMessage('120363999999@g.us', 'Halo Grup');

        $this->assertTrue($resPhone['ok']);
        $this->assertSame(201, $resPhone['http_code']);
        $this->assertSame('waha-msg-99', $resPhone['provider_message_id']);
        $this->assertTrue($resGroup['ok']);

        Http::assertSent(function (Request $req) {
            return $req->url() === 'http://waha.local:3000/api/sendText'
                && $req->hasHeader('X-Api-Key', 'waha-key-123')
                && ($req['session'] ?? null) === 'dipo'
                && ($req['chatId'] ?? null) === '6281234567890@c.us'
                && ($req['text'] ?? null) === 'Halo WAHA';
        });

        Http::assertSent(function (Request $req) {
            return ($req['chatId'] ?? null) === '120363999999@g.us'
                && ($req['text'] ?? null) === 'Halo Grup';
        });
    }

    public function test_meta_cloud_sends_template_payload_and_rejects_group_target(): void
    {
        config([
            'orion.notifications.whatsapp.driver' => 'meta_cloud',
            'orion.notifications.whatsapp.meta_cloud.api_version' => 'v21.0',
            'orion.notifications.whatsapp.meta_cloud.phone_number_id' => '1234567890',
            'orion.notifications.whatsapp.meta_cloud.access_token' => 'meta-bearer-token',
            'orion.notifications.whatsapp.meta_cloud.template_name' => 'orion_telemetry_alert',
            'orion.notifications.whatsapp.meta_cloud.template_lang' => 'id',
        ]);

        Http::fake([
            'https://graph.facebook.com/v21.0/1234567890/messages' => Http::response([
                'messages' => [['id' => 'wamid.test.001']],
            ], 200),
        ]);

        $client = app(WhatsAppClient::class);

        $groupRes = $client->sendMessage('120363111222@g.us', 'Ditolak');
        $this->assertFalse($groupRes['ok']);
        $this->assertFalse($groupRes['retryable']);
        $this->assertStringContainsString('@g.us', (string) $groupRes['error_message']);
        Http::assertNothingSent();

        $res = $client->sendMessage('+62 812-3456-7890', 'Alert fallback', [
            'template_params' => [
                'cabang' => 'DIPO-SMR (Mitsubishi DIPO SM Raja)',
                'unit_id' => 'MITSUBISHI-STOCK-01',
                'judul' => 'ORION: Aki Kritis (A-01)',
                'ringkasan' => 'Aki 11.40 V (batas 11.80 V)',
                'url' => 'https://www.oriontelemetry.tech/gcui/dashboard?unit=MITSUBISHI-STOCK-01',
            ],
        ]);

        $this->assertTrue($res['ok']);
        $this->assertSame('wamid.test.001', $res['provider_message_id']);

        Http::assertSent(function (Request $req) {
            $params = $req['template']['components'][0]['parameters'] ?? [];

            return $req->url() === 'https://graph.facebook.com/v21.0/1234567890/messages'
                && $req->hasHeader('Authorization', 'Bearer meta-bearer-token')
                && ($req['to'] ?? null) === '6281234567890'
                && ($req['type'] ?? null) === 'template'
                && ($req['template']['name'] ?? null) === 'orion_telemetry_alert'
                && ($req['template']['language']['code'] ?? null) === 'id'
                && count($params) === 5
                && ($params[1]['text'] ?? null) === 'MITSUBISHI-STOCK-01';
        });
    }
}
