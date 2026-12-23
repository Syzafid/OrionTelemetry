<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\Branch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class AuthSecurityTest extends TestCase
{
    use RefreshDatabase;

    private Branch $branch;

    protected function setUp(): void
    {
        parent::setUp();

        $this->branch = Branch::create([
            'code' => 'DIPO-MDN',
            'name' => 'Mitsubishi DIPO Medan',
            'city' => 'Medan',
            'timezone' => 'Asia/Jakarta',
            'is_active' => true,
        ]);
    }

    public function test_login_success_returns_token_permissions_and_logs_audit(): void
    {
        User::create([
            'branch_id' => $this->branch->id,
            'name' => 'Admin Medan',
            'email' => 'admin.medan@orion.test',
            'password' => Hash::make('SecretPass!123'),
            'role' => UserRole::BRANCH_ADMIN,
            'is_active' => true,
        ]);

        $response = $this->postJson('/api/v1/auth/login', [
            'email' => 'admin.medan@orion.test',
            'password' => 'SecretPass!123',
            'device_name' => 'phpunit-web',
        ]);

        $response->assertOk()
            ->assertJsonStructure([
                'token',
                'user' => ['id', 'name', 'email', 'role', 'branch_id', 'branch'],
                'permissions' => [
                    'fleet.view',
                    'diagnostics.view',
                    'ops.ticket.manage',
                    'ops.movement.tag',
                    'ops.warmup.manage',
                    'node.config.manage',
                    'branch.manage',
                    'ui.global.manage',
                ],
            ])
            ->assertJsonPath('user.role', 'BRANCH_ADMIN');

        $permissions = $response->json('permissions');
        $this->assertTrue($permissions['node.config.manage'] ?? false);
        $this->assertFalse($permissions['branch.manage'] ?? true);

        $this->assertDatabaseHas('system_events', [
            'unit_id' => 'SYSTEM',
            'event_type' => 'AUTH_LOGIN',
            'severity' => 'INFO',
            'branch_id' => $this->branch->id,
        ]);
    }

    public function test_login_failure_returns_401_and_logs_audit(): void
    {
        User::create([
            'branch_id' => $this->branch->id,
            'name' => 'Admin Medan',
            'email' => 'admin.medan@orion.test',
            'password' => Hash::make('SecretPass!123'),
            'role' => UserRole::BRANCH_ADMIN,
            'is_active' => true,
        ]);

        $response = $this->postJson('/api/v1/auth/login', [
            'email' => 'admin.medan@orion.test',
            'password' => 'WrongPassword!',
        ]);

        $response->assertStatus(401);

        $this->assertDatabaseHas('system_events', [
            'unit_id' => 'SYSTEM',
            'event_type' => 'AUTH_LOGIN_FAILED',
            'severity' => 'WARN',
            'branch_id' => $this->branch->id,
        ]);
    }

    public function test_inactive_user_is_blocked_with_403(): void
    {
        User::create([
            'branch_id' => $this->branch->id,
            'name' => 'Blocked Staff',
            'email' => 'blocked@orion.test',
            'password' => Hash::make('SecretPass!123'),
            'role' => UserRole::YARD_STAFF,
            'is_active' => false,
        ]);

        $response = $this->postJson('/api/v1/auth/login', [
            'email' => 'blocked@orion.test',
            'password' => 'SecretPass!123',
        ]);

        $response->assertStatus(403);

        $this->assertDatabaseHas('system_events', [
            'unit_id' => 'SYSTEM',
            'event_type' => 'AUTH_LOGIN_BLOCKED',
            'severity' => 'WARN',
        ]);
    }

    public function test_sixth_failed_login_attempt_is_rate_limited_429(): void
    {
        User::create([
            'branch_id' => $this->branch->id,
            'name' => 'Brute Target',
            'email' => 'target@orion.test',
            'password' => Hash::make('RightPassword!1'),
            'role' => UserRole::YARD_STAFF,
            'is_active' => true,
        ]);

        for ($i = 1; $i <= 5; $i++) {
            $this->postJson('/api/v1/auth/login', [
                'email' => 'target@orion.test',
                'password' => 'WrongPass',
            ])->assertStatus(401);
        }

        $this->postJson('/api/v1/auth/login', [
            'email' => 'target@orion.test',
            'password' => 'WrongPass',
        ])->assertStatus(429);
    }

    public function test_me_requires_token_and_logout_revokes_token(): void
    {
        $this->getJson('/api/v1/auth/me')->assertStatus(401);

        User::create([
            'branch_id' => $this->branch->id,
            'name' => 'Operator Medan',
            'email' => 'operator@orion.test',
            'password' => Hash::make('SecretPass!123'),
            'role' => UserRole::SERVICE_TECH,
            'is_active' => true,
        ]);

        $token = $this->postJson('/api/v1/auth/login', [
            'email' => 'operator@orion.test',
            'password' => 'SecretPass!123',
        ])->assertOk()->json('token');

        $this->withHeader('Authorization', 'Bearer '.$token)
            ->getJson('/api/v1/auth/me')
            ->assertOk()
            ->assertJsonPath('user.email', 'operator@orion.test')
            ->assertJsonPath('active_branch_id', $this->branch->id);

        $this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/auth/logout')
            ->assertOk();

        $this->assertDatabaseHas('system_events', [
            'unit_id' => 'SYSTEM',
            'event_type' => 'AUTH_LOGOUT',
            'severity' => 'INFO',
        ]);

        Auth::forgetGuards();

        $this->withHeader('Authorization', 'Bearer '.$token)
            ->getJson('/api/v1/auth/me')
            ->assertStatus(401);
    }

    public function test_cors_preflight_allows_localhost_8080_origin(): void
    {
        $response = $this->withHeaders([
            'Origin' => 'http://localhost:8080',
            'Access-Control-Request-Method' => 'POST',
            'Access-Control-Request-Headers' => 'Content-Type, Authorization, X-Branch-Id',
        ])->options('/api/v1/auth/login');

        $response->assertNoContent();
        $response->assertHeader('Access-Control-Allow-Origin', 'http://localhost:8080');
        $response->assertHeaderMissing('Access-Control-Allow-Credentials');
    }

    public function test_stateless_bearer_login_and_mutations_with_browser_origin_do_not_return_419(): void
    {
        User::create([
            'branch_id' => $this->branch->id,
            'name' => 'Admin Browser',
            'email' => 'browser.admin@orion.test',
            'password' => Hash::make('SecretPass!123'),
            'role' => UserRole::BRANCH_ADMIN,
            'is_active' => true,
        ]);

        $loginResponse = $this->withHeaders([
            'Origin' => 'http://localhost:8080',
            'Referer' => 'http://localhost:8080/login',
            'Accept' => 'application/json',
        ])->postJson('/api/v1/auth/login', [
            'email' => 'browser.admin@orion.test',
            'password' => 'SecretPass!123',
            'device_name' => 'browser-spa',
        ]);

        $loginResponse->assertOk()
            ->assertJsonStructure(['token']);

        $token = (string) $loginResponse->json('token');
        $this->assertNotEmpty($token);

        // Authenticated mutation with browser Origin/Referer must never hit CSRF 419.
        $mutationResponse = $this->withHeaders([
            'Authorization' => 'Bearer '.$token,
            'Origin' => 'http://localhost:8080',
            'Referer' => 'http://localhost:8080/gcui/dashboard',
            'Accept' => 'application/json',
        ])->postJson('/api/v1/mutations', [
            'action' => 'UNKNOWN_ACTION',
        ]);

        $this->assertNotSame(419, $mutationResponse->getStatusCode());
        $mutationResponse->assertStatus(422);

        $logoutResponse = $this->withHeaders([
            'Authorization' => 'Bearer '.$token,
            'Origin' => 'http://localhost:8080',
            'Referer' => 'http://localhost:8080/gcui/dashboard',
            'Accept' => 'application/json',
        ])->postJson('/api/v1/auth/logout');

        $logoutResponse->assertOk();
    }

    public function test_api_routes_without_accept_json_return_401_json_not_500(): void
    {
        // Tanpa header Accept: application/json dan tanpa token, Laravel tidak boleh
        // memanggil route('login') yang melempar HTTP 500 Route [login] not defined.
        $liveRes = $this->call('GET', '/api/v1/fleet/live', [], [], [], [
            'HTTP_ACCEPT' => '*/*',
        ]);
        $this->assertSame(401, $liveRes->getStatusCode());
        $liveRes->assertHeader('Content-Type', 'application/json');
        $liveRes->assertJsonPath('message', 'Unauthenticated.');

        $meRes = $this->call('GET', '/api/v1/auth/me', [], [], [], [
            'HTTP_ACCEPT' => 'text/html',
        ]);
        $this->assertSame(401, $meRes->getStatusCode());
        $meRes->assertHeader('Content-Type', 'application/json');
        $meRes->assertJsonPath('message', 'Unauthenticated.');
    }
}
