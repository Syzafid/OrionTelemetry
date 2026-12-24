<?php

namespace Tests\Unit;

use App\Services\Notifications\WebPushClient;
use Base64Url\Base64Url;
use GuzzleHttp\Psr7\Response;
use Minishlink\WebPush\VAPID;
use Psr\Http\Client\ClientInterface;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;
use Tests\TestCase;

class WebPushClientTest extends TestCase
{
    /**
     * @return array{endpoint: string, contentEncoding: string, keys: array{p256dh: string, auth: string}}
     */
    private function makeFakeSubscription(): array
    {
        $ecKey = openssl_pkey_new([
            'curve_name' => 'prime256v1',
            'private_key_type' => OPENSSL_KEYTYPE_EC,
        ]);
        $this->assertNotFalse($ecKey, 'OpenSSL must generate P-256 ECDH key (check OPENSSL_CONF on Windows).');

        $details = openssl_pkey_get_details($ecKey);
        $this->assertIsArray($details);

        $uncompressedPub = "\x04"
            .str_pad($details['ec']['x'], 32, "\x00", STR_PAD_LEFT)
            .str_pad($details['ec']['y'], 32, "\x00", STR_PAD_LEFT);

        return [
            'endpoint' => 'https://fcm.googleapis.com/fcm/send/test-orion-sub',
            'contentEncoding' => 'aes128gcm',
            'keys' => [
                'p256dh' => Base64Url::encode($uncompressedPub),
                'auth' => Base64Url::encode(random_bytes(16)),
            ],
        ];
    }

    private function configureVapid(): void
    {
        $keys = VAPID::createVapidKeys();
        config([
            'orion.notifications.web_push.public_key' => $keys['publicKey'],
            'orion.notifications.web_push.private_key' => $keys['privateKey'],
            'orion.notifications.web_push.subject' => 'mailto:test@orion.local',
            'orion.notifications.web_push.timeout_sec' => 5,
        ]);
    }

    private function makeFakeHttpClient(int $status, string $reason, ?RequestInterface &$captured = null): ClientInterface
    {
        return new class($status, $reason, $captured) implements ClientInterface
        {
            public function __construct(
                private int $status,
                private string $reason,
                private ?RequestInterface &$captured,
            ) {}

            public function sendRequest(RequestInterface $request): ResponseInterface
            {
                $this->captured = $request;

                return new Response($this->status, [], '', '1.1', $this->reason);
            }
        };
    }

    public function test_container_resolves_web_push_client_with_default_null_http_client(): void
    {
        $client = $this->app->make(WebPushClient::class);
        $this->assertInstanceOf(WebPushClient::class, $client);
    }

    public function test_send_encrypts_payload_signs_vapid_and_returns_ok_on_201(): void
    {
        $this->configureVapid();
        $subscription = $this->makeFakeSubscription();
        $captured = null;

        $client = new WebPushClient($this->makeFakeHttpClient(201, 'Created', $captured));
        $result = $client->send($subscription, [
            'title' => 'ORION Alert',
            'body' => 'Tegangan aki kritis pada MITSUBISHI-STOCK-01.',
            'event_type' => 'CRITICAL_BATTERY',
        ]);

        $this->assertTrue($result['ok'], 'Expected WebPushClient::send to succeed: '.($result['error'] ?? ''));
        $this->assertSame(201, $result['http_code']);
        $this->assertFalse($result['expired']);
        $this->assertFalse($result['retryable']);
        $this->assertNull($result['error']);

        $this->assertInstanceOf(RequestInterface::class, $captured);
        $this->assertSame('POST', $captured->getMethod());
        $this->assertStringStartsWith('vapid ', $captured->getHeaderLine('Authorization'));
        $this->assertSame('aes128gcm', $captured->getHeaderLine('Content-Encoding'));
        $this->assertSame('86400', $captured->getHeaderLine('TTL'));
        $this->assertSame('high', $captured->getHeaderLine('Urgency'));
        $this->assertGreaterThan(0, strlen((string) $captured->getBody()));

        // Non-critical notifications send normal urgency with 24h TTL
        $capturedNormal = null;
        $normalClient = new WebPushClient($this->makeFakeHttpClient(201, 'Created', $capturedNormal));
        $normalResult = $normalClient->send($subscription, [
            'title' => 'ORION Test',
            'body' => 'Uji coba Web Push.',
            'event_type' => 'TEST_NOTIFICATION',
        ]);
        $this->assertTrue($normalResult['ok']);
        $this->assertInstanceOf(RequestInterface::class, $capturedNormal);
        $this->assertSame('86400', $capturedNormal->getHeaderLine('TTL'));
        $this->assertSame('normal', $capturedNormal->getHeaderLine('Urgency'));

        // DTC_ALERT also sends high urgency
        $capturedDtc = null;
        $dtcClient = new WebPushClient($this->makeFakeHttpClient(201, 'Created', $capturedDtc));
        $dtcResult = $dtcClient->send($subscription, [
            'title' => 'ORION DTC',
            'body' => 'Kode P0300 terdeteksi.',
            'event_type' => 'DTC_ALERT',
        ]);
        $this->assertTrue($dtcResult['ok']);
        $this->assertInstanceOf(RequestInterface::class, $capturedDtc);
        $this->assertSame('high', $capturedDtc->getHeaderLine('Urgency'));
    }

    public function test_send_marks_410_and_404_as_expired_and_503_as_retryable(): void
    {
        $this->configureVapid();
        $subscription = $this->makeFakeSubscription();

        $goneResult = (new WebPushClient($this->makeFakeHttpClient(410, 'Gone')))
            ->send($subscription, ['title' => 'ORION Test']);
        $this->assertFalse($goneResult['ok']);
        $this->assertSame(410, $goneResult['http_code']);
        $this->assertTrue($goneResult['expired']);
        $this->assertFalse($goneResult['retryable']);

        $notFoundResult = (new WebPushClient($this->makeFakeHttpClient(404, 'Not Found')))
            ->send($subscription, ['title' => 'ORION Test']);
        $this->assertFalse($notFoundResult['ok']);
        $this->assertSame(404, $notFoundResult['http_code']);
        $this->assertTrue($notFoundResult['expired']);
        $this->assertFalse($notFoundResult['retryable']);

        $serverErrResult = (new WebPushClient($this->makeFakeHttpClient(503, 'Service Unavailable')))
            ->send($subscription, ['title' => 'ORION Test']);
        $this->assertFalse($serverErrResult['ok']);
        $this->assertSame(503, $serverErrResult['http_code']);
        $this->assertFalse($serverErrResult['expired']);
        $this->assertTrue($serverErrResult['retryable']);
    }
}
