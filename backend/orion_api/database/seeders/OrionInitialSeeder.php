<?php

namespace Database\Seeders;

use App\Enums\UserRole;
use App\Models\Branch;
use App\Models\NodeConfig;
use App\Models\User;
use App\Models\Vehicle;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

class OrionInitialSeeder extends Seeder
{
    public function run(): void
    {
        $smRajaBranch = Branch::updateOrCreate(
            ['code' => 'DIPO-SMR'],
            [
                'name' => 'Mitsubishi DIPO SM Raja',
                'city' => 'Medan',
                'yard_ssid' => env('ORION_SMR_YARD_SSID', env('ORION_DEFAULT_YARD_SSID', 'DIPO-WORKSHOP')),
                'timezone' => 'Asia/Jakarta',
                'is_active' => true,
            ]
        );

        $medanBranch = Branch::updateOrCreate(
            ['code' => 'DIPO-MDN'],
            [
                'name' => 'Mitsubishi DIPO Medan',
                'city' => 'Medan',
                'yard_ssid' => env('ORION_MDN_YARD_SSID', env('ORION_DEFAULT_YARD_SSID', 'DIPO-WORKSHOP')),
                'timezone' => 'Asia/Jakarta',
                'is_active' => true,
            ]
        );

        Vehicle::withoutGlobalScopes()->firstOrCreate(
            ['unit_id' => 'MITSUBISHI-STOCK-01'],
            [
                'branch_id' => $smRajaBranch->id,
                'bay' => 'A1',
                'model' => 'MITSUBISHI NODE',
                'trim' => 'STOCK UNIT',
                'vin' => 'UNREGISTERED',
                'color' => 'Unknown',
                'status_label' => 'Terdaftar (Menunggu Paket Pertama)',
                'state' => 'STANDBY',
                'in_yard' => true,
                'online_status' => 'OFFLINE',
                'last_boot' => 0,
                'last_seq' => 0,
                'last_ts_epoch' => 0,
                'buffer_used' => 0,
            ]
        );

        NodeConfig::withoutGlobalScopes()->firstOrCreate(
            ['unit_id' => 'MITSUBISHI-STOCK-01'],
            [
                'branch_id' => $smRajaBranch->id,
                'sleep_cfg' => 300,
                'deep_sleep_enabled' => false,
                'fast_poll_s' => 10,
                'crit_v' => 11.80,
                'debounce_cnt' => 3,
                'cal_slope' => 0.0047037,
                'cal_offset' => 0.1600,
                'pending_ack' => false,
                'updated_at' => now(),
            ]
        );

        // Development defaults: ALWAYS override via .env in staging/production!
        $users = [
            [
                'email' => (string) env('ORION_SEED_SUPER_ADMIN_EMAIL', 'superadmin@orion.local'),
                'password' => (string) env('ORION_SEED_SUPER_ADMIN_PASSWORD', 'OrionDevChangeMe!2026'),
                'name' => 'ORION Super Admin',
                'branch_id' => null,
                'role' => UserRole::SUPER_ADMIN,
            ],
            [
                'email' => (string) env('ORION_SEED_SMR_ADMIN_EMAIL', 'admin.smraja@orion.local'),
                'password' => (string) env('ORION_SEED_SMR_ADMIN_PASSWORD', 'OrionSmRajaChangeMe!2026'),
                'name' => 'Admin DIPO SM Raja',
                'branch_id' => $smRajaBranch->id,
                'role' => UserRole::BRANCH_ADMIN,
            ],
            [
                'email' => (string) env('ORION_SEED_SMR_TECH_EMAIL', 'tech.smraja@orion.local'),
                'password' => (string) env('ORION_SEED_SMR_TECH_PASSWORD', 'OrionTechChangeMe!2026'),
                'name' => 'Teknisi DIPO SM Raja',
                'branch_id' => $smRajaBranch->id,
                'role' => UserRole::SERVICE_TECH,
            ],
            [
                'email' => (string) env('ORION_SEED_SMR_YARD_EMAIL', 'yard.smraja@orion.local'),
                'password' => (string) env('ORION_SEED_SMR_YARD_PASSWORD', 'OrionYardChangeMe!2026'),
                'name' => 'Staf Yard DIPO SM Raja',
                'branch_id' => $smRajaBranch->id,
                'role' => UserRole::YARD_STAFF,
            ],
            [
                'email' => (string) env('ORION_SEED_BRANCH_ADMIN_EMAIL', 'admin.medan@orion.local'),
                'password' => (string) env('ORION_SEED_BRANCH_ADMIN_PASSWORD', 'OrionMedanChangeMe!2026'),
                'name' => 'Admin DIPO Medan',
                'branch_id' => $medanBranch->id,
                'role' => UserRole::BRANCH_ADMIN,
            ],
        ];

        foreach ($users as $u) {
            User::updateOrCreate(
                ['email' => $u['email']],
                [
                    'branch_id' => $u['branch_id'],
                    'name' => $u['name'],
                    'password' => Hash::make($u['password']),
                    'role' => $u['role'],
                    'is_active' => true,
                ]
            );
        }

        DB::table('app_settings')->updateOrInsert(
            ['setting_key' => 'primary_dashboard_ui'],
            [
                'setting_value' => 'gcui',
                'updated_by' => 'system_default',
            ]
        );
    }
}
