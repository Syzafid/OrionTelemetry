<?php

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\Branch;
use App\Models\DtcEvent;
use App\Models\User;
use App\Models\Vehicle;
use App\Services\DtcDecoderService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class DtcDiagnosticsTest extends TestCase
{
    use RefreshDatabase;

    private Branch $smr;

    private Branch $mdn;

    private User $adminSmr;

    private User $adminMdn;

    private User $superAdmin;

    private User $yardStaffSmr;

    protected function setUp(): void
    {
        parent::setUp();

        $this->smr = Branch::create([
            'code' => 'DIPO-SMR',
            'name' => 'Mitsubishi DIPO SM Raja',
            'city' => 'Medan',
            'is_active' => true,
        ]);
        $this->mdn = Branch::create([
            'code' => 'DIPO-MDN',
            'name' => 'Mitsubishi DIPO Medan',
            'city' => 'Medan',
            'is_active' => true,
        ]);

        $this->adminSmr = User::create([
            'name' => 'Admin SM Raja',
            'email' => 'admin.smr@orion.test',
            'password' => Hash::make('secret12345'),
            'role' => UserRole::BRANCH_ADMIN->value,
            'branch_id' => $this->smr->id,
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
        $this->superAdmin = User::create([
            'name' => 'Super Admin',
            'email' => 'super@orion.test',
            'password' => Hash::make('secret12345'),
            'role' => UserRole::SUPER_ADMIN->value,
            'branch_id' => null,
            'is_active' => true,
        ]);
        $this->yardStaffSmr = User::create([
            'name' => 'Staf Yard SMR',
            'email' => 'yard.smr@orion.test',
            'password' => Hash::make('secret12345'),
            'role' => UserRole::YARD_STAFF->value,
            'branch_id' => $this->smr->id,
            'is_active' => true,
        ]);

        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-SMR-01',
            'branch_id' => $this->smr->id,
            'bay' => 'A-01',
            'model' => 'MITSUBISHI XPANDER',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000206',
            'color' => 'White',
            'v_bat' => 12.60,
            'last_seq' => 10,
            'in_yard' => true,
            'last_seen' => now(),
        ]);

        Vehicle::withoutGlobalScopes()->create([
            'unit_id' => 'MITSUBISHI-MDN-01',
            'branch_id' => $this->mdn->id,
            'bay' => 'B-02',
            'model' => 'MITSUBISHI XFORCE',
            'trim' => 'ULTIMATE',
            'vin' => 'MK2NCWTARHJ000300',
            'color' => 'Gray',
            'v_bat' => 12.50,
            'last_seq' => 10,
            'in_yard' => true,
            'last_seen' => now(),
        ]);
    }

    public function test_decoder_handles_exact_dictionary_and_sae_j2012_prefix_fallback(): void
    {
        $decoder = app(DtcDecoderService::class);

        $exact = $decoder->decode('P0300');
        $this->assertTrue($exact['is_exact_match']);
        $this->assertSame('P', $exact['system']);
        $this->assertSame('critical', $exact['severity_default']);
        $this->assertNotEmpty($exact['possible_causes']);

        $fallbackU = $decoder->decode('U0299');
        $this->assertFalse($fallbackU['is_exact_match']);
        $this->assertSame('U', $fallbackU['system']);
        $this->assertSame('critical', $fallbackU['severity_default']);

        $fallbackB = $decoder->decode('B1555');
        $this->assertFalse($fallbackB['is_exact_match']);
        $this->assertSame('B', $fallbackB['system']);
        $this->assertSame('info', $fallbackB['severity_default']);

        $this->assertSame(['PENDING'], $decoder->parseCodesFromPayload('NONE', 1));
        $this->assertSame(['P0300', 'U0100'], $decoder->parseCodesFromPayload('p0300, u0100', 2));
    }

    public function test_ingest_deduplicates_dtc_preserves_freeze_frame_and_clears_on_healthy_can(): void
    {
        $base = [
            'unit_id' => 'MITSUBISHI-SMR-01',
            'boot' => 5,
            'ts_epoch' => now()->getTimestamp(),
            'v_bat' => 11.90,
            'adc_raw_mv' => 2490,
            'rtc_temp_c' => 31.5,
            'shunt_sleep_ua' => 380,
            'engine_on' => 1,
            'crit_alert' => 0,
            'rpm' => 920,
            'temp_c' => 86,
            'speed_kmh' => 0,
            'rssi' => -58,
            'sleep_cfg' => 300,
            'buffer_used' => 0,
            'can_ok' => true,
            'active_ms' => 210,
            'daily_mah' => 5.2,
            'dtc_cnt' => 1,
            'dtc' => 'P0300',
        ];

        // 1. Ingest pertama: membuat 1 baris DTC aktif dengan freeze_frame
        $this->withHeader('X-Orion-Node', 'MITSUBISHI-SMR-01')
            ->postJson('/api/v1/ingest', array_merge($base, ['seq' => 21]))
            ->assertOk();

        $this->assertSame(1, DtcEvent::withoutGlobalScopes()->count());
        $ev = DtcEvent::withoutGlobalScopes()->firstOrFail();
        $this->assertSame('P0300', $ev->code);
        $this->assertSame('active', $ev->status);
        $this->assertSame(1, $ev->occurrence_count);
        $this->assertSame(920, $ev->freeze_frame['rpm'] ?? null);

        // 2. Ingest ulang kode yang sama: deduplikasi, occurrence_count naik menjadi 2
        $this->withHeader('X-Orion-Node', 'MITSUBISHI-SMR-01')
            ->postJson('/api/v1/ingest', array_merge($base, ['seq' => 22, 'rpm' => 1100]))
            ->assertOk();

        $this->assertSame(1, DtcEvent::withoutGlobalScopes()->count());
        $this->assertSame(2, $ev->fresh()->occurrence_count);
        $this->assertSame(920, $ev->fresh()->freeze_frame['rpm'] ?? null);

        // 3. Jika CAN fault (can_ok=false), kode TIDAK boleh otomatis di-clear
        $this->withHeader('X-Orion-Node', 'MITSUBISHI-SMR-01')
            ->postJson('/api/v1/ingest', array_merge($base, [
                'seq' => 23,
                'can_ok' => false,
                'dtc_cnt' => 0,
                'dtc' => 'NONE',
            ]))
            ->assertOk();
        $this->assertSame('active', $ev->fresh()->status);

        // 4. Pembacaan CAN sehat tanpa DTC: otomatis cleared + cleared_at terisi
        $this->withHeader('X-Orion-Node', 'MITSUBISHI-SMR-01')
            ->postJson('/api/v1/ingest', array_merge($base, [
                'seq' => 24,
                'can_ok' => true,
                'dtc_cnt' => 0,
                'dtc' => 'NONE',
            ]))
            ->assertOk();
        $this->assertSame('cleared', $ev->fresh()->status);
        $this->assertNotNull($ev->fresh()->cleared_at);
    }

    public function test_dtc_endpoints_acknowledge_ticket_branch_isolation_and_csv_export(): void
    {
        $smrActive = DtcEvent::withoutGlobalScopes()->create([
            'branch_id' => $this->smr->id,
            'unit_id' => 'MITSUBISHI-SMR-01',
            'code' => 'U0100',
            'system' => 'U',
            'severity' => 'critical',
            'status' => 'active',
            'first_seen_at' => now()->subHours(2),
            'last_seen_at' => now()->subMinutes(5),
            'occurrence_count' => 3,
            'freeze_frame' => ['v_bat' => 11.75, 'temp_c' => 80, 'rpm' => 850, 'speed_kmh' => 0, 'rssi' => -62],
        ]);

        $smrCleared = DtcEvent::withoutGlobalScopes()->create([
            'branch_id' => $this->smr->id,
            'unit_id' => 'MITSUBISHI-SMR-01',
            'code' => 'B1200',
            'system' => 'B',
            'severity' => 'info',
            'status' => 'cleared',
            'first_seen_at' => now()->subDays(2),
            'last_seen_at' => now()->subDay(),
            'cleared_at' => now()->subHours(12),
            'occurrence_count' => 1,
            'resolution_note' => '=SUM(1+1) cek CSV formula',
        ]);

        $mdnActive = DtcEvent::withoutGlobalScopes()->create([
            'branch_id' => $this->mdn->id,
            'unit_id' => 'MITSUBISHI-MDN-01',
            'code' => 'C0035',
            'system' => 'C',
            'severity' => 'critical',
            'status' => 'active',
            'first_seen_at' => now()->subHour(),
            'last_seen_at' => now()->subMinutes(10),
            'occurrence_count' => 1,
        ]);

        // Admin SMR hanya melihat DTC cabangnya sendiri
        Sanctum::actingAs($this->adminSmr);

        $this->getJson('/api/v1/dtc/summary')
            ->assertOk()
            ->assertJsonPath('active_count', 1)
            ->assertJsonPath('critical_count', 1)
            ->assertJsonPath('recurring_count', 1)
            ->assertJsonPath('cleared_7d_count', 1);

        $this->getJson('/api/v1/dtc/active?system=U&severity=critical')
            ->assertOk()
            ->assertJsonPath('total', 1)
            ->assertJsonPath('data.0.code', 'U0100')
            ->assertJsonPath('data.0.vehicle_id', 'MITSUBISHI-SMR-01');

        $this->getJson('/api/v1/dtc/logs')
            ->assertOk()
            ->assertJsonPath('total', 2);

        $this->getJson("/api/v1/dtc/{$smrActive->id}")
            ->assertOk()
            ->assertJsonPath('event.code', 'U0100')
            ->assertJsonPath('event.decoded.system', 'U')
            ->assertJsonCount(2, 'unit_history');

        // Akses lintas cabang ditolak 403
        $this->getJson("/api/v1/dtc/{$mdnActive->id}")->assertStatus(403);
        $this->patchJson("/api/v1/dtc/{$mdnActive->id}/acknowledge", ['resolution_note' => 'hack'])
            ->assertStatus(403);

        // YARD_STAFF boleh baca tapi ditolak saat acknowledge/ticket
        Sanctum::actingAs($this->yardStaffSmr);
        $this->getJson('/api/v1/dtc/summary')->assertOk();
        $this->patchJson("/api/v1/dtc/{$smrActive->id}/acknowledge", ['resolution_note' => 'test'])
            ->assertStatus(403);

        // Admin SMR acknowledge & buat tiket servis
        Sanctum::actingAs($this->adminSmr);
        $this->patchJson("/api/v1/dtc/{$smrActive->id}/acknowledge", [
            'resolution_note' => 'Klem aki dikencangkan dan dipantau ulang.',
        ])
            ->assertOk()
            ->assertJsonPath('event.status', 'acknowledged')
            ->assertJsonPath('event.acknowledged_by_name', 'Admin SM Raja');

        $ticketRes = $this->postJson("/api/v1/dtc/{$smrActive->id}/ticket", [
            'assigned_to' => 'Budi Santoso',
        ])->assertStatus(201);
        $ticketCode = (string) $ticketRes->json('ticket.ticket_code');
        $this->assertNotEmpty($ticketCode);
        $this->assertSame($ticketCode, $ticketRes->json('event.ticket_code'));

        // Export CSV memuat formula sanitization (`'=SUM...`)
        $csvRes = $this->get('/api/v1/dtc/logs/export');
        $csvRes->assertOk();
        $csvBody = $csvRes->streamedContent();
        $this->assertStringContainsString('U0100', $csvBody);
        $this->assertStringContainsString('B1200', $csvBody);
        $this->assertStringNotContainsString('C0035', $csvBody);
        $this->assertStringContainsString("'=SUM(1+1) cek CSV formula", $csvBody);

        // Super Admin melihat semua cabang
        Sanctum::actingAs($this->superAdmin);
        $this->getJson('/api/v1/dtc/logs')
            ->assertOk()
            ->assertJsonPath('total', 3);

        $this->assertSame('cleared', $smrCleared->fresh()->status);
    }

    public function test_ingest_treats_pending_as_warning_and_transitions_to_specific_and_multi_codes(): void
    {
        $basePayload = [
            'unit_id' => 'MITSUBISHI-SMR-01',
            'boot' => 88,
            'ts_epoch' => now()->getTimestamp(),
            'v_bat' => 12.60,
            'adc_raw_mv' => 2580,
            'rtc_temp_c' => 30.0,
            'shunt_sleep_ua' => 0,
            'engine_on' => 0,
            'crit_alert' => 0,
            'rpm' => 0,
            'temp_c' => 0,
            'rssi' => -55,
            'sleep_cfg' => 300,
            'buffer_used' => 0,
            'can_ok' => true,
            'active_ms' => 200,
            'daily_mah' => 4.2,
            'net_zone' => 'YARD',
            'sync_ssid' => 'POCOF6',
        ];

        // 1. Firmware mengirim PENDING (dtc_cnt=1, Mode 03/07/0A kosong) -> WARNING, bukan CRITICAL
        $this->withHeader('X-Orion-Node', 'MITSUBISHI-SMR-01')
            ->postJson('/api/v1/ingest', array_merge($basePayload, [
                'seq' => 701,
                'dtc_cnt' => 1,
                'dtc' => 'PENDING',
            ]))
            ->assertOk();

        $this->assertDatabaseHas('vehicles', [
            'unit_id' => 'MITSUBISHI-SMR-01',
            'state' => 'STANDBY',
            'status_label' => 'DTC Check Pending',
        ]);
        $this->assertDatabaseHas('system_events', [
            'unit_id' => 'MITSUBISHI-SMR-01',
            'event_type' => 'DTC_ALERT',
            'severity' => 'WARNING',
        ]);
        $this->assertDatabaseHas('dtc_events', [
            'unit_id' => 'MITSUBISHI-SMR-01',
            'code' => 'PENDING',
            'status' => 'active',
        ]);

        // 2. Pembacaan spesifik P0300 -> auto-clear PENDING, buka P0300 sebagai CRITICAL
        $this->withHeader('X-Orion-Node', 'MITSUBISHI-SMR-01')
            ->postJson('/api/v1/ingest', array_merge($basePayload, [
                'seq' => 702,
                'dtc_cnt' => 1,
                'dtc' => 'p0300',
            ]))
            ->assertOk();

        $this->assertDatabaseHas('vehicles', [
            'unit_id' => 'MITSUBISHI-SMR-01',
            'state' => 'CRITICAL',
            'status_label' => 'DTC P0300 Active',
        ]);
        $this->assertDatabaseHas('dtc_events', [
            'unit_id' => 'MITSUBISHI-SMR-01',
            'code' => 'PENDING',
            'status' => 'cleared',
        ]);
        $this->assertDatabaseHas('dtc_events', [
            'unit_id' => 'MITSUBISHI-SMR-01',
            'code' => 'P0300',
            'status' => 'active',
        ]);

        // 3. Multi-kode CSV diterima utuh (VARCHAR 32) dan memicu kedua baris DTC aktif
        $this->withHeader('X-Orion-Node', 'MITSUBISHI-SMR-01')
            ->postJson('/api/v1/ingest', array_merge($basePayload, [
                'seq' => 703,
                'dtc_cnt' => 2,
                'dtc' => 'P0300,U0100',
            ]))
            ->assertOk();

        $this->assertDatabaseHas('telemetry_logs', [
            'unit_id' => 'MITSUBISHI-SMR-01',
            'seq' => 703,
            'dtc' => 'P0300,U0100',
        ]);
        $this->assertDatabaseHas('dtc_events', [
            'unit_id' => 'MITSUBISHI-SMR-01',
            'code' => 'U0100',
            'status' => 'active',
        ]);
    }
}
