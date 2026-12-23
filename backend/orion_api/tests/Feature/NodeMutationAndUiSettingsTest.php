<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\Branch;
use App\Models\MaintenanceTicket;
use App\Models\MovementEvent;
use App\Models\NodeConfig;
use App\Models\SystemEvent;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class NodeMutationAndUiSettingsTest extends TestCase
{
    use RefreshDatabase;

    private Branch $mdn;

    private Branch $jkt;

    private User $superAdmin;

    private User $branchAdminMdn;

    private User $serviceTechMdn;

    private User $yardStaffMdn;

    private Vehicle $unitMdn;

    private Vehicle $unitJkt;

    protected function setUp(): void
    {
        parent::setUp();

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

        $this->superAdmin = $this->makeUser('super@orion.test', UserRole::SUPER_ADMIN, null);
        $this->branchAdminMdn = $this->makeUser('admin.mdn@orion.test', UserRole::BRANCH_ADMIN, $this->mdn->id);
        $this->serviceTechMdn = $this->makeUser('tech.mdn@orion.test', UserRole::SERVICE_TECH, $this->mdn->id);
        $this->yardStaffMdn = $this->makeUser('yard.mdn@orion.test', UserRole::YARD_STAFF, $this->mdn->id);

        $this->unitMdn = Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-MDN-01',
            'branch_id' => $this->mdn->id,
            'bay' => 'A-01',
            'model' => 'MITSUBISHI XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000206',
            'color' => 'White Diamond',
            'v_bat' => 12.50,
            'status_label' => 'Standby',
            'state' => 'STANDBY',
            'in_yard' => true,
            'online_status' => 'ONLINE',
            'buffer_used' => 7,
            'last_seen' => now(),
        ]);

        NodeConfig::withoutGlobalScopes()->create([
            'unit_id' => $this->unitMdn->unit_id,
            'branch_id' => $this->mdn->id,
            'sleep_cfg' => 300,
            'fast_poll_s' => 10,
            'crit_v' => 11.80,
            'debounce_cnt' => 3,
            'cal_slope' => 0.0047037,
            'cal_offset' => 0.1600,
            'pending_ack' => false,
            'updated_at' => now(),
        ]);

        $this->unitJkt = Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-JKT-01',
            'branch_id' => $this->jkt->id,
            'bay' => 'B-01',
            'model' => 'MITSUBISHI PAJERO',
            'trim' => 'DAKAR',
            'vin' => 'MMBGXKS10JH000100',
            'color' => 'Black Mica',
            'v_bat' => 12.40,
            'status_label' => 'Standby',
            'state' => 'STANDBY',
            'in_yard' => true,
            'online_status' => 'ONLINE',
            'buffer_used' => 3,
            'last_seen' => now(),
        ]);
    }

    public function test_rbac_matrix_for_all_mutation_actions(): void
    {
        $ticket = MaintenanceTicket::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'ticket_code' => 'TKT-MDN-01',
            'unit_id' => $this->unitMdn->unit_id,
            'bay' => 'A-01',
            'issue_summary' => 'Low OCV check',
            'status' => 'OPEN',
            'updated_at' => now(),
        ]);

        $movement = MovementEvent::withoutGlobalScopes()->create([
            'id' => 'EVT-EXIT-01',
            'branch_id' => $this->mdn->id,
            'unit_id' => $this->unitMdn->unit_id,
            'event_type' => 'EXIT_YARD',
            'v_bat' => 12.4,
            'departed' => now(),
            'created_at' => now(),
        ]);

        // YARD_STAFF denied all mutations
        Sanctum::actingAs($this->yardStaffMdn);
        $this->postJson('/api/v1/mutations', [
            'action' => 'UPDATE_TICKET',
            'ticket_code' => $ticket->ticket_code,
            'status' => 'IN_PROGRESS',
        ])->assertStatus(403);

        $this->postJson('/api/v1/mutations', [
            'action' => 'TAG_MOVEMENT',
            'event_id' => $movement->id,
            'tag' => 'Test Drive',
        ])->assertStatus(403);

        $this->postJson('/api/v1/mutations', [
            'action' => 'DISPATCH_WARMUP',
            'unit_id' => $this->unitMdn->unit_id,
        ])->assertStatus(403);

        $this->postJson('/api/v1/mutations', [
            'action' => 'UPDATE_CONFIG',
            'unit_id' => $this->unitMdn->unit_id,
            'crit_v' => 11.70,
        ])->assertStatus(403);

        // SERVICE_TECH allowed ops.* actions, denied node.config.manage actions
        Sanctum::actingAs($this->serviceTechMdn);
        $this->postJson('/api/v1/mutations', [
            'action' => 'UPDATE_TICKET',
            'ticket_code' => $ticket->ticket_code,
            'status' => 'IN_PROGRESS',
            'assigned_to' => 'Budi Santoso',
            'handover_note' => 'Sedang diisi ulang',
        ])->assertOk()->assertJsonPath('ticket.status', 'IN_PROGRESS');

        $this->postJson('/api/v1/mutations', [
            'action' => 'TAG_MOVEMENT',
            'event_id' => $movement->id,
            'tag' => 'PDI Workshop',
        ])->assertOk()->assertJsonPath('tag', 'PDI Workshop');

        $this->postJson('/api/v1/mutations', [
            'action' => 'DISPATCH_WARMUP',
            'unit_id' => $this->unitMdn->unit_id,
        ])->assertOk()->assertJsonPath('status_label', 'Warm-Up Dispatched');

        $this->postJson('/api/v1/mutations', [
            'action' => 'UPDATE_CONFIG',
            'unit_id' => $this->unitMdn->unit_id,
            'crit_v' => 11.75,
        ])->assertStatus(403);

        $this->postJson('/api/v1/mutations', [
            'action' => 'FLUSH_BUFFER',
            'unit_id' => $this->unitMdn->unit_id,
        ])->assertStatus(403);

        $this->postJson('/api/v1/mutations', [
            'action' => 'UNPAIR_UNIT',
            'unit_id' => $this->unitMdn->unit_id,
        ])->assertStatus(403);

        // BRANCH_ADMIN allowed node.config.manage inside own branch
        Sanctum::actingAs($this->branchAdminMdn);
        $this->postJson('/api/v1/mutations', [
            'action' => 'FLUSH_BUFFER',
            'unit_id' => $this->unitMdn->unit_id,
        ])->assertOk()->assertJsonPath('buffer_used', 0);

        $this->assertSame(0, (int) $this->unitMdn->fresh()->buffer_used);

        $this->postJson('/api/v1/mutations', [
            'action' => 'REGISTER_UNIT',
            'unit_id' => 'MITSUBISHI-MDN-02',
            'vin' => 'MK2NCWTARHJ000299',
            'model' => 'MITSUBISHI XFORCE',
            'trim' => 'ULTIMATE CVT',
            'bay' => 'A-02',
            'pcb_version' => '2',
        ])->assertOk()->assertJsonPath('config.pending_ack', true);

        $this->postJson('/api/v1/mutations', [
            'action' => 'UNPAIR_UNIT',
            'unit_id' => 'MITSUBISHI-MDN-02',
        ])->assertOk()->assertJsonPath('status_label', 'Node Terlepas (Menunggu Re-Pair)');

        // Unknown action rejected 422
        $this->postJson('/api/v1/mutations', [
            'action' => 'DROP_DATABASE',
        ])->assertStatus(422)->assertJsonPath('error', 'UNKNOWN_ACTION');
    }

    public function test_cross_branch_mutations_are_denied(): void
    {
        Sanctum::actingAs($this->branchAdminMdn);

        $this->postJson('/api/v1/mutations', [
            'action' => 'UPDATE_CONFIG',
            'unit_id' => $this->unitJkt->unit_id,
            'crit_v' => 11.50,
        ])->assertStatus(403)->assertJsonPath('error', 'BRANCH_ACCESS_DENIED');

        $this->postJson('/api/v1/mutations', [
            'action' => 'DISPATCH_WARMUP',
            'unit_id' => $this->unitJkt->unit_id,
        ])->assertStatus(403);

        $this->postJson('/api/v1/mutations', [
            'action' => 'FLUSH_BUFFER',
            'unit_id' => $this->unitJkt->unit_id,
        ])->assertStatus(403);

        $this->postJson('/api/v1/mutations', [
            'action' => 'UNPAIR_UNIT',
            'unit_id' => $this->unitJkt->unit_id,
        ])->assertStatus(403);

        $this->postJson('/api/v1/mutations', [
            'action' => 'PAIR_UNIT',
            'unit_id' => $this->unitJkt->unit_id,
            'bay' => 'Z-99',
        ])->assertStatus(403);
    }

    public function test_update_config_validates_ols_bounds_sets_pending_ack_and_invalidates_cache(): void
    {
        Sanctum::actingAs($this->branchAdminMdn);

        // Out-of-bounds R^2 < 0.9900
        $this->postJson('/api/v1/mutations', [
            'action' => 'UPDATE_CONFIG',
            'unit_id' => $this->unitMdn->unit_id,
            'cal_slope' => 0.00470,
            'cal_offset' => 0.160,
            'r_squared' => 0.9500,
        ])->assertStatus(422);

        // Extreme cal_slope
        $this->postJson('/api/v1/mutations', [
            'action' => 'UPDATE_CONFIG',
            'unit_id' => $this->unitMdn->unit_id,
            'cal_slope' => 0.05000,
            'cal_offset' => 0.160,
        ])->assertStatus(422);

        // Seed cache before valid update
        Cache::put('orion:fleet_snapshot:branch:'.$this->mdn->id, ['payload' => ['stale' => true], 'cached_at_ms' => 1], 60);
        Cache::put('orion:fleet_snapshot:branch:all', ['payload' => ['stale' => true], 'cached_at_ms' => 1], 60);

        $this->postJson('/api/v1/dipo_api/update_config.php', [
            'action' => 'UPDATE_CONFIG',
            'unit_id' => $this->unitMdn->unit_id,
            'crit_v' => 11.70,
            'sleep_cfg' => '6 Hours',
            'deep_sleep_enabled' => true,
            'cal_slope' => 0.0047120,
            'cal_offset' => 0.1550,
            'r_squared' => 0.9998,
        ])->assertOk()
            ->assertJsonPath('config.sleep_cfg', 21600)
            ->assertJsonPath('config.deep_sleep_enabled', true)
            ->assertJsonPath('config.pending_ack', true);

        $cfg = NodeConfig::withoutGlobalScopes()->where('unit_id', $this->unitMdn->unit_id)->firstOrFail();
        $this->assertTrue($cfg->pending_ack);
        $this->assertTrue($cfg->deep_sleep_enabled);
        $this->assertSame(21600, (int) $cfg->sleep_cfg);
        $this->assertNull(Cache::get('orion:fleet_snapshot:branch:'.$this->mdn->id));
        $this->assertNull(Cache::get('orion:fleet_snapshot:branch:all'));
        $this->assertTrue(
            SystemEvent::withoutGlobalScopes()->where('event_type', 'ADC_CALIBRATION')->exists()
        );

        // CONFIG_UPDATE audit includes deep_sleep=OFF when toggling without calibration keys
        $this->postJson('/api/v1/mutations', [
            'action' => 'UPDATE_CONFIG',
            'unit_id' => $this->unitMdn->unit_id,
            'deep_sleep_enabled' => false,
        ])->assertOk()->assertJsonPath('config.deep_sleep_enabled', false);

        $this->assertTrue(
            SystemEvent::withoutGlobalScopes()
                ->where('event_type', 'CONFIG_UPDATE')
                ->where('message', 'like', '%deep_sleep=OFF%')
                ->exists()
        );

        // Fleet live snapshot exposes deep_sleep_enabled inside configs[unit_id]
        $this->getJson('/api/v1/fleet/live?nocache=1')
            ->assertOk()
            ->assertJsonPath('configs.'.$this->unitMdn->unit_id.'.deep_sleep_enabled', false);

        $this->postJson('/api/v1/mutations', [
            'action' => 'UPDATE_CONFIG',
            'unit_id' => $this->unitMdn->unit_id,
            'deep_sleep_enabled' => true,
        ])->assertOk()->assertJsonPath('config.deep_sleep_enabled', true);

        $this->getJson('/api/v1/fleet/live?nocache=1')
            ->assertOk()
            ->assertJsonPath('configs.'.$this->unitMdn->unit_id.'.deep_sleep_enabled', true);
    }

    public function test_ui_settings_get_and_super_admin_post(): void
    {
        Sanctum::actingAs($this->branchAdminMdn);
        $this->getJson('/api/v1/ui-settings')
            ->assertOk()
            ->assertJsonPath('primary_dashboard_ui', 'gcui')
            ->assertJsonPath('source', 'default');

        // BRANCH_ADMIN cannot modify global UI setting
        $this->postJson('/api/v1/ui-settings', [
            'primary_dashboard_ui' => 'classic',
        ])->assertStatus(403);

        Sanctum::actingAs($this->superAdmin);
        $this->postJson('/api/v1/dipo_api/ui_settings.php', [
            'primary_dashboard_ui' => 'classic',
            'updated_by' => 'Admin Pusat',
        ])->assertOk()
            ->assertJsonPath('primary_dashboard_ui', 'classic')
            ->assertJsonPath('source', 'database');

        $this->getJson('/api/v1/ui-settings')
            ->assertOk()
            ->assertJsonPath('primary_dashboard_ui', 'classic')
            ->assertJsonPath('updated_by', 'Admin Pusat');

        $this->assertTrue(
            SystemEvent::withoutGlobalScopes()->where('event_type', 'UI_SETTING_UPDATED')->exists()
        );
    }

    private function makeUser(string $email, UserRole $role, ?int $branchId): User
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
