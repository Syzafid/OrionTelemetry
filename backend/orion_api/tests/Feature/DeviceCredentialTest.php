<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\Branch;
use App\Models\DeviceCredential;
use App\Models\SystemEvent;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class DeviceCredentialTest extends TestCase
{
    use RefreshDatabase;

    private Branch $mdn;

    private Branch $jkt;

    private User $adminMdn;

    private User $adminJkt;

    private User $techMdn;

    private User $yardMdn;

    protected function setUp(): void
    {
        parent::setUp();

        config(['orion.require_device_token' => true]);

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

        $this->adminMdn = $this->makeUser('admin.mdn@orion.test', UserRole::BRANCH_ADMIN, $this->mdn->id);
        $this->adminJkt = $this->makeUser('admin.jkt@orion.test', UserRole::BRANCH_ADMIN, $this->jkt->id);
        $this->techMdn = $this->makeUser('tech.mdn@orion.test', UserRole::SERVICE_TECH, $this->mdn->id);
        $this->yardMdn = $this->makeUser('yard.mdn@orion.test', UserRole::YARD_STAFF, $this->mdn->id);

        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-MDN-01',
            'branch_id' => $this->mdn->id,
            'bay' => 'A-01',
            'model' => 'MITSUBISHI XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000206',
            'color' => 'White',
            'v_bat' => 12.60,
            'in_yard' => true,
        ]);

        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-JKT-01',
            'branch_id' => $this->jkt->id,
            'bay' => 'B-01',
            'model' => 'MITSUBISHI PAJERO',
            'trim' => 'DAKAR',
            'vin' => 'MMBGXKS10JH000100',
            'color' => 'Black',
            'v_bat' => 12.50,
            'in_yard' => true,
        ]);
    }

    public function test_issue_ingest_rotate_and_revoke_lifecycle(): void
    {
        Sanctum::actingAs($this->adminMdn);

        // Issue token
        $issueRes = $this->postJson('/api/v1/devices/credentials/issue', [
            'unit_id' => 'MITSUBISHI-MDN-01',
            'label' => 'ESP32 Bay A-01',
        ]);
        $issueRes->assertStatus(201)
            ->assertJsonPath('shown_once', true)
            ->assertJsonPath('credential.unit_id', 'MITSUBISHI-MDN-01')
            ->assertJsonPath('credential.is_active', true);

        $firstToken = (string) $issueRes->json('plain_token');
        $credId = (int) $issueRes->json('credential.id');
        $this->assertStringStartsWith('orion_dev_', $firstToken);

        $storedHash = DeviceCredential::withoutGlobalScopes()->findOrFail($credId)->token_hash;

        // GET /credentials never leaks plaintext or full token_hash
        $listRes = $this->getJson('/api/v1/devices/credentials');
        $listRes->assertOk()
            ->assertJsonPath('credentials.0.token_fingerprint', substr($storedHash, 0, 8))
            ->assertJsonMissingPath('credentials.0.token_hash')
            ->assertJsonMissingPath('credentials.0.plain_token');
        $this->assertStringNotContainsString($firstToken, (string) $listRes->getContent());
        $this->assertStringNotContainsString($storedHash, (string) $listRes->getContent());

        // Use issued token on /api/v1/ingest
        $payload = [
            'unit_id' => 'MITSUBISHI-MDN-01',
            'seq' => 1001,
            'boot' => 1,
            'ts_epoch' => now()->getTimestamp(),
            'v_bat' => 12.62,
            'adc_raw_mv' => 2645,
            'rtc_temp_c' => 29.5,
            'shunt_sleep_ua' => 390,
            'engine_on' => false,
            'crit_alert' => false,
            'rpm' => 0,
            'temp_c' => 0,
            'dtc_cnt' => 0,
            'dtc' => 'NONE',
            'rssi' => -50,
            'sleep_cfg' => 300,
            'buffer_used' => 0,
            'can_ok' => true,
            'active_ms' => 210,
            'daily_mah' => 4.2,
        ];

        $this->withHeaders([
            'X-Orion-Node' => 'MITSUBISHI-MDN-01',
            'X-Device-Token' => $firstToken,
        ])->postJson('/api/v1/ingest', $payload)->assertOk();

        $this->assertNotNull(DeviceCredential::withoutGlobalScopes()->findOrFail($credId)->last_used_at);

        // Rotate token -> old token rejected 401, new token accepted 200
        $rotateRes = $this->postJson('/api/v1/devices/credentials/issue', [
            'unit_id' => 'MITSUBISHI-MDN-01',
            'label' => 'ESP32 Rotated',
        ]);
        $rotateRes->assertStatus(201);
        $secondToken = (string) $rotateRes->json('plain_token');
        $this->assertNotSame($firstToken, $secondToken);

        $this->withHeaders([
            'X-Orion-Node' => 'MITSUBISHI-MDN-01',
            'X-Device-Token' => $firstToken,
        ])->postJson('/api/v1/ingest', array_merge($payload, ['seq' => 1002]))->assertStatus(401);

        $this->withHeaders([
            'X-Orion-Node' => 'MITSUBISHI-MDN-01',
            'X-Device-Token' => $secondToken,
        ])->postJson('/api/v1/ingest', array_merge($payload, ['seq' => 1002]))->assertOk();

        // Revoke token -> rejected 401 + audit event recorded
        $this->postJson("/api/v1/devices/credentials/{$credId}/revoke")
            ->assertOk()
            ->assertJsonPath('credential.is_active', false);

        $this->assertTrue(
            SystemEvent::withoutGlobalScopes()->where('event_type', 'DEVICE_TOKEN_REVOKED')->exists()
        );

        $this->withHeaders([
            'X-Orion-Node' => 'MITSUBISHI-MDN-01',
            'X-Device-Token' => $secondToken,
        ])->postJson('/api/v1/ingest', array_merge($payload, ['seq' => 1003]))->assertStatus(401);
    }

    public function test_rbac_and_branch_isolation_on_credentials(): void
    {
        Sanctum::actingAs($this->techMdn);
        $this->getJson('/api/v1/devices/credentials')->assertStatus(403);
        $this->postJson('/api/v1/devices/credentials/issue', ['unit_id' => 'MITSUBISHI-MDN-01'])->assertStatus(403);

        Sanctum::actingAs($this->yardMdn);
        $this->getJson('/api/v1/devices/credentials')->assertStatus(403);

        // Medan admin issues credential for Medan unit
        Sanctum::actingAs($this->adminMdn);
        $credId = (int) $this->postJson('/api/v1/devices/credentials/issue', [
            'unit_id' => 'MITSUBISHI-MDN-01',
        ])->assertStatus(201)->json('credential.id');

        // Jakarta admin cannot issue or revoke Medan credential
        Sanctum::actingAs($this->adminJkt);
        $this->postJson('/api/v1/devices/credentials/issue', [
            'unit_id' => 'MITSUBISHI-MDN-01',
        ])->assertStatus(403)->assertJsonPath('error', 'BRANCH_ACCESS_DENIED');

        $this->postJson("/api/v1/devices/credentials/{$credId}/revoke")
            ->assertStatus(403)->assertJsonPath('error', 'BRANCH_ACCESS_DENIED');
    }

    public function test_artisan_issue_device_token_command_hashes_token_and_logs_only_fingerprint(): void
    {
        $this->artisan('orion:issue-device-token UNKNOWN-UNIT-99')
            ->assertExitCode(1)
            ->expectsOutputToContain('tidak ditemukan');

        $exitCode = \Illuminate\Support\Facades\Artisan::call('orion:issue-device-token', [
            'unit_id' => 'MITSUBISHI-MDN-01',
            '--label' => 'Dongle #1',
        ]);
        $output = \Illuminate\Support\Facades\Artisan::output();
        $this->assertSame(0, $exitCode);
        $this->assertStringContainsString('orion_dev_', $output);
        $this->assertStringContainsString('SET_TOKEN:orion_dev_', $output);

        $matches = [];
        $this->assertSame(1, preg_match('/SET_TOKEN:(orion_dev_[a-f0-9]{48})/', $output, $matches));
        $issuedToken = $matches[1];

        $cred = DeviceCredential::withoutGlobalScopes()->where('unit_id', 'MITSUBISHI-MDN-01')->firstOrFail();
        $this->assertSame('Dongle #1', $cred->label);
        $this->assertSame(hash('sha256', $issuedToken), (string) $cred->token_hash);
        $this->assertStringNotContainsString($issuedToken, (string) $cred->token_hash);

        $event = SystemEvent::withoutGlobalScopes()
            ->where('unit_id', 'MITSUBISHI-MDN-01')
            ->where('event_type', 'DEVICE_TOKEN_ISSUED')
            ->latest('id')
            ->firstOrFail();
        $this->assertStringContainsString(substr((string) $cred->token_hash, 0, 8), (string) $event->message);
        $this->assertStringNotContainsString($issuedToken, (string) $event->message);
    }

    public function test_issue_device_token_command_rotates_and_invalidates_previous_token(): void
    {
        \Illuminate\Support\Facades\Artisan::call('orion:issue-device-token', [
            'unit_id' => 'MITSUBISHI-MDN-01',
            '--label' => 'Dongle Rotasi',
        ]);
        $out1 = \Illuminate\Support\Facades\Artisan::output();
        $m1 = [];
        $this->assertSame(1, preg_match('/SET_TOKEN:(orion_dev_[a-f0-9]{48})/', $out1, $m1));
        $firstToken = $m1[1];

        \Illuminate\Support\Facades\Artisan::call('orion:issue-device-token', [
            'unit_id' => 'MITSUBISHI-MDN-01',
            '--label' => 'Dongle Rotasi v2',
        ]);
        $out2 = \Illuminate\Support\Facades\Artisan::output();
        $m2 = [];
        $this->assertSame(1, preg_match('/SET_TOKEN:(orion_dev_[a-f0-9]{48})/', $out2, $m2));
        $secondToken = $m2[1];

        $this->assertNotSame($firstToken, $secondToken);
        $this->assertSame(1, DeviceCredential::withoutGlobalScopes()->where('unit_id', 'MITSUBISHI-MDN-01')->count());

        $payload = [
            'unit_id' => 'MITSUBISHI-MDN-01',
            'seq' => 2001,
            'boot' => 2,
            'ts_epoch' => now()->getTimestamp(),
            'v_bat' => 12.64,
            'adc_raw_mv' => 2650,
            'rtc_temp_c' => 30.0,
            'shunt_sleep_ua' => 390,
            'engine_on' => false,
            'crit_alert' => false,
            'rpm' => 0,
            'temp_c' => 30,
            'dtc_cnt' => 0,
            'dtc' => 'NONE',
            'rssi' => -60,
            'sleep_cfg' => 300,
            'buffer_used' => 0,
            'can_ok' => true,
            'active_ms' => 180,
            'daily_mah' => 5.2,
        ];

        $this->withHeaders([
            'X-Orion-Node' => 'MITSUBISHI-MDN-01',
            'X-Device-Token' => $firstToken,
        ])->postJson('/api/v1/ingest', $payload)
            ->assertStatus(401);

        $this->withHeaders([
            'X-Orion-Node' => 'MITSUBISHI-MDN-01',
            'X-Device-Token' => $secondToken,
        ])->postJson('/api/v1/ingest', $payload)
            ->assertOk()
            ->assertJsonPath('status', 'ok');
    }

    private function makeUser(string $email, UserRole $role, int $branchId): User
    {
        return User::create([
            'name' => $email,
            'email' => $email,
            'password' => Hash::make('secret12345'),
            'role' => $role->value,
            'branch_id' => $branchId,
            'is_active' => true,
        ]);
    }
}
