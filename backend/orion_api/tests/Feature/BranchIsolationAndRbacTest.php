<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\Branch;
use App\Models\TelemetryLog;
use App\Models\User;
use App\Models\Vehicle;
use App\Support\BranchContext;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class BranchIsolationAndRbacTest extends TestCase
{
    use RefreshDatabase;

    private Branch $medan;

    private Branch $jakarta;

    protected function setUp(): void
    {
        parent::setUp();

        $this->medan = Branch::create([
            'code' => 'DIPO-MDN',
            'name' => 'Mitsubishi DIPO Medan',
            'city' => 'Medan',
            'timezone' => 'Asia/Jakarta',
            'is_active' => true,
        ]);

        $this->jakarta = Branch::create([
            'code' => 'DIPO-JKT',
            'name' => 'Mitsubishi DIPO Jakarta',
            'city' => 'Jakarta',
            'timezone' => 'Asia/Jakarta',
            'is_active' => true,
        ]);

        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MDN-STOCK-01',
            'branch_id' => $this->medan->id,
            'bay' => 'A-01',
            'model' => 'XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000206',
            'color' => 'White',
        ]);

        TelemetryLog::withoutGlobalScopes()->create([
            'branch_id' => $this->medan->id,
            'unit_id' => 'MDN-STOCK-01',
            'seq' => 1,
            'boot' => 1,
            'v_bat' => 12.60,
            'adc_raw_mv' => 2550,
        ]);

        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'JKT-STOCK-01',
            'branch_id' => $this->jakarta->id,
            'bay' => 'B-01',
            'model' => 'PAJERO SPORT',
            'trim' => 'DAKAR',
            'vin' => 'MMBGYKR10JH000999',
            'color' => 'Black',
        ]);

        TelemetryLog::withoutGlobalScopes()->create([
            'branch_id' => $this->jakarta->id,
            'unit_id' => 'JKT-STOCK-01',
            'seq' => 1,
            'boot' => 1,
            'v_bat' => 12.55,
            'adc_raw_mv' => 2540,
        ]);
    }

    public function test_branch_admin_cannot_escape_own_branch_even_with_spoofed_header(): void
    {
        $adminMdn = User::create([
            'branch_id' => $this->medan->id,
            'name' => 'Admin Medan',
            'email' => 'admin.mdn@orion.test',
            'password' => Hash::make('Pass!12345'),
            'role' => UserRole::BRANCH_ADMIN,
            'is_active' => true,
        ]);

        $token = $adminMdn->createToken('test')->plainTextToken;

        $this->withHeader('Authorization', 'Bearer '.$token)
            ->withHeader('X-Branch-Id', (string) $this->jakarta->id)
            ->getJson('/api/v1/auth/me')
            ->assertOk()
            ->assertJsonPath('active_branch_id', $this->medan->id);

        // Global scope active for Medan inside this request's BranchContext
        $this->assertSame($this->medan->id, app(BranchContext::class)->branchId());
        $vehicles = Vehicle::all();
        $this->assertCount(1, $vehicles);
        $this->assertSame('MDN-STOCK-01', $vehicles->first()->unit_id);

        $logs = TelemetryLog::all();
        $this->assertCount(1, $logs);
        $this->assertSame('MDN-STOCK-01', $logs->first()->unit_id);

        // Branches endpoint returns only Medan branch
        $this->withHeader('Authorization', 'Bearer '.$token)
            ->getJson('/api/v1/branches')
            ->assertOk()
            ->assertJsonCount(1, 'branches')
            ->assertJsonPath('branches.0.code', 'DIPO-MDN');
    }

    public function test_super_admin_sees_all_branches_and_can_scope_via_header(): void
    {
        $super = User::create([
            'branch_id' => null,
            'name' => 'Super Admin',
            'email' => 'super@orion.test',
            'password' => Hash::make('Pass!12345'),
            'role' => UserRole::SUPER_ADMIN,
            'is_active' => true,
        ]);

        $token = $super->createToken('test')->plainTextToken;

        // Without X-Branch-Id -> sees all 2 branches & both vehicles
        $this->withHeader('Authorization', 'Bearer '.$token)
            ->getJson('/api/v1/auth/me')
            ->assertOk()
            ->assertJsonPath('active_branch_id', null);
        $this->assertCount(2, Vehicle::all());

        // With invalid X-Branch-Id -> 422
        $this->withHeader('Authorization', 'Bearer '.$token)
            ->withHeader('X-Branch-Id', '999999')
            ->getJson('/api/v1/auth/me')
            ->assertStatus(422);

        Auth::forgetGuards();

        // With Jakarta X-Branch-Id -> sees only Jakarta vehicle
        $this->withHeader('Authorization', 'Bearer '.$token)
            ->withHeader('X-Branch-Id', (string) $this->jakarta->id)
            ->getJson('/api/v1/auth/me')
            ->assertOk()
            ->assertJsonPath('active_branch_id', $this->jakarta->id);

        $scoped = Vehicle::all();
        $this->assertCount(1, $scoped);
        $this->assertSame('JKT-STOCK-01', $scoped->first()->unit_id);

        $this->withHeader('Authorization', 'Bearer '.$token)
            ->getJson('/api/v1/branches')
            ->assertOk()
            ->assertJsonCount(2, 'branches');
    }

    public function test_rbac_permissions_for_all_four_roles_and_branch_creation_gate(): void
    {
        $yard = User::create([
            'branch_id' => $this->medan->id,
            'name' => 'Yard',
            'email' => 'yard@orion.test',
            'password' => Hash::make('Pass!12345'),
            'role' => UserRole::YARD_STAFF,
            'is_active' => true,
        ]);

        $tech = User::create([
            'branch_id' => $this->medan->id,
            'name' => 'Tech',
            'email' => 'tech@orion.test',
            'password' => Hash::make('Pass!12345'),
            'role' => UserRole::SERVICE_TECH,
            'is_active' => true,
        ]);

        $admin = User::create([
            'branch_id' => $this->medan->id,
            'name' => 'Admin',
            'email' => 'admin@orion.test',
            'password' => Hash::make('Pass!12345'),
            'role' => UserRole::BRANCH_ADMIN,
            'is_active' => true,
        ]);

        $super = User::create([
            'branch_id' => null,
            'name' => 'Super',
            'email' => 'super@orion.test',
            'password' => Hash::make('Pass!12345'),
            'role' => UserRole::SUPER_ADMIN,
            'is_active' => true,
        ]);

        // YARD_STAFF: view only
        $this->assertTrue(Gate::forUser($yard)->allows('fleet.view'));
        $this->assertTrue(Gate::forUser($yard)->allows('diagnostics.view'));
        $this->assertFalse(Gate::forUser($yard)->allows('ops.ticket.manage'));
        $this->assertFalse(Gate::forUser($yard)->allows('node.config.manage'));
        $this->assertFalse(Gate::forUser($yard)->allows('branch.manage'));

        // SERVICE_TECH: view + ops, no config/branch
        $this->assertTrue(Gate::forUser($tech)->allows('ops.ticket.manage'));
        $this->assertTrue(Gate::forUser($tech)->allows('ops.movement.tag'));
        $this->assertTrue(Gate::forUser($tech)->allows('ops.warmup.manage'));
        $this->assertFalse(Gate::forUser($tech)->allows('node.config.manage'));
        $this->assertFalse(Gate::forUser($tech)->allows('branch.manage'));

        // BRANCH_ADMIN: view + ops + config, no branch/ui.global
        $this->assertTrue(Gate::forUser($admin)->allows('node.config.manage'));
        $this->assertFalse(Gate::forUser($admin)->allows('branch.manage'));
        $this->assertFalse(Gate::forUser($admin)->allows('ui.global.manage'));

        // SUPER_ADMIN: all permissions
        $this->assertTrue(Gate::forUser($super)->allows('branch.manage'));
        $this->assertTrue(Gate::forUser($super)->allows('ui.global.manage'));

        // HTTP check: BRANCH_ADMIN denied POST /api/v1/branches (403)
        $adminToken = $admin->createToken('test')->plainTextToken;
        $this->withHeader('Authorization', 'Bearer '.$adminToken)
            ->postJson('/api/v1/branches', [
                'code' => 'DIPO-SBY',
                'name' => 'Mitsubishi DIPO Surabaya',
                'city' => 'Surabaya',
            ])->assertStatus(403);

        Auth::forgetGuards();

        // HTTP check: SUPER_ADMIN allowed POST /api/v1/branches (201) + audit log
        $superToken = $super->createToken('test')->plainTextToken;
        $this->withHeader('Authorization', 'Bearer '.$superToken)
            ->postJson('/api/v1/branches', [
                'code' => 'dipo-sby',
                'name' => 'Mitsubishi DIPO Surabaya',
                'city' => 'Surabaya',
                'yard_ssid' => 'DIPO-SBY-YARD',
            ])->assertStatus(201)
            ->assertJsonPath('branch.code', 'DIPO-SBY');

        $this->assertDatabaseHas('system_events', [
            'unit_id' => 'SYSTEM',
            'event_type' => 'BRANCH_CREATED',
            'severity' => 'INFO',
        ]);
    }
}
