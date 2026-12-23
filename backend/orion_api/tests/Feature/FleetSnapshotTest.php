<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\Branch;
use App\Models\MovementEvent;
use App\Models\TelemetryLog;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class FleetSnapshotTest extends TestCase
{
    use RefreshDatabase;

    private Branch $medan;

    private Branch $jakarta;

    private User $super;

    private User $adminMdn;

    protected function setUp(): void
    {
        parent::setUp();
        Cache::flush();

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

        $this->super = User::create([
            'branch_id' => null,
            'name' => 'Super Admin',
            'email' => 'super@orion.test',
            'password' => Hash::make('Pass!12345'),
            'role' => UserRole::SUPER_ADMIN,
            'is_active' => true,
        ]);

        $this->adminMdn = User::create([
            'branch_id' => $this->medan->id,
            'name' => 'Admin Medan',
            'email' => 'admin.mdn@orion.test',
            'password' => Hash::make('Pass!12345'),
            'role' => UserRole::BRANCH_ADMIN,
            'is_active' => true,
        ]);
    }

    public function test_live_endpoint_micro_cache_hit_miss_nocache_head_and_buffer_used_integer(): void
    {
        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MDN-01',
            'branch_id' => $this->medan->id,
            'bay' => 'A-01',
            'model' => 'XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000206',
            'color' => 'White',
            'last_seq' => 10,
            'buffer_used' => 0,
            'last_seen' => now(),
        ]);

        $token = $this->adminMdn->createToken('test')->plainTextToken;

        $first = $this->withHeader('Authorization', 'Bearer '.$token)
            ->getJson('/api/v1/fleet/live');
        $first->assertOk()
            ->assertHeader('X-Orion-Cache', 'MISS')
            ->assertJsonPath('status', 'OK')
            ->assertJsonPath('units.0.unit_id', 'MDN-01')
            ->assertJsonPath('units.0.buffer_used', 0);

        $this->assertIsInt($first->json('units.0.buffer_used'));

        // Second call hits 2s micro-cache
        $this->withHeader('Authorization', 'Bearer '.$token)
            ->getJson('/api/v1/fleet/live')
            ->assertOk()
            ->assertHeader('X-Orion-Cache', 'HIT');

        // nocache=1 bypasses cache
        $this->withHeader('Authorization', 'Bearer '.$token)
            ->getJson('/api/v1/dipo_api/get_data.php?nocache=1')
            ->assertOk()
            ->assertHeader('X-Orion-Cache', 'MISS');

        // HEAD returns 200 with empty body
        $head = $this->withHeader('Authorization', 'Bearer '.$token)
            ->call('HEAD', '/api/v1/fleet/live');
        $head->assertStatus(200);
        $this->assertSame('', $head->getContent());
    }

    public function test_branch_isolation_and_super_admin_scoping(): void
    {
        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MDN-01',
            'branch_id' => $this->medan->id,
            'bay' => 'A-01',
            'model' => 'XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000206',
            'color' => 'White',
            'last_seen' => now(),
        ]);
        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'JKT-01',
            'branch_id' => $this->jakarta->id,
            'bay' => 'B-01',
            'model' => 'XFORCE',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2G05W00RJ000001',
            'color' => 'Gray',
            'last_seen' => now(),
        ]);

        $adminToken = $this->adminMdn->createToken('test')->plainTextToken;
        $this->withHeader('Authorization', 'Bearer '.$adminToken)
            ->withHeader('X-Branch-Id', (string) $this->jakarta->id)
            ->getJson('/api/v1/fleet/live?nocache=1')
            ->assertOk()
            ->assertJsonCount(1, 'units')
            ->assertJsonPath('units.0.unit_id', 'MDN-01');

        Auth::forgetGuards();
        $this->flushHeaders();

        $superToken = $this->super->createToken('test')->plainTextToken;
        $this->withHeader('Authorization', 'Bearer '.$superToken)
            ->getJson('/api/v1/fleet/live?nocache=1')
            ->assertOk()
            ->assertJsonCount(2, 'units');

        $this->withHeader('Authorization', 'Bearer '.$superToken)
            ->withHeader('X-Branch-Id', (string) $this->jakarta->id)
            ->getJson('/api/v1/fleet/live?nocache=1')
            ->assertOk()
            ->assertJsonCount(1, 'units')
            ->assertJsonPath('units.0.unit_id', 'JKT-01');
    }

    public function test_mass_disconnect_guard_is_isolated_per_branch(): void
    {
        // Medan: 2 active units (seq >= 500), BOTH timed out (> 900s) -> guard ACTIVE for Medan
        foreach (['MDN-01', 'MDN-02'] as $uid) {
            Vehicle::withoutGlobalScopes()->create([
                'unit_id' => $uid,
                'branch_id' => $this->medan->id,
                'bay' => 'A-01',
                'model' => 'XPANDER',
                'trim' => 'ULTIMATE',
                'vin' => 'MK2NCWTARHJ000206',
                'color' => 'White',
                'in_yard' => true,
                'last_seq' => 600,
                'last_seen' => now()->subMinutes(40),
            ]);
            TelemetryLog::withoutGlobalScopes()->create([
                'branch_id' => $this->medan->id,
                'unit_id' => $uid,
                'seq' => 600,
                'boot' => 1,
                'v_bat' => 12.6,
                'adc_raw_mv' => 2550,
                'sleep_cfg' => 300,
                'created_at' => now()->subMinutes(40),
            ]);
        }

        // Jakarta: 2 active units, 1 timed out & 1 fresh -> NO guard for Jakarta
        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'JKT-TIMEOUT',
            'branch_id' => $this->jakarta->id,
            'bay' => 'B-01',
            'model' => 'XFORCE',
            'trim' => 'ULTIMATE',
            'vin' => 'UNREGISTERED',
            'color' => 'Silver',
            'in_yard' => true,
            'last_seq' => 600,
            'last_seen' => now()->subMinutes(40),
        ]);
        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'JKT-FRESH',
            'branch_id' => $this->jakarta->id,
            'bay' => 'B-02',
            'model' => 'PAJERO',
            'trim' => 'DAKAR',
            'vin' => 'UNREGISTERED',
            'color' => 'Black',
            'in_yard' => true,
            'last_seq' => 600,
            'last_seen' => now()->subSeconds(3),
        ]);

        $superToken = $this->super->createToken('test')->plainTextToken;
        $resp = $this->withHeader('Authorization', 'Bearer '.$superToken)
            ->getJson('/api/v1/fleet/live?nocache=1')
            ->assertOk()
            ->assertJsonPath('mass_disconnect_guard', true);

        $this->assertSame([$this->medan->id], $resp->json('mass_disconnect_branches'));

        $units = collect($resp->json('units'))->keyBy('unit_id');
        $this->assertTrue($units['MDN-01']['in_yard']);
        $this->assertSame('AP Link Down (Guard Active)', $units['MDN-01']['status_label']);
        $this->assertTrue($units['MDN-02']['in_yard']);
        $this->assertSame('AP Link Down (Guard Active)', $units['MDN-02']['status_label']);

        $this->assertFalse($units['JKT-TIMEOUT']['in_yard']);
        $this->assertSame('DEPARTED', $units['JKT-TIMEOUT']['state']);
        $this->assertSame('Out of Yard (Test Drive)', $units['JKT-TIMEOUT']['status_label']);

        $this->assertTrue($units['JKT-FRESH']['in_yard']);
        $this->assertSame('ONLINE', $units['JKT-FRESH']['online_status']);
    }

    public function test_paired_trip_with_large_epoch_jump_sets_clock_adjusted_true(): void
    {
        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MDN-01',
            'branch_id' => $this->medan->id,
            'bay' => 'A-01',
            'model' => 'XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000206',
            'color' => 'White',
            'last_seen' => now(),
        ]);

        $exitCreated = now()->subMinutes(20);
        $enterCreated = now()->subMinutes(5);

        MovementEvent::withoutGlobalScopes()->create([
            'id' => 'MV-TEST-1-10-OUT',
            'branch_id' => $this->medan->id,
            'unit_id' => 'MDN-01',
            'event_type' => 'EXIT_YARD',
            'from_zone' => 'YARD',
            'to_zone' => 'OFFLINE',
            'event_epoch' => 1767662858, // Pre-NTP old epoch (> 30 days gap)
            'boot_id' => 1,
            'seq_no' => 10,
            'departed' => $exitCreated,
            'returned' => null,
            'created_at' => $exitCreated,
        ]);

        MovementEvent::withoutGlobalScopes()->create([
            'id' => 'MV-TEST-1-20-IN',
            'branch_id' => $this->medan->id,
            'unit_id' => 'MDN-01',
            'event_type' => 'ENTER_YARD',
            'from_zone' => 'OFFLINE',
            'to_zone' => 'YARD',
            'event_epoch' => 1797662858, // Post-NTP epoch (~347 days later!)
            'boot_id' => 1,
            'seq_no' => 20,
            'departed' => $enterCreated,
            'returned' => $enterCreated,
            'created_at' => $enterCreated,
        ]);

        $token = $this->adminMdn->createToken('test')->plainTextToken;
        $resp = $this->withHeader('Authorization', 'Bearer '.$token)
            ->getJson('/api/v1/fleet/live?nocache=1')
            ->assertOk();

        $pairs = $resp->json('movement_pairs');
        $this->assertCount(1, $pairs);
        $this->assertTrue($pairs[0]['clock_adjusted']);
        $this->assertSame(900, $pairs[0]['durasi_di_luar_sec']);
        $this->assertFalse($pairs[0]['masih_di_luar']);
    }
}
