<?php

namespace Tests\Feature;

use Database\Seeders\OrionInitialSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class HealthAndMigrationTest extends TestCase
{
    use RefreshDatabase;

    public function test_health_endpoint_returns_ok_and_jakarta_timezone(): void
    {
        $response = $this->getJson('/api/v1/health');

        $response->assertOk()
            ->assertExactJson([
                'status' => 'ok',
                'service' => 'orion-laravel-api',
                'timezone' => 'Asia/Jakarta',
            ]);
    }

    public function test_all_orion_tables_and_default_branch_seed_exist(): void
    {
        $this->seed(OrionInitialSeeder::class);

        $expectedTables = [
            'branches',
            'users',
            'device_credentials',
            'notification_subscriptions',
            'notification_logs',
            'vehicles',
            'telemetry_logs',
            'node_configs',
            'movement_events',
            'system_events',
            'maintenance_tickets',
            'app_settings',
            'personal_access_tokens',
        ];

        foreach ($expectedTables as $table) {
            $this->assertTrue(Schema::hasTable($table), "Expected table '{$table}' to exist.");
        }

        foreach (['vehicles', 'telemetry_logs', 'node_configs', 'movement_events', 'system_events', 'maintenance_tickets'] as $table) {
            $this->assertTrue(Schema::hasColumn($table, 'branch_id'), "Expected 'branch_id' on '{$table}'.");
        }

        $this->assertTrue(
            Schema::hasIndex('telemetry_logs', 'idx_tl_branch_unit_created'),
            'Expected composite index idx_tl_branch_unit_created on telemetry_logs.'
        );
        $this->assertTrue(
            Schema::hasIndex('telemetry_logs', 'idx_tl_unit_eng_created'),
            'Expected composite index idx_tl_unit_eng_created on telemetry_logs.'
        );

        $this->assertDatabaseHas('branches', [
            'code' => 'DIPO-SMR',
            'name' => 'Mitsubishi DIPO SM Raja',
            'city' => 'Medan',
            'timezone' => 'Asia/Jakarta',
            'is_active' => 1,
        ]);

        $this->assertDatabaseHas('branches', [
            'code' => 'DIPO-MDN',
            'name' => 'Mitsubishi DIPO Medan',
            'city' => 'Medan',
            'timezone' => 'Asia/Jakarta',
            'is_active' => 1,
        ]);

        $smRajaId = DB::table('branches')->where('code', 'DIPO-SMR')->value('id');
        $medanId = DB::table('branches')->where('code', 'DIPO-MDN')->value('id');
        $this->assertLessThan($medanId, $smRajaId);

        $this->assertDatabaseHas('vehicles', [
            'unit_id' => 'MITSUBISHI-STOCK-01',
            'branch_id' => $smRajaId,
        ]);
        $this->assertDatabaseHas('node_configs', [
            'unit_id' => 'MITSUBISHI-STOCK-01',
            'branch_id' => $smRajaId,
        ]);

        $this->assertDatabaseHas('users', [
            'email' => 'superadmin@orion.local',
            'role' => 'SUPER_ADMIN',
            'branch_id' => null,
            'is_active' => 1,
        ]);
        $this->assertDatabaseHas('users', [
            'email' => 'admin.smraja@orion.local',
            'role' => 'BRANCH_ADMIN',
            'branch_id' => $smRajaId,
            'is_active' => 1,
        ]);
        $this->assertDatabaseHas('users', [
            'email' => 'tech.smraja@orion.local',
            'role' => 'SERVICE_TECH',
            'branch_id' => $smRajaId,
            'is_active' => 1,
        ]);
        $this->assertDatabaseHas('users', [
            'email' => 'yard.smraja@orion.local',
            'role' => 'YARD_STAFF',
            'branch_id' => $smRajaId,
            'is_active' => 1,
        ]);
        $this->assertDatabaseHas('users', [
            'email' => 'admin.medan@orion.local',
            'role' => 'BRANCH_ADMIN',
            'branch_id' => $medanId,
            'is_active' => 1,
        ]);

        // Re-running the seeder must stay idempotent without duplicating records.
        $this->seed(OrionInitialSeeder::class);
        $this->assertSame(2, DB::table('branches')->count());
        $this->assertSame(5, DB::table('users')->count());
        $this->assertSame(1, DB::table('vehicles')->where('unit_id', 'MITSUBISHI-STOCK-01')->count());
        $this->assertSame(1, DB::table('node_configs')->where('unit_id', 'MITSUBISHI-STOCK-01')->count());
    }
}
